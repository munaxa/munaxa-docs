import { randomBytes } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import {
  type AnyId,
  type TenantId,
  type UserId,
  AuditOutcome,
  AuditSubjectType,
  DEFAULT_CLAIM_MAPPING,
  DocsFeature,
  Settings,
  asId,
  domainMatches,
  rolesForClaims,
} from '@edms/domain';
import { uuidv7 } from '@edms/utils';
import { OperationKind } from '@munaxa/licensing';

import {
  AUDIT_WRITER,
  type AuditActor,
  type AuditWriter,
} from '../../../core/audit/audit-writer.port';
import { APP_CONFIG, type AppConfig, type MunaxaSignInConfig } from '../../../core/config';
import { UnauthenticatedError } from '../../../core/errors/application-errors';
import { EntitlementService } from '../../../core/licensing/entitlement.service';
import { LOGGER, type Logger } from '../../../core/observability/logger';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../core/prisma/unit-of-work';
import { SETTINGS_READER, type SettingsReader } from '../../../core/settings';
import { type RequestContext, runWithContext } from '../../../core/tenancy/tenant-context';
import { TENANT_REGISTRY, type TenantRegistry } from '../../../core/tenancy/tenant-registry.port';
import { CACHE_PORT, type CachePort } from '../../../ports/cache.port';
import { CLOCK_PORT, type ClockPort } from '../../../ports/clock.port';
import { IntegrationAudit, SecurityAudit } from '../domain/audit-actions';
import {
  claimAsStrings,
  constantTimeEquals,
  digestOf,
  verifyIdToken,
  type Jwk,
} from '../domain/oidc';
import { normalizeEmail } from '../domain/user';
import {
  ACCESS_TOKEN_ISSUER,
  type AccessTokenIssuer,
  REFRESH_TOKEN_FACTORY,
  type RefreshTokenFactory,
} from './authentication.ports';
import {
  IDENTITY_PROVIDER_REPOSITORY,
  OIDC_DISCOVERY,
  type FederatedAuthenticationResult,
  type FederationOffer,
  type FederationService,
  type IdentityProviderCredential,
  type IdentityProviderRecord,
  type IdentityProviderRepository,
  type OidcDiscovery,
  type PendingAuthorization,
} from './federation.ports';
import {
  CREDENTIAL_REPOSITORY,
  type CredentialRepository,
  FEDERATED_USER_REPOSITORY,
  type FederatedUserRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
} from './ports';

/** One rejection message for every way a callback can fail. The log records which it was. */
const REJECTED = 'That sign-in could not be completed.';

/** How long a browser has to come back from the provider. Ten minutes is generous for a redirect. */
const AUTHORIZATION_TTL_SECONDS = 600;

/**
 * Federated sign-in — one adapter, and the tenant's domain chooses the provider.
 *
 * ## The flow, and the two checks that make it safe
 *
 * The browser asks `GET /auth/federation` with an address. If the address's domain is one this
 * tenant's provider claims, a `state` and a `nonce` are generated, their **digests** are stored in
 * the cache under the state's digest, and the browser is sent to the provider. The provider sends
 * it back with a code, the code is exchanged for an ID token over TLS with the client secret, and
 * the token is verified.
 *
 * `state` is the CSRF defence. Without it this endpoint exchanges any code anybody sends it, which
 * is **login CSRF**: an attacker completes a flow against their own provider account, hands the
 * resulting code to a victim's browser, and the victim ends up signed in as the attacker — after
 * which everything they do lands in the attacker's account. It is stored server-side rather than
 * in a cookie because the callback may arrive on a different origin from the one that started.
 *
 * `nonce` is the replay defence, and it is checked inside `verifyIdToken` rather than here, so a
 * token captured from any other flow with the same provider fails verification rather than failing
 * a check somebody could forget to call.
 *
 * ## JIT provisioning, and what it may not do
 *
 * 17 §2: *"JIT provisioning to pre-mapped roles"*. `ProvisioningService` bootstraps a *tenant* and
 * was the nearest existing seam; it is deliberately not reused, because what it does — create an
 * organisation, seed eight roles, refuse to run twice — is a different act from creating one
 * person on their first sign-in, and generalising it would put the tenant bootstrap one branch
 * away from a path an unauthenticated caller reaches.
 *
 * What provisioning may grant is **exactly what the mapping says and nothing more**:
 * `rolesForClaims` is pure, the mapping runs one way, and a role key that resolves to no role in
 * this tenant is dropped rather than created. A returning federated user's roles are **not**
 * re-synchronised on every sign-in, and that is the decision to argue: re-synchronising would make
 * the provider the authority on Munaxa roles, so an administrator's local grant of
 * `document:approve` would silently vanish at the person's next sign-in. The mapping decides what
 * somebody *starts* with; what they end up with is this tenant's own business.
 */
