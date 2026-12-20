import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../core/config';
import {
  type CompanyMailCheck,
  type CompanyMailOutcome,
  type CompanyMailServer,
  type CompanyMailTransport,
  type OAuthConnection,
  type OAuthMethodKey,
  COMPANY_MAIL_PORTS,
  CompanyMailMethod,
} from '../../../ports/company-mail.port';
import type { NotificationMessage } from '../../../ports/notification.port';
import { isPublicAddress } from '../allow-listed-http.adapter';
import { buildMessage } from '../smtp/mime';
import { SmtpError, SmtpSession, type SmtpOptions } from '../smtp/smtp-session';

/**
 * Sends one company's notifications through that company's own mail server — Settings > Company
 * email (20 Dec 2026, owner decision; report `2026-12-20-docs-company-smtp`).
 *
 * Three ways in, one answer shape:
 *
 * - **SMTP** with a username and password, reusing the Phase 18 client: encryption is always on
 *   (STARTTLS on 587 or TLS on 465), the certificate is always checked, and a server that stops
 *   offering STARTTLS is refused rather than spoken to in clear.
 * - **Microsoft 365**, through Microsoft Graph with the sign-in the company approved. Microsoft is
 *   switching off password sign-in for SMTP (off by default from the end of December 2026, blocked
 *   from early 2027), so this is the only way that keeps working for those companies.
 * - **Google**, through the Gmail API the same way. Switched off on a deployment until Google has
 *   approved Munaxa's app, because `gmail.send` is a sensitive scope.
 *
 * ## The server is a place an administrator chose, so it is checked like one (SSRF)
 *
 * The SMTP host is resolved here and **every** answer must be a public address: a name that points
 * at `10.x`, `127.0.0.1`, `169.254.169.254` (the cloud metadata service) or any other private,
 * link-local or reserved range is refused before a socket opens. The socket then goes to the
 * address that was checked, while the name stays in SNI and the certificate check, so a DNS answer
 * that changes between the check and the connect cannot redirect it. Only ports 587 and 465. The
 * refusal never says what the name resolved to, which would make this a DNS oracle for the network
 * Docs runs in.
 *
 * Microsoft's and Google's endpoints are fixed in this file, never taken from the database.
 */
