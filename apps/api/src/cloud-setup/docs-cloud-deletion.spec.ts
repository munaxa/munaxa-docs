import { describe, expect, it } from 'vitest';

import {
  DELETION_ATTEMPTS,
  type CloudDeletionPorts,
  DocsCloudDeletion,
  type DeletionReport,
  type DeletionRequest,
  type DeletionTenant,
  type Drop,
  isDeletionRequest,
} from './docs-cloud-deletion';

/**
 * Carrying out Control's deletion of a cancelled customer's Docs data (20 Dec 2026): close, erase
 * the files, wait for every process to let go, drop the database, forget the customer, report.
 */

const TENANT = '019489f0-0000-7000-8000-0000000000a1';
const CATALOGUED = '019489f0-0000-7000-8000-0000000000c1';
const REQUEST: DeletionRequest = {
  id: '0a6f4c5e-1b2c-4d3e-8f90-123456789abc',
  tenantId: TENANT,
  approval: 'head.body.signature',
};
const DONE = { outcome: 'done', organisation: 'erased' };

class World {
  now = 0;
  rows = new Map<string, DeletionTenant>([
    [
      TENANT,
      {
        id: TENANT,
        slug: 'acme',
        status: 'ACTIVE',
        databaseClaimed: true,
        organisation: 'acme-org',
      },
    ],
  ]);
  databases = new Set(['acme']);
  objects = 3;
  inUse = false;
  failStorage = false;
  pending: DeletionRequest[] = [REQUEST];
  reports: [string, DeletionReport][] = [];
  steps: string[] = [];
  identity: { status: number; error?: string; body?: Record<string, unknown> } | null = {
    status: 200,
    body: { result: 'erased' },
  };
  closes: [string, string, string][] = [];

  ports(): CloudDeletionPorts {
    return {
      control: {
        pendingDeletions: () => Promise.resolve(this.pending),
        reportDeletion: (id, report) => {
          this.reports.push([id, report]);
          if (report.outcome === 'done') this.pending = [];
          return Promise.resolve(true);
        },
      },
      directory: {
        byId: (id) => Promise.resolve(this.rows.get(id) ?? null),
        closeTenant: (id) => {
          const row = this.rows.get(id);
          if (row) this.rows.set(id, { ...row, status: 'CLOSED' });
          this.steps.push('close');
          return Promise.resolve();
        },
        remove: (id) => {
          this.rows.delete(id);
          this.steps.push('remove');
          return Promise.resolve();
        },
      },
      databases: {
        drop: (tenant): Promise<Drop> => {
          if (this.inUse) return Promise.resolve('in-use');
          const had = this.databases.delete(tenant.slug);
          this.steps.push('drop');
          return Promise.resolve(had ? 'dropped' : 'absent');
        },
      },
      storage: {
        eraseTenant: () => {
          if (this.failStorage) return Promise.reject(new Error('S3 down'));
          const erased = this.objects;
          this.objects = 0;
          this.steps.push('erase');
          return Promise.resolve(erased);
        },
      },
      identity: {
        closeOrganisation: (organisation, deletion, approval) => {
          this.closes.push([organisation, deletion, approval]);
          if (this.identity?.status === 200) this.steps.push('identity');
          return Promise.resolve(
            this.identity === null ? null : { error: undefined, ...this.identity },
          );
        },
      },
      catalogued: (id) => id === CATALOGUED,
      reserved: (slug) => slug === 'postgres',
      releaseAfterMs: 180_000,
      now: () => this.now,
      log: () => undefined,
    };
  }
}

