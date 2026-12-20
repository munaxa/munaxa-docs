import 'reflect-metadata';

import { PrismaClient } from '@prisma/client';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type TenantId, type UserId, DeliveryState, Permission, asId } from '@edms/domain';
import { uuidv7 } from '@edms/utils';

import type { AppConfig } from '../../../core/config/configuration';
import { ValidationError } from '../../../core/errors/application-errors';
import type { Logger } from '../../../core/observability/logger';
import { PrismaUnitOfWork } from '../../../core/prisma/unit-of-work';
import { type RequestContext, runWithContext } from '../../../core/tenancy/tenant-context';
import type { DocumentService } from '../../document/application/ports';
import { type NotificationStack, realNotifications } from '../../../testing/real-collaborators';
import { sharedDatabase } from '../../../testing/tenant-database';
import { NotificationType } from '../domain/notification-types';

/**
 * Settings > Company email against a real PostgreSQL (20 Dec 2026).
 *
 * - With nothing set up, mail goes out exactly as before, through Munaxa's sender.
 * - A saved password is sealed, bound to the company, and never comes back out of the API or into
 *   the audit trail.
 * - A switched-on server carries the company's email; a refused recipient is a bounce; a failing
 *   server falls back to Munaxa (or waits when the company said so), pauses after three failures
 *   in a row and tells the administrators once.
 * - The saved password is never offered to a different server or username.
 * - A Microsoft sign-in works once, only for the administrator who started it.
 */

const OWNER_URL = process.env['DATABASE_MIGRATION_URL'] ?? '';
const APP_URL = process.env['DATABASE_URL'] ?? '';

let now = new Date('2026-12-20T09:00:00.000Z');
const clock = { now: () => new Date(now), timestamp: () => 0, elapsedMs: () => 0 };

const logger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
} as unknown as Logger;

const TENANT = asId<TenantId>(uuidv7());
const OTHER_TENANT = asId<TenantId>(uuidv7());
const ADMIN = asId<UserId>(uuidv7());
const SECOND_ADMIN = asId<UserId>(uuidv7());
const PERSON = asId<UserId>(uuidv7());

const PASSWORD = 'correct-horse-battery-staple';

const appConfig = {
  env: 'test',
  database: { url: APP_URL, poolSize: 10 },
  mail: {
    resendApiKey: null,
    resendEndpoint: 'https://example.invalid/emails',
    timeoutMs: 1_000,
    fromAddress: 'docs@mail.example.test',
    fromName: 'Munaxa Docs',
    webBaseUrl: 'https://docs.example.test',
  },
} as unknown as AppConfig;

const documents = {
  get: () => Promise.resolve(null),
  exists: () => Promise.resolve(true),
} as unknown as DocumentService;

let owner: PrismaClient;
let unitOfWork: PrismaUnitOfWork;
let stack: NotificationStack;

function contextFor(userId: UserId | null, tenantId: TenantId = TENANT): RequestContext {
  return {
    tenantId,
    userId,
    roles: [],
    permissions: [],
    sessionId: null,
    correlationId: 'company-mail-integration',
    permissionVersion: 1,
    locale: 'en',
  };
}

function as<T>(userId: UserId | null, work: () => Promise<T>): Promise<T> {
  return runWithContext(contextFor(userId), work);
}

const smtpSettings = {
  enabled: true,
  method: 'SMTP' as const,
  host: 'smtp.company.test',
  port: 587 as const,
  security: 'STARTTLS' as const,
  username: 'notify@company.test',
  password: PASSWORD,
  fromName: 'Al Noor Trading',
  fromAddress: 'notify@company.test',
  replyTo: 'hr@company.test',
  fallbackToMunaxa: true,
};

async function queueEmail(): Promise<string> {
  const id = uuidv7();
  await owner.notificationMessage.create({
    data: {
      id,
      tenantId: TENANT,
      recipientId: PERSON,
      typeKey: 'workflow.task.assigned',
      channel: 'EMAIL',
      locale: 'en',
      address: 'person@company.test',
      subject: 'Approval needed',
      bodyText: 'Please approve.',
      state: 'QUEUED',
      idempotencyKey: `test-${id}`,
      createdAt: clock.now(),
    },
  });
  return id;
}

