import 'reflect-metadata';

import { createSign, generateKeyPairSync } from 'node:crypto';

import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { TenantId } from '@edms/domain';
import { uuidv7 } from '@edms/utils';

import { type AppConfig, parseMunaxaSignIn } from '../../../core/config/configuration';
import type { Logger } from '../../../core/observability/logger';
import { PrismaUnitOfWork } from '../../../core/prisma/unit-of-work';
import { FakeCache } from '../../../testing/fake-ports';
import { realWriteStack } from '../../../testing/real-collaborators';
import { everyTenantRegistry, sharedDatabase } from '../../../testing/tenant-database';
import { CachedSettingsReader } from '../../../modules/administration/infrastructure/cached-settings.reader';
import { PrismaTenantSettingsRepository } from '../../../modules/administration/infrastructure/prisma-tenant-settings.repository';
import { unmeteredEntitlements } from '../../../testing/licensing';
import { DefaultFederationService } from '../application/federation.service';
import type { OidcDiscovery } from '../application/federation.ports';
import { ProvisioningService } from '../application/provisioning.service';
import { type Jwk } from '../domain/oidc';
import { PrismaCredentialRepository } from '../infrastructure/prisma-credential.repository';
import {
  PrismaFederatedUserRepository,
  PrismaIdentityProviderRepository,
} from '../infrastructure/prisma-federation.repository';
import { PrismaProvisioningRepository } from '../infrastructure/prisma-provisioning.repository';
import { PrismaSessionRepository } from '../infrastructure/prisma-session.repository';
import { JwtTokenService } from '../infrastructure/jwt.token-service';
import { RandomRefreshTokenFactory } from '../infrastructure/random-refresh-token.factory';
import { ScryptPasswordHasher } from '../infrastructure/scrypt-password-hasher';

/**
 * Munaxa sign-in for a customer Munaxa Control made (ADR-0027), against a real PostgreSQL: the
 * deployment's cloud client serves every organisation, so the tenant's own organisation is named on
 * the way out and checked in the ID token on the way back. The one double is `OidcDiscovery`.
 */

const OWNER_URL = process.env['DATABASE_MIGRATION_URL'] ?? '';
const APP_URL = process.env['DATABASE_URL'] ?? '';

const FIXED_NOW = new Date('2026-06-01T09:00:00.000Z');
const clock = {
  now: () => new Date(FIXED_NOW),
  timestamp: () => FIXED_NOW.getTime(),
  elapsedMs: () => 0,
};

const ISSUER = 'https://id.munaxa-sign-in.test';
const CLIENT_ID = 'docs-cloud';
const CLIENT_SECRET = 'a'.repeat(20) + 'B'.repeat(20) + '_-';
const REDIRECT_URI = 'https://docs.munaxa-sign-in.test/auth/federation/callback';
const STAMP = String(Date.now());
const SLUG = `cloud-sign-in-${STAMP}`;
const OTHER_SLUG = `cloud-sign-in-other-${STAMP}`;
const ADMIN_EMAIL = `root@${SLUG}.test`;

const ORGANISATION = `acme-${STAMP}`;
/** What the directory says now; a test changes it mid-flow (review L-2). */
let directoryOrganisation: string | null = ORGANISATION;

const munaxaSignIn = parseMunaxaSignIn({
  MUNAXA_SIGN_IN_ISSUER: ISSUER,
  MUNAXA_SIGN_IN_TENANTS: '',
  MUNAXA_SIGN_IN_CLOUD_CLIENT: CLIENT_ID,
  MUNAXA_SIGN_IN_CLIENT_SECRETS: `${CLIENT_ID}=${CLIENT_SECRET}`,
}).value;

const config = {
  env: 'test',
  database: { url: APP_URL, poolSize: 10 },
  auth: {
    accessSecret: 'an-integration-suite-secret-of-at-least-32',
    accessTtlSeconds: 900,
    refreshTtlSeconds: 1_209_600,
    issuer: 'munaxa-docs',
    audience: 'munaxa-docs',
    federationRedirectUri: REDIRECT_URI,
    munaxaSignIn,
  },
} as unknown as AppConfig;

