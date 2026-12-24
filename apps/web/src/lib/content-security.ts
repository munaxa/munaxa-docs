/**
 * The Content-Security-Policy of every screen, with a fresh nonce per request.
 *
 * The middleware puts this policy on the request (Next.js reads the nonce from it and adds it to
 * its own inline scripts) and on the response (the browser enforces it). A `<script>` that an
 * attacker manages to inject carries no nonce, so it does not run; `'strict-dynamic'` lets the
 * scripts that do carry it load the chunks they need.
 *
 * The browser talks to this origin, and to one more place only: the storage that a presigned
 * upload target names (S3 in the cloud, the API's local transfer route in development). Those
 * origins come from `CONTENT_SECURITY_EXTRA_ORIGINS` (space-separated), so a policy never has to
 * be widened to a whole cloud provider's domain.
 *
 * `form-action` is left out on purpose: signing in with a company's own provider is a form post that
 * the server answers with a redirect to that provider (Microsoft, Google, …), and a browser applies
 * `form-action` to that redirect too.
 *
 * Known limit (Next 15.5): a "not found" answer is rendered without the nonce, so its scripts do
 * not run; the page still shows, and its links work.
 */

export const EXTRA_ORIGINS_ENV = 'CONTENT_SECURITY_EXTRA_ORIGINS';

/** Only `http(s)://host[:port]` origins are accepted; anything else is dropped, never widened. */
const ORIGIN = /^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i;

export const extraOrigins = (raw: string | undefined): readonly string[] =>
  (raw ?? '')
    .split(/\s+/)
    .map((value) => value.trim().replace(/\/$/, ''))
    .filter((value) => ORIGIN.test(value));

export const pageContentSecurityPolicy = ({
  nonce,
  production,
  origins,
}: {
  readonly nonce: string;
  readonly production: boolean;
  readonly origins: readonly string[];
}): string => {
  // Outside production the API runs on another local port and takes uploads itself.
  const local = production ? [] : ['http://localhost:*', 'http://127.0.0.1:*'];
  const all = [...origins, ...local];
  const extra = all.length === 0 ? '' : ` ${all.join(' ')}`;
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${production ? '' : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${extra}`,
    "font-src 'self' data:",
    `connect-src 'self'${extra}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "manifest-src 'self'",
    ...(production ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
};

/** A fresh, unguessable nonce: 128 random bits, base64. */
export const freshNonce = (): string => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
};