async function stateOf(id: string): Promise<string> {
  const row = await owner.notificationMessage.findUniqueOrThrow({ where: { id } });
  return row.state;
}

async function deliver(): Promise<void> {
  await as(null, () => stack.delivery.deliverBatch());
}

beforeAll(async () => {
  if (!OWNER_URL || !APP_URL) {
    throw new Error('DATABASE_URL and DATABASE_MIGRATION_URL must both be set.');
  }
  const prisma = sharedDatabase(appConfig, logger, APP_URL);
  unitOfWork = new PrismaUnitOfWork(prisma);
  owner = new PrismaClient({ datasources: { db: { url: OWNER_URL } } });

  for (const [id, label] of [
    [TENANT, 'cm'],
    [OTHER_TENANT, 'cm2'],
  ] as const) {
    await owner.tenant.create({
      data: {
        id,
        slug: `${label}-${String(Date.now())}-${id.slice(0, 8)}`,
        name: 'Company Mail Test',
        status: 'ACTIVE',
      },
    });
  }
  const administrator = await owner.role.create({
    data: {
      id: uuidv7(),
      tenantId: TENANT,
      key: `cm-admin-${TENANT.slice(0, 8)}`,
      name: 'Administrator',
      isSystem: false,
      updatedAt: clock.now(),
      permissions: { create: [{ tenantId: TENANT, permission: Permission.SETTINGS_MANAGE }] },
    },
  });
  for (const [id, name] of [
    [ADMIN, 'cm-admin'],
    [SECOND_ADMIN, 'cm-admin-2'],
    [PERSON, 'cm-person'],
  ] as const) {
    await owner.user.create({
      data: {
        id,
        tenantId: TENANT,
        email: `${name}@company.test`,
        emailNormalized: `${name}@company.test`,
        displayName: name,
        status: 'ACTIVE',
        updatedAt: clock.now(),
      },
    });
  }
  for (const userId of [ADMIN, SECOND_ADMIN]) {
    await owner.userRole.create({
      data: { tenantId: TENANT, userId, roleId: administrator.id, assignedAt: clock.now() },
    });
  }

  stack = realNotifications({ clock, unitOfWork, config: appConfig, documents });
}, 90_000);

beforeEach(async () => {
  now = new Date(now.getTime() + 60 * 60_000);
  await owner.companyMailServer.deleteMany({ where: { tenantId: TENANT } });
  await owner.notificationMessage.deleteMany({ where: { tenantId: TENANT } });
  stack.transport.sent.length = 0;
  stack.companyMailTransport.sent.length = 0;
  stack.companyMailTransport.verified.length = 0;
  stack.companyMailTransport.outcome = {
    accepted: true,
    providerMessageId: 'company-1',
    failureReason: null,
    failedOn: null,
    rotatedSecret: null,
  };
  stack.companyMailTransport.check = { ok: true, failureReason: null, rotatedSecret: null };
});

describe('nothing set up', () => {
  it('sends from Munaxa exactly as before', async () => {
    const id = await queueEmail();
    await deliver();
    expect(await stateOf(id)).toBe(DeliveryState.SENT);
    expect(stack.transport.sent).toHaveLength(1);
    expect(stack.transport.sent[0]?.sender).toBeUndefined();
    expect(stack.companyMailTransport.sent).toHaveLength(0);
  });
});