@Injectable()
export class DefaultFederationService implements FederationService {
  constructor(
    @Inject(IDENTITY_PROVIDER_REPOSITORY) private readonly providers: IdentityProviderRepository,
    @Inject(OIDC_DISCOVERY) private readonly discovery: OidcDiscovery,
    @Inject(FEDERATED_USER_REPOSITORY) private readonly users: FederatedUserRepository,
    @Inject(CREDENTIAL_REPOSITORY) private readonly credentials: CredentialRepository,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(ACCESS_TOKEN_ISSUER) private readonly accessTokens: AccessTokenIssuer,
    @Inject(REFRESH_TOKEN_FACTORY) private readonly refreshTokens: RefreshTokenFactory,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(CACHE_PORT) private readonly cache: CachePort,
    @Inject(SETTINGS_READER) private readonly settings: SettingsReader,
    @Inject(CLOCK_PORT) private readonly clock: ClockPort,
    @Inject(UNIT_OF_WORK) private readonly unitOfWork: UnitOfWork,
    @Inject(AUDIT_WRITER) private readonly audit: AuditWriter,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(EntitlementService) private readonly entitlements: EntitlementService,
  ) {
    this.redirectUri = config.auth.federationRedirectUri;
    this.munaxa = config.auth.munaxaSignIn ?? { issuer: null, tenants: new Map() };
  }

  /** MUNAXA_SIGN_IN_*: the tenants that sign in through Munaxa Identity by configuration. */
  private readonly munaxa: MunaxaSignInConfig;

  /**
   * The tenant's Munaxa sign-in, when this deployment configures one for it (owner, 1 Dec 2026:
   * "Docs signs in like Work and School"). Deployment configuration rather than the tenant's own
   * record: the client and its secret are a security decision reviewed with the deployment
   * (Identity ADR-0008), so the secret is never in a database, and neither the tenant setting nor
   * the `sso.federation` plan feature can switch off the product's own sign-in. Null otherwise.
   */
  private async munaxaProviderFor(tenantId: TenantId): Promise<IdentityProviderCredential | null> {
    const issuer = this.munaxa.issuer;
    if (issuer === null) return null;
    const placement = await this.registry.byId(tenantId);
    const configured =
      (placement ? this.munaxa.tenants.get(placement.slug) : undefined) ??
      ((await this.cloudOrganisationOf(tenantId)) !== null ? this.munaxa.cloud : undefined);
    if (configured === undefined || configured === null) return null;
    return this.credentialOf(issuer, configured);
  }

  /** A Munaxa sign-in client as a provider credential: the deployment's, never a tenant's row. */
  private credentialOf(
    issuer: string,
    configured: { readonly clientId: string; readonly clientSecret: string },
  ): IdentityProviderCredential {
    return {
      // Only the discovery cache is keyed by this id; people are linked to the tenant's own row
      // (`ensureMunaxa`), which the foreign key on `user` requires.
      id: asId<AnyId>(`munaxa-${configured.clientId}`),
      kind: 'OIDC',
      name: 'Munaxa',
      issuer,
      discoveryUrl: `${issuer.replace(/\/+$/, '')}/api/auth/oidc/.well-known/openid-configuration`,
      clientId: configured.clientId,
      clientSecret: configured.clientSecret,
      domains: [],
      claimMapping: DEFAULT_CLAIM_MAPPING,
      roleMappings: [],
      defaultRoleKeys: [],
      jitProvisioning: false,
      enabled: true,
      version: 0,
    };
  }

  /**
   * The Identity organisation of a tenant Munaxa Control made (ADR-0027), when this deployment
   * signs such tenants in with its cloud client; otherwise null. The cloud client serves every
   * organisation (`*`), so the organisation is what keeps one customer's people out of another's
   * documents: it is asked for on the way out and checked in the ID token on the way back.
   */
  private async cloudOrganisationOf(tenantId: TenantId): Promise<string | null> {
    if (this.munaxa.issuer === null || !this.munaxa.cloud) return null;
    if (this.registry.cloudTenant === undefined) return null;
    const placement = await this.registry.byId(tenantId);
    // A configured tenant keeps its own client, whatever the directory says.
    if (placement && this.munaxa.tenants.has(placement.slug)) return null;
    return (await this.registry.cloudTenant(tenantId))?.organisation ?? null;
  }

