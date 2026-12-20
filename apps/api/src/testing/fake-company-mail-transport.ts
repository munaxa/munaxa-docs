import type {
  CompanyMailCheck,
  CompanyMailOutcome,
  CompanyMailServer,
  CompanyMailTransport,
  OAuthConnection,
  OAuthMethodKey,
} from '../ports/company-mail.port';
import type { NotificationMessage } from '../ports/notification.port';

/**
 * A company mail transport a suite scripts: what the next sends answer, and what was sent.
 *
 * The real one is exercised by its own unit spec against a scripted `fetch`, DNS and SMTP session;
 * this one lets the delivery and settings paths be tested against the real database without any
 * network at all.
 */
export class FakeCompanyMailTransport implements CompanyMailTransport {
  readonly sent: { server: CompanyMailServer; message: NotificationMessage }[] = [];
  readonly verified: CompanyMailServer[] = [];
  outcome: CompanyMailOutcome = {
    accepted: true,
    providerMessageId: 'company-1',
    failureReason: null,
    failedOn: null,
    rotatedSecret: null,
  };
  check: CompanyMailCheck = { ok: true, failureReason: null, rotatedSecret: null };
  available: Record<OAuthMethodKey, boolean> = { MICROSOFT: true, GOOGLE: false };
  connection: OAuthConnection = { refreshToken: 'refresh-token-1', account: 'notify@company.test' };
  readonly exchanged: { method: OAuthMethodKey; code: string; codeVerifier: string }[] = [];

  send(server: CompanyMailServer, message: NotificationMessage): Promise<CompanyMailOutcome> {
    this.sent.push({ server, message });
    return Promise.resolve(this.outcome);
  }

  verify(server: CompanyMailServer): Promise<CompanyMailCheck> {
    this.verified.push(server);
    return Promise.resolve(this.check);
  }

  oauthAvailable(method: OAuthMethodKey): boolean {
    return this.available[method];
  }

  authorizationUrl(method: OAuthMethodKey, state: string, codeChallenge: string): string {
    return `https://sign-in.example.test/${method}?state=${state}&challenge=${codeChallenge}`;
  }

  exchangeCode(
    method: OAuthMethodKey,
    code: string,
    codeVerifier: string,
  ): Promise<OAuthConnection> {
    this.exchanged.push({ method, code, codeVerifier });
    return Promise.resolve(this.connection);
  }
}
