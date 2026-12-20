import { describe, expect, it } from 'vitest';

import type { AppConfig } from '../../../core/config';
import type { CompanyMailServer } from '../../../ports/company-mail.port';
import type { NotificationMessage } from '../../../ports/notification.port';
import { SmtpError, type SmtpOptions, type SmtpSession } from '../smtp/smtp-session';
import {
  DefaultCompanyMailTransport,
  accountFromIdToken,
  isHostName,
  reasonOf,
} from './company-mail.transport';

const config = {
  mail: {
    timeoutMs: 5_000,
    smtp: { clientName: 'docs.example.test' },
    company: {
      sealingKey: 'k'.repeat(40),
      microsoft: { clientId: 'ms-client', clientSecret: 'ms-secret' },
      google: null,
      oauthRedirectUrl: 'https://docs.example.test/admin/company-email/connected',
    },
  },
} as unknown as AppConfig;

const smtpServer: CompanyMailServer = {
  method: 'SMTP',
  host: 'smtp.company.test',
  port: 587,
  security: 'STARTTLS',
  username: 'notify@company.test',
  secret: 'p4ssw0rd-secret',
  fromAddress: 'notify@company.test',
  fromName: 'Al Noor Trading',
  replyTo: 'hr@company.test',
};

const message: NotificationMessage = {
  idempotencyKey: 'message-1',
  recipient: { address: 'person@elsewhere.test', displayName: null, locale: 'en' },
  subject: 'Approval needed',
  bodyText: 'Please approve.',
  bodyHtml: null,
  metadata: {},
};

/** A session double that records what it was opened with and answers as scripted. */
function scriptedSessions(behaviour: () => Promise<void>): {
  opened: SmtpOptions[];
  open: (options: SmtpOptions) => SmtpSession;
} {
  const opened: SmtpOptions[] = [];
  return {
    opened,
    open: (options) => {
      opened.push(options);
      return {
        send: async () => {
          await behaviour();
          return { code: 250, text: '2.0.0 Ok: queued as ABC123' };
        },
        verify: behaviour,
      } as unknown as SmtpSession;
    },
  };
}

function transport(
  resolve: (host: string) => Promise<readonly string[]>,
  open: (options: SmtpOptions) => SmtpSession,
  fetchImpl: typeof fetch = () => Promise.reject(new Error('no network in this test')),
): DefaultCompanyMailTransport {
  return new DefaultCompanyMailTransport(config, fetchImpl, resolve, open, () => 1_000_000);
}

describe('company mail transport: where an SMTP server may be', () => {
  it('connects to the address it checked, with the name kept for TLS', async () => {
    const sessions = scriptedSessions(() => Promise.resolve());
    const outcome = await transport(() => Promise.resolve(['93.184.216.34']), sessions.open).send(
      smtpServer,
      message,
    );
    expect(outcome.accepted).toBe(true);
    expect(outcome.providerMessageId).toBe('ABC123');
    expect(sessions.opened[0]).toMatchObject({
      host: 'smtp.company.test',
      connectAddress: '93.184.216.34',
      rejectUnauthorized: true,
      security: 'STARTTLS',
    });
  });

  it.each([
    ['loopback', ['127.0.0.1']],
    ['private 10/8', ['10.0.4.2']],
    ['the cloud metadata address', ['169.254.169.254']],
    ['carrier NAT', ['100.64.0.1']],
    ['IPv6 loopback', ['::1']],
    ['IPv4-mapped loopback', ['::ffff:127.0.0.1']],
    ['one public and one private answer', ['93.184.216.34', '192.168.1.5']],
  ])('refuses a server that resolves to %s, before any socket opens', async (_name, addresses) => {
    const sessions = scriptedSessions(() => Promise.resolve());
    const outcome = await transport(() => Promise.resolve(addresses), sessions.open).send(
      smtpServer,
      message,
    );
    expect(outcome.accepted).toBe(false);
    expect(outcome.failedOn).toBe('SERVER');
    expect(outcome.failureReason).toContain('not on the public internet');
    // Never says what the name resolved to.
    for (const address of addresses) {
      expect(outcome.failureReason).not.toContain(address);
    }
    expect(sessions.opened).toHaveLength(0);
  });

  it('refuses a literal private address typed as the server', async () => {
    const sessions = scriptedSessions(() => Promise.resolve());
    const outcome = await transport(() => Promise.resolve([]), sessions.open).send(
      { ...smtpServer, host: '172.16.0.10' },
      message,
    );
    expect(outcome.accepted).toBe(false);
    expect(sessions.opened).toHaveLength(0);
  });

  it.each([25, 2525, 22, 6379])('refuses port %i', async (port) => {
    const sessions = scriptedSessions(() => Promise.resolve());
    const outcome = await transport(() => Promise.resolve(['93.184.216.34']), sessions.open).send(
      { ...smtpServer, port },
      message,
    );
    expect(outcome.accepted).toBe(false);
    expect(outcome.failureReason).toContain('587');
    expect(sessions.opened).toHaveLength(0);
  });

  it('refuses an unencrypted connection', async () => {
    const sessions = scriptedSessions(() => Promise.resolve());
    const outcome = await transport(() => Promise.resolve(['93.184.216.34']), sessions.open).send(
      { ...smtpServer, security: null },
      message,
    );
    expect(outcome.accepted).toBe(false);
    expect(sessions.opened).toHaveLength(0);
  });

  it.each(['smtp.company.test:25', 'smtp company', 'http://x', ''])(
    'refuses %j as a host name',
    (host) => {
      expect(isHostName(host)).toBe(false);
    },
  );
});