const logger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
} as unknown as Logger;

const prisma = sharedDatabase(config, logger, APP_URL);
const unitOfWork = new PrismaUnitOfWork(prisma);
const { audit } = realWriteStack(clock, unitOfWork);

const TENANT = uuidv7();
const OTHER_TENANT = uuidv7();
const named = everyTenantRegistry(APP_URL, { [SLUG]: TENANT, [OTHER_SLUG]: OTHER_TENANT });
const slugOf = new Map([
  [TENANT, SLUG],
  [OTHER_TENANT, OTHER_SLUG],
]);
// The directory: only TENANT is a customer Control made; OTHER_TENANT is a catalogue tenant.
const registry: typeof named = {
  ...named,
  byId: async (tenantId) => {
    const placement = await named.byId(tenantId);
    const slug = slugOf.get(tenantId);
    return placement === null || slug === undefined ? placement : { ...placement, slug };
  },
  cloudTenant: (tenantId: string) =>
    Promise.resolve(
      tenantId === TENANT && directoryOrganisation !== null
        ? { organisation: directoryOrganisation }
        : null,
    ),
  cloudTenantOf: (organisation: string) =>
    Promise.resolve(
      directoryOrganisation !== null && organisation === directoryOrganisation
        ? { id: TENANT }
        : null,
    ),
};
const provisioning = new ProvisioningService(
  new PrismaProvisioningRepository(),
  new ScryptPasswordHasher(),
  clock,
  unitOfWork,
  audit,
  registry,
);
const owner = new PrismaClient({ datasources: { db: { url: OWNER_URL } } });

let tenantId: TenantId;

const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const JWK: Jwk = { ...(rsa.publicKey.export({ format: 'jwk' }) as unknown as Jwk), kid: 'k1' };
const encode = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