  /**
   * The tenant whose Munaxa sign-in starts when the person names none: the only tenant this
   * deployment configures Munaxa sign-in for, else (an on-premise installation) its only tenant.
   * With several, the person names their organisation, as before.
   */
  private async tenantWithoutSlug(): Promise<TenantId | null> {
    if (this.munaxa.issuer !== null && this.munaxa.tenants.size === 1) {
      const [slug] = [...this.munaxa.tenants.keys()];
      return slug === undefined ? null : this.resolveTenant(slug);
    }
    if (this.munaxa.tenants.size > 1) return null;
    return this.resolveTenant('');
  }

  async organisationNeeded(): Promise<boolean> {
    if (this.oneStep()) return false;
    return (await this.tenantWithoutSlug()) === null;
  }

  /**
   * Whether a sign-in naming no organisation goes through the cloud client without naming one
   * (one-step sign-in, owner 23 Dec 2026): the person types their address and password once, on
   * Munaxa's page, and Munaxa Identity signs them in to their own organisation (asking only among
   * their own if they have several). Only where this deployment serves customers Control made.
   */
  private oneStep(): boolean {
    return (
      this.munaxa.issuer !== null &&
      this.munaxa.cloud !== undefined &&
      this.munaxa.cloud !== null &&
      this.registry.cloudTenantOf !== undefined
    );
  }

  /**
   * Whether the tenant's plan includes federated sign-in right now — ADR-0026.
   *
   * Configuring a provider was already gated on `sso.federation`; signing in through one was not,
   * so a tenant whose plan lost the feature kept using it. A sign-in is a read: a suspended tenant
   * that includes the feature still signs in (and is then read-only), a cancelled one does not.
   * Must run inside the tenant's unit of work, where the entitlement state is read.
   */
  async requiredFor(tenantId: TenantId): Promise<boolean> {
    if ((await this.munaxaProviderFor(tenantId)) !== null) return true;
    if (!(await this.settings.get(Settings.FEATURE_FEDERATION))) return false;
    if (!(await this.federationIncluded(tenantId))) return false;
    const provider = await this.providers.find();
    return provider !== null && provider.enabled;
  }

  private async federationIncluded(tenantId: TenantId): Promise<boolean> {
    const decision = await this.entitlements.decide(tenantId, OperationKind.READ, [
      DocsFeature.SSO_FEDERATION,
    ]);
    return decision.allowed;
  }

  /**
   * Where the provider sends the browser back to.
   *
   * A **single** configured value rather than one the caller supplies, and that is the check whose
   * absence is the open-redirect in every hand-rolled OIDC integration: a `redirect_uri` taken
   * from the request is a `redirect_uri` an attacker sets to their own site, and the provider will
   * happily deliver the authorization code there. It is registered with the provider too, which is
   * the second half of the same defence — but only the half we do not control.
   */
  private readonly redirectUri: string;

  async offerFor(
    email: string,
    tenantSlug: string,
    options: { readonly internal?: boolean } = {},
  ): Promise<FederationOffer> {
    if (tenantSlug === '' && email === '' && options.internal !== true && this.oneStep()) {
      const cloud = this.munaxa.cloud;
      const issuer = this.munaxa.issuer;
      if (cloud && issuer !== null) {
        return this.authorizationFor(this.credentialOf(issuer, cloud), null, '', null, true);
      }
    }
    const tenantId =
      tenantSlug === '' ? await this.tenantWithoutSlug() : await this.resolveTenant(tenantSlug);
    if (!tenantId) {
      return NOT_FEDERATED;
    }

    const munaxa = await this.munaxaProviderFor(tenantId);
    if (munaxa !== null) {
      // The product's own sign-in: no address needed and no domain to match, because the Identity
      // client is bound to this tenant's organisation and Identity decides who belongs to it. A
      // cancelled tenant still gets nothing (the plan's operation check, without the feature).
      const open = await this.within(tenantId, () =>
        this.unitOfWork.run(() => this.tenantMaySignIn(tenantId)),
      );
      const organisation = await this.cloudOrganisationOf(tenantId);
      return open ? this.authorizationFor(munaxa, tenantId, email, organisation) : NOT_FEDERATED;
    }
    if (email === '') {
      // A tenant's own provider is chosen by the address's domain; without one, nothing is.
      return NOT_FEDERATED;
    }

    // `run` rather than context alone. `find()` reads through `requireTransaction()`, and a context
    // without a unit of work has none — so this threw `NoActiveTransactionError`, which is neither a
    // `DomainError` nor an `HttpException` and therefore left `AllExceptionsFilter` answering `500`.
    // Only for a tenant that had switched federation on, because the gate above returns first for
    // everyone else: the endpoint failed precisely for the tenants using the feature. The settings
    // read is unaffected either way — its repository falls back to the tenant's own client — but it
    // belongs inside the same unit of work now that there is one, so both reads see one snapshot.
    // The provider's own HTTP stays outside it, which is the boundary this method already had.
    const resolved = await this.within(tenantId, () =>
      this.unitOfWork.run(async () => {
        if (!(await this.settings.get(Settings.FEATURE_FEDERATION))) {
          return null;
        }
        // Not included: the password box, exactly as for a tenant that never configured one.
        if (!(await this.federationIncluded(tenantId))) {
          return null;
        }
        const provider = await this.providers.find();
        if (!provider || !provider.enabled) {
          return null;
        }
        // The domain decides, on a label boundary — `evil-acme.com` must not select the provider
        // that claims `acme.com`.
        return domainMatches(normalizeEmail(email), provider.domains) ? provider : null;
      }),
    );

    if (!resolved) {
      // The same answer for "no such tenant", "no provider", "provider disabled" and "domain not
      // claimed". A sign-in screen is a public surface and "which company uses which identity
      // provider" is not a fact it should publish about a customer.
      return NOT_FEDERATED;
    }

    return this.authorizationFor(resolved, tenantId, email);
  }