describe('company mail transport: whose failure it is', () => {
  it('a permanent refusal of the recipient is about the recipient', async () => {
    const sessions = scriptedSessions(() =>
      Promise.reject(new SmtpError('550 no such user', true, 550, 'RCPT TO')),
    );
    const outcome = await transport(() => Promise.resolve(['93.184.216.34']), sessions.open).send(
      smtpServer,
      message,
    );
    expect(outcome.failedOn).toBe('RECIPIENT');
  });

  it('a refused sign-in is the server, never a bounce', async () => {
    const sessions = scriptedSessions(() =>
      Promise.reject(new SmtpError('535 authentication failed', true, 535, 'AUTH PLAIN')),
    );
    const outcome = await transport(() => Promise.resolve(['93.184.216.34']), sessions.open).send(
      smtpServer,
      message,
    );
    expect(outcome.failedOn).toBe('SERVER');
  });

  it('never repeats the password, even if a server echoed it', () => {
    expect(reasonOf(new Error('535 bad password p4ssw0rd-secret'), 'p4ssw0rd-secret')).toBe(
      '535 bad password •••',
    );
  });
});

describe('company mail transport: Microsoft 365', () => {
  it('builds a sign-in link with PKCE, the fixed redirect and only the send-mail scope', () => {
    const url = new URL(
      transport(
        () => Promise.resolve([]),
        scriptedSessions(() => Promise.resolve()).open,
      ).authorizationUrl('MICROSOFT', 'state-1', 'challenge-1'),
    );
    expect(url.origin).toBe('https://login.microsoftonline.com');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBe('challenge-1');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://docs.example.test/admin/company-email/connected',
    );
    expect(url.searchParams.get('scope')).toBe(
      'openid email offline_access https://graph.microsoft.com/Mail.Send',
    );
  });

  it('is unavailable for Google until it is configured', () => {
    const subject = transport(
      () => Promise.resolve([]),
      scriptedSessions(() => Promise.resolve()).open,
    );
    expect(subject.oauthAvailable('MICROSOFT')).toBe(true);
    expect(subject.oauthAvailable('GOOGLE')).toBe(false);
  });

  it('refuses a sign-in that did not grant sending', async () => {
    const fetchImpl = (() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            access_token: 'a',
            refresh_token: 'r',
            scope: 'openid email',
            id_token: idToken({ preferred_username: 'notify@company.test' }),
          }),
          { status: 200 },
        ),
      )) as typeof fetch;
    await expect(
      transport(
        () => Promise.resolve([]),
        scriptedSessions(() => Promise.resolve()).open,
        fetchImpl,
      ).exchangeCode('MICROSOFT', 'code', 'verifier'),
    ).rejects.toThrow('Permission to send mail was not granted');
  });

  it('sends through Graph as the connected mailbox, refreshing the token first', async () => {
    const calls: { url: string; body: string }[] = [];
    const fetchImpl = ((url: string, init: RequestInit) => {
      calls.push({ url, body: typeof init.body === 'string' ? init.body : '' });
      if (url.includes('/token')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              access_token: 'access-1',
              refresh_token: 'rotated',
              expires_in: 3600,
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response(null, { status: 202 }));
    }) as unknown as typeof fetch;
    const outcome = await transport(
      () => Promise.resolve([]),
      scriptedSessions(() => Promise.resolve()).open,
      fetchImpl,
    ).send(
      { ...smtpServer, method: 'MICROSOFT', host: null, port: null, security: null, secret: 'r0' },
      message,
    );
    expect(outcome.accepted).toBe(true);
    expect(outcome.rotatedSecret).toBe('rotated');
    expect(calls[1]?.url).toBe('https://graph.microsoft.com/v1.0/me/sendMail');
    const sent = JSON.parse(calls[1]?.body ?? '{}') as {
      message: Record<string, unknown>;
      saveToSentItems: boolean;
    };
    // Sends as the signed-in mailbox itself, never a `from` taken from the id_token (review L-3).
    expect(sent.message).not.toHaveProperty('from');
    expect(sent.saveToSentItems).toBe(false);
  });

  it('treats any Graph refusal as the server', async () => {
    const fetchImpl = ((url: string) =>
      Promise.resolve(
        url.includes('/token')
          ? new Response(JSON.stringify({ access_token: 'a', expires_in: 3600 }), { status: 200 })
          : new Response(
              JSON.stringify({ error: { code: 'ErrorAccessDenied', message: 'Denied' } }),
              {
                status: 403,
              },
            ),
      )) as unknown as typeof fetch;
    const outcome = await transport(
      () => Promise.resolve([]),
      scriptedSessions(() => Promise.resolve()).open,
      fetchImpl,
    ).send({ ...smtpServer, method: 'MICROSOFT', secret: 'r1' }, message);
    expect(outcome.accepted).toBe(false);
    expect(outcome.failedOn).toBe('SERVER');
    expect(outcome.failureReason).toContain('Denied');
  });
});

