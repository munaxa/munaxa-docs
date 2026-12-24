import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../core/config';
import { RecordStamps } from '../../../core/persistence/record-stamps';
import { requireTransaction } from '../../../core/prisma';
import { requireContext } from '../../../core/tenancy/tenant-context';
import type {
  CompanyMailServerInput,
  CompanyMailServerRecord,
  CompanyMailServerRepository,
  PendingOAuth,
} from '../application/notification.ports';

/** The format version written in front of every sealed value, so a key rotation stays readable. */
const SEAL_VERSION = 'm1';
/** AES-GCM tag size we write; a shorter stored tag is refused. */
const AUTH_TAG_BYTES = 16;

/**
 * `company_mail_server` — one row per tenant at most (Settings > Company email, 20 Dec 2026).
 *
 * ## The secret is sealed, bound to the company
 *
 * The SMTP password or the provider's refresh token is sealed with AES-256-GCM under a key derived
 * from `MAIL_SETTINGS_SEALING_KEY`, its own secret (one key, one purpose: ADR-0020's rule for the
 * authenticator key). The **tenant id is the associated data**: a sealed value copied into another
 * company's row does not open there, so a mistake or a malicious restore cannot make one company
 * send as another.
 *
 * Without the key nothing is sealed and nothing is stored: `save` refuses, and the screen says the
 * feature is not available on this deployment. A secret is never written in the clear "for now".
 *
 * Nothing here returns the secret to a caller that serves HTTP. The application service passes it
 * to the transport and to nothing else.
 */