  /** Whether the tenant's plan lets anybody sign in now (a cancelled tenant: no). */
  private async tenantMaySignIn(tenantId: TenantId): Promise<boolean> {
    return (await this.entitlements.decide(tenantId, OperationKind.READ, [])).allowed;
  }

  /** The provider's authorization URL for a new flow, its `state` and `nonce` remembered. */
  private async authorizationFor(
    resolved: IdentityProviderRecord,
    tenantId: TenantId | null,
    email: string,
    organisation: string | null = null,
    discover = false,
  ): Promise<FederationOffer> {
    const metadata = await this.discovery.resolve(resolved);
    if (!metadata) {
      // A provider whose discovery document is unreachable falls back to the password box rather
      // than to an error page. The tenant's local credentials still work; 17 §2 lists federation
      // beside them rather than instead of them.
      this.logger.warn('A provider’s discovery document could not be read', {
        providerId: resolved.id,
      });
      return NOT_FEDERATED;
    }

    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const pending: PendingAuthorization = {
      tenantId,
      nonceDigest: digestOf(nonce),
      redirectUri: this.redirectUri,
      createdAt: this.clock.now().toISOString(),
      organisation,
      ...(discover && { discover: true }),
    };
    // Keyed by the state's digest and holding the nonce's, so a leaked cache yields neither in a
    // usable form. Bounded by a TTL, because an authorization somebody abandoned must not sit
    // there for ever waiting to be completed.
    await this.cache.set(cacheKey(digestOf(state)), pending, AUTHORIZATION_TTL_SECONDS);

    const url = new URL(metadata.document.authorizationEndpoint);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', resolved.clientId);
    url.searchParams.set('redirect_uri', this.redirectUri);
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    // The address the user typed, so the provider can skip its own account chooser. A hint and
    // nothing more: what comes back is decided by the token's `sub`, never by this. Munaxa
    // sign-in asks for no address here: Identity's own page does.
    if (email !== '') url.searchParams.set('login_hint', email);
    // The cloud client serves many organisations: name this tenant's, so Identity signs the person
    // in to it (or refuses) instead of offering a choice.
    if (organisation !== null) url.searchParams.set('organization', organisation);

    return { federated: true, authorizationUrl: url.toString() };
  }

