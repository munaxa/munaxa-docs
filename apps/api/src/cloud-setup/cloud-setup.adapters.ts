import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

import { PrismaClient } from '@prisma/client';

import type {
  Claim,
  CloudSetupReport,
  CloudSetupRequest,
  ControlPort,
  DatabasePort,
  DirectoryRow,
  DirectoryWriter,
  IdentityAnswer,
  IdentityPort,
  Migration,
  MigratorPort,
} from './docs-cloud-setup';
import { isRequest } from './docs-cloud-setup';
import type {
  DeletionControlPort,
  DeletionDatabasePort,
  DeletionDirectoryPort,
  DeletionIdentityPort,
  DeletionReport,
  DeletionRequest,
  DeletionTenant,
  Drop,
} from './docs-cloud-deletion';
import { isDeletionRequest } from './docs-cloud-deletion';

const TIMEOUT_MS = 8_000;

/** Munaxa Control's onboarding list for Docs, with the deployment's existing credential. */
export class HttpControl implements ControlPort, DeletionControlPort {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {}

  async pending(): Promise<readonly CloudSetupRequest[]> {
    const response = await this.fetchImpl(`${this.url}/api/v1/products/docs/onboardings`, {
      headers: { authorization: `Bearer ${this.token}`, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const body = (await response.json()) as { items?: unknown };
    return Array.isArray(body.items) ? body.items.filter(isRequest) : [];
  }

  report(id: string, report: CloudSetupReport): Promise<boolean> {
    return this.post(`/api/v1/products/docs/onboardings/${encodeURIComponent(id)}`, report);
  }

  /** The customers whose data Control says to delete now (90 days after cancelling). */
  async pendingDeletions(): Promise<readonly DeletionRequest[]> {
    try {
      const response = await this.fetchImpl(`${this.url}/api/v1/products/docs/deletions`, {
        headers: { authorization: `Bearer ${this.token}`, accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) return [];
      const body = (await response.json()) as { items?: unknown };
      return Array.isArray(body.items) ? body.items.filter(isDeletionRequest) : [];
    } catch {
      return [];
    }
  }

  reportDeletion(id: string, report: DeletionReport): Promise<boolean> {
    return this.post(`/api/v1/products/docs/deletions/${encodeURIComponent(id)}`, report);
  }

  private async post(path: string, report: object): Promise<boolean> {
    try {
      const response = await this.fetchImpl(`${this.url}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.token}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(report),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}

/** Identity, through Docs' cloud client (organisation `*`), authenticated with its secret. */
export class HttpIdentity implements IdentityPort, DeletionIdentityPort {
  private readonly base: string;
  private readonly authorization: string;

  constructor(
    issuer: string,
    clientId: string,
    clientSecret: string,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {
    this.base = issuer.replace(/\/+$/, '');
    const pair = `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`;
    this.authorization = `Basic ${Buffer.from(pair).toString('base64')}`;
  }

  createOrganisation(
    key: string,
    name: string,
    approval: string | undefined,
  ): Promise<IdentityAnswer | null> {
    return this.call('/api/auth/oidc/organisations', {
      key,
      name,
      ...(approval === undefined ? {} : { approval }),
    });
  }

  invite(organisation: string, email: string): Promise<IdentityAnswer | null> {
    return this.call('/api/auth/oidc/accounts', { organisation, email });
  }

  /** Removes the sign-in organisation this client made, once the customer's data is deleted. */
  closeOrganisation(
    organisation: string,
    deletion: string,
    approval: string,
  ): Promise<IdentityAnswer | null> {
    return this.call('/api/auth/oidc/organisations/close', { organisation, deletion, approval });
  }

  private async call(path: string, body: Record<string, unknown>): Promise<IdentityAnswer | null> {
    try {
      const response = await this.fetchImpl(`${this.base}${path}`, {
        method: 'POST',
        headers: {
          authorization: this.authorization,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
        // A redirect would carry the client secret somewhere this deployment was not told about.
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const parsed: unknown = await response.json().catch(() => ({}));
      const record =
        typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
      return {
        status: response.status,
        error: typeof record['error'] === 'string' ? record['error'] : undefined,
        body: record,
      };
    } catch {
      return null;
    }
  }
}

/**
 * The statements of a SQL file, split where a statement ends outside a dollar-quoted body. Enough
 * for the directory's own file, which this task applies through Prisma (one statement per call).
 */
export function statementsOf(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let quoted = false;
  for (const line of sql.split('\n')) {
    const trimmed = line.trim();
    if (!quoted && (trimmed === '' || trimmed.startsWith('--'))) continue;
    current += `${line}\n`;
    quoted = (line.match(/\$\$/g)?.length ?? 0) % 2 === 1 ? !quoted : quoted;
    if (!quoted && trimmed.endsWith(';')) {
      statements.push(current.trim());
      current = '';
    }
  }
  if (current.trim() !== '') statements.push(current.trim());
  return statements;
}

/** The cloud tenant directory as its owner: applies its schema and writes rows. */
export class PostgresDirectoryWriter implements DirectoryWriter, DeletionDirectoryPort {
  private readonly client: PrismaClient;

  constructor(url: string) {
    const separator = url.includes('?') ? '&' : '?';
    this.client = new PrismaClient({
      datasources: { db: { url: `${url}${separator}connection_limit=1` } },
      log: [],
    });
  }

  /** `infra/sql/directory`, every start: idempotent. */
  async applySchema(sql: string): Promise<void> {
    for (const statement of statementsOf(sql)) {
      await this.client.$executeRawUnsafe(statement);
    }
  }

  async claim(input: {
    readonly onboardingId: string;
    readonly slug: string;
    readonly name: string;
    readonly organisation: string;
  }): Promise<Claim> {
    const own = await this.find('onboarding_id = $1::uuid', input.onboardingId);
    if (own !== null) return { ok: true, row: own };
    if ((await this.find('slug = $1', input.slug)) !== null) {
      return { ok: false, reason: 'SLUG_TAKEN' };
    }
    if ((await this.find('organisation = $1', input.organisation)) !== null) {
      return { ok: false, reason: 'ORGANISATION_HAS_DOCS' };
    }
    // One task writes the directory, so the checks above decide; a unique violation from a second
    // one is an error the next pass resolves by reading again.
    await this.client.$executeRawUnsafe(
      `INSERT INTO docs_cloud_tenant (id, slug, name, organisation, onboarding_id)
       VALUES ($1::uuid, $2, $3, $4, $5::uuid)`,
      randomUUID(),
      input.slug,
      input.name,
      input.organisation,
      input.onboardingId,
    );
    const made = await this.find('onboarding_id = $1::uuid', input.onboardingId);
    if (made === null) throw new Error('directory row not found after insert');
    return { ok: true, row: made };
  }

  async claimDatabase(id: string): Promise<void> {
    await this.client.$executeRawUnsafe(
      `UPDATE docs_cloud_tenant SET database_claimed = true, updated_at = now() WHERE id = $1::uuid`,
      id,
    );
  }

  async activate(id: string): Promise<void> {
    await this.client.$executeRawUnsafe(
      `UPDATE docs_cloud_tenant SET status = 'ACTIVE', updated_at = now()
        WHERE id = $1::uuid AND status = 'PROVISIONING'`,
      id,
    );
  }

  async byId(id: string): Promise<DeletionTenant | null> {
    const rows = await this.client.$queryRawUnsafe<DeletionTenant[]>(
      `SELECT id::text AS id, slug, status, database_claimed AS "databaseClaimed", organisation
         FROM docs_cloud_tenant WHERE id = $1::uuid LIMIT 1`,
      id,
    );
    return rows[0] ?? null;
  }

  /** CLOSED: no process serves the tenant again, and a retried "New customer" is refused. */
  async closeTenant(id: string): Promise<void> {
    await this.client.$executeRawUnsafe(
      `UPDATE docs_cloud_tenant SET status = 'CLOSED', updated_at = now() WHERE id = $1::uuid`,
      id,
    );
  }

  /** The last of the customer: their name, short name and organisation leave the directory. */
  async remove(id: string): Promise<void> {
    await this.client.$executeRawUnsafe(
      `DELETE FROM docs_cloud_tenant WHERE id = $1::uuid AND status = 'CLOSED'`,
      id,
    );
  }

  async close(): Promise<void> {
    await this.client.$disconnect();
  }

  private async find(where: string, value: string): Promise<DirectoryRow | null> {
    const rows = await this.client.$queryRawUnsafe<DirectoryRow[]>(
      `SELECT id::text AS id, slug, status, database_claimed AS "databaseClaimed"
         FROM docs_cloud_tenant WHERE ${where} LIMIT 1`,
      value,
    );
    return rows[0] ?? null;
  }
}

/** A PostgreSQL database name this task will create: the template's, checked. */
export function databaseNameOf(url: string): string {
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(name)) {
    throw new Error('The database name the catalogue template gives is not one this task creates');
  }
  return name;
}

/**
 * Creates a customer's database, as a role with CREATEDB (the schema owner, `edms_owner`, so it
 * owns the database it will migrate). `databaseUrlOf` gives the application role's URL from the
 * catalogue's template; the migration template must name the same database.
 */
export class PostgresDatabases implements DatabasePort, DeletionDatabasePort {
  private readonly client: PrismaClient;

  constructor(
    adminUrl: string,
    private readonly databaseUrlOf: (tenant: { id: string; slug: string }) => string,
    private readonly migrationUrlOf: (slug: string) => string,
  ) {
    const separator = adminUrl.includes('?') ? '&' : '?';
    this.client = new PrismaClient({
      datasources: { db: { url: `${adminUrl}${separator}connection_limit=1` } },
      log: [],
    });
  }

  /** The database name this tenant gets, checked: both templates must name the same one. */
  nameOf(tenant: { readonly id: string; readonly slug: string }): string {
    const name = databaseNameOf(this.databaseUrlOf(tenant));
    if (databaseNameOf(this.migrationUrlOf(tenant.slug)) !== name) {
      throw new Error('The application and migration templates name different databases');
    }
    return name;
  }

  async exists(tenant: { readonly id: string; readonly slug: string }): Promise<boolean> {
    const found = await this.client.$queryRawUnsafe<unknown[]>(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      this.nameOf(tenant),
    );
    return found.length > 0;
  }

  async create(tenant: { readonly id: string; readonly slug: string }): Promise<void> {
    // CREATE DATABASE takes no parameters; the name is checked by `databaseNameOf` and quoted here.
    const name = this.nameOf(tenant);
    await this.client.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    // On a shared server no other product's role may reach it: PUBLIC loses CONNECT and TEMPORARY,
    // and only Docs' own roles get CONNECT (the backup role where the server has one).
    await this.client.$executeRawUnsafe(
      `REVOKE CONNECT, TEMPORARY ON DATABASE "${name}" FROM PUBLIC`,
    );
    await this.client.$executeRawUnsafe(`GRANT CONNECT ON DATABASE "${name}" TO edms_app`);
    const backup = await this.client.$queryRawUnsafe<unknown[]>(
      "SELECT 1 FROM pg_roles WHERE rolname = 'edms_backup'",
    );
    if (backup.length > 0) {
      await this.client.$executeRawUnsafe(`GRANT CONNECT ON DATABASE "${name}" TO edms_backup`);
    }
  }

  /**
   * Drops the customer's database, never with FORCE: a process still connected keeps it for now,
   * and the next pass tries again once every process has let go of the closed tenant.
   */
  async drop(tenant: { readonly id: string; readonly slug: string }): Promise<Drop> {
    if (!(await this.exists(tenant))) return 'absent';
    const name = this.nameOf(tenant);
    try {
      await this.client.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}"`);
      return 'dropped';
    } catch (error) {
      if (isObjectInUse(error)) return 'in-use';
      throw error;
    }
  }

  async close(): Promise<void> {
    await this.client.$disconnect();
  }
}

/** PostgreSQL's 55006: "database is being accessed by other users". */
export function isObjectInUse(error: unknown): boolean {
  const meta = (error as { meta?: { code?: unknown } } | null)?.meta;
  if (meta?.code === '55006') return true;
  const message = error instanceof Error ? error.message : '';
  return message.includes('55006') || message.includes('is being accessed by other users');
}

/**
 * Migrates one customer's database with the release's own runner, `scripts/migrate-tenants.mjs`:
 * the per-database SQL, `prisma migrate deploy`, the post-migration SQL and the status check, under
 * the database's migration lock. Its exit status decides: 0 done, 3 another run holds the lock.
 */
export class ScriptMigrator implements MigratorPort {
  constructor(
    private readonly repositoryRoot: string,
    private readonly migrationUrlTemplate: string,
  ) {}

  migrate(tenant: { readonly id: string; readonly slug: string }): Promise<Migration> {
    const catalogue = JSON.stringify({
      defaults: { migrationUrlTemplate: this.migrationUrlTemplate },
      tenants: [{ id: tenant.id, slug: tenant.slug }],
    });
    return new Promise((resolve) => {
      const child = spawn(process.execPath, ['scripts/migrate-tenants.mjs'], {
        cwd: this.repositoryRoot,
        // Only what the runner reads: the catalogue (it holds the owner URL) never reaches a log.
        env: {
          PATH: process.env['PATH'] ?? '',
          HOME: process.env['HOME'] ?? '/tmp',
          NODE_ENV: process.env['NODE_ENV'] ?? 'production',
          CHECKPOINT_DISABLE: '1',
          PRISMA_HIDE_UPDATE_MESSAGE: '1',
          TENANT_CATALOGUE: catalogue,
        },
        stdio: ['ignore', 'inherit', 'inherit'],
      });
      child.on('error', () => resolve('failed'));
      child.on('exit', (code) => resolve(code === 0 ? 'done' : code === 3 ? 'locked' : 'failed'));
    });
  }
}
