import { TenantStatus } from '@edms/domain';

import {
  type TenantCatalogue,
  type TenantPlacement,
  TenantCatalogueError,
  resolveCatalogue,
} from './tenant-placement';
import type { DirectoryStatus, DirectoryTenant, TenantDirectory } from './tenant-directory';
import type { TenantRegistry } from './tenant-registry.port';

/** How long one read of the directory is trusted before the next request reads it again. */
const FRESH_MS = 30_000;
/** A slug or id nobody knows reads the directory again, but not more often than this. */
const MISS_RETRY_MS = 5_000;

interface Snapshot {
  readonly at: number;
  readonly placements: readonly TenantPlacement[];
  readonly bySlug: ReadonlyMap<string, TenantPlacement>;
  readonly byId: ReadonlyMap<string, TenantPlacement>;
  readonly cloud: ReadonlyMap<string, DirectoryTenant>;
}

export interface DirectoryRegistryOptions {
  /** Which directory rows this process serves: the API only ACTIVE; cloud setup also PROVISIONING. */
  readonly statuses: readonly DirectoryStatus[];
  readonly now?: () => number;
  readonly warn?: (message: string, fields: Record<string, unknown>) => void;
}

/**
 * The catalogue, plus the cloud tenant directory (ADR-0027): tenants Munaxa Control's "New
 * customer" made, served without a restart.
 *
 * The catalogue stays first and authoritative: a directory row whose id or slug the catalogue
 * already names is ignored. Every directory tenant is placed by the catalogue's own `defaults`
 * templates, through `resolveCatalogue`, together with the catalogue's tenants, so two tenants can
 * never be given one database, storage prefix or search index. A directory that cannot be read or
 * resolved keeps the last good answer (and the catalogue's tenants are always served).
 */
export class DirectoryTenantRegistry implements TenantRegistry {
  private snapshot: Snapshot | null = null;
  private lastMissRead = 0;
  private reading: Promise<Snapshot> | null = null;
  private readonly now: () => number;

  constructor(
    private readonly catalogue: TenantCatalogue,
    private readonly directory: TenantDirectory,
    private readonly options: DirectoryRegistryOptions,
  ) {
    this.now = options.now ?? Date.now;
  }

  async bySlug(slug: string): Promise<TenantPlacement | null> {
    const key = slug.trim().toLowerCase();
    return this.find((snapshot) => snapshot.bySlug.get(key));
  }

  async byId(tenantId: string): Promise<TenantPlacement | null> {
    return this.find((snapshot) => snapshot.byId.get(tenantId));
  }

  async all(): Promise<readonly TenantPlacement[]> {
    return (await this.current()).placements;
  }

  /** The directory row behind a tenant, or null for a catalogue tenant (or none). */
  async cloudTenant(tenantId: string): Promise<DirectoryTenant | null> {
    return (await this.current()).cloud.get(tenantId) ?? null;
  }

  private async find(
    pick: (snapshot: Snapshot) => TenantPlacement | undefined,
  ): Promise<TenantPlacement | null> {
    const found = pick(await this.current());
    if (found !== undefined) return found;
    // A tenant made a moment ago: read again, at most every few seconds, so a stream of unknown
    // slugs cannot turn into a stream of directory reads.
    if (this.now() - this.lastMissRead < MISS_RETRY_MS) return null;
    this.lastMissRead = this.now();
    return pick(await this.read()) ?? null;
  }

  private async current(): Promise<Snapshot> {
    const snapshot = this.snapshot;
    if (snapshot !== null && this.now() - snapshot.at < FRESH_MS) return snapshot;
    return this.read();
  }

  private read(): Promise<Snapshot> {
    // One read at a time; concurrent callers share it.
    this.reading ??= this.load().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  private async load(): Promise<Snapshot> {
    let rows: readonly DirectoryTenant[] = [];
    try {
      rows = await this.directory.list(this.options.statuses);
    } catch (error) {
      this.options.warn?.('The cloud tenant directory could not be read', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      if (this.snapshot !== null) return this.keep(this.snapshot);
    }
    this.snapshot = this.resolve(rows);
    return this.snapshot;
  }

  /** The last good answer, trusted again for one period: an outage is not re-read per request. */
  private keep(snapshot: Snapshot): Snapshot {
    this.snapshot = { ...snapshot, at: this.now() };
    return this.snapshot;
  }

  private resolve(rows: readonly DirectoryTenant[]): Snapshot {
    const named = new Set(this.catalogue.tenants.flatMap((entry) => [entry.id, entry.slug]));
    const cloud = rows.filter(
      (row) => row.status !== 'CLOSED' && !named.has(row.id) && !named.has(row.slug),
    );
    let placements: readonly TenantPlacement[];
    try {
      placements = resolveCatalogue({
        ...this.catalogue,
        tenants: [
          ...this.catalogue.tenants,
          ...cloud.map((row) => ({ id: row.id, slug: row.slug, name: row.name })),
        ],
      });
    } catch (error) {
      // A directory row that would share a database, prefix or index with another tenant, or one
      // the templates cannot place: none of the directory is served until it is corrected.
      this.options.warn?.('The cloud tenant directory could not be placed', {
        issues: error instanceof TenantCatalogueError ? error.issues.length : 0,
      });
      placements = resolveCatalogue(this.catalogue);
    }
    const served = placements.filter((placement) => placement.status !== TenantStatus.CLOSED);
    const ids = new Set(served.map((placement) => placement.id));
    return {
      at: this.now(),
      placements: served,
      bySlug: new Map(served.map((placement) => [placement.slug, placement])),
      byId: new Map(served.map((placement) => [placement.id, placement])),
      cloud: new Map(cloud.filter((row) => ids.has(row.id)).map((row) => [row.id, row])),
    };
  }
}