describe('saving a server', () => {
  it('proves it, seals the password bound to the company, and never shows it again', async () => {
    await as(ADMIN, () => stack.companyMail.save(smtpSettings));
    expect(stack.companyMailTransport.verified).toHaveLength(1);

    const row = await owner.companyMailServer.findFirstOrThrow({ where: { tenantId: TENANT } });
    expect(row.secretSealed).toMatch(/^m1\./);
    expect(row.secretSealed).not.toContain(PASSWORD);

    const view = await as(ADMIN, () => stack.companyMail.view());
    expect(view.settings?.secretSaved).toBe(true);
    expect(JSON.stringify(view)).not.toContain(PASSWORD);

    const audit = await owner.auditEvent.findMany({ where: { tenantId: TENANT } });
    expect(audit.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit.map((event) => event.payload))).not.toContain(PASSWORD);

    // Copied into another company's row, the sealed value does not open.
    await owner.companyMailServer.create({
      data: {
        id: uuidv7(),
        tenantId: OTHER_TENANT,
        enabled: true,
        method: 'SMTP',
        host: 'smtp.company.test',
        port: 587,
        security: 'STARTTLS',
        username: 'notify@company.test',
        secretSealed: row.secretSealed,
        fromName: 'Elsewhere',
        fromAddress: 'notify@company.test',
        updatedAt: clock.now(),
      },
    });
    const stolen = await runWithContext(contextFor(ADMIN, OTHER_TENANT), () =>
      unitOfWork.run(() => stack.companyMailServers.find()),
    );
    expect(stolen?.secret).toBeNull();
    expect(stolen?.secretUnreadable).toBe(true);
    await owner.companyMailServer.deleteMany({ where: { tenantId: OTHER_TENANT } });
  });

  it('saves nothing when the server cannot be used', async () => {
    stack.companyMailTransport.check = {
      ok: false,
      failureReason: '535 Authentication failed',
      rotatedSecret: null,
    };
    await expect(as(ADMIN, () => stack.companyMail.save(smtpSettings))).rejects.toThrow(
      '535 Authentication failed',
    );
    expect(await owner.companyMailServer.count({ where: { tenantId: TENANT } })).toBe(0);
  });

  it('never offers the saved password to a different server or username', async () => {
    await as(ADMIN, () => stack.companyMail.save(smtpSettings));
    const { password: _password, ...withoutPassword } = smtpSettings;
    stack.companyMailTransport.sent.length = 0;

    await expect(
      as(ADMIN, () =>
        stack.companyMail.test({ ...withoutPassword, host: 'attacker.test', to: 'x@company.test' }),
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      as(ADMIN, () =>
        stack.companyMail.test({
          ...withoutPassword,
          username: 'someone-else@company.test',
          to: 'x@company.test',
        }),
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(stack.companyMailTransport.sent).toHaveLength(0);

    // The same server and username may test with the saved one.
    const result = await as(ADMIN, () =>
      stack.companyMail.test({ ...withoutPassword, to: 'x@company.test' }),
    );
    expect(result.ok).toBe(true);
    expect(stack.companyMailTransport.sent[0]?.server.secret).toBe(PASSWORD);
  });
});

describe('sending through it', () => {
  it('carries the company email through its own server', async () => {
    await as(ADMIN, () => stack.companyMail.save(smtpSettings));
    const id = await queueEmail();
    await deliver();
    expect(await stateOf(id)).toBe(DeliveryState.SENT);
    expect(stack.companyMailTransport.sent).toHaveLength(1);
    expect(stack.companyMailTransport.sent[0]?.server.fromAddress).toBe('notify@company.test');
    expect(stack.transport.sent).toHaveLength(0);
  });

  it('treats a refused recipient as a bounce, not a server failure', async () => {
    await as(ADMIN, () => stack.companyMail.save(smtpSettings));
    stack.companyMailTransport.outcome = {
      accepted: false,
      providerMessageId: null,
      failureReason: '550 no such user',
      failedOn: 'RECIPIENT',
      rotatedSecret: null,
    };
    const id = await queueEmail();
    await deliver();
    expect(await stateOf(id)).toBe(DeliveryState.SUPPRESSED);
    expect(stack.transport.sent).toHaveLength(0);
    const row = await owner.companyMailServer.findFirstOrThrow({ where: { tenantId: TENANT } });
    expect(row.consecutiveFailures).toBe(0);
  });

  it('falls back to Munaxa with the company name, pauses after three failures and alerts once', async () => {
    await as(ADMIN, () => stack.companyMail.save(smtpSettings));
    stack.companyMailTransport.outcome = {
      accepted: false,
      providerMessageId: null,
      failureReason: 'The mail server did not answer in time.',
      failedOn: 'SERVER',
      rotatedSecret: null,
    };

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const id = await queueEmail();
      await deliver();
      expect(await stateOf(id)).toBe(DeliveryState.SENT);
    }
    expect(stack.companyMailTransport.sent).toHaveLength(3);
    const fallback = stack.transport.sent.find((sent) => sent.address === 'person@company.test');
    expect(fallback?.sender).toEqual({
      displayName: 'Al Noor Trading',
      replyTo: 'hr@company.test',
    });

    const row = await owner.companyMailServer.findFirstOrThrow({ where: { tenantId: TENANT } });
    expect(row.consecutiveFailures).toBe(3);
    expect(row.pausedUntil?.getTime()).toBe(now.getTime() + 15 * 60_000);

    const alerts = await owner.notificationMessage.findMany({
      where: { tenantId: TENANT, typeKey: NotificationType.SECURITY_COMPANY_MAIL_FAILING.key },
    });
    // Both administrators, in-app and email; nobody else.
    expect(new Set(alerts.map((alert) => alert.recipientId))).toEqual(
      new Set([ADMIN, SECOND_ADMIN]),
    );

    // While paused, the company server is not tried at all.
    const during = await queueEmail();
    await as(null, () =>
      stack.companyMail.deliver(
        {
          idempotencyKey: during,
          recipient: { address: 'person@company.test', displayName: null, locale: 'en' },
          subject: 's',
          bodyText: 'b',
          bodyHtml: null,
          metadata: {},
        },
        stack.transport,
      ),
    );
    expect(stack.companyMailTransport.sent).toHaveLength(3);

    // A success after the pause clears the count.
    now = new Date(now.getTime() + 16 * 60_000);
    stack.companyMailTransport.outcome = {
      accepted: true,
      providerMessageId: 'ok',
      failureReason: null,
      failedOn: null,
      rotatedSecret: null,
    };
    await owner.notificationMessage.deleteMany({ where: { tenantId: TENANT } });
    await queueEmail();
    await deliver();
    const after = await owner.companyMailServer.findFirstOrThrow({ where: { tenantId: TENANT } });
    expect(after.consecutiveFailures).toBe(0);
    expect(after.pausedUntil).toBeNull();
  });

  it('waits and retries instead, when the company turned the fallback off', async () => {
    await as(ADMIN, () => stack.companyMail.save({ ...smtpSettings, fallbackToMunaxa: false }));
    stack.companyMailTransport.outcome = {
      accepted: false,
      providerMessageId: null,
      failureReason: 'connection refused',
      failedOn: 'SERVER',
      rotatedSecret: null,
    };
    const id = await queueEmail();
    await deliver();
    expect(await stateOf(id)).toBe(DeliveryState.QUEUED);
    expect(stack.transport.sent).toHaveLength(0);
  });
});

describe('signing in with Microsoft', () => {
  it('works once, only for the administrator who started it', async () => {
    const { url } = await as(ADMIN, () => stack.companyMail.startSignIn('MICROSOFT'));
    const state = new URL(url).searchParams.get('state') ?? '';
    expect(state.length).toBeGreaterThan(20);

    await expect(
      as(SECOND_ADMIN, () => stack.companyMail.completeSignIn(state, 'code-1')),
    ).rejects.toBeInstanceOf(ValidationError);

    // The refused attempt spent the state: the link is single use whoever presents it.
    await expect(
      as(ADMIN, () => stack.companyMail.completeSignIn(state, 'code-1')),
    ).rejects.toBeInstanceOf(ValidationError);

    const second = await as(ADMIN, () => stack.companyMail.startSignIn('MICROSOFT'));
    const secondState = new URL(second.url).searchParams.get('state') ?? '';
    const { account } = await as(ADMIN, () =>
      stack.companyMail.completeSignIn(secondState, 'code-2'),
    );
    expect(account).toBe('notify@company.test');
    expect(stack.companyMailTransport.exchanged.at(-1)?.codeVerifier.length).toBeGreaterThan(40);

    await as(ADMIN, () =>
      stack.companyMail.save({
        ...smtpSettings,
        method: 'MICROSOFT',
        host: null,
        port: null,
        security: null,
        username: null,
        password: undefined,
        fromAddress: null,
      }),
    );
    const view = await as(ADMIN, () => stack.companyMail.view());
    expect(view.settings?.connectedAccount).toBe('notify@company.test');
    expect(view.settings?.enabled).toBe(true);
    expect(JSON.stringify(view)).not.toContain('refresh-token-1');

    await as(ADMIN, () => stack.companyMail.disconnect());
    const row = await owner.companyMailServer.findFirstOrThrow({ where: { tenantId: TENANT } });
    expect(row.enabled).toBe(false);
    expect(row.secretSealed).toBeNull();
  });

  it('is refused when the provider is not configured on this deployment', async () => {
    await expect(as(ADMIN, () => stack.companyMail.startSignIn('GOOGLE'))).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});