  async complete(input: {
    readonly code: string;
    readonly state: string;
    readonly tenantSlug: string;
    readonly ipAddress: string | null;
    readonly userAgent: string | null;
    readonly correlationId: string;
    readonly locale: string;
  }): Promise<FederatedAuthenticationResult> {
    const pending = await this.cache.get<PendingAuthorization>(cacheKey(digestOf(input.state)));
    if (!pending) {
      // An unknown, expired or already-used state. The `delete` below makes a state single-use,
      // so a replayed callback lands here.
      this.logger.warn('A federation callback presented an unknown state', {
        correlationId: input.correlationId,
      });
      throw new UnauthenticatedError(REJECTED);
    }
    await this.cache.delete(cacheKey(digestOf(input.state)));

    let tenantId: TenantId;
    let organisation: string | null;
    /** The one-step flow's claims, verified before its tenant was known; null otherwise. */
    let verified: Record<string, unknown> | null = null;
    if (pending.discover === true) {
      const found = await this.discovered(pending, input);
      tenantId = found.tenantId;
      organisation = found.organisation;
      verified = found.claims;
    } else {
      if (pending.tenantId === null) throw new UnauthenticatedError(REJECTED);
      tenantId = pending.tenantId;
      organisation = pending.organisation ?? null;
    }
    // Its own unit of work, and deliberately not the one the provisioning block below opens: the
    // token exchange between them is the provider's HTTP endpoint, and holding a database
    // transaction across somebody else's network call is how a slow provider becomes a database
    // outage. This read needs a transaction because `findCredential` reads through one.
    const munaxa = await this.munaxaProviderFor(tenantId);
    const { provider, included } = await this.within(tenantId, () =>
      this.unitOfWork.run(async () => {
        if (munaxa === null) {
          return {
            provider: await this.providers.findCredential(),
            included: await this.federationIncluded(tenantId),
          };
        }
        // Munaxa sign-in by configuration: the client, secret and issuer are the deployment's;
        // what a first-time person may get (JIT, mappings) stays the tenant's own decision, when
        // its record says so, and off when it has none.
        const own = await this.providers.find();
        return {
          provider: {
            ...munaxa,
            claimMapping: own?.claimMapping ?? munaxa.claimMapping,
            roleMappings: own?.roleMappings ?? [],
            defaultRoleKeys: own?.defaultRoleKeys ?? [],
            jitProvisioning: own?.jitProvisioning ?? false,
          },
          included: await this.tenantMaySignIn(tenantId),
        };
      }),
    );
    if (!provider || !provider.enabled) {
      throw new UnauthenticatedError(REJECTED);
    }
    // Checked again here, not only when the flow was offered: a flow started before the plan
    // changed must not finish after it. Before the code is exchanged, so the provider is not asked.
    if (!included) {
      await this.recordFailure(tenantId, input, 'FEDERATION_NOT_INCLUDED');
      throw new UnauthenticatedError(REJECTED);
    }

    // A one-step flow verified its token before its tenant was known; every other flow here.
    const claims = verified ?? (await this.verifiedClaims(provider, pending, input, tenantId));

    // A tenant Munaxa Control made signs in through a client that serves every organisation, so
    // the token must say it was issued for this tenant's: a person of another customer, whose
    // address happens to match an account here, must not get in (ADR-0027).
    // The organisation is the one the flow was started for (or, one-step, the one the token named
    // and the directory maps to this tenant), and must still be the tenant's now; and a token from
    // the cloud client is never accepted without one (review L-2: fail closed).
    const cloudClient = munaxa !== null && this.munaxa.cloud?.clientId === munaxa.clientId;
    const current = munaxa === null ? null : await this.cloudOrganisationOf(tenantId);
    if (
      (pending.discover === true && !cloudClient) ||
      (cloudClient && (organisation === null || current !== organisation)) ||
      (organisation !== null && claims['org'] !== organisation)
    ) {
      this.logger.warn('A federated ID token was issued for another organisation', {
        correlationId: input.correlationId,
      });
      await this.recordFailure(tenantId, input, 'ORGANISATION_MISMATCH');
      throw new UnauthenticatedError(REJECTED);
    }

    const mapping = provider.claimMapping;
    // Read as strings or not at all. A provider that sends an object where a subject belongs is a
    // provider whose assertion this product does not understand, and coercing it would put
    // `[object Object]` in the column that identifies a person for ever.
    const externalId = claimAsString(claims[mapping.subject]);
    const email = normalizeEmail(claimAsString(claims[mapping.email]));
    const displayName = claimAsString(claims[mapping.displayName]) || email;
    const groups = mapping.groups === null ? [] : claimAsStrings(claims[mapping.groups]);

    if (externalId === '' || email === '') {
      await this.recordFailure(tenantId, input, 'INCOMPLETE_CLAIMS');
      throw new UnauthenticatedError(REJECTED);
    }
    // An address only finds or creates an account when the provider says it checked it. Munaxa
    // Identity sends `email_verified: true` only for an address shown to belong to the person
    // (munaxa-identity#34). Without it, only an account already bound to this subject signs in.
    const emailVerified = claims['email_verified'] === true;
    /*
     * The transaction below decides the outcome, and a refusal it decides is carried *out* of it
     * rather than thrown from inside — Slice 62.
     *
     * `13-audit-architecture.md` §1 binds an audit row to the change it records, "either both
     * happened or neither did". A refusal records no change, so there is nothing for it to be bound
     * to, and a failure written in a transaction that then throws is a failure nobody can see:
     * `LOGIN_FAILED` is Security-group evidence and the audit sink streams it to the tenant's own
     * collector. `AuthenticationService` reached this conclusion for the password path and calls the
     * answer "a second, committing transaction"; `refresh` reached it again for a stolen refresh
     * token. This is the same shape, for the same reason.
     */
    const signIn = await this.within(tenantId, () =>
      this.unitOfWork.run(async () => {
        const now = this.clock.now();
        // People are linked to the tenant's own provider row (the foreign key on `user`), which
        // Munaxa sign-in by configuration keeps pointing at the configured client.
        let providerId = provider.id;
        if (munaxa !== null) {
          const ensured = await this.providers.ensureMunaxa({
            id: asId<AnyId>(uuidv7(now.getTime())),
            issuer: provider.issuer,
            discoveryUrl: provider.discoveryUrl,
            clientId: provider.clientId,
          });
          providerId = ensured.id;
          if (ensured.change !== null) {
            // The deployment's configuration changed the tenant's provider: on the record, like an
            // administrator's change (review L-2). Never the secret.
            await this.audit.write(this.actor(tenantId, input, null), {
              action: IntegrationAudit.IDENTITY_PROVIDER_CHANGED,
              subjectType: AuditSubjectType.INTEGRATION,
              subjectId: ensured.id,
              outcome: AuditOutcome.SUCCESS,
              payload: {
                change: ensured.change,
                by: 'MUNAXA_SIGN_IN_CONFIGURATION',
                issuer: provider.issuer,
                clientId: provider.clientId,
                before: ensured.before,
              },
            });
          }
        }
        const existing = await this.users.findByExternalIdentity(
          providerId,
          externalId,
          email,
          emailVerified,
        );
        if (!existing && !emailVerified) {
          return { kind: 'refused', reason: 'EMAIL_NOT_VERIFIED' } as const;
        }

        let userId: UserId;
        if (existing) {
          // Two-step is the person's own choice (Munaxa Identity ADR-0014, owner decision of
          // 1 Dec 2026): Identity asks for it at every sign-in once they turn it on, and Docs does
          // not ask for it on top, for administrators either.
          userId = existing;
          // Binds a local account to this provider the first time its holder signs in through it,
          // and refreshes the display name. Deliberately **not** the roles — see the class note.
          await this.users.linkToProvider(userId, providerId, externalId, displayName, now);
        } else {
          if (!provider.jitProvisioning) {
            // Reported, not thrown: recording it here and then throwing would discard the record.
            return { kind: 'refused', reason: 'NO_ACCOUNT_AND_JIT_OFF' } as const;
          }
          // Exactly what the mapping says, and nothing more. `rolesForClaims` is pure and runs one
          // way; an asserted group nobody mapped contributes nothing, and a mapped role key that
          // does not exist in this tenant is dropped by the repository rather than created.
          const roleKeys = rolesForClaims(groups, provider.roleMappings, provider.defaultRoleKeys);
          const candidate = asId<UserId>(uuidv7(now.getTime()));
          const provisioned = await this.users.provision({
            id: candidate,
            email,
            emailNormalized: email,
            displayName,
            providerId,
            externalId,
            roleKeys,
            at: now,
          });

          if (provisioned) {
            userId = candidate;
            await this.audit.write(this.actor(tenantId, input, userId), {
              action: IntegrationAudit.USER_PROVISIONED_FROM_PROVIDER,
              subjectType: AuditSubjectType.USER,
              subjectId: userId,
              outcome: AuditOutcome.SUCCESS,
              // Which provider said so, and what the mapping produced. This is what makes "which
              // accounts exist because Entra said so, and what did the mapping give them" one query.
              payload: {
                providerId,
                assertedGroups: groups.length,
                roleKeys: [...roleKeys],
              },
            });
          } else {
            /*
             * Another callback carrying this same subject reached the insert first — Slice 61.
             *
             * The read above and that insert are the same question asked at two moments, and
             * somebody signing in for the first time from two tabs asks it twice at once. This
             * caller is now in exactly the position of one that arrived *second in order*, and is
             * owed what that one is given: the account that exists, signed in against. No second
             * account, no second grant, and no second provisioning event — the account was not
             * created here, so saying it was would file an act that never happened.
             */
            const winner = await this.users.findByExternalIdentity(
              providerId,
              externalId,
              email,
              emailVerified,
            );
            if (winner === null) {
              // Not this race. The address is already held at this tenant by an account this
              // subject is not, which the sequential path meets as a raw constraint violation.
              // Refusing is what every other "we will not sign you in" on this path does.
              throw new UnauthenticatedError(REJECTED);
            }
            userId = winner;
            // The same link the existing-account branch above makes, and for the same reason.
            await this.users.linkToProvider(userId, providerId, externalId, displayName, now);
          }
        }

        const credential = await this.credentials.findById(userId);
        if (!credential) {
          throw new UnauthenticatedError(REJECTED);
        }

        const familyId = asId<AnyId>(uuidv7(now.getTime()));
        await this.sessions.createFamily({
          id: familyId,
          userId,
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
        });
        await this.credentials.recordSignIn(userId, now);
        await this.audit.write(this.actor(tenantId, input, userId), {
          action: SecurityAudit.LOGIN_SUCCEEDED,
          subjectType: AuditSubjectType.SESSION,
          subjectId: familyId,
          outcome: AuditOutcome.SUCCESS,
          // The trail says *how* somebody signed in, which is the question that distinguishes "a
          // password leaked" from "a directory account was compromised".
          payload: { userId, method: 'FEDERATED', providerId },
        });

        const refresh = this.refreshTokens.create(now);
        await this.sessions.issueToken({
          id: asId<AnyId>(uuidv7(now.getTime())),
          familyId,
          tokenHash: refresh.hash,
          expiresAt: refresh.expiresAt,
        });
        const access = this.accessTokens.issue({
          userId: credential.id,
          tenantId,
          roles: credential.roleKeys,
          permissions: credential.permissions,
          sessionId: familyId,
          permissionVersion: credential.permissionVersion,
        });

        return {
          kind: 'issued',
          result: {
            accessToken: access.token,
            accessTokenExpiresAt: access.expiresAt,
            refreshToken: refresh.token,
            refreshTokenExpiresAt: refresh.expiresAt,
            user: {
              id: credential.id,
              email: credential.email,
              displayName: credential.displayName,
              roleIds: credential.roleIds,
              roles: credential.roleKeys,
              permissions: credential.permissions,
              mfaEnrolled: credential.mfaEnrolled,
            },
          },
        } as const;
      }),
    );

    if (signIn.kind === 'refused') {
      // A second, committing transaction. The attempt is recorded whether or not it succeeded, and
      // only then does the request fail — the wording `AuthenticationService` uses for the password
      // path, and the same guarantee.
      await this.recordFailure(tenantId, input, signIn.reason);
      throw new UnauthenticatedError(REJECTED);
    }

    // Which organisation this session belongs to, for the web client to name on refresh and
    // sign-out: a person who started without naming one does not know it.
    const placement = await this.registry.byId(tenantId);
    return { ...signIn.result, tenantSlug: placement?.slug ?? '' };
  }