@Injectable()
export class PrismaCompanyMailServerRepository implements CompanyMailServerRepository {
  private readonly key: Buffer | null;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly stamps: RecordStamps,
  ) {
    const material = config.mail.company.sealingKey;
    this.key =
      material === null
        ? null
        : createHash('sha256').update(`munaxa-docs:company-mail:${material}`).digest();
  }

  get sealingAvailable(): boolean {
    return this.key !== null;
  }

  async find(): Promise<CompanyMailServerRecord | null> {
    const { tenantId } = requireContext();
    const row = await requireTransaction().companyMailServer.findFirst({ where: { tenantId } });
    if (row === null) {
      return null;
    }
    let secret: string | null = null;
    let secretUnreadable = false;
    if (row.secretSealed !== null) {
      try {
        secret = this.unseal(row.secretSealed, tenantId);
      } catch {
        secretUnreadable = true;
      }
    }
    return {
      enabled: row.enabled,
      method: asMethod(row.method),
      host: row.host,
      port: row.port,
      security: row.security === 'STARTTLS' || row.security === 'TLS' ? row.security : null,
      username: row.username,
      secret,
      secretUnreadable,
      secretSetAt: row.secretSetAt,
      connectedAccount: row.connectedAccount,
      fromName: row.fromName,
      fromAddress: row.fromAddress,
      replyTo: row.replyTo,
      fallbackToMunaxa: row.fallbackToMunaxa,
      consecutiveFailures: row.consecutiveFailures,
      pausedUntil: row.pausedUntil,
      lastSuccessAt: row.lastSuccessAt,
      lastFailureAt: row.lastFailureAt,
      lastFailureReason: row.lastFailureReason,
      lastFallbackAt: row.lastFallbackAt,
      updatedAt: row.updatedAt,
    };
  }

  async save(input: CompanyMailServerInput): Promise<void> {
    const { tenantId } = requireContext();
    const tx = requireTransaction();
    const secretChange =
      input.secret === undefined
        ? {}
        : {
            secretSealed: this.seal(input.secret, tenantId),
            secretSetAt: this.stamps.update().updatedAt,
          };
    const fields = {
      enabled: input.enabled,
      method: input.method,
      host: input.host,
      port: input.port,
      security: input.security,
      username: input.username,
      fromName: input.fromName,
      fromAddress: input.fromAddress,
      replyTo: input.replyTo,
      fallbackToMunaxa: input.fallbackToMunaxa,
      // A mailbox signed in earlier is not the sender of an SMTP server.
      ...(input.method === 'SMTP' ? { connectedAccount: null } : {}),
      // A save is a fresh start: whatever was failing before may be what the administrator fixed.
      consecutiveFailures: 0,
      pausedUntil: null,
      ...secretChange,
    };
    await tx.companyMailServer.upsert({
      where: { tenantId },
      create: { id: this.stamps.nextId(), tenantId, ...fields, ...this.stamps.creation() },
      update: { ...fields, ...this.stamps.update(), version: { increment: 1 } },
    });
  }

  async replaceSecret(secret: string): Promise<void> {
    const { tenantId } = requireContext();
    await requireTransaction().companyMailServer.updateMany({
      where: { tenantId },
      data: { secretSealed: this.seal(secret, tenantId) },
    });
  }

  async recordSuccess(at: Date): Promise<void> {
    const { tenantId } = requireContext();
    await requireTransaction().companyMailServer.updateMany({
      where: { tenantId },
      data: { lastSuccessAt: at, consecutiveFailures: 0, pausedUntil: null },
    });
  }

  async recordFailure(at: Date, reason: string, pauseUntil: Date | null): Promise<number> {
    const { tenantId } = requireContext();
    const tx = requireTransaction();
    await tx.companyMailServer.updateMany({
      where: { tenantId },
      data: {
        lastFailureAt: at,
        lastFailureReason: reason.slice(0, 300),
        consecutiveFailures: { increment: 1 },
        ...(pauseUntil === null ? {} : { pausedUntil: pauseUntil }),
      },
    });
    const row = await tx.companyMailServer.findFirst({
      where: { tenantId },
      select: { consecutiveFailures: true },
    });
    return row?.consecutiveFailures ?? 0;
  }

  async recordFallback(at: Date): Promise<void> {
    const { tenantId } = requireContext();
    await requireTransaction().companyMailServer.updateMany({
      where: { tenantId },
      data: { lastFallbackAt: at },
    });
  }

  async startOAuth(
    method: 'MICROSOFT' | 'GOOGLE',
    stateHash: string,
    codeVerifier: string,
    expiresAt: Date,
    defaults: { readonly fromName: string },
  ): Promise<void> {
    const { tenantId, userId } = requireContext();
    const pending = {
      oauthMethod: method,
      oauthStateHash: stateHash,
      oauthVerifierSealed: this.seal(codeVerifier, tenantId),
      oauthStartedBy: userId,
      oauthExpiresAt: expiresAt,
    };
    await requireTransaction().companyMailServer.upsert({
      where: { tenantId },
      // A company starting with a sign-in has no row yet: one is made switched off, so nothing
      // changes for anybody until the administrator finishes and saves.
      create: {
        id: this.stamps.nextId(),
        tenantId,
        enabled: false,
        method,
        fromName: defaults.fromName,
        ...pending,
        ...this.stamps.creation(),
      },
      update: { ...pending, ...this.stamps.update() },
    });
  }

  async takeOAuth(stateHash: string): Promise<PendingOAuth | null> {
    const { tenantId } = requireContext();
    const tx = requireTransaction();
    const row = await tx.companyMailServer.findFirst({
      where: { tenantId, oauthStateHash: stateHash },
    });
    if (
      row === null ||
      row.oauthMethod === null ||
      row.oauthVerifierSealed === null ||
      row.oauthExpiresAt === null
    ) {
      return null;
    }
    // Cleared by a conditional write, so two callbacks racing with one state cannot both win.
    const { count } = await tx.companyMailServer.updateMany({
      where: { tenantId, oauthStateHash: stateHash },
      data: clearedOAuth,
    });
    if (count !== 1) {
      return null;
    }
    return {
      method: row.oauthMethod === 'GOOGLE' ? 'GOOGLE' : 'MICROSOFT',
      codeVerifier: this.unseal(row.oauthVerifierSealed, tenantId),
      startedBy: row.oauthStartedBy,
      expiresAt: row.oauthExpiresAt,
    };
  }

  async connectOAuth(
    method: 'MICROSOFT' | 'GOOGLE',
    refreshToken: string,
    account: string,
  ): Promise<void> {
    const { tenantId } = requireContext();
    await requireTransaction().companyMailServer.updateMany({
      where: { tenantId },
      data: {
        method,
        secretSealed: this.seal(refreshToken, tenantId),
        secretSetAt: this.stamps.update().updatedAt,
        connectedAccount: account,
        // The connected mailbox is the sender: Microsoft and Google send as the signed-in account.
        fromAddress: account,
        host: null,
        port: null,
        security: null,
        username: null,
        consecutiveFailures: 0,
        pausedUntil: null,
        ...this.stamps.update(),
        version: { increment: 1 },
      },
    });
  }

  async disconnect(): Promise<void> {
    const { tenantId } = requireContext();
    await requireTransaction().companyMailServer.updateMany({
      where: { tenantId },
      data: {
        enabled: false,
        secretSealed: null,
        secretSetAt: null,
        connectedAccount: null,
        consecutiveFailures: 0,
        pausedUntil: null,
        ...clearedOAuth,
        ...this.stamps.update(),
        version: { increment: 1 },
      },
    });
  }

  private seal(plaintext: string, tenantId: string): string {
    if (this.key === null) {
      throw new Error(
        'MAIL_SETTINGS_SEALING_KEY is not set, so a mail server password cannot be stored safely.',
      );
    }
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    cipher.setAAD(Buffer.from(`company-mail:${tenantId}`, 'utf8'));
    const sealed = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [
      SEAL_VERSION,
      nonce.toString('base64'),
      sealed.toString('base64'),
      cipher.getAuthTag().toString('base64'),
    ].join('.');
  }

  private unseal(stored: string, tenantId: string): string {
    if (this.key === null) {
      throw new Error('MAIL_SETTINGS_SEALING_KEY is not set.');
    }
    const [version, nonce, sealed, tag] = stored.split('.');
    if (
      version !== SEAL_VERSION ||
      nonce === undefined ||
      sealed === undefined ||
      tag === undefined
    ) {
      throw new Error('The stored mail server secret is not in the sealed format.');
    }
    const authTag = Buffer.from(tag, 'base64');
    if (authTag.length !== AUTH_TAG_BYTES) {
      throw new Error('The stored mail server secret is not in the sealed format.');
    }
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(nonce, 'base64'), {
      authTagLength: AUTH_TAG_BYTES,
    });
    decipher.setAAD(Buffer.from(`company-mail:${tenantId}`, 'utf8'));
    decipher.setAuthTag(authTag);
    return Buffer.concat([
      decipher.update(Buffer.from(sealed, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }
}

const clearedOAuth = {
  oauthMethod: null,
  oauthStateHash: null,
  oauthVerifierSealed: null,
  oauthStartedBy: null,
  oauthExpiresAt: null,
} as const;

function asMethod(value: string): 'SMTP' | 'MICROSOFT' | 'GOOGLE' {
  return value === 'MICROSOFT' || value === 'GOOGLE' ? value : 'SMTP';
}