describe('DocsCloudDeletion', () => {
  it('closes and erases first, then drops the database once every process has let go', async () => {
    const world = new World();
    const deletion = new DocsCloudDeletion(world.ports());

    expect(await deletion.tick()).toBe(0);
    expect(world.rows.get(TENANT)?.status).toBe('CLOSED');
    expect(world.objects).toBe(0);
    expect(world.databases.has('acme')).toBe(true);

    world.now = 180_000;
    expect(await deletion.tick()).toBe(1);
    expect(world.databases.has('acme')).toBe(false);
    expect(world.rows.has(TENANT)).toBe(false);
    // Erased on every pass, and once more after the drop.
    expect(world.steps).toEqual(['close', 'erase', 'erase', 'drop', 'erase', 'identity', 'remove']);
    expect(world.closes).toEqual([['acme-org', REQUEST.id, REQUEST.approval]]);
    expect(world.reports).toEqual([[REQUEST.id, DONE]]);
  });

  it('reports done for a tenant already gone from the directory', async () => {
    const world = new World();
    world.rows.clear();
    await new DocsCloudDeletion(world.ports()).tick();
    expect(world.reports).toEqual([[REQUEST.id, { outcome: 'done' }]]);
  });

  it('never touches a tenant the catalogue names, and reports it once', async () => {
    const world = new World();
    world.pending = [{ ...REQUEST, tenantId: CATALOGUED }];
    const deletion = new DocsCloudDeletion(world.ports());
    await deletion.tick();
    await deletion.tick();
    expect(world.reports).toEqual([
      [REQUEST.id, { outcome: 'failed', reason: 'NOT_A_CLOUD_TENANT' }],
    ]);
    expect(world.steps).toEqual([]);
  });

  it('never touches a tenant whose short name names a reserved database', async () => {
    const world = new World();
    world.rows.set(TENANT, {
      id: TENANT,
      slug: 'postgres',
      status: 'ACTIVE',
      databaseClaimed: true,
      organisation: 'acme-org',
    });
    await new DocsCloudDeletion(world.ports()).tick();
    expect(world.reports).toEqual([[REQUEST.id, { outcome: 'failed', reason: 'RESERVED_TENANT' }]]);
    expect(world.steps).toEqual([]);
  });

  it('never drops a database an ACTIVE row did not claim', async () => {
    const world = new World();
    world.rows.set(TENANT, {
      id: TENANT,
      slug: 'acme',
      status: 'ACTIVE',
      databaseClaimed: false,
      organisation: 'acme-org',
    });
    await new DocsCloudDeletion(world.ports()).tick();
    expect(world.reports).toEqual([
      [REQUEST.id, { outcome: 'failed', reason: 'DATABASE_NOT_CLAIMED' }],
    ]);
    expect(world.databases.has('acme')).toBe(true);
  });

  it('skips the drop for a PROVISIONING row that never made its database', async () => {
    const world = new World();
    world.rows.set(TENANT, {
      id: TENANT,
      slug: 'acme',
      status: 'PROVISIONING',
      databaseClaimed: false,
      organisation: 'acme-org',
    });
    const deletion = new DocsCloudDeletion(world.ports());
    await deletion.tick();
    world.now = 180_000;
    await deletion.tick();
    expect(world.databases.has('acme')).toBe(true);
    expect(world.reports).toEqual([[REQUEST.id, DONE]]);
  });

  it('waits while the database is in use, and reports it once after many passes', async () => {
    const world = new World();
    world.inUse = true;
    const deletion = new DocsCloudDeletion(world.ports());
    world.now = 0;
    await deletion.tick();
    world.now = 180_000;
    for (let pass = 0; pass < DELETION_ATTEMPTS + 3; pass += 1) await deletion.tick();
    expect(world.reports).toEqual([[REQUEST.id, { outcome: 'failed', reason: 'DATABASE_IN_USE' }]]);
    expect(world.rows.get(TENANT)?.status).toBe('CLOSED');

    world.inUse = false;
    await deletion.tick();
    expect(world.reports.at(-1)).toEqual([REQUEST.id, DONE]);
    expect(world.rows.has(TENANT)).toBe(false);
  });

  it('keeps the row (and the name) while storage cannot be erased', async () => {
    const world = new World();
    world.failStorage = true;
    const deletion = new DocsCloudDeletion(world.ports());
    world.now = 180_000;
    for (let pass = 0; pass < DELETION_ATTEMPTS; pass += 1) await deletion.tick();
    expect(world.reports).toEqual([
      [REQUEST.id, { outcome: 'failed', reason: 'DELETION_UNAVAILABLE' }],
    ]);
    expect(world.rows.has(TENANT)).toBe(true);
    expect(world.databases.has('acme')).toBe(true);
  });
});