  /**
   * Exchanges the code and verifies the ID token against this flow: signature, issuer, audience,
   * expiry, and the nonce against the digest the flow stored. The claims, or a refusal.
   */
  private async verifiedClaims(
    provider: IdentityProviderCredential,
    pending: PendingAuthorization,
    input: {
      readonly code: string;
      readonly correlationId: string;
      readonly ipAddress: string | null;
      readonly userAgent: string | null;
    },
    tenantId: TenantId | null,
  ): Promise<Record<string, unknown>> {
    const metadata = await this.discovery.resolve(provider);
    if (!metadata) {
      throw new UnauthenticatedError(REJECTED);
    }
    const exchanged = await this.discovery.exchange(
      provider,
      metadata.document,
      input.code,
      pending.redirectUri,
    );
    if (!exchanged) {
      this.logger.warn('A token exchange was refused by the provider', {
        correlationId: input.correlationId,
      });
      throw new UnauthenticatedError(REJECTED);
    }

    // The nonce is compared against the digest we stored, so the cache never holds the value that
    // would let somebody forge a token — and `verifyIdToken` does the comparison in constant time
    // against the claim. The digest round trip is why the plaintext nonce is reconstructed from
    // the token rather than from the cache.
    const outcome = verifyIdToken(exchanged.idToken, metadata.keys as readonly Jwk[], {
      issuer: provider.issuer,
      audience: provider.clientId,
      nonce: nonceFromToken(exchanged.idToken),
      now: this.clock.now(),
    });
    if (!outcome.ok) {
      this.logger.warn('A federated ID token was refused', {
        reason: outcome.reason,
        correlationId: input.correlationId,
      });
      await this.recordFailure(tenantId, input, outcome.reason);
      throw new UnauthenticatedError(REJECTED);
    }
    // The nonce claim is compared against the digest we stored. `verifyIdToken` has already
    // checked the claim is a string and matches what was passed in; this is what binds it to
    // *our* flow rather than to any flow.
    const presentedNonce = outcome.claims['nonce'];
    if (
      typeof presentedNonce !== 'string' ||
      !constantTimeEquals(digestOf(presentedNonce), pending.nonceDigest)
    ) {
      this.logger.warn('A federated ID token carried another flow’s nonce', {
        correlationId: input.correlationId,
      });
      await this.recordFailure(tenantId, input, 'NONCE_NOT_OURS');
      throw new UnauthenticatedError(REJECTED);
    }
    return outcome.claims;
  }