@Injectable()
export class DefaultCompanyMailTransport implements CompanyMailTransport {
  /** Access tokens, by a hash of the refresh token that minted them. Never the token itself. */
  private readonly accessTokens = new Map<string, { token: string; expiresAt: number }>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly resolve: (host: string) => Promise<readonly string[]> = resolveAll,
    private readonly openSession: (options: SmtpOptions) => SmtpSession = (options) =>
      new SmtpSession(options),
    private readonly now: () => number = () => Date.now(),
  ) {}

  async send(server: CompanyMailServer, message: NotificationMessage): Promise<CompanyMailOutcome> {
    try {
      switch (server.method) {
        case CompanyMailMethod.SMTP:
          return await this.sendSmtp(server, message);
        case CompanyMailMethod.MICROSOFT:
          return await this.sendMicrosoft(server, message);
        case CompanyMailMethod.GOOGLE:
          return await this.sendGoogle(server, message);
        default:
          return serverFailure('This sending method is not known.');
      }
    } catch (error) {
      return serverFailure(reasonOf(error, server.secret));
    }
  }

  async verify(server: CompanyMailServer): Promise<CompanyMailCheck> {
    try {
      if (server.method === CompanyMailMethod.SMTP) {
        const options = await this.smtpOptions(server);
        await this.openSession(options).verify();
        return { ok: true, failureReason: null, rotatedSecret: null };
      }
      const { rotatedSecret } = await this.accessToken(server.method, server.secret, true);
      return { ok: true, failureReason: null, rotatedSecret };
    } catch (error) {
      return { ok: false, failureReason: reasonOf(error, server.secret), rotatedSecret: null };
    }
  }

  oauthAvailable(method: OAuthMethodKey): boolean {
    return this.oauthClient(method) !== null;
  }

  authorizationUrl(method: OAuthMethodKey, state: string, codeChallenge: string): string {
    const client = this.requireClient(method);
    const provider = PROVIDERS[method];
    const url = new URL(provider.authorize);
    url.searchParams.set('client_id', client.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', this.config.mail.company.oauthRedirectUrl);
    url.searchParams.set('scope', provider.scope);
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    for (const [key, value] of Object.entries(provider.extraAuthorizeParams)) {
      url.searchParams.set(key, value);
    }
    return url.toString();
  }

  async exchangeCode(
    method: OAuthMethodKey,
    code: string,
    codeVerifier: string,
  ): Promise<OAuthConnection> {
    const client = this.requireClient(method);
    const provider = PROVIDERS[method];
    const body = await this.tokenRequest(provider.token, {
      client_id: client.clientId,
      client_secret: client.clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.config.mail.company.oauthRedirectUrl,
      code_verifier: codeVerifier,
      // Microsoft wants the scope repeated on the token call; Google ignores it.
      ...(method === CompanyMailMethod.MICROSOFT ? { scope: provider.scope } : {}),
    });
    const refreshToken = stringField(body, 'refresh_token');
    if (refreshToken === null) {
      throw new Error(
        'The provider did not grant lasting access. Sign in again and accept every permission asked for.',
      );
    }
    if (!grantedSendScope(method, stringField(body, 'scope'))) {
      throw new Error(
        'Permission to send mail was not granted. Sign in again and accept the "send mail" permission.',
      );
    }
    const account = accountFromIdToken(method, stringField(body, 'id_token'));
    if (account === null) {
      throw new Error('The provider did not say which mailbox signed in.');
    }
    const accessToken = stringField(body, 'access_token');
    const expiresIn = numberField(body, 'expires_in');
    if (accessToken !== null && expiresIn !== null) {
      this.remember(refreshToken, accessToken, expiresIn);
    }
    return { refreshToken, account };
  }

  // --- SMTP -------------------------------------------------------------------------------------

  private async sendSmtp(
    server: CompanyMailServer,
    message: NotificationMessage,
  ): Promise<CompanyMailOutcome> {
    const options = await this.smtpOptions(server);
    const body = mimeFor(server, message, new Date(this.now()));
    try {
      const reply = await this.openSession(options).send({
        envelopeFrom: server.fromAddress,
        envelopeTo: message.recipient.address,
        message: body,
      });
      return {
        accepted: true,
        providerMessageId: /queued as ([^\s;]+)/i.exec(reply.text)?.[1] ?? null,
        failureReason: null,
        failedOn: null,
        rotatedSecret: null,
      };
    } catch (error) {
      // Only a permanent refusal of the recipient is about the recipient. A refused sign-in (535),
      // a refused sender, an unreachable host or a TLS failure is the company's server.
      const recipient = error instanceof SmtpError && error.permanent && error.step === 'RCPT TO';
      return {
        accepted: false,
        providerMessageId: null,
        failureReason: reasonOf(error, server.secret),
        failedOn: recipient ? 'RECIPIENT' : 'SERVER',
        rotatedSecret: null,
      };
    }
  }

  private async smtpOptions(server: CompanyMailServer): Promise<SmtpOptions> {
    const host = server.host ?? '';
    const port = server.port ?? 0;
    if (!isHostName(host)) {
      throw new Error('The server name is not a valid host name.');
    }
    if (!COMPANY_MAIL_PORTS.includes(port)) {
      throw new Error('Only ports 587 (STARTTLS) and 465 (TLS) are allowed.');
    }
    if (server.security !== 'STARTTLS' && server.security !== 'TLS') {
      throw new Error('The connection must be encrypted (STARTTLS or TLS).');
    }
    const connectAddress = await this.checkedAddress(host);
    return {
      host,
      port,
      security: server.security,
      username: server.username,
      password: server.secret,
      clientName: this.config.mail.smtp.clientName,
      timeoutMs: this.config.mail.timeoutMs,
      // Always: there is no "accept any certificate" choice for a company server in the cloud.
      rejectUnauthorized: true,
      connectAddress,
    };
  }

  private async checkedAddress(host: string): Promise<string> {
    let addresses: readonly string[];
    try {
      addresses = isIP(host) === 0 ? await this.resolve(host) : [host];
    } catch {
      throw new Error('The server name could not be found.');
    }
    if (addresses.length === 0) {
      throw new Error('The server name could not be found.');
    }
    // Every answer, not the first: a name with one public and one private address is refused.
    if (!addresses.every((address) => isPublicAddress(address))) {
      throw new Error('That server is not allowed: it is not on the public internet.');
    }
    return addresses[0]!;
  }

  // --- Microsoft Graph ------------------------------------------------------------------------

  private async sendMicrosoft(
    server: CompanyMailServer,
    message: NotificationMessage,
  ): Promise<CompanyMailOutcome> {
    const { token, rotatedSecret } = await this.accessToken(
      CompanyMailMethod.MICROSOFT,
      server.secret,
      false,
    );
    const response = await this.timedFetch('https://graph.microsoft.com/v1.0/me/sendMail', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: {
          subject: message.subject,
          body:
            message.bodyHtml === null
              ? { contentType: 'Text', content: message.bodyText }
              : { contentType: 'HTML', content: message.bodyHtml },
          toRecipients: [{ emailAddress: { address: message.recipient.address } }],
          // No `from`: Graph sends as the signed-in mailbox, whatever the id_token said
          // (20 Dec 2026 review L-3). Its display name is the mailbox's own.
          ...(server.replyTo === null
            ? {}
            : { replyTo: [{ emailAddress: { address: server.replyTo } }] }),
        },
        // A company's notification mailbox does not need a copy of every approval reminder.
        saveToSentItems: false,
      }),
    });
    if (response.status === 202 || response.ok) {
      return {
        accepted: true,
        providerMessageId: response.headers.get('request-id'),
        failureReason: null,
        failedOn: null,
        rotatedSecret,
      };
    }
    // Graph accepts any recipient and reports a bad one later by bounce mail, so every refusal
    // here is about the mailbox or the permission, never the recipient.
    return {
      ...serverFailure(
        `Microsoft refused (${String(response.status)}): ${await shortText(response)}`,
      ),
      rotatedSecret,
    };
  }

  // --- Gmail API --------------------------------------------------------------------------------

  private async sendGoogle(
    server: CompanyMailServer,
    message: NotificationMessage,
  ): Promise<CompanyMailOutcome> {
    const { token, rotatedSecret } = await this.accessToken(
      CompanyMailMethod.GOOGLE,
      server.secret,
      false,
    );
    const raw = Buffer.from(mimeFor(server, message, new Date(this.now())), 'utf8').toString(
      'base64url',
    );
    const response = await this.timedFetch(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ raw }),
      },
    );
    if (response.ok) {
      let id: string | null = null;
      try {
        id = stringField(await response.json(), 'id');
      } catch {
        id = null;
      }
      return {
        accepted: true,
        providerMessageId: id,
        failureReason: null,
        failedOn: null,
        rotatedSecret,
      };
    }
    return {
      ...serverFailure(`Google refused (${String(response.status)}): ${await shortText(response)}`),
      rotatedSecret,
    };
  }

  // --- OAuth ------------------------------------------------------------------------------------

  private async accessToken(
    method: OAuthMethodKey,
    refreshToken: string,
    force: boolean,
  ): Promise<{ token: string; rotatedSecret: string | null }> {
    const key = hashOf(refreshToken);
    const cached = this.accessTokens.get(key);
    if (!force && cached !== undefined && cached.expiresAt > this.now()) {
      return { token: cached.token, rotatedSecret: null };
    }
    const client = this.requireClient(method);
    const provider = PROVIDERS[method];
    const body = await this.tokenRequest(provider.token, {
      client_id: client.clientId,
      client_secret: client.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      ...(method === CompanyMailMethod.MICROSOFT ? { scope: provider.scope } : {}),
    });
    const token = stringField(body, 'access_token');
    if (token === null) {
      throw new Error('The provider did not return an access token. Sign in again.');
    }
    const rotated = stringField(body, 'refresh_token');
    const rotatedSecret = rotated !== null && rotated !== refreshToken ? rotated : null;
    this.accessTokens.delete(key);
    this.remember(rotatedSecret ?? refreshToken, token, numberField(body, 'expires_in') ?? 3_000);
    return { token, rotatedSecret };
  }

  private remember(refreshToken: string, token: string, expiresInSeconds: number): void {
    // A minute early, so a token never expires between the check and the send.
    this.accessTokens.set(hashOf(refreshToken), {
      token,
      expiresAt: this.now() + Math.max(0, expiresInSeconds - 60) * 1_000,
    });
    if (this.accessTokens.size > 5_000) {
      const oldest = this.accessTokens.keys().next().value;
      if (oldest !== undefined) {
        this.accessTokens.delete(oldest);
      }
    }
  }

  private async tokenRequest(
    endpoint: string,
    form: Readonly<Record<string, string>>,
  ): Promise<unknown> {
    const response = await this.timedFetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (!response.ok) {
      // `error` and `error_description` are the provider's words and carry no secret.
      const code = stringField(body, 'error') ?? String(response.status);
      const description = (stringField(body, 'error_description') ?? '').split('\n')[0] ?? '';
      throw new Error(`Sign-in was refused (${code}). ${description}`.trim().slice(0, 300));
    }
    return body;
  }

  private async timedFetch(url: string, init: RequestInit): Promise<Response> {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      abort.abort();
    }, this.config.mail.timeoutMs);
    try {
      // No redirects: a fixed provider endpoint has no reason to send us anywhere else.
      return await this.fetchImpl(url, { ...init, redirect: 'error', signal: abort.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  private oauthClient(method: OAuthMethodKey): { clientId: string; clientSecret: string } | null {
    return method === CompanyMailMethod.MICROSOFT
      ? this.config.mail.company.microsoft
      : this.config.mail.company.google;
  }

  private requireClient(method: OAuthMethodKey): { clientId: string; clientSecret: string } {
    const client = this.oauthClient(method);
    if (client === null) {
      throw new Error('This sign-in is not available on this deployment yet.');
    }
    return client;
  }
}

const PROVIDERS: Readonly<
  Record<
    OAuthMethodKey,
    {
      readonly authorize: string;
      readonly token: string;
      readonly scope: string;
      readonly extraAuthorizeParams: Readonly<Record<string, string>>;
    }
  >
> = {
  MICROSOFT: {
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'openid email offline_access https://graph.microsoft.com/Mail.Send',
    extraAuthorizeParams: { response_mode: 'query', prompt: 'select_account' },
  },
  GOOGLE: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email https://www.googleapis.com/auth/gmail.send',
    // `offline` and `consent` are what make Google return a refresh token every time.
    extraAuthorizeParams: { access_type: 'offline', prompt: 'consent' },
  },
};

function grantedSendScope(method: OAuthMethodKey, scope: string | null): boolean {
  if (scope === null) {
    // Microsoft always says; Google always says. A provider that says nothing granted nothing.
    return false;
  }
  const granted = scope.split(/\s+/).map((entry) => entry.toLowerCase());
  return method === CompanyMailMethod.MICROSOFT
    ? granted.includes('https://graph.microsoft.com/mail.send') || granted.includes('mail.send')
    : granted.includes('https://www.googleapis.com/auth/gmail.send');
}

/**
 * The signed-in mailbox from the ID token.
 *
 * Not signature-checked, deliberately and safely: the token came straight from the provider's token
 * endpoint over TLS in answer to our own client secret, which OpenID Connect Core §3.1.3.7 accepts
 * in place of the signature. It is never taken from the browser.
 */
/**
 * Which mailbox signed in, from the id_token the token endpoint returned over TLS (20 Dec 2026
 * review L-3: only claims the provider vouches for).
 *
 * - Microsoft: `preferred_username`, the account's sign-in name. Not `email`: with the multi-tenant
 *   endpoint that claim is whatever the customer's directory says and Microsoft does not verify it.
 * - Google: `email`, only with `email_verified: true`.
 *
 * It is shown to the administrator and recorded in the audit trail; it is not what sends. Graph
 * sends as the signed-in mailbox itself (no `from`), Gmail as the authenticated account.
 */
export function accountFromIdToken(method: OAuthMethodKey, idToken: string | null): string | null {
  const payload = idToken?.split('.')[1];
  if (payload === undefined) {
    return null;
  }
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as unknown;
    const candidate =
      method === CompanyMailMethod.MICROSOFT
        ? stringField(claims, 'preferred_username')
        : isRecord(claims) && claims['email_verified'] === true
          ? stringField(claims, 'email')
          : null;
    return candidate !== null && /^[^\s@<>"]+@[^\s@<>"]+$/.test(candidate)
      ? candidate.toLowerCase()
      : null;
  } catch {
    return null;
  }
}