function idTokenFor(
  subject: string,
  email: string,
  nonce: string,
  claims: Record<string, unknown>,
) {
  const seconds = Math.floor(FIXED_NOW.getTime() / 1000);
  const signed = `${encode({ alg: 'RS256', kid: 'k1' })}.${encode({
    iss: ISSUER,
    aud: CLIENT_ID,
    sub: subject,
    nonce,
    email,
    email_verified: true,
    org: ORGANISATION,
    iat: seconds - 10,
    exp: seconds + 300,
    ...claims,
  })}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signed, 'utf8');
  signer.end();
  return `${signed}.${signer.sign(rsa.privateKey).toString('base64url')}`;
}

const tokensByCode = new Map<string, string>();
const discovery = {
  resolve: () =>
    Promise.resolve({
      document: {
        issuer: ISSUER,
        authorizationEndpoint: `${ISSUER}/api/auth/oidc/authorize`,
        tokenEndpoint: `${ISSUER}/api/auth/oidc/token`,
        jwksUri: `${ISSUER}/api/auth/oidc/jwks`,
      },
      keys: [JWK],
    }),
  exchange: (_provider: unknown, _document: unknown, code: string) => {
    const idToken = tokensByCode.get(code);
    return Promise.resolve(idToken ? { idToken } : null);
  },
} as unknown as OidcDiscovery;

const cache = new FakeCache(clock);
const settings = new CachedSettingsReader(
  new PrismaTenantSettingsRepository(prisma),
  cache,
  logger,
);

const service = new DefaultFederationService(
  new PrismaIdentityProviderRepository(),
  discovery,
  new PrismaFederatedUserRepository(),
  new PrismaCredentialRepository(),
  new PrismaSessionRepository(clock),
  new JwtTokenService(config, clock),
  new RandomRefreshTokenFactory(config),
  registry,
  cache,
  settings,
  clock,
  unitOfWork,
  audit,
  logger,
  config,
  unmeteredEntitlements(clock),
);

async function signInThrough(subject: string, email: string, claims: Record<string, unknown> = {}) {
  const offer = await service.offerFor('', SLUG);
  expect(offer.federated).toBe(true);
  const url = new URL(offer.authorizationUrl ?? '');
  const state = url.searchParams.get('state') ?? '';
  const nonce = url.searchParams.get('nonce') ?? '';
  const code = uuidv7();
  tokensByCode.set(code, idTokenFor(subject, email, nonce, claims));
  return service.complete({
    code,
    state,
    tenantSlug: SLUG,
    ipAddress: '127.0.0.1',
    userAgent: 'cloud-sign-in-suite',
    correlationId: `cloud-sign-in-${state.slice(-8)}`,
    locale: 'en',
  });
}

beforeAll(async () => {
  if (!OWNER_URL || !APP_URL) {
    throw new Error('DATABASE_URL and DATABASE_MIGRATION_URL must both be set.');
  }
  // As the cloud setup task provisions: the administrator has no password at all.
  const provisioned = await provisioning.provision({
    slug: SLUG,
    name: 'Cloud Sign-in Test',
    adminEmail: ADMIN_EMAIL,
    adminPassword: null,
    adminDisplayName: 'Ada Admin',
  });
  tenantId = provisioned.tenantId;
  await provisioning.provision({
    slug: OTHER_SLUG,
    name: 'Cloud Sign-in Other',
    adminEmail: `root@${OTHER_SLUG}.test`,
    adminPassword: 'correct-horse-battery-staple-42',
    adminDisplayName: 'Root Administrator',
  });
});

afterAll(async () => {
  await owner.$disconnect();
  await prisma.disconnectAll();
});

describe('Munaxa sign-in for a customer Control made (ADR-0027)', () => {
  it('provisions the first administrator with no password', async () => {
    const admin = await owner.user.findFirstOrThrow({
      where: { tenantId, emailNormalized: ADMIN_EMAIL },
    });
    expect(admin.passwordHash).toBeNull();
    expect(admin.passwordAlgorithm).toBeNull();
    expect(admin.status).toBe('ACTIVE');
  });

  it('names the customer’s organisation to the cloud client', async () => {
    const offer = await service.offerFor('', SLUG);
    const url = new URL(offer.authorizationUrl ?? '');
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(url.searchParams.get('organization')).toBe(ORGANISATION);
  });

  it('refuses a token issued for another organisation, or for none, and records why', async () => {
    await expect(
      signInThrough('identity-sub-admin', ADMIN_EMAIL, { org: 'someone-else' }),
    ).rejects.toThrow(/could not be completed/);
    await expect(
      signInThrough('identity-sub-admin', ADMIN_EMAIL, { org: undefined }),
    ).rejects.toThrow(/could not be completed/);
    const failures = await owner.auditEvent.findMany({
      where: { tenantId, action: 'LOGIN_FAILED' },
      select: { payload: true },
    });
    expect(JSON.stringify(failures)).toContain('ORGANISATION_MISMATCH');
    const admin = await owner.user.findFirstOrThrow({
      where: { tenantId, emailNormalized: ADMIN_EMAIL },
    });
    expect(admin.externalId).toBeNull();
  });

  it('fails closed when the directory changes between the start and the end of a flow (review L-2)', async () => {
    const offer = await service.offerFor('', SLUG);
    const url = new URL(offer.authorizationUrl ?? '');
    const code = uuidv7();
    tokensByCode.set(
      code,
      idTokenFor('identity-sub-admin', ADMIN_EMAIL, url.searchParams.get('nonce') ?? '', {}),
    );
    directoryOrganisation = null;
    try {
      await expect(
        service.complete({
          code,
          state: url.searchParams.get('state') ?? '',
          tenantSlug: SLUG,
          ipAddress: '127.0.0.1',
          userAgent: 'cloud-sign-in-suite',
          correlationId: 'cloud-sign-in-changed',
          locale: 'en',
        }),
      ).rejects.toThrow(/could not be completed/);
    } finally {
      directoryOrganisation = ORGANISATION;
    }
  });

  it('signs the administrator in, binding the password-less account to their Munaxa account', async () => {
    const result = await signInThrough('identity-sub-admin', ADMIN_EMAIL);
    expect(result.tenantSlug).toBe(SLUG);
    const admin = await owner.user.findFirstOrThrow({
      where: { tenantId, emailNormalized: ADMIN_EMAIL },
    });
    expect(admin.externalId).toBe('identity-sub-admin');
  });

  it('leaves a catalogue tenant with no configuration of its own out of the cloud client', async () => {
    expect((await service.offerFor('', OTHER_SLUG)).federated).toBe(false);
  });
});

describe('one-step Munaxa sign-in (owner, 23 Dec 2026)', () => {
  async function oneStep(subject: string, email: string, claims: Record<string, unknown> = {}) {
    const offer = await service.offerFor('', '');
    expect(offer.federated).toBe(true);
    const url = new URL(offer.authorizationUrl ?? '');
    const code = uuidv7();
    tokensByCode.set(code, idTokenFor(subject, email, url.searchParams.get('nonce') ?? '', claims));
    return service.complete({
      code,
      state: url.searchParams.get('state') ?? '',
      tenantSlug: '',
      ipAddress: '127.0.0.1',
      userAgent: 'cloud-sign-in-suite',
      correlationId: `one-step-${code.slice(-8)}`,
      locale: 'en',
    });
  }

  it('asks for no organisation on the sign-in screen', async () => {
    expect(await service.organisationNeeded()).toBe(false);
  });

  it('starts with the cloud client and names no organisation: Identity finds the person’s', async () => {
    const offer = await service.offerFor('', '');
    const url = new URL(offer.authorizationUrl ?? '');
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(url.searchParams.has('organization')).toBe(false);
    expect(url.searchParams.has('login_hint')).toBe(false);
  });

  it('signs the person in to the tenant made for the organisation their token carries', async () => {
    const result = await oneStep('identity-sub-admin', ADMIN_EMAIL);
    expect(result.tenantSlug).toBe(SLUG);
  });

  it('refuses a token for an organisation with no Docs here, or with none', async () => {
    await expect(
      oneStep('identity-sub-admin', ADMIN_EMAIL, { org: 'no-docs-here' }),
    ).rejects.toThrow(/could not be completed/);
    await expect(oneStep('identity-sub-admin', ADMIN_EMAIL, { org: undefined })).rejects.toThrow(
      /could not be completed/,
    );
  });

  it('refuses a token from another client, even for the right organisation', async () => {
    await expect(oneStep('identity-sub-admin', ADMIN_EMAIL, { aud: 'docs-other' })).rejects.toThrow(
      /could not be completed/,
    );
  });

  it('refuses a replayed state', async () => {
    const offer = await service.offerFor('', '');
    const url = new URL(offer.authorizationUrl ?? '');
    const code = uuidv7();
    tokensByCode.set(
      code,
      idTokenFor('identity-sub-admin', ADMIN_EMAIL, url.searchParams.get('nonce') ?? '', {}),
    );
    const input = {
      code,
      state: url.searchParams.get('state') ?? '',
      tenantSlug: '',
      ipAddress: '127.0.0.1',
      userAgent: 'cloud-sign-in-suite',
      correlationId: 'one-step-replay',
      locale: 'en',
    };
    await service.complete(input);
    await expect(service.complete(input)).rejects.toThrow(/could not be completed/);
  });

  it('is not used when the screen asks for this Docs’ own organisation', async () => {
    // No configured tenant and two tenants: there is no own organisation to start.
    expect((await service.offerFor('', '', { internal: true })).federated).toBe(false);
  });
});
