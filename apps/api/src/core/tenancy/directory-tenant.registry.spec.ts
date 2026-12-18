import { describe, expect, it, vi } from 'vitest';

import { DirectoryTenantRegistry } from './directory-tenant.registry';
import type { DirectoryStatus, DirectoryTenant, TenantDirectory } from './tenant-directory';
import type { TenantCatalogue } from './tenant-placement';

const catalogue: TenantCatalogue = {
  defaults: {
    databaseUrlTemplate: 'postgresql://edms_app:pw@db.test:5432/docs_{slug}',
    storage: { driver: 'S3', container: 'munaxa-docs', prefixTemplate: '{slug}' },
    search: { indexTemplate: 'docs-{slug}' },
  },
  tenants: [{ id: '00000000-0000-4000-8000-000000000001', slug: 'munaxa-group' }],
};

const acme: DirectoryTenant = {
  id: '00000000-0000-4000-8000-0000000000aa',
  slug: 'acme',
  name: 'Acme',
  organisation: 'acme-org',
  status: 'ACTIVE',
};

class FakeDirectory implements TenantDirectory {
  rows: DirectoryTenant[] = [];
  reads = 0;
  failing = false;
  list(statuses: readonly DirectoryStatus[]): Promise<readonly DirectoryTenant[]> {
    this.reads += 1;
    if (this.failing) return Promise.reject(new Error('down'));
    return Promise.resolve(this.rows.filter((row) => statuses.includes(row.status)));
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

function registry(
  directory: FakeDirectory,
  at = { now: 0 },
  statuses: DirectoryStatus[] = ['ACTIVE'],
) {
  const warn = vi.fn();
  return {
    warn,
    at,
    registry: new DirectoryTenantRegistry(catalogue, directory, {
      statuses,
      now: () => at.now,
      warn,
    }),
  };
}

describe('DirectoryTenantRegistry', () => {
  it('serves the catalogue and the directory, placed by the catalogue templates', async () => {
    const directory = new FakeDirectory();
    directory.rows = [acme];
    const { registry: tenants } = registry(directory);
    const placement = await tenants.bySlug('ACME');
    expect(placement?.id).toBe(acme.id);
    expect(placement?.database.url).toBe('postgresql://edms_app:pw@db.test:5432/docs_acme');
    expect(placement?.storage.prefix).toBe('acme');
    expect(placement?.search.index).toBe('docs-acme');
    expect((await tenants.all()).map((p) => p.slug)).toEqual(['munaxa-group', 'acme']);
    expect(await tenants.cloudTenant(acme.id)).toMatchObject({ organisation: 'acme-org' });
    expect(await tenants.cloudTenant('00000000-0000-4000-8000-000000000001')).toBeNull();
  });

  it('learns a new tenant without a restart, and reads at most every few seconds on a miss', async () => {
    const directory = new FakeDirectory();
    const { registry: tenants, at } = registry(directory);
    expect(await tenants.bySlug('acme')).toBeNull();
    const reads = directory.reads;
    directory.rows = [acme];
    at.now = 1_000;
    expect(await tenants.bySlug('acme')).toBeNull(); // within the miss window: no read
    expect(directory.reads).toBe(reads);
    at.now = 6_000;
    expect((await tenants.bySlug('acme'))?.id).toBe(acme.id);
  });

  it('serves only the statuses it is given: the API never sees a tenant still being made', async () => {
    const directory = new FakeDirectory();
    directory.rows = [{ ...acme, status: 'PROVISIONING' }];
    expect(await registry(directory).registry.bySlug('acme')).toBeNull();
    expect(
      (await registry(directory, { now: 0 }, ['ACTIVE', 'PROVISIONING']).registry.bySlug('acme'))
        ?.id,
    ).toBe(acme.id);
  });

  it('never lets a directory row take a catalogue tenant’s slug or id', async () => {
    const directory = new FakeDirectory();
    directory.rows = [
      { ...acme, slug: 'munaxa-group' },
      { ...acme, id: '00000000-0000-4000-8000-000000000001', slug: 'other' },
    ];
    const { registry: tenants } = registry(directory);
    expect((await tenants.all()).map((p) => p.slug)).toEqual(['munaxa-group']);
    expect(await tenants.cloudTenant('00000000-0000-4000-8000-000000000001')).toBeNull();
  });

  it('keeps the last good answer when the directory cannot be read', async () => {
    const directory = new FakeDirectory();
    directory.rows = [acme];
    const { registry: tenants, at, warn } = registry(directory);
    expect((await tenants.bySlug('acme'))?.id).toBe(acme.id);
    directory.failing = true;
    at.now = 60_000;
    expect((await tenants.bySlug('acme'))?.id).toBe(acme.id);
    expect(warn).toHaveBeenCalled();
  });

  it('serves the catalogue alone when the directory was never readable', async () => {
    const directory = new FakeDirectory();
    directory.failing = true;
    const { registry: tenants } = registry(directory);
    expect((await tenants.all()).map((p) => p.slug)).toEqual(['munaxa-group']);
  });

  it('leaves out only the row that cannot be placed beside the others (review L-4)', async () => {
    const directory = new FakeDirectory();
    // A second row with the same slug would share a database: only it is refused.
    directory.rows = [acme, { ...acme, id: '00000000-0000-4000-8000-0000000000bb' }];
    const { registry: tenants, warn } = registry(directory);
    expect((await tenants.all()).map((p) => p.id)).toEqual([
      '00000000-0000-4000-8000-000000000001',
      acme.id,
    ]);
    expect(warn).toHaveBeenCalledWith(
      'A cloud tenant directory row could not be placed',
      expect.objectContaining({ tenantId: '00000000-0000-4000-8000-0000000000bb' }),
    );
  });

  it('stops serving directory tenants after five minutes without a good read (review L-3)', async () => {
    const directory = new FakeDirectory();
    directory.rows = [acme];
    const { registry: tenants, at } = registry(directory);
    expect((await tenants.bySlug('acme'))?.id).toBe(acme.id);
    directory.failing = true;
    at.now = 4 * 60_000;
    expect((await tenants.bySlug('acme'))?.id).toBe(acme.id);
    at.now = 6 * 60_000;
    expect(await tenants.bySlug('acme')).toBeNull();
    expect((await tenants.all()).map((p) => p.slug)).toEqual(['munaxa-group']);
    directory.failing = false;
    at.now = 7 * 60_000;
    expect((await tenants.bySlug('acme'))?.id).toBe(acme.id);
  });
});
