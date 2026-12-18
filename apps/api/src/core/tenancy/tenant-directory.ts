import { PrismaClient } from '@prisma/client';

/**
 * The cloud tenant directory (ADR-0027): the customers Munaxa Control's "New customer" asked this
 * deployment to make, read from a small database of its own (`infra/sql/directory`).
 *
 * It holds no connection string and no secret. A directory tenant's placement is derived from the
 * catalogue's templates and its slug, exactly as a catalogue entry of `{ id, slug }` would be, so
 * the isolation checks of `resolveCatalogue` apply to it unchanged.
 */

export type DirectoryStatus = 'PROVISIONING' | 'ACTIVE' | 'CLOSED';

export interface DirectoryTenant {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  /** The customer's Munaxa Identity organisation key: whose people may sign in. */
  readonly organisation: string;
  readonly status: DirectoryStatus;
}

export interface TenantDirectory {
  /** Every tenant in one of `statuses`. */
  list(statuses: readonly DirectoryStatus[]): Promise<readonly DirectoryTenant[]>;
  close(): Promise<void>;
}

const STATUSES: ReadonlySet<string> = new Set(['PROVISIONING', 'ACTIVE', 'CLOSED']);

/** A row as it must be, or nothing: a directory the code does not understand serves no one. */
export function directoryTenantFrom(row: Record<string, unknown>): DirectoryTenant | null {
  const { id, slug, name, organisation, status } = row;
  if (
    typeof id !== 'string' ||
    typeof slug !== 'string' ||
    typeof name !== 'string' ||
    typeof organisation !== 'string' ||
    typeof status !== 'string' ||
    !STATUSES.has(status)
  ) {
    return null;
  }
  return { id, slug, name, organisation, status: status as DirectoryStatus };
}

/**
 * The directory in PostgreSQL, through a Prisma client of its own (raw SQL only: the directory is
 * not part of the tenant schema). Two connections at most: it is read a few times a minute.
 */
export class PostgresTenantDirectory implements TenantDirectory {
  private readonly client: PrismaClient;

  constructor(url: string) {
    const separator = url.includes('?') ? '&' : '?';
    this.client = new PrismaClient({
      datasources: { db: { url: `${url}${separator}connection_limit=2` } },
      log: [],
    });
  }

  async list(statuses: readonly DirectoryStatus[]): Promise<readonly DirectoryTenant[]> {
    const rows = await this.client.$queryRaw<Record<string, unknown>[]>`
      SELECT id::text AS id, slug, name, organisation, status
        FROM docs_cloud_tenant
       WHERE status = ANY(${[...statuses]}::text[])
       ORDER BY created_at, id`;
    return rows.map(directoryTenantFrom).filter((row): row is DirectoryTenant => row !== null);
  }

  async close(): Promise<void> {
    await this.client.$disconnect();
  }
}
