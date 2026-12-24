import { type NextRequest, NextResponse } from 'next/server';

import {
  EXTRA_ORIGINS_ENV,
  extraOrigins,
  freshNonce,
  pageContentSecurityPolicy,
} from './lib/content-security';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE, TENANT_COOKIE } from './lib/session';
import { CLIENT_ADDRESS_HEADER, refreshSession } from './lib/session-refresh';

const CSP_HEADER = 'content-security-policy';

/**
 * Lets the request through with this request's Content-Security-Policy on it (so Next.js nonces
 * its own scripts) and on the answer (so the browser enforces it).
 */
function pass(headers: Headers, policy: string): NextResponse {
  headers.set(CSP_HEADER, policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set(CSP_HEADER, policy);
  return response;
}

/** Mirrors `REQUEST_PATH_HEADER` in `lib/session-check.ts` (that module is server-only). */
const REQUEST_PATH_HEADER = 'x-edms-request-path';

/**
 * The edge guard.
 *
 * It answers one question — is there a session at all — and defers every other decision to
 * the API. Middleware cannot verify a signature cheaply and must not try: a client-side
 * "permission check" that decides what a user may see is a suggestion, and the server is the
 * only place a permission is decided (`docs/architecture/08-permission-model.md` §1).
 */
// `/auth/federation`: the browser returns there from Munaxa Identity before it has a session.
const PUBLIC_PATHS = ['/login', '/forgot-password', '/mfa', '/auth/federation/'];

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  const policy = pageContentSecurityPolicy({
    nonce: freshNonce(),
    production: process.env.NODE_ENV === 'production',
    origins: extraOrigins(process.env[EXTRA_ORIGINS_ENV]),
  });

  if (PUBLIC_PATHS.some((path) => pathname.startsWith(path))) {
    return pass(new Headers(request.headers), policy);
  }

  if (!request.cookies.get(ACCESS_TOKEN_COOKIE)) {
    // The access token ran out, the refresh token did not: renew instead of signing the person out
    // (walkthrough 19 Dec 2026, H-3). The new access token is put on this request too, so the page
    // being rendered right now already uses it.
    const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;
    if (refreshToken) {
      const renewed = await refreshSession({
        refreshToken,
        tenant: request.cookies.get(TENANT_COOKIE)?.value,
        userAgent: request.headers.get('user-agent'),
        stampedAddress: request.headers.get(CLIENT_ADDRESS_HEADER),
      });
      if (renewed) {
        request.cookies.set(ACCESS_TOKEN_COOKIE, renewed.accessToken);
        request.cookies.set(REFRESH_TOKEN_COOKIE, renewed.refreshToken);
        const response = pass(request.headers, policy);
        const shared = {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
        } as const;
        response.cookies.set(ACCESS_TOKEN_COOKIE, renewed.accessToken, {
          ...shared,
          expires: new Date(renewed.accessTokenExpiresAt),
        });
        response.cookies.set(REFRESH_TOKEN_COOKIE, renewed.refreshToken, {
          ...shared,
          expires: new Date(renewed.refreshTokenExpiresAt),
        });
        const tenant = request.cookies.get(TENANT_COOKIE)?.value;
        if (tenant) {
          response.cookies.set(TENANT_COOKIE, tenant, {
            ...shared,
            expires: new Date(renewed.refreshTokenExpiresAt),
          });
        }
        return response;
      }
    }
    const login = request.nextUrl.clone();
    login.pathname = '/login';
    // Where they were going, so signing in resumes it rather than dumping them on a dashboard.
    login.searchParams.set('next', pathname);
    return NextResponse.redirect(login);
  }

  // The page asked for, so a session refused while rendering it is renewed back to it rather than
  // to Home (19 Dec 2026, M-8). Set here, never taken from the browser: any incoming value is
  // overwritten.
  const forwarded = new Headers(request.headers);
  forwarded.set(REQUEST_PATH_HEADER, `${pathname}${request.nextUrl.search}`);
  return pass(forwarded, policy);
}

export const config = {
  // Node rather than the edge sandbox: renewing a session reads the same server-only settings
  // sign-in does (the stamped client address), and `node:net` validates it.
  runtime: 'nodejs',
  /*
   * `branding` is excluded for the same reason `_next/static` is: it is a static file, not a
   * screen.
   *
   * Middleware runs for `public/` assets too, so without this the logo on the sign-in card is a
   * request with no session cookie — and the guard above answers it with a redirect to `/login`.
   * The browser gets an HTML document where it asked for a PNG and renders a broken image, on the
   * one screen whose whole job is to say which product you are signing in to. Nothing in the
   * folder is privileged: it is the same artwork the marketing site serves.
   */
  matcher: ['/((?!_next/static|_next/image|branding|favicon.ico|api/health).*)'],
};