  /**
   * One-step sign-in's half of the callback: the token is verified with the cloud client before
   * any tenant is chosen, and the tenant is then the one Munaxa Control made for the organisation
   * the token carries. Never one the browser named: the organisation comes from Munaxa Identity's
   * signature, and Identity names only one this person belongs to and the cloud client serves.
   */
  private async discovered(
    pending: PendingAuthorization,
    input: {
      readonly code: string;
      readonly correlationId: string;
      readonly ipAddress: string | null;
      readonly userAgent: string | null;
    },
  ): Promise<{ tenantId: TenantId; organisation: string; claims: Record<string, unknown> }> {
    const cloud = this.munaxa.cloud;
    const issuer = this.munaxa.issuer;
    if (!this.oneStep() || !cloud || issuer === null || !this.registry.cloudTenantOf) {
      throw new UnauthenticatedError(REJECTED);
    }
    const claims = await this.verifiedClaims(
      this.credentialOf(issuer, cloud),
      pending,
      input,
      null,
    );
    const organisation = claims['org'];
    const found =
      typeof organisation === 'string' && organisation !== ''
        ? await this.registry.cloudTenantOf(organisation)
        : null;
    if (found === null || typeof organisation !== 'string') {
      // Signed in at Munaxa, to an organisation that has no Docs here (or none at all).
      this.logger.warn('A one-step sign-in named no organisation this Docs serves', {
        correlationId: input.correlationId,
      });
      throw new UnauthenticatedError(REJECTED);
    }
    return { tenantId: asId<TenantId>(found.id), organisation, claims };
  }