function mimeFor(server: CompanyMailServer, message: NotificationMessage, date: Date): string {
  return buildMessage({
    from: { address: server.fromAddress, displayName: server.fromName },
    to: { address: message.recipient.address, displayName: message.recipient.displayName },
    replyTo: server.replyTo === null ? null : { address: server.replyTo, displayName: null },
    subject: message.subject,
    text: message.bodyText,
    html: message.bodyHtml,
    messageId: `${message.idempotencyKey}@munaxa-docs`,
    date,
  });
}

function serverFailure(reason: string): CompanyMailOutcome {
  return {
    accepted: false,
    providerMessageId: null,
    failureReason: reason.slice(0, 300),
    failedOn: 'SERVER',
    rotatedSecret: null,
  };
}

/** The error's first line, with the secret removed if a server ever echoed it. */
export function reasonOf(error: unknown, secret: string): string {
  const text = error instanceof Error ? error.message : 'unknown failure';
  const firstLine = text.split(/\r?\n/)[0] ?? text;
  const scrubbed = secret.length >= 4 ? firstLine.split(secret).join('•••') : firstLine;
  return scrubbed.slice(0, 300);
}

async function shortText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    try {
      const body = JSON.parse(text) as unknown;
      const nested =
        typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
      const message = stringField(nested, 'message') ?? stringField(nested, 'code');
      if (message !== null) {
        return message.slice(0, 200);
      }
    } catch {
      // Not JSON; the text itself, shortened.
    }
    return text.replace(/\s+/g, ' ').slice(0, 200);
  } catch {
    return '';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function stringField(value: unknown, key: string): string | null {
  if (typeof value === 'object' && value !== null && key in value) {
    const field = (value as Record<string, unknown>)[key];
    return typeof field === 'string' && field !== '' ? field : null;
  }
  return null;
}

function numberField(value: unknown, key: string): number | null {
  if (typeof value === 'object' && value !== null && key in value) {
    const field = (value as Record<string, unknown>)[key];
    const parsed = typeof field === 'string' ? Number(field) : field;
    return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function hashOf(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * A DNS host name (letters, digits, hyphens and dots) or a dotted IPv4 address. No ports, no paths,
 * and no IPv6 literal: a mail server has a name, and an IPv6 literal is where address spellings that
 * dodge an SSRF check live (20 Dec 2026 review L-1).
 */
export function isHostName(host: string): boolean {
  if (host.length === 0 || host.length > 253) {
    return false;
  }
  if (isIP(host) === 6 || host.includes(':')) {
    return false;
  }
  if (isIP(host) === 4) {
    return true;
  }
  return /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(
    host,
  );
}

async function resolveAll(host: string): Promise<readonly string[]> {
  const answers = await lookup(host, { all: true, verbatim: true });
  return answers.map((answer) => answer.address);
}
