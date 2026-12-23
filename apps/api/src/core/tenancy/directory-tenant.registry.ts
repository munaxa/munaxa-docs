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
/**
 * The longest the last good answer is kept while the directory cannot be read (review L-3): after
 * that, only the catalogue is served, so a customer closed during an outage is not served for ever.
 */
const STALE_MAX_MS = 5 * 60_000;

interface Snapshot {
  readonly at: number;
  /** When the directory was last read successfully. */
  readonly readAt: number;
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

  /** The directory tenant made for an Identity organisation, or null (read again on a miss). */
  async cloudTenantOf(organisation: string): Promise<DirectoryTenant | null> {
    const key = organisation.trim().toLowerCase();
    const pick = (snapshot: Snapshot): DirectoryTenant | undefined =>
      [...snapshot.cloud.values()].find((row) => row.organisation.trim().toLowerCase() === key);
    const found = pick(await this.current());
    if (found !== undefined) return found;
    if (this.now() - this.lastMissRead < MISS_RETRY_MS) return null;
    this.lastMissRead = this.now();
    return pick(await this.read()) ?? null;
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
      if (this.snapshot !== null && this.now() - this.snapshot.readAt < STALE_MAX_MS) {
        return this.keep(this.snapshot);
      }
      this.snapshot = { ...this.resolve([]), readAt: this.snapshot?.readAt ?? 0 };
      return this.snapshot;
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
    const placements = this.place(cloud);
    const served = placements.filter((placement) => placement.status !== TenantStatus.CLOSED);
    const ids = new Set(served.map((placement) => placement.id));
    return {
      at: this.now(),
      readAt: this.now(),
      placements: served,
      bySlug: new Map(served.map((placement) => [placement.slug, placement])),
      byId: new Map(served.map((placement) => [placement.id, placement])),
      cloud: new Map(cloud.filter((row) => ids.has(row.id)).map((row) => [row.id, row])),
    };
  }

  /**
   * Every tenant placed together, so none shares a database, prefix or index. When that fails, the
   * rows are added one at a time and only a row that cannot be placed beside the others is left out
   * (review L-4): one bad row never takes the other customers offline.
   */
  private place(cloud: readonly DirectoryTenant[]): readonly TenantPlacement[] {
    const entry = (row: DirectoryTenant) => ({ id: row.id, slug: row.slug, name: row.name });
    try {
      return resolveCatalogue({
        ...this.catalogue,
        tenants: [...this.catalogue.tenants, ...cloud.map(entry)],
      });
    } catch {
      const accepted: ReturnType<typeof entry>[] = [];
      for (const row of cloud) {
        try {
          resolveCatalogue({
            ...this.catalogue,
            tenants: [...this.catalogue.tenants, ...accepted, entry(row)],
          });
          accepted.push(entry(row));
        } catch (error) {
          this.options.warn?.('A cloud tenant directory row could not be placed', {
            tenantId: row.id,
            issues: error instanceof TenantCatalogueError ? error.issues.length : 0,
          });
        }
      }
      return resolveCatalogue({
        ...this.catalogue,
        tenants: [...this.catalogue.tenants, ...accepted],
      });
    }
  }
}
