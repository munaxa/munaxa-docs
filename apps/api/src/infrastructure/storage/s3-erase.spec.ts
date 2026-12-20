import { describe, expect, it } from 'vitest';

import { StorageUnavailableError } from '../../core/errors/application-errors';
import { isErasablePrefix } from '../../ports/storage.port';
import { S3StorageAdapter } from './s3.adapter';

/**
 * Erasing a cancelled customer's files (20 Dec 2026): every version of every object under their
 * prefix, across pages, and nothing outside it.
 */

const NOW = new Date('2026-12-20T12:00:00.000Z');

interface Call {
  readonly method: string;
  readonly url: URL;
}

function store(
  pages: readonly string[],
  status = 200,
): { adapter: S3StorageAdapter; calls: Call[] } {
  const calls: Call[] = [];
  let page = 0;
  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init?.method ?? 'GET';
    calls.push({ method, url });
    if (method === 'GET' && url.searchParams.has('versions')) {
      if (status !== 200) return Promise.resolve(new Response('<Error/>', { status }));
      return Promise.resolve(new Response(pages[page++] ?? '<ListVersionsResult/>'));
    }
    if (method === 'GET') {
      return Promise.resolve(
        new Response(
          '<ListBucketResult><Contents><Key>acme/a.pdf</Key></Contents><IsTruncated>false</IsTruncated></ListBucketResult>',
        ),
      );
    }
    return Promise.resolve(new Response(null, { status: 204 }));
  };
  const adapter = new S3StorageAdapter({
    driver: 'S3',
    bucket: 'edms-test',
    region: 'eu-central-1',
    endpoint: 'https://s3.eu-central-1.amazonaws.com',
    forcePathStyle: false,
    credentials: { accessKeyId: 'AKIA-TEST', secretAccessKey: 'secret' },
    now: () => NOW,
    fetch,
  });
  return { adapter, calls };
}

const version = (key: string, id: string): string =>
  `<Version><Key>${key}</Key><VersionId>${id}</VersionId><IsLatest>true</IsLatest></Version>`;
const marker = (key: string, id: string): string =>
  `<DeleteMarker><Key>${key}</Key><VersionId>${id}</VersionId></DeleteMarker>`;

describe('S3StorageAdapter.erasePrefix', () => {
  it('erases every version and delete marker under the prefix, page by page', async () => {
    const { adapter, calls } = store([
      `<ListVersionsResult><IsTruncated>true</IsTruncated><NextKeyMarker>acme/b.pdf</NextKeyMarker><NextVersionIdMarker>v2</NextVersionIdMarker>${version('acme/a.pdf', 'v1')}${marker('acme/a.pdf', 'm1')}</ListVersionsResult>`,
      `<ListVersionsResult><IsTruncated>false</IsTruncated>${version('acme/b &amp; c.pdf', 'v2')}${version('acmeco/x.pdf', 'v9')}</ListVersionsResult>`,
    ]);

    expect(await adapter.erasePrefix('acme/')).toBe(3);

    const deletes = calls.filter((call) => call.method === 'DELETE');
    expect(
      deletes.map((call) => [
        decodeURIComponent(call.url.pathname),
        call.url.searchParams.get('versionId'),
      ]),
    ).toEqual([
      ['/acme/a.pdf', 'v1'],
      ['/acme/a.pdf', 'm1'],
      ['/acme/b & c.pdf', 'v2'],
    ]);
    const lists = calls.filter((call) => call.method === 'GET');
    expect(lists[0]!.url.searchParams.get('prefix')).toBe('acme/');
    expect(lists[1]!.url.searchParams.get('key-marker')).toBe('acme/b.pdf');
    expect(lists[1]!.url.searchParams.get('version-id-marker')).toBe('v2');
  });

  it('erases plainly where the store keeps no versions', async () => {
    const { adapter, calls } = store([], 501);
    expect(await adapter.erasePrefix('acme/')).toBe(1);
    expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
  });

  it('refuses anything but a tenant prefix', async () => {
    const { adapter, calls } = store([]);
    for (const prefix of ['', '/', 'acme', '../acme/', 'acme/../', 'a//', '/acme/']) {
      await expect(adapter.erasePrefix(prefix)).rejects.toBeInstanceOf(StorageUnavailableError);
    }
    expect(calls).toHaveLength(0);
  });
});

describe('isErasablePrefix', () => {
  it('takes one tenant folder', () => {
    expect(isErasablePrefix('acme/')).toBe(true);
    expect(isErasablePrefix('tenants/acme/')).toBe(true);
    expect(isErasablePrefix('acme')).toBe(false);
    expect(isErasablePrefix('./')).toBe(false);
  });
});
