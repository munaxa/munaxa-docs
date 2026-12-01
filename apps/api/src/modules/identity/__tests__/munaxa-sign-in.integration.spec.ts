import 'reflect-metadata';

import { createSign, generateKeyPairSync } from 'node:crypto';

import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SystemRole, type TenantId } from '@edms/domain';
import { uuidv7 } from '@edms/utils';

import { type AppConfig, parseMunaxaSignIn } from '../../../core/config/configuration';
import type { Logger } from '../../../core/observability/logger';
import { PrismaUnitOfWork } from '../../../core/prisma/unit-of-work';
import { runWithContext } from '../../../core/tenancy/tenant-context';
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
 * Munaxa sign-in by configuration (owner, 1 Dec 2026: "Docs signs in like Work and School, with no
 * organisation to type"), against a real PostgreSQL. The one double is `OidcDiscovery`, Identity's
 * own HTTP endpoints.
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
const CLIENT_ID = 'docs-munaxa-group';
const CLIENT_SECRET = 'a'.repeat(20) + 'B'.repeat(20) + '_-';
const REDIRECT_URI = 'https://docs.munaxa-sign-in.test/auth/federation/callback';
const STAMP = String(Date.now());
const SLUG = `munaxa-sign-in-${STAMP}`;
const OTHER_SLUG = `munaxa-sign-in-other-${STAMP}`;
const ADMIN_EMAIL = `root@${SLUG}.test`;

const munaxaSignIn = parseMunaxaSignIn({
  MUNAXA_SIGN_IN_ISSUER: ISSUER,
  MUNAXA_SIGN_IN_TENANTS: `${SLUG}=${CLIENT_ID}`,
  MUNAXA_SIGN_IN_CLIENT_SECRETS: `${CLIENT_ID}=${CLIENT_SECRET}`,
}).value;

function configWith(signIn: AppConfig['auth']['munaxaSignIn'] | undefined): AppConfig {
  return {
    env: 'test',
    database: { url: APP_URL, poolSize: 10 },
    auth: {
      accessSecret: 'an-integration-suite-secret-of-at-least-32',
      accessTtlSeconds: 900,
      refreshTtlSeconds: 1_209_600,
      issuer: 'munaxa-docs',
      audience: 'munaxa-docs',
      federationRedirectUri: REDIRECT_URI,
      munaxaSignIn: signIn,
    },
  } as unknown as AppConfig;
}
const config = configWith(munaxaSignIn);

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
// Munaxa sign-in finds a tenant's configuration by its slug, so a named tenant answers with its own
// slug both ways here, as the catalogue does. Only this suite: storage prefixes elsewhere stay per id.
const registry: typeof named = {
  ...named,
  byId: async (tenantId) => {
    const placement = await named.byId(tenantId);
    const slug = slugOf.get(tenantId);
    return placement === null || slug === undefined ? placement : { ...placement, slug };
  },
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
  claims: Record<string, unknown> = {},
): string {
  const seconds = Math.floor(FIXED_NOW.getTime() / 1000);
  const signed = `${encode({ alg: 'RS256', kid: 'k1' })}.${encode({
    iss: ISSUER,
    aud: CLIENT_ID,
    sub: subject,
    nonce,
    email,
    email_verified: true,
    amr: ['pwd', 'mfa'],
    acr: 'mfa',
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
const secretsPresented: string[] = [];
const discoveryUrls: string[] = [];
const discovery = {
  resolve: (provider: { discoveryUrl: string }) => {
    discoveryUrls.push(provider.discoveryUrl);
    return Promise.resolve({
      document: {
        issuer: ISSUER,
        authorizationEndpoint: `${ISSUER}/api/auth/oidc/authorize`,
        tokenEndpoint: `${ISSUER}/api/auth/oidc/token`,
        jwksUri: `${ISSUER}/api/auth/oidc/jwks`,
      },
      keys: [JWK],
    });
  },
  exchange: (provider: { clientSecret: string }, _document: unknown, code: string) => {
    secretsPresented.push(provider.clientSecret);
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

function buildService(withConfig: AppConfig = config): DefaultFederationService {
  return new DefaultFederationService(
    new PrismaIdentityProviderRepository(),
    discovery,
    new PrismaFederatedUserRepository(),
    new PrismaCredentialRepository(),
    new PrismaSessionRepository(clock),
    new JwtTokenService(withConfig, clock),
    new RandomRefreshTokenFactory(withConfig),
    registry,
    cache,
    settings,
    clock,
    unitOfWork,
    audit,
    logger,
    withConfig,
    unmeteredEntitlements(clock),
  );
}

const service = buildService();

/** Starts a flow through the service itself and has the provider answer it. */
async function signInThrough(
  subject: string,
  email: string,
  claims: Record<string, unknown> = {},
): Promise<{ readonly tenantSlug: string; readonly user: { readonly email: string } }> {
  const offer = await service.offerFor('', '');
  expect(offer.federated).toBe(true);
  const url = new URL(offer.authorizationUrl ?? '');
  const state = url.searchParams.get('state') ?? '';
  const nonce = url.searchParams.get('nonce') ?? '';
  const code = uuidv7();
  tokensByCode.set(code, idTokenFor(subject, email, nonce, claims));
  return service.complete({
    code,
    state,
    tenantSlug: '',
    ipAddress: '127.0.0.1',
    userAgent: 'munaxa-sign-in-suite',
    correlationId: `munaxa-sign-in-${state.slice(-8)}`,
    locale: 'en',
  });
}

beforeAll(async () => {
  if (!OWNER_URL || !APP_URL) {
    throw new Error('DATABASE_URL and DATABASE_MIGRATION_URL must both be set.');
  }
  const provisioned = await provisioning.provision({
    slug: SLUG,
    name: 'Munaxa Sign-in Test',
    adminEmail: ADMIN_EMAIL,
    adminPassword: 'correct-horse-battery-staple-42',
    adminDisplayName: 'Root Administrator',
  });
  tenantId = provisioned.tenantId;
  await provisioning.provision({
    slug: OTHER_SLUG,
    name: 'Munaxa Sign-in Other',
    adminEmail: `root@${OTHER_SLUG}.test`,
    adminPassword: 'correct-horse-battery-staple-42',
    adminDisplayName: 'Root Administrator',
  });
});

afterAll(async () => {
  await owner.$disconnect();
  await prisma.disconnectAll();
});

describe('Munaxa sign-in by configuration', () => {
  it('starts with no organisation and no address, whatever the tenant setting and plan feature say', async () => {
    // feature.federation is off (the default) and the tenant has no provider row.
    expect(await owner.identityProvider.count({ where: { tenantId } })).toBe(0);
    expect(await service.organisationNeeded()).toBe(false);

    const offer = await service.offerFor('', '');
    expect(offer.federated).toBe(true);
    const url = new URL(offer.authorizationUrl ?? '');
    expect(`${url.origin}${url.pathname}`).toBe(`${ISSUER}/api/auth/oidc/authorize`);
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(url.searchParams.has('login_hint')).toBe(false);
    expect(url.searchParams.has('organization')).toBe(false);
    expect(discoveryUrls.at(-1)).toBe(`${ISSUER}/api/auth/oidc/.well-known/openid-configuration`);
  });

  it('turns the password off for that tenant (PASSWORD_SIGN_IN decides who may still use one)', async () => {
    expect(await service.requiredFor(tenantId)).toBe(true);
  });

  it('signs in the administrator, linking the account and creating the provider row without a secret', async () => {
    const result = await signInThrough('identity-sub-admin', ADMIN_EMAIL);
    expect(result.tenantSlug).toBe(SLUG);
    expect(result.user.email).toBe(ADMIN_EMAIL);
    // The configured secret is what the exchange presented, and it is in no database.
    expect(secretsPresented.at(-1)).toBe(CLIENT_SECRET);

    const row = await owner.identityProvider.findFirstOrThrow({ where: { tenantId } });
    expect(row).toMatchObject({
      issuer: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: '',
      enabled: true,
      jitProvisioning: false,
    });
    const admin = await owner.user.findFirstOrThrow({
      where: { tenantId, emailNormalized: ADMIN_EMAIL },
    });
    expect(admin).toMatchObject({ identityProviderId: row.id, externalId: 'identity-sub-admin' });

    // A second sign-in reuses the row and the link.
    const again = await signInThrough('identity-sub-admin', ADMIN_EMAIL);
    expect(again.tenantSlug).toBe(SLUG);
    expect(await owner.identityProvider.count({ where: { tenantId } })).toBe(1);
    const unchanged = await owner.identityProvider.findFirstOrThrow({ where: { tenantId } });
    expect(unchanged.version).toBe(row.version);
  });

  it('signs in an administrator without a second factor: two-step is their choice (ADR-0014)', async () => {
    await expect(
      signInThrough('identity-sub-admin', ADMIN_EMAIL, { amr: ['pwd'], acr: undefined }),
    ).resolves.toBeDefined();
  });

  it('creates nobody: a person with no Docs account is refused (just-in-time accounts stay off)', async () => {
    await expect(signInThrough('identity-sub-stranger', `stranger@${SLUG}.test`)).rejects.toThrow(
      /could not be completed/,
    );
    expect(
      await owner.user.count({ where: { tenantId, emailNormalized: `stranger@${SLUG}.test` } }),
    ).toBe(0);
  });

  it('refuses a token issued to another client, or by another issuer', async () => {
    await expect(
      signInThrough('identity-sub-admin', ADMIN_EMAIL, { aud: 'docs-someone-else' }),
    ).rejects.toThrow(/could not be completed/);
    await expect(
      signInThrough('identity-sub-admin', ADMIN_EMAIL, { iss: 'https://elsewhere.test' }),
    ).rejects.toThrow(/could not be completed/);
  });

  it('points a provider the tenant had configured itself at Munaxa, keeping its own choices', async () => {
    await owner.identityProvider.updateMany({
      where: { tenantId },
      data: {
        issuer: 'https://login.example-directory.test',
        clientId: 'their-own-client',
        clientSecret: 'a-secret-an-administrator-typed',
        defaultRoleKeys: [SystemRole.READER],
      },
    });
    // Somebody linked through the old provider, by a subject Munaxa never sends.
    await owner.user.updateMany({
      where: { tenantId, emailNormalized: ADMIN_EMAIL },
      data: { externalId: 'their-directory-subject' },
    });
    await signInThrough('identity-sub-admin', ADMIN_EMAIL);
    const row = await owner.identityProvider.findFirstOrThrow({ where: { tenantId } });
    expect(row).toMatchObject({
      issuer: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: '',
      defaultRoleKeys: [SystemRole.READER],
    });
    // The old link was cut, so the checked address linked the account to Munaxa again (review L-2).
    const admin = await owner.user.findFirstOrThrow({
      where: { tenantId, emailNormalized: ADMIN_EMAIL },
    });
    expect(admin).toMatchObject({ identityProviderId: row.id, externalId: 'identity-sub-admin' });
    // And the change is on the record, without the secret.
    const changes = await owner.auditEvent.findMany({
      where: { tenantId, action: 'IDENTITY_PROVIDER_CHANGED', subjectId: row.id },
      select: { payload: true },
    });
    const payloads = changes.map((change) => JSON.stringify(change.payload));
    expect(payloads.some((p) => p.includes('"REPOINTED"'))).toBe(true);
    expect(payloads.some((p) => p.includes('"CREATED"'))).toBe(true);
    expect(payloads.join(' ')).not.toContain(CLIENT_SECRET);
    expect(payloads.join(' ')).not.toContain('a-secret-an-administrator-typed');
  });

  it('serves only the configured tenant: another one named on the screen gets nothing', async () => {
    expect((await service.offerFor('', OTHER_SLUG)).federated).toBe(false);
    // `requiredFor` reads inside the caller's unit of work, as `AuthenticationService` calls it.
    const other = asTenant(OTHER_TENANT);
    const required = await runWithContext(
      {
        tenantId: other,
        userId: null,
        roles: [],
        permissions: [],
        sessionId: null,
        correlationId: 'munaxa-sign-in-other',
        permissionVersion: 0,
        locale: 'en',
        channel: 'API',
      },
      () => unitOfWork.run(() => service.requiredFor(other)),
    );
    expect(required).toBe(false);
  });

  it('without configuration, a deployment of several tenants needs the organisation named', async () => {
    const plain = buildService(configWith(undefined));
    expect(await plain.organisationNeeded()).toBe(true);
    expect((await plain.offerFor('', '')).federated).toBe(false);
  });
});

function asTenant(id: string): TenantId {
  return id as TenantId;
}

describe('MUNAXA_SIGN_IN_* configuration', () => {
  const secret = 'x'.repeat(40);
  it('names every problem without quoting a secret', () => {
    const { problems } = parseMunaxaSignIn({
      MUNAXA_SIGN_IN_ISSUER: undefined,
      MUNAXA_SIGN_IN_TENANTS: 'acme=docs-acme,rival=docs-acme,beta=docs-beta',
      MUNAXA_SIGN_IN_CLIENT_SECRETS: `docs-acme=${secret},docs-x=short`,
    });
    expect(problems).toEqual([
      'MUNAXA_SIGN_IN_CLIENT_SECRETS: every entry is client-id=<32+ base64url characters>.',
      'MUNAXA_SIGN_IN_TENANTS: docs-acme is given to two tenants.',
      'MUNAXA_SIGN_IN_CLIENT_SECRETS: docs-beta has no secret.',
      'MUNAXA_SIGN_IN_ISSUER: is required when MUNAXA_SIGN_IN_TENANTS names a tenant.',
    ]);
    expect(problems.join(' ')).not.toContain(secret);
  });

  it('is off when nothing is configured', () => {
    const { value, problems } = parseMunaxaSignIn({
      MUNAXA_SIGN_IN_TENANTS: '',
      MUNAXA_SIGN_IN_CLIENT_SECRETS: '',
    });
    expect(problems).toEqual([]);
    expect(value.issuer).toBeNull();
    expect(value.tenants.size).toBe(0);
  });
});
