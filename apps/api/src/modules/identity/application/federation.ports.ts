import type { AnyId, ClaimMapping, RoleMapping, TenantId } from '@edms/domain';

import type { AuthenticationResult } from './authentication.ports';

/**
 * Federation's contracts — Phase 17, and the phase's first sorting decision made concrete.
 *
 * The brief names **SSO, LDAP, Azure AD, Microsoft 365 and Google Workspace** as five items. They
 * are not five integrations:
 *
 * - **SSO, Azure AD and Google Workspace are one adapter.** 17 §2 already decided the shape —
 *   *"Per-tenant OIDC/SAML; the tenant's domain determines the provider; JIT provisioning to
 *   pre-mapped roles"* — and Entra ID and Google Workspace are OIDC providers that differ in
 *   their **discovery URL** and in **which claim carries the groups**. Both of those are columns
 *   on `identity_provider`. Building three adapters would be building one adapter three times, and
 *   the third would be the one that drifts.
 * - **LDAP is genuinely different and is not built.** It is a wire protocol rather than an HTTP
 *   redirect flow: BER-encoded ASN.1 over a socket, with its own bind, search and TLS
 *   negotiation. `ldapjs` is absent from the store entirely and the lockfile cannot gain it, so
 *   the choice was between hand-writing an ASN.1 codec in a security product and naming the phase
 *   that closes it. The report names the phase.
 * - **Microsoft 365 is a third thing again**, and conflating it with Azure AD because both say
 *   "Microsoft" is the trap the brief warns about. It is not authentication at all — it is a
 *   *content* integration, SharePoint and OneDrive as a document source or destination — and it
 *   belongs with the import mapping the report scopes rather than here.
 *
 * ## What a provider may and may not assert
 *
 * A provider asserts **who somebody is** and **which groups they are in**. It never asserts what
 * they may do here. `RoleMapping` runs one way — provider value → Munaxa role key — so nothing in
 * a token can name a role, and 17 §2's word "pre-mapped" is what that encodes: a provider that
 * could name a role would be a provider that can grant itself `user:manage`.
 */

export const IDENTITY_PROVIDER_REPOSITORY = Symbol('IdentityProviderRepository');
export const FEDERATION_SERVICE = Symbol('FederationService');
export const OIDC_DISCOVERY = Symbol('OidcDiscovery');

export interface IdentityProviderRecord {
  readonly id: AnyId;
  readonly kind: 'OIDC';
  readonly name: string;
  readonly issuer: string;
  readonly discoveryUrl: string;
  readonly clientId: string;
  readonly domains: readonly string[];
  readonly claimMapping: ClaimMapping;
  readonly roleMappings: readonly RoleMapping[];
  readonly defaultRoleKeys: readonly string[];
  readonly jitProvisioning: boolean;
  readonly enabled: boolean;
  readonly version: number;
}

/** The provider plus its client secret — for the token exchange alone, never for a read path. */
export interface IdentityProviderCredential extends IdentityProviderRecord {
  readonly clientSecret: string;
}

export interface IdentityProviderRepository {
  find(): Promise<IdentityProviderRecord | null>;
  findCredential(): Promise<IdentityProviderCredential | null>;
  upsert(input: {
    readonly id: AnyId;
    readonly name: string;
    readonly issuer: string;
    readonly discoveryUrl: string;
    readonly clientId: string;
    readonly clientSecret: string;
    readonly domains: readonly string[];
    readonly claimMapping: ClaimMapping;
    readonly roleMappings: readonly RoleMapping[];
    readonly defaultRoleKeys: readonly string[];
    readonly jitProvisioning: boolean;
    readonly enabled: boolean;
  }): Promise<IdentityProviderRecord>;
  remove(id: AnyId, at: Date): Promise<void>;
  /**
   * The tenant's provider row for Munaxa sign-in by configuration, created (JIT off, no mappings)
   * when the tenant has none, and pointed at the configured issuer and client when it points
   * elsewhere. The secret column is left empty: the configured secret is the deployment's. Returns
   * the row's id, which people are linked to, and what changed. Pointing a row at Munaxa from
   * another issuer or client cuts the links made through it. Runs inside the caller's transaction.
   */
  ensureMunaxa(input: {
    readonly id: AnyId;
    readonly issuer: string;
    readonly discoveryUrl: string;
    readonly clientId: string;
  }): Promise<MunaxaProviderOutcome>;
}

