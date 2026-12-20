import type { NotificationMessage } from './notification.port';

/**
 * Sending through a company's own mail server — Settings > Company email (20 Dec 2026, owner
 * decision, report `2026-12-20-docs-company-smtp`).
 *
 * A port of its own rather than a second `NOTIFICATION_PORT`, because what it is given differs per
 * message: the deployment's mail adapter is chosen once at start-up, and this one is handed the
 * company's settings on every call. It also answers a question the ordinary adapter never has to:
 * whether a failure was **the company's server** (sign-in refused, unreachable, revoked access) or
 * **the recipient** (a mailbox that does not exist). Only the second is a bounce; treating the
 * first as one would suppress the address of every person in the company the day their password
 * expired.
 */
export const COMPANY_MAIL_TRANSPORT = Symbol('CompanyMailTransport');

export const CompanyMailMethod = {
  SMTP: 'SMTP',
  MICROSOFT: 'MICROSOFT',
  GOOGLE: 'GOOGLE',
} as const;
export type CompanyMailMethodKey = (typeof CompanyMailMethod)[keyof typeof CompanyMailMethod];

export type CompanyMailSecurity = 'STARTTLS' | 'TLS';

/** The two ports a company server may be reached on. Nothing else, and never port 25. */
export const COMPANY_MAIL_PORTS: readonly number[] = [587, 465];

export type OAuthMethodKey = Exclude<CompanyMailMethodKey, 'SMTP'>;

/** What the transport needs to send. The secret is plaintext here and nowhere else. */
export interface CompanyMailServer {
  readonly method: CompanyMailMethodKey;
  /** SMTP only. */
  readonly host: string | null;
  readonly port: number | null;
  readonly security: CompanyMailSecurity | null;
  readonly username: string | null;
  /** The SMTP password, or the provider's refresh token. */
  readonly secret: string;
  /** SMTP: the address the administrator typed. Microsoft and Google: the connected mailbox. */
  readonly fromAddress: string;
  readonly fromName: string;
  readonly replyTo: string | null;
}

export interface CompanyMailOutcome {
  readonly accepted: boolean;
  readonly providerMessageId: string | null;
  /** The server's or provider's own words, without the secret, at most 300 characters. */
  readonly failureReason: string | null;
  /**
   * Who the failure is about. `RECIPIENT` only when the server permanently refused that one
   * address; everything else (sign-in, connection, TLS, provider error) is `SERVER`.
   */
  readonly failedOn: 'SERVER' | 'RECIPIENT' | null;
  /** A refresh token the provider rotated, to be sealed in place of the old one. */
  readonly rotatedSecret: string | null;
}

export interface CompanyMailCheck {
  readonly ok: boolean;
  readonly failureReason: string | null;
  readonly rotatedSecret: string | null;
}

export interface OAuthConnection {
  readonly refreshToken: string;
  /** The mailbox that signed in, as the provider reports it. */
  readonly account: string;
}

export interface CompanyMailTransport {
  send(server: CompanyMailServer, message: NotificationMessage): Promise<CompanyMailOutcome>;
  /** Signs in and disconnects without sending (SMTP), or refreshes the access token (sign-in). */
  verify(server: CompanyMailServer): Promise<CompanyMailCheck>;
  /** Whether Munaxa's app for this provider is configured on this deployment. */
  oauthAvailable(method: OAuthMethodKey): boolean;
  authorizationUrl(method: OAuthMethodKey, state: string, codeChallenge: string): string;
  exchangeCode(
    method: OAuthMethodKey,
    code: string,
    codeVerifier: string,
  ): Promise<OAuthConnection>;
}