describe('the signed-in mailbox', () => {
  it('Microsoft: reads preferred_username, lower-cased, never the unverified email claim', () => {
    expect(
      accountFromIdToken(
        'MICROSOFT',
        idToken({ preferred_username: 'Notify@Company.test', email: 'ceo@bank.test' }),
      ),
    ).toBe('notify@company.test');
    expect(accountFromIdToken('MICROSOFT', idToken({ email: 'ceo@bank.test' }))).toBeNull();
  });

  it('Google: reads email only when Google verified it', () => {
    expect(accountFromIdToken('GOOGLE', idToken({ email: 'a@b.test', email_verified: true }))).toBe(
      'a@b.test',
    );
    expect(
      accountFromIdToken('GOOGLE', idToken({ email: 'a@b.test', email_verified: false })),
    ).toBeNull();
    expect(accountFromIdToken('GOOGLE', idToken({ email: 'a@b.test' }))).toBeNull();
  });

  it('refuses something that is not an address', () => {
    expect(accountFromIdToken('MICROSOFT', idToken({ preferred_username: 'x <y@z>' }))).toBeNull();
    expect(accountFromIdToken('MICROSOFT', 'not-a-token')).toBeNull();
  });
});

function idToken(claims: Record<string, unknown>): string {
  const part = (value: unknown): string =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  return `${part({ alg: 'none' })}.${part(claims)}.signature`;
}

describe('server names (review L-1)', () => {
  it('refuses IPv6 literals and anything with a colon', () => {
    expect(isHostName('::ffff:7f00:1')).toBe(false);
    expect(isHostName('2001:4860::1')).toBe(false);
    expect(isHostName('smtp.company.test:25')).toBe(false);
    expect(isHostName('smtp.company.test')).toBe(true);
    expect(isHostName('203.0.113.7')).toBe(true);
  });
});