/** What `ensureMunaxa` did: nothing, created the row, or changed it (with what it was). */
export interface MunaxaProviderOutcome {
  readonly id: AnyId;
  readonly change: 'CREATED' | 'REPOINTED' | 'RESTORED' | null;
  readonly before: {
    readonly issuer: string;
    readonly clientId: string;
    readonly enabled: boolean;
    readonly deleted: boolean;
  } | null;
}

/**
 * What a provider publishes about itself.
 *
 * Fetched through the allow-listed outbound port and nowhere else — this is *the* URL 17 §6's SSRF
 * row has always been about, and until this phase it was the only outbound request the section
 * could point at.
 */
export interface DiscoveryDocument {
  readonly issuer: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly jwksUri: string;
}

export interface OidcDiscovery {
  /**
   * The provider's metadata and its current signing keys.
   *
   * Cached, because a discovery document and a JWKS change when a provider rotates keys — which is
   * rarely — and fetching both on every sign-in would put two outbound round trips in front of
   * every federated authentication and make the provider's availability our own.
   */
  resolve(provider: IdentityProviderRecord): Promise<{
    readonly document: DiscoveryDocument;
    readonly keys: readonly unknown[];
  } | null>;

  /** Exchanges an authorization code for the token response. One attempt, no retry. */
  exchange(
    provider: IdentityProviderCredential,
    document: DiscoveryDocument,
    code: string,
    redirectUri: string,
  ): Promise<{ readonly idToken: string } | null>;
}

/** What an unauthenticated caller learns: whether to render a password box or a redirect. */
export interface FederationOffer {
  readonly federated: boolean;
  readonly authorizationUrl: string | null;
}

/** A federated sign-in's session, with the slug of the tenant it belongs to. */
export type FederatedAuthenticationResult = AuthenticationResult & {
  readonly tenantSlug: string;
};

export interface FederationService {
  /**
   * Whether this address federates, and where to send the browser if it does.
   *
   * Deliberately answers `federated: false` for an address at an unclaimed domain, for a tenant
   * with no provider, and for a provider that is configured but disabled — three states that are
   * indistinguishable from outside, so the endpoint is not a probe for which customers federate.
   */
  offerFor(
    email: string,
    tenantSlug: string,
    options?: { readonly internal?: boolean },
  ): Promise<FederationOffer>;

  /**
   * Whether a sign-in screen must ask for the organisation: false when this deployment knows
   * which one a sign-in naming none is for (one tenant with Munaxa sign-in configured, or one
   * tenant at all). Deployment-wide, so it says nothing about which organisations exist.
   */
  organisationNeeded(): Promise<boolean>;

  /**
   * Completes the flow: verifies the ID token, resolves or provisions the person, mints a session.
   *
   * Returns the same `AuthenticationResult` a password sign-in does. That is the point — a
   * federated session is an ordinary session, carrying the same claims and the same rotating
   * refresh token, so nothing downstream of authentication knows or cares which way somebody
   * arrived.
   */
  complete(input: {
    readonly code: string;
    readonly state: string;
    readonly tenantSlug: string;
    readonly ipAddress: string | null;
    readonly userAgent: string | null;
    readonly correlationId: string;
    readonly locale: string;
  }): Promise<FederatedAuthenticationResult>;

  /**
   * Whether this tenant's people sign in through its provider: the feature is on, the plan
   * includes it and an enabled provider is configured. Read inside the caller's unit of work for
   * that tenant (password sign-in asks it, to decide whether a password may still be used).
   */
  requiredFor(tenantId: TenantId): Promise<boolean>;
}

/**
 * Where an in-flight authorization request is remembered between the redirect and the callback.
 *
 * `state` and `nonce` are generated when the browser is sent to the provider and checked when it
 * comes back, so they have to outlive one request without a session to hold them — the browser is
 * at somebody else's site in between, and there is nobody signed in yet to attach them to.
 *
 * Stored **as digests** in the cache, keyed by the `state` digest. A cache that leaked would then
 * yield neither value in a usable form, and the lookup is still one key.
 */
export interface PendingAuthorization {
  /** The tenant the flow is for; null for a one-step flow, which learns it from the ID token. */
  readonly tenantId: TenantId | null;
  /**
   * One-step sign-in (owner, 23 Dec 2026): started through the cloud client naming no organisation,
   * so Munaxa Identity signs the person in to their own; the tenant is the one Munaxa Control made
   * for the organisation the verified ID token carries.
   */
  readonly discover?: boolean;
  readonly nonceDigest: string;
  readonly redirectUri: string;
  readonly createdAt: string;
  /**
   * The Identity organisation this flow was started for, when the client serves many (ADR-0027).
   * The ID token must carry it; null or absent for every other flow.
   */
  readonly organisation?: string | null;
}
