import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';

import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../core/config';
import { LOGGER, type Logger } from '../../core/observability/logger';
import {
  type OutboundHttpPort,
  type OutboundRequest,
  type OutboundResult,
} from '../../ports/outbound-http.port';

/**
 * The only outbound HTTP this product performs to a tenant-chosen address — 17 §6's SSRF row,
 * built.
 *
 * The reasoning is all in `ports/outbound-http.port.ts`; what is here is the enforcement, and two
 * details of it are worth reading rather than skimming.
 *
 * **The connection goes to the address that was checked.** `fetch` given a hostname resolves it
 * again inside the stack, so a name that answered `93.184.216.34` to our check may answer
 * `127.0.0.1` to the socket — a DNS rebind, and the reason "resolve, validate, then fetch by name"
 * is a control that does not control anything. So the request keeps the **hostname** and is given
 * a lookup that can only answer with the **checked address** ({@link pinnedRequest}): the socket
 * goes where the check looked, while the `Host` header, TLS's SNI and the certificate check all
 * use the name. Requesting the literal address instead would make TLS verify the certificate
 * against the address, which a certificate for the name does not cover. That is what closes the
 * window rather than narrowing it.
 *
 * **A refusal names the rule, never the resolution.** An administrator whose endpoint is refused
 * is told "host not on this deployment's outbound allow-list"; they are not told which address it
 * resolved to, because that turns a refusal into a DNS oracle for the network the server sits in.
 */
