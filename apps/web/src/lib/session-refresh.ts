import { isIP } from 'node:net';

import { API_PREFIX } from '@edms/contracts';
import { CLIENT_ADDRESS_HEADER, CLIENT_ADDRESS_STAMPED_ENV } from '@edms/utils/proxy-trust';

/**
 * Renewing a session whose access token has run out — walkthrough 19 Dec 2026, H-3.
 *
 * The access token lives about fifteen minutes and its cookie expires with it. The rotating refresh
 * token (`17-security-architecture.md`: "short access token, rotating refresh token") was stored at
 * sign-in and then only ever read by sign-out, so everybody was sent to the sign-in page fifteen
 * minutes after signing in, whatever they were doing. This is the missing half: the middleware calls
 * it when the access cookie is gone and a refresh cookie is still there, and writes the new pair.
 *
 * It runs in the middleware, so it cannot use `next/headers`; the caller hands it the request's
 * own values. `null` means "no renewal" — the caller then does what it did before.
 */
export interface RefreshedSession {
  readonly accessToken: string;
  readonly accessTokenExpiresAt: string;
  readonly refreshToken: string;
  readonly refreshTokenExpiresAt: string;
}

export async function refreshSession(input: {
  refreshToken: string;
  tenant: string | undefined;
  userAgent: string | null;
  stampedAddress: string | null;
}): Promise<RefreshedSession | null> {
  const base = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (input.userAgent) {
    headers['User-Agent'] = input.userAgent;
  }
  // The same rule `client-address.ts` follows for sign-in: only an address `server.mjs` stamped
  // itself is passed on, so the API's audit and rate limits see the person, not the web server.
  const address = input.stampedAddress?.trim();
  if (process.env[CLIENT_ADDRESS_STAMPED_ENV] === '1' && address && isIP(address) !== 0) {
    headers['X-Forwarded-For'] = address;
  }

  try {
    const response = await fetch(`${base}/${API_PREFIX}/auth/refresh`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        refreshToken: input.refreshToken,
        ...(input.tenant ? { tenant: input.tenant } : {}),
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as Partial<RefreshedSession>;
    if (
      typeof body.accessToken !== 'string' ||
      typeof body.refreshToken !== 'string' ||
      typeof body.accessTokenExpiresAt !== 'string' ||
      typeof body.refreshTokenExpiresAt !== 'string'
    ) {
      return null;
    }
    return body as RefreshedSession;
  } catch {
    return null;
  }
}

export { CLIENT_ADDRESS_HEADER };