describe("the customer's sign-in organisation", () => {
  const ready = async (world: World): Promise<DocsCloudDeletion> => {
    const deletion = new DocsCloudDeletion(world.ports());
    await deletion.tick();
    world.now = 180_000;
    return deletion;
  };

  it('keeps the row, and its organisation key, while Identity cannot answer', async () => {
    const world = new World();
    world.identity = null;
    const deletion = await ready(world);
    for (let pass = 0; pass < DELETION_ATTEMPTS + 2; pass += 1) await deletion.tick();
    expect(world.reports).toEqual([
      [REQUEST.id, { outcome: 'failed', reason: 'IDENTITY_UNAVAILABLE' }],
    ]);
    expect(world.rows.has(TENANT)).toBe(true);

    world.identity = { status: 200, body: { result: 'left' } };
    await deletion.tick();
    expect(world.reports.at(-1)).toEqual([REQUEST.id, { outcome: 'done', organisation: 'left' }]);
    expect(world.rows.has(TENANT)).toBe(false);
  });

  it("goes on when the organisation is not Docs' to remove", async () => {
    const world = new World();
    world.identity = { status: 403, error: 'organisation_not_served' };
    await (await ready(world)).tick();
    expect(world.reports).toEqual([[REQUEST.id, { outcome: 'done', organisation: 'not-ours' }]]);
  });

  it("asks nothing of Identity without Control's signed deletion, and says so", async () => {
    const world = new World();
    world.pending = [{ id: REQUEST.id, tenantId: TENANT }];
    await (await ready(world)).tick();
    expect(world.closes).toEqual([]);
    expect(world.rows.has(TENANT)).toBe(false);
    expect(world.reports).toEqual([[REQUEST.id, { outcome: 'done', organisation: 'none' }]]);
  });

  it('tries a refused approval again with the next one Control signs', async () => {
    const world = new World();
    world.identity = { status: 403, error: 'approval_refused' };
    const deletion = await ready(world);
    await deletion.tick();
    expect(world.reports).toEqual([]);
    world.identity = { status: 200, body: { result: 'closed' } };
    await deletion.tick();
    expect(world.reports).toEqual([[REQUEST.id, { outcome: 'done', organisation: 'closed' }]]);
  });

  it('reports a refusal once and keeps the row', async () => {
    const world = new World();
    world.identity = { status: 403, error: 'organisations_not_allowed' };
    const deletion = await ready(world);
    await deletion.tick();
    await deletion.tick();
    expect(world.reports).toEqual([
      [REQUEST.id, { outcome: 'failed', reason: 'IDENTITY_REFUSED' }],
    ]);
    expect(world.rows.has(TENANT)).toBe(true);
  });
});

describe('isDeletionRequest', () => {
  it('takes only an id and a tenant id that are UUIDs', () => {
    expect(isDeletionRequest(REQUEST)).toBe(true);
    expect(isDeletionRequest({ id: REQUEST.id, tenantId: 'acme' })).toBe(false);
    expect(isDeletionRequest({ id: '1', tenantId: TENANT })).toBe(false);
    expect(isDeletionRequest({ id: REQUEST.id, tenantId: TENANT })).toBe(true);
    expect(isDeletionRequest({ ...REQUEST, approval: 42 })).toBe(false);
    expect(isDeletionRequest(null)).toBe(false);
  });
});