@Injectable()
export class AllowListedHttpAdapter implements OutboundHttpPort {
  private readonly allowList: readonly string[];

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
    private readonly transport: OutboundTransport = pinnedRequest,
    private readonly resolve: (host: string) => Promise<readonly string[]> = defaultResolve,
  ) {
    this.allowList = config.outbound.allowList;
    this.allowInsecure = config.outbound.allowInsecure;
    this.maxResponseBytes = config.outbound.maxResponseBytes;
  }

  private readonly allowInsecure: boolean;
  private readonly maxResponseBytes: number;

  async permits(url: string): Promise<{ allowed: boolean; reason: string | null }> {
    const verdict = await this.check(url);
    return verdict.ok
      ? { allowed: true, reason: null }
      : { allowed: false, reason: verdict.reason };
  }

  async send(request: OutboundRequest): Promise<OutboundResult> {
    const startedAt = Date.now();
    const verdict = await this.check(request.url);
    if (!verdict.ok) {
      // No socket was opened, so this is policy rather than a failure of the receiver's. The
      // caller tells them apart by `kind` and reports them differently.
      return {
        ok: false,
        failure: { kind: 'REFUSED', reason: verdict.reason, durationMs: Date.now() - startedAt },
      };
    }

    const abort = new AbortController();
    const timer = setTimeout(() => {
      abort.abort();
    }, request.timeoutMs);

    try {
      // A 3xx is not followed (the transport never follows one): a permitted host answering
      // `302 http://169.254.169.254/` would otherwise carry the request past every check above. It
      // reaches the caller as an ordinary unsuccessful status.
      const response = await this.transport({
        url: verdict.url,
        address: verdict.address,
        method: request.method,
        headers: request.headers ?? {},
        ...(request.body !== undefined && { body: request.body }),
        signal: abort.signal,
        maxResponseBytes: this.maxResponseBytes,
      });

      return {
        ok: true,
        response: {
          status: response.status,
          body: response.body.slice(0, this.maxResponseBytes),
          durationMs: Date.now() - startedAt,
        },
      };
    } catch (error) {
      const timedOut = abort.signal.aborted;
      this.logger.warn('An outbound request failed', {
        host: verdict.url.host,
        reason: timedOut ? 'timeout' : 'network',
      });
      return {
        ok: false,
        failure: {
          kind: timedOut ? 'TIMEOUT' : 'NETWORK',
          // The message, never the body: a receiver's error page may echo whatever we sent it.
          reason: timedOut
            ? `No response within ${request.timeoutMs}ms.`
            : errorMessage(error).slice(0, 200),
          durationMs: Date.now() - startedAt,
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Scheme, then allow-list, then every resolved address. Each closes a bypass for the last. */
  private async check(
    raw: string,
  ): Promise<{ ok: true; url: URL; address: string } | { ok: false; reason: string }> {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return { ok: false, reason: 'That is not a URL.' };
    }

    if (url.protocol !== 'https:' && !(this.allowInsecure && url.protocol === 'http:')) {
      return { ok: false, reason: 'Only https URLs are fetched.' };
    }
    // Credentials in the URL are refused rather than stripped: `https://user:pass@allowed.example`
    // is somebody putting a secret somewhere it will be logged, and silently removing it would
    // send a request they did not intend.
    if (url.username !== '' || url.password !== '') {
      return { ok: false, reason: 'A URL may not carry credentials.' };
    }

    const host = url.hostname.toLowerCase();
    if (!this.allowed(host)) {
      return {
        ok: false,
        reason: 'That host is not on this deployment’s outbound allow-list.',
      };
    }

    const addresses = isIP(host) ? [host] : await this.resolveSafely(host);
    if (addresses.length === 0) {
      return { ok: false, reason: 'That host does not resolve.' };
    }
    // **Every** answer, not the first: a name resolving to one public and one private address is
    // the rebinding attack pre-assembled, and picking whichever came back first is a coin toss.
    const forbidden = addresses.find((address) => !isPublicAddress(address));
    if (forbidden !== undefined) {
      return { ok: false, reason: 'That host resolves to an address that is not reachable.' };
    }

    return { ok: true, url, address: addresses[0] ?? '' };
  }

  /**
   * Exact host, or a subdomain of an entry written with a leading dot.
   *
   * `.example.com` permits `hooks.example.com` and not `example.com.evil.net`; `example.com`
   * permits only itself. A bare suffix match would let the second through, which is the same
   * label-boundary mistake `domainMatches` refuses in the federation path.
   */
  private allowed(host: string): boolean {
    return this.allowList.some((entry) =>
      entry.startsWith('.') ? host.endsWith(entry) || host === entry.slice(1) : host === entry,
    );
  }

  private async resolveSafely(host: string): Promise<readonly string[]> {
    try {
      return await this.resolve(host);
    } catch {
      return [];
    }
  }
}

/** One request to an already-checked URL, connected to the address the check approved. */
export interface PinnedRequest {
  /** The URL as checked: its hostname is what TLS verifies and what `Host` carries. */
  readonly url: URL;
  /** The checked address. The socket connects here and nowhere else. */
  readonly address: string;
  readonly method: 'GET' | 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal: AbortSignal;
  /** Bytes kept from the response body; the rest is read and discarded. */
  readonly maxResponseBytes: number;
}

export type OutboundTransport = (
  request: PinnedRequest,
) => Promise<{ readonly status: number; readonly body: string }>;

/**
 * Sent when the caller names no User-Agent. `fetch` sent `node` on every request and `node:https`
 * sends nothing, and a receiver behind a WAF or a CDN may refuse a request that carries none; this
 * one also tells the receiver's operator which product is calling.
 */
export const DEFAULT_USER_AGENT = 'munaxa-docs';

/**
 * The network half of the adapter: `node:https` (or `node:http` where a development deployment
 * permits it), with a `lookup` that answers only with the checked address.
 *
 * The hostname stays in the request, so Node sends it as SNI and verifies the certificate against
 * it with its default checks; nothing here relaxes certificate verification. The lookup ignores
 * the name it is asked about, so DNS is never consulted again between the check and the connect.
 * Redirects are not followed: this makes exactly one request.
 */
export function pinnedRequest(request: PinnedRequest): Promise<{ status: number; body: string }> {
  const family = isIP(request.address);
  const pinned: LookupFunction = (_hostname, options, callback) => {
    if (options.all) {
      callback(null, [{ address: request.address, family }]);
    } else {
      callback(null, request.address, family);
    }
  };
  const send = request.url.protocol === 'https:' ? httpsRequest : httpRequest;

  return new Promise((resolve, reject) => {
    const outgoing = send(
      request.url,
      {
        method: request.method,
        headers: outgoingHeaders(request),
        lookup: pinned,
        signal: request.signal,
      },
      (response) => {
        const kept: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          if (size < request.maxResponseBytes) {
            kept.push(chunk);
            size += chunk.length;
          }
        });
        response.on('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(kept).toString('utf8'),
          });
        });
        response.on('error', reject);
      },
    );
    outgoing.on('error', reject);
    outgoing.end(request.body);
  });
}

function outgoingHeaders(request: PinnedRequest): Record<string, string> {
  const named = (name: string) =>
    Object.keys(request.headers).some((header) => header.toLowerCase() === name);
  return {
    ...(!named('user-agent') && { 'user-agent': DEFAULT_USER_AGENT }),
    ...request.headers,
    // A length rather than chunked encoding, as `fetch` sent a string body.
    ...(request.body !== undefined && {
      'content-length': String(Buffer.byteLength(request.body)),
    }),
  };
}

async function defaultResolve(host: string): Promise<readonly string[]> {
  const answers = await lookup(host, { all: true, verbatim: true });
  return answers.map((answer) => answer.address);
}

/**
 * Everything an internal service could be listening on, refused.
 *
 * Written out rather than pulled from a library because there is no library in this lockfile that
 * does it, and because the list is short, stable and worth reading in the file that depends on it.
 * IPv4-mapped IPv6 (`::ffff:127.0.0.1`) is unwrapped first — it is the same address wearing a
 * different notation, and a check that misses it is a check with a hole in exactly the shape of
 * the attack.
 */
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    return isPublicIpv4(address.split('.').map(Number));
  }
  if (isIP(address) === 6) {
    const bytes = ipv6Bytes(address);
    return bytes !== null && isPublicIpv6(bytes);
  }
  return false;
}

