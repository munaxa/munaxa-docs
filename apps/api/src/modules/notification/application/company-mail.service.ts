import { createHash, randomBytes } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import type { CompanyMailView, SaveCompanyMailBody, TestCompanyMailBody } from '@edms/contracts';
import { type AnyId, AuditSubjectType, Permission, asId } from '@edms/domain';

import { APP_CONFIG, type AppConfig } from '../../../core/config';
import { ValidationError } from '../../../core/errors/application-errors';
import { LOGGER, type Logger } from '../../../core/observability/logger';
import {
  AdministeredWriter,
  AdministrativeOperation,
} from '../../../core/persistence/administered-writer';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../core/prisma/unit-of-work';
import { requireContext } from '../../../core/tenancy/tenant-context';
import {
  COMPANY_MAIL_TRANSPORT,
  type CompanyMailServer,
  type CompanyMailTransport,
  type OAuthMethodKey,
} from '../../../ports/company-mail.port';
import { CLOCK_PORT, type ClockPort } from '../../../ports/clock.port';
import type {
  DeliveryReceipt,
  NotificationMessage,
  NotificationPort,
} from '../../../ports/notification.port';
import { USER_DIRECTORY, type UserDirectory } from '../../identity/application/ports';
import { NotificationAudit } from '../domain/audit-actions';
import { NotificationType } from '../domain/notification-types';
import {
  COMPANY_MAIL_SERVER_REPOSITORY,
  NOTIFICATION_SERVICE,
  type CompanyMailServerRecord,
  type CompanyMailServerRepository,
  type NotificationService,
} from './notification.ports';

/** Failures in a row before Docs stops trying the company's server for a while, and tells admins. */
export const COMPANY_MAIL_FAILURES_BEFORE_PAUSE = 3;
/** How long the server is left alone after that. */
export const COMPANY_MAIL_PAUSE_MS = 15 * 60_000;
/** How long a started Microsoft or Google sign-in may take. */
const SIGN_IN_TTL_MS = 10 * 60_000;
/** How often a working server's "last sent" time is written. A write per email would be noise. */
const SUCCESS_STAMP_EVERY_MS = 5 * 60_000;

/**
 * A company's own mail server — Settings > Company email (20 Dec 2026, owner decision; report
 * `2026-12-20-docs-company-smtp`).
 *
 * Two halves.
 *
 * **Configuration**, behind `settings:manage` (the company's Tenant admin): view, save, test, sign
 * in with Microsoft or Google, disconnect. Every change is in the audit trail as `SETTING_CHANGED`,
 * with the fields that changed and **never the password or token**. Saving a switched-on server
 * proves it first: Docs signs in to it (or refreshes the sign-in) and nothing is saved if that
 * fails, so a company cannot switch every notification onto a server that cannot send.
 *
 * **Delivery**, for `DeliveryService`: each email goes through the company's server when one is on.
 * A refusal of *that recipient* is a bounce like any other. Anything else is the server's failure:
 * it is counted, and after three in a row the server is paused for fifteen minutes and the
 * administrators are told once. Meanwhile, if the company chose the fallback (the default), the
 * email goes out from Munaxa's own address with the company's sender name and reply-to, so people
 * still get it; if not, it waits and is retried like any failed send.
 */