  /** A failed federated sign-in, recorded exactly as a failed password one is. */
  private async recordFailure(
    tenantId: TenantId | null,
    input: {
      readonly correlationId: string;
      readonly ipAddress: string | null;
      readonly userAgent: string | null;
    },
    reason: string,
  ): Promise<void> {
    // A one-step flow refused before its tenant was known has no tenant's trail to write to: the
    // log line the caller wrote is its record.
    if (tenantId === null) return;
    await this.within(tenantId, () =>
      this.unitOfWork.run(async () => {
        await this.audit.write(this.actor(tenantId, input, null), {
          action: SecurityAudit.LOGIN_FAILED,
          subjectType: AuditSubjectType.SESSION,
          subjectId: asId<AnyId>(uuidv7(this.clock.now().getTime())),
          outcome: AuditOutcome.DENIED,
          // The reason code, never the token and never the address that was asserted.
          payload: { reason, method: 'FEDERATED' },
        });
      }),
    );
  }

  private actor(
    tenantId: TenantId,
    input: {
      readonly correlationId: string;
      readonly ipAddress: string | null;
      readonly userAgent: string | null;
    },
    userId: UserId | null,
  ): AuditActor {
    return {
      tenantId,
      userId,
      channel: 'API',
      correlationId: input.correlationId,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    };
  }

  private async resolveTenant(slug: string): Promise<TenantId | null> {
    if (slug !== '') {
      const named = await this.registry.bySlug(slug);
      return named ? asId<TenantId>(named.id) : null;
    }
    const all = await this.registry.all();
    return all.length === 1 && all[0] ? asId<TenantId>(all[0].id) : null;
  }

  /** Establishes the context every read needs, exactly as `signIn` does before any query. */
  private within<TResult>(tenantId: TenantId, work: () => Promise<TResult>): Promise<TResult> {
    const context: RequestContext = {
      tenantId,
      userId: null,
      roles: [],
      permissions: [],
      sessionId: null,
      correlationId: `federation:${tenantId}`,
      permissionVersion: 0,
      locale: 'en',
      channel: 'API',
    };
    return runWithContext(context, work);
  }
}

const NOT_FEDERATED: FederationOffer = Object.freeze({ federated: false, authorizationUrl: null });

/** A claim, if it is a string. Anything else is absent rather than stringified. */
function claimAsString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function cacheKey(stateDigest: string): string {
  return `federation:authorization:${stateDigest}`;
}

/**
 * Reads the nonce claim without verifying anything.
 *
 * This looks alarming and is not: the value is handed straight back to `verifyIdToken`, which
 * compares it against the claim *inside a verified signature*, and the caller then compares its
 * digest against the one it stored. So an attacker rewriting this field rewrites both sides of a
 * comparison that proves nothing on its own — and then fails the digest check against the cache,
 * which is the one that matters. The alternative is holding the plaintext nonce in the cache,
 * which is what storing digests exists to avoid.
 */
function nonceFromToken(token: string): string {
  const payload = token.split('.')[1];
  if (payload === undefined) {
    return '';
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const nonce = (parsed as Record<string, unknown> | null)?.['nonce'];
    return typeof nonce === 'string' ? nonce : '';
  } catch {
    return '';
  }
}