function isPublicIpv4(octets: readonly number[]): boolean {
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }
  const a = octets[0] ?? -1;
  const b = octets[1] ?? -1;
  const c = octets[2] ?? -1;
  if (a === 0 || a === 10 || a === 127) {
    return false;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return false;
  }
  if (a === 192 && b === 168) {
    return false;
  }
  // Carrier-grade NAT, link-local — `169.254.169.254` is the cloud metadata service and is the
  // single most valuable target an SSRF has.
  if (a === 100 && b >= 64 && b <= 127) {
    return false;
  }
  if (a === 169 && b === 254) {
    return false;
  }
  // IETF protocol assignments (192.0.0.0/24) and benchmarking (198.18.0.0/15) — 20 Dec 2026 review L-1.
  if (a === 192 && b === 0 && c === 0) {
    return false;
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return false;
  }
  // Multicast, broadcast and the reserved top of the space.
  if (a >= 224) {
    return false;
  }
  return true;
}

/**
 * An IPv6 address is judged by its bytes, never by its spelling (20 Dec 2026 review L-1): every form
 * that carries an IPv4 address — mapped `::ffff:0:0/96` in dotted *or* hex form, the deprecated
 * compatible `::/96`, NAT64 `64:ff9b::/96` and `64:ff9b:1::/48`, 6to4 `2002::/16` — is judged as that
 * IPv4 address, so `::ffff:7f00:1` is loopback however it is written.
 */
function isPublicIpv6(bytes: readonly number[]): boolean {
  const at = (index: number): number => bytes[index] ?? 0;
  const zeros = (from: number, to: number): boolean => bytes.slice(from, to).every((b) => b === 0);
  const embedded = (from: number): number[] => bytes.slice(from, from + 4);
  // ::ffff:a.b.c.d (mapped) and ::a.b.c.d (compatible; also covers :: and ::1).
  if (zeros(0, 10) && ((at(10) === 0xff && at(11) === 0xff) || (at(10) === 0 && at(11) === 0))) {
    return isPublicIpv4(embedded(12));
  }
  // 64:ff9b::/96 (NAT64) and 64:ff9b:1::/48 (local-use NAT64).
  if (at(0) === 0x00 && at(1) === 0x64 && at(2) === 0xff && at(3) === 0x9b) {
    return zeros(4, 12) ? isPublicIpv4(embedded(12)) : false;
  }
  // 2002::/16, 6to4: the IPv4 address is bytes 2..5.
  if (at(0) === 0x20 && at(1) === 0x02) {
    return isPublicIpv4(embedded(2));
  }
  // fc00::/7 unique-local, fe80::/10 link-local, fec0::/10 site-local, ff00::/8 multicast.
  if ((at(0) & 0xfe) === 0xfc || (at(0) === 0xfe && (at(1) & 0x80) === 0x80) || at(0) === 0xff) {
    return false;
  }
  // 100::/64 discard-only and 2001:db8::/32 documentation.
  if (
    (at(0) === 0x01 && at(1) === 0x00 && zeros(2, 8)) ||
    (at(0) === 0x20 && at(1) === 0x01 && at(2) === 0x0d && at(3) === 0xb8)
  ) {
    return false;
  }
  return true;
}

/** Sixteen bytes, or null. The input has already passed `isIP(...) === 6`. */
function ipv6Bytes(address: string): number[] | null {
  let text = address.toLowerCase();
  const zone = text.indexOf('%');
  if (zone !== -1) {
    text = text.slice(0, zone);
  }
  let tail: number[] = [];
  const lastColon = text.lastIndexOf(':');
  if (text.slice(lastColon + 1).includes('.')) {
    tail = text
      .slice(lastColon + 1)
      .split('.')
      .map(Number);
    if (tail.length !== 4 || tail.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
      return null;
    }
    text = `${text.slice(0, lastColon + 1)}0:0`;
  }
  const halves = text.split('::');
  if (halves.length > 2) {
    return null;
  }
  const groups = (part: string | undefined): string[] =>
    part === undefined || part === '' ? [] : part.split(':');
  const head = groups(halves[0]);
  const rest = groups(halves[1]);
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (fill < 0) {
    return null;
  }
  const all = [...head, ...Array<string>(fill).fill('0'), ...rest];
  if (all.length !== 8 || all.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) {
    return null;
  }
  const bytes = all.flatMap((g) => {
    const value = parseInt(g, 16);
    return [value >> 8, value & 0xff];
  });
  if (tail.length === 4) {
    bytes.splice(12, 4, ...tail);
  }
  return bytes;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown';
}