@Injectable()
export class CompanyMailService {
  constructor(
    @Inject(COMPANY_MAIL_SERVER_REPOSITORY) private readonly servers: CompanyMailServerRepository,
    @Inject(COMPANY_MAIL_TRANSPORT) private readonly transport: CompanyMailTransport,
    @Inject(NOTIFICATION_SERVICE) private readonly notifications: NotificationService,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CLOCK_PORT) private readonly clock: ClockPort,
    @Inject(UNIT_OF_WORK) private readonly unitOfWork: UnitOfWork,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
    private readonly writer: AdministeredWriter,
  ) {}

  // --- Delivery ---------------------------------------------------------------------------------

  /**
   * Sends one email for the current tenant: through its own server when one is switched on,
   * otherwise (or as the fallback) through `munaxa`, the deployment's own mail adapter.
   */
  async deliver(message: NotificationMessage, munaxa: NotificationPort): Promise<DeliveryReceipt> {
    const record = await this.unitOfWork.run(() => this.servers.find());
    const server = record === null ? null : usableServer(record);
    if (record === null || server === null) {
      return munaxa.send(message);
    }

    const now = this.clock.now();
    if (record.pausedUntil !== null && record.pausedUntil.getTime() > now.getTime()) {
      return this.fallBack(record, message, munaxa, 'Paused after repeated failures', now);
    }

    const outcome = await this.transport.send(server, message);
    if (outcome.rotatedSecret !== null) {
      const rotated = outcome.rotatedSecret;
      await this.unitOfWork.run(() => this.servers.replaceSecret(rotated));
    }

    if (outcome.accepted) {
      if (
        record.consecutiveFailures > 0 ||
        record.lastSuccessAt === null ||
        now.getTime() - record.lastSuccessAt.getTime() > SUCCESS_STAMP_EVERY_MS
      ) {
        await this.unitOfWork.run(() => this.servers.recordSuccess(now));
      }
      return {
        accepted: true,
        providerMessageId: outcome.providerMessageId,
        failureReason: null,
        permanentFailure: false,
      };
    }

    const reason = outcome.failureReason ?? 'unknown failure';
    if (outcome.failedOn === 'RECIPIENT') {
      // That mailbox does not exist at the company's server: a bounce, counted against the address
      // exactly as it would be from Munaxa's sender.
      return {
        accepted: false,
        providerMessageId: null,
        failureReason: reason,
        permanentFailure: true,
      };
    }

    const expected = record.consecutiveFailures + 1;
    const pauseUntil =
      expected >= COMPANY_MAIL_FAILURES_BEFORE_PAUSE
        ? new Date(now.getTime() + COMPANY_MAIL_PAUSE_MS)
        : null;
    const failures = await this.unitOfWork.run(() =>
      this.servers.recordFailure(now, reason, pauseUntil),
    );
    this.logger.warn('Company mail server failed', {
      failures,
      willFallBack: record.fallbackToMunaxa,
      // The server's words, never the address: a log is not a mailing list.
      reason,
    });
    if (failures === COMPANY_MAIL_FAILURES_BEFORE_PAUSE) {
      await this.alertAdministrators(reason, now);
    }
    return this.fallBack(record, message, munaxa, reason, now);
  }

  private async fallBack(
    record: CompanyMailServerRecord,
    message: NotificationMessage,
    munaxa: NotificationPort,
    reason: string,
    now: Date,
  ): Promise<DeliveryReceipt> {
    if (!record.fallbackToMunaxa) {
      // Not permanent: the address is fine, the company's server is not. Retried like any failure.
      return {
        accepted: false,
        providerMessageId: null,
        failureReason: `Company mail server: ${reason}`.slice(0, 500),
        permanentFailure: false,
      };
    }
    await this.unitOfWork.run(() => this.servers.recordFallback(now));
    return munaxa.send({
      ...message,
      sender: { displayName: record.fromName, replyTo: record.replyTo },
    });
  }

  private async alertAdministrators(reason: string, at: Date): Promise<void> {
    try {
      const administrators = await this.writer.read(() =>
        this.users.holdersOfPermission(Permission.SETTINGS_MANAGE),
      );
      if (administrators.length === 0) {
        return;
      }
      await this.unitOfWork.run(() =>
        this.notifications.notify({
          // One alert per episode: the count only returns to three after a success resets it.
          eventId: `company-mail-failing:${requireContext().tenantId}:${at.toISOString()}`,
          typeKey: NotificationType.SECURITY_COMPANY_MAIL_FAILING.key,
          recipientIds: administrators,
          values: { failureReason: reason.slice(0, 200), occurredAt: at.toISOString() },
        }),
      );
    } catch (error) {
      // The alert is a courtesy on top of the delivery; failing to send it must not fail the email.
      this.logger.error('Could not alert administrators about the company mail server', {
        error: error instanceof Error ? error.message : 'unknown',
      });
    }
  }

  // --- Configuration ----------------------------------------------------------------------------

  async view(): Promise<CompanyMailView> {
    const record = await this.writer.read(() => this.servers.find());
    return {
      available: {
        smtp: this.servers.sealingAvailable,
        microsoft: this.servers.sealingAvailable && this.transport.oauthAvailable('MICROSOFT'),
        google: this.servers.sealingAvailable && this.transport.oauthAvailable('GOOGLE'),
      },
      munaxaFromAddress: this.config.mail.fromAddress,
      settings:
        record === null
          ? null
          : {
              enabled: record.enabled,
              method: record.method,
              host: record.host,
              port: record.port,
              security: record.security,
              username: record.username,
              secretSaved: record.secret !== null,
              secretUnreadable: record.secretUnreadable,
              secretSetAt: record.secretSetAt?.toISOString() ?? null,
              connectedAccount: record.connectedAccount,
              fromName: record.fromName,
              fromAddress: record.fromAddress,
              replyTo: record.replyTo,
              fallbackToMunaxa: record.fallbackToMunaxa,
            },
      status:
        record === null
          ? null
          : {
              lastSuccessAt: record.lastSuccessAt?.toISOString() ?? null,
              lastFailureAt: record.lastFailureAt?.toISOString() ?? null,
              lastFailureReason: record.lastFailureReason,
              lastFallbackAt: record.lastFallbackAt?.toISOString() ?? null,
              pausedUntil: record.pausedUntil?.toISOString() ?? null,
              consecutiveFailures: record.consecutiveFailures,
            },
    };
  }

  async save(body: SaveCompanyMailBody): Promise<void> {
    const stored = await this.writer.read(() => this.servers.find());
    const candidate = this.candidate(body, stored);

    if (body.enabled) {
      // Proved before it is saved: a switched-on server that cannot send would cut every person in
      // the company off (or move them all onto the fallback) at the next notification.
      const check = await this.transport.verify(candidate);
      if (!check.ok) {
        throw new ValidationError(
          `Docs could not use this mail server, so nothing was saved: ${check.failureReason ?? 'unknown failure'}`,
        );
      }
    }

    const newPassword =
      body.method === 'SMTP' && body.password !== undefined && body.password !== ''
        ? body.password
        : undefined;
    await this.writer.write(async () => {
      await this.servers.save({
        enabled: body.enabled,
        method: body.method,
        host: candidate.host,
        port: candidate.port,
        security: candidate.security,
        username: candidate.username,
        ...(newPassword === undefined ? {} : { secret: newPassword }),
        fromName: body.fromName,
        fromAddress: candidate.fromAddress === '' ? null : candidate.fromAddress,
        replyTo: body.replyTo,
        fallbackToMunaxa: body.fallbackToMunaxa,
      });
      return {
        result: undefined,
        change: {
          action: NotificationAudit.TEMPLATE_CHANGED,
          subjectType: AuditSubjectType.CONFIGURATION,
          subjectId: asId<AnyId>(requireContext().tenantId),
          operation:
            stored === null ? AdministrativeOperation.CREATED : AdministrativeOperation.UPDATED,
          before: stored === null ? undefined : { companyMail: auditView(stored, false) },
          after: {
            companyMail: {
              enabled: body.enabled,
              method: body.method,
              host: candidate.host,
              port: candidate.port,
              security: candidate.security,
              username: candidate.username,
              fromName: body.fromName,
              fromAddress: candidate.fromAddress,
              replyTo: body.replyTo,
              fallbackToMunaxa: body.fallbackToMunaxa,
              // That it changed, never what it is.
              passwordReplaced: newPassword !== undefined,
            },
          },
        },
      };
    });
  }

  /**
   * Sends one fixed test message through the settings on the form, saved or not, and says what
   * happened. Never falls back: the question is whether *this* server works.
   */
  async test(body: TestCompanyMailBody): Promise<{ ok: boolean; failureReason: string | null }> {
    const stored = await this.writer.read(() => this.servers.find());
    const candidate = this.candidate(body, stored);
    const { tenantId, userId } = requireContext();
    const at = this.clock.now();
    const outcome = await this.transport.send(candidate, {
      idempotencyKey: `company-mail-test-${tenantId}-${String(at.getTime())}`,
      recipient: { address: body.to, displayName: null, locale: 'en' },
      subject: 'Munaxa Docs test email',
      bodyText: [
        'This is a test email from Munaxa Docs.',
        'If you can read this, Docs can send notifications through your company mail server.',
        '',
        'هذه رسالة تجريبية من Munaxa Docs. إذا وصلتك، فإن Docs يستطيع إرسال الإشعارات عبر خادم بريد شركتك.',
      ].join('\n'),
      bodyHtml: null,
      metadata: { typeKey: 'company-mail.test' },
    });
    if (outcome.rotatedSecret !== null && stored !== null && stored.secret === candidate.secret) {
      const rotated = outcome.rotatedSecret;
      await this.unitOfWork.run(() => this.servers.replaceSecret(rotated));
    }
    this.logger.info('Company mail test sent', {
      actor: userId,
      method: candidate.method,
      ok: outcome.accepted,
      reason: outcome.failureReason,
    });
    return { ok: outcome.accepted, failureReason: outcome.accepted ? null : outcome.failureReason };
  }

  async startSignIn(method: OAuthMethodKey): Promise<{ url: string }> {
    if (!this.servers.sealingAvailable || !this.transport.oauthAvailable(method)) {
      throw new ValidationError('This sign-in is not available on this deployment yet.');
    }
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const expiresAt = new Date(this.clock.now().getTime() + SIGN_IN_TTL_MS);
    await this.unitOfWork.run(() =>
      this.servers.startOAuth(method, hashOf(state), verifier, expiresAt, {
        fromName: this.config.mail.fromName,
      }),
    );
    return { url: this.transport.authorizationUrl(method, state, challenge) };
  }

  async completeSignIn(state: string, code: string): Promise<{ account: string }> {
    const pending = await this.unitOfWork.run(() => this.servers.takeOAuth(hashOf(state)));
    const { userId } = requireContext();
    if (
      pending === null ||
      pending.expiresAt.getTime() < this.clock.now().getTime() ||
      // The administrator who started it finishes it. Another admin's browser holding a stolen
      // link cannot complete someone else's sign-in.
      pending.startedBy !== userId
    ) {
      throw new ValidationError(
        'This sign-in has expired or was already used. Press the sign-in button again.',
      );
    }
    const connection = await this.transport.exchangeCode(
      pending.method,
      code,
      pending.codeVerifier,
    );
    await this.writer.write(async () => {
      await this.servers.connectOAuth(pending.method, connection.refreshToken, connection.account);
      return {
        result: undefined,
        change: {
          action: NotificationAudit.TEMPLATE_CHANGED,
          subjectType: AuditSubjectType.CONFIGURATION,
          subjectId: asId<AnyId>(requireContext().tenantId),
          operation: AdministrativeOperation.UPDATED,
          after: { companyMail: { connected: pending.method, account: connection.account } },
        },
      };
    });
    return { account: connection.account };
  }

  async disconnect(): Promise<void> {
    const stored = await this.writer.read(() => this.servers.find());
    if (stored === null) {
      return;
    }
    await this.writer.write(async () => {
      await this.servers.disconnect();
      return {
        result: undefined,
        change: {
          action: NotificationAudit.TEMPLATE_CHANGED,
          subjectType: AuditSubjectType.CONFIGURATION,
          subjectId: asId<AnyId>(requireContext().tenantId),
          operation: AdministrativeOperation.UPDATED,
          before: { companyMail: auditView(stored, true) },
          after: { companyMail: { enabled: false, disconnected: true } },
        },
      };
    });
  }

  /** The server the form describes, completed from what is stored, and checked. */
  private candidate(
    body: SaveCompanyMailBody,
    stored: CompanyMailServerRecord | null,
  ): CompanyMailServer {
    if (body.method === 'SMTP') {
      const fieldErrors: { field: string; message: string }[] = [];
      if (body.host === null) {
        fieldErrors.push({ field: 'host', message: 'Enter the mail server name.' });
      }
      if (body.port === null) {
        fieldErrors.push({ field: 'port', message: 'Choose port 587 or 465.' });
      }
      if (body.security === null) {
        fieldErrors.push({ field: 'security', message: 'Choose STARTTLS or TLS.' });
      }
      if (body.username === null) {
        fieldErrors.push({ field: 'username', message: 'Enter the username.' });
      }
      if (body.fromAddress === null) {
        fieldErrors.push({ field: 'fromAddress', message: 'Enter the sender email address.' });
      }
      // The saved password is reused only for the same server and the same username. Otherwise
      // anyone able to edit the form could point "Send test email" at a server of their own and
      // receive the company's saved password in the sign-in.
      const sameServer =
        stored !== null &&
        stored.method === 'SMTP' &&
        stored.host === body.host &&
        stored.port === body.port &&
        stored.username === body.username;
      const password =
        body.password !== undefined && body.password !== ''
          ? body.password
          : sameServer
            ? stored.secret
            : null;
      if (password === null) {
        fieldErrors.push({
          field: 'password',
          message: sameServer
            ? 'Enter the password.'
            : 'Enter the password again: the server or username changed.',
        });
      }
      if (password !== null && !this.servers.sealingAvailable) {
        throw new ValidationError(
          'Saving a mail server password is not available on this deployment yet.',
        );
      }
      if (fieldErrors.length > 0 || password === null) {
        throw new ValidationError('Some mail server details are missing.', fieldErrors);
      }
      return {
        method: 'SMTP',
        host: body.host,
        port: body.port,
        security: body.security,
        username: body.username,
        secret: password,
        fromAddress: body.fromAddress ?? '',
        fromName: body.fromName,
        replyTo: body.replyTo,
      };
    }

    // Microsoft or Google: only a mailbox that has signed in, and it is the sender.
    if (
      stored === null ||
      stored.method !== body.method ||
      stored.secret === null ||
      stored.connectedAccount === null
    ) {
      throw new ValidationError(
        body.method === 'MICROSOFT'
          ? 'Sign in with Microsoft first.'
          : 'Sign in with Google first.',
      );
    }
    return {
      method: body.method,
      host: null,
      port: null,
      security: null,
      username: null,
      secret: stored.secret,
      fromAddress: stored.connectedAccount,
      fromName: body.fromName,
      replyTo: body.replyTo,
    };
  }
}

/** The stored settings as a transport can use them, or null when they are off or incomplete. */
function usableServer(record: CompanyMailServerRecord): CompanyMailServer | null {
  if (!record.enabled || record.secret === null) {
    return null;
  }
  const fromAddress =
    record.method === 'SMTP' ? record.fromAddress : (record.connectedAccount ?? null);
  if (fromAddress === null) {
    return null;
  }
  return {
    method: record.method,
    host: record.host,
    port: record.port,
    security: record.security,
    username: record.username,
    secret: record.secret,
    fromAddress,
    fromName: record.fromName,
    replyTo: record.replyTo,
  };
}

function auditView(record: CompanyMailServerRecord, withAccount: boolean): Record<string, unknown> {
  return {
    enabled: record.enabled,
    method: record.method,
    host: record.host,
    port: record.port,
    security: record.security,
    username: record.username,
    fromName: record.fromName,
    fromAddress: record.fromAddress,
    replyTo: record.replyTo,
    fallbackToMunaxa: record.fallbackToMunaxa,
    ...(withAccount ? { account: record.connectedAccount } : {}),
  };
}

function hashOf(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
