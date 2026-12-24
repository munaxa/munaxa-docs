import { describe, expect, it } from 'vitest';

import { extraOrigins, freshNonce, pageContentSecurityPolicy } from './content-security';

const directive = (policy: string, name: string): string | undefined =>
  policy.split('; ').find((part) => part === name || part.startsWith(`${name} `));

describe('the page Content-Security-Policy', () => {
  const policy = pageContentSecurityPolicy({
    nonce: 'abc123',
    production: true,
    origins: ['https://docs-files.s3.eu-central-1.amazonaws.com'],
  });

  it('runs only scripts that carry this request’s nonce', () => {
    expect(directive(policy, 'script-src')).toBe(
      "script-src 'self' 'nonce-abc123' 'strict-dynamic'",
    );
    expect(policy).not.toContain("'unsafe-inline' 'nonce");
    expect(directive(policy, 'script-src')).not.toContain('unsafe-eval');
  });

  it('cannot be framed and loads no plugins', () => {
    expect(directive(policy, 'frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(directive(policy, 'object-src')).toBe("object-src 'none'");
    expect(directive(policy, 'base-uri')).toBe("base-uri 'none'");
  });

  it('lets the browser reach the storage an upload target names, and nothing else', () => {
    expect(directive(policy, 'connect-src')).toBe(
      "connect-src 'self' https://docs-files.s3.eu-central-1.amazonaws.com",
    );
  });

  it('allows eval only outside production (the development overlay needs it)', () => {
    const development = pageContentSecurityPolicy({ nonce: 'n', production: false, origins: [] });
    expect(directive(development, 'script-src')).toContain("'unsafe-eval'");
    expect(directive(development, 'connect-src')).toBe(
      "connect-src 'self' http://localhost:* http://127.0.0.1:*",
    );
    expect(development).not.toContain('upgrade-insecure-requests');
  });
});

describe('extra origins', () => {
  it('keeps plain origins and drops anything that would widen the policy', () => {
    expect(
      extraOrigins(
        " https://a.example.test/  http://127.0.0.1:3001 * https://*.amazonaws.com 'unsafe-inline' data: https://b.example.test/path",
      ),
    ).toEqual(['https://a.example.test', 'http://127.0.0.1:3001']);
  });

  it('is empty when unset', () => {
    expect(extraOrigins(undefined)).toEqual([]);
  });
});

describe('the nonce', () => {
  it('is fresh every time and carries 128 bits', () => {
    const first = freshNonce();
    expect(first).not.toBe(freshNonce());
    expect(atob(first)).toHaveLength(16);
  });
});
