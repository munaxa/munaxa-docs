import 'reflect-metadata';

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { NestFactory } from '@nestjs/core';
import { z } from 'zod';

import {
  databaseNameOf,
  HttpControl,
  HttpIdentity,
  PostgresDatabases,
  PostgresDirectoryWriter,
  ScriptMigrator,
} from './cloud-setup/cloud-setup.adapters';
import { DocsCloudDeletion } from './cloud-setup/docs-cloud-deletion';
import {
  DocsCloudSetup,
  type Provisioning,
  type ProvisionerPort,
} from './cloud-setup/docs-cloud-setup';
import { loadConfig } from './core/config/configuration';
import { withDatabase } from './core/config/database-url';
import { DuplicateError } from './core/errors/application-errors';
import { TenantDatabase } from './core/prisma/tenant-database';
import { catalogueFor } from './core/tenancy/config-tenant.registry';
import { fillTemplate, resolveCatalogue } from './core/tenancy/tenant-placement';
import { TENANT_REGISTRY, type TenantRegistry } from './core/tenancy/tenant-registry.port';
import { SystemClockAdapter } from './infrastructure/clock/system-clock.adapter';
import { storageAdapterFor } from './infrastructure/infrastructure.module';
import type { PrefixEraser } from './ports/storage.port';

/**
 * `node apps/api/dist/cloud-setup.js`: the `docs-cloud-setup` task (ADR-0027). Long-running, one
 * copy per deployment, never a server: it asks Munaxa Control every 30 seconds which new Docs
 * customers to make, and makes them (`cloud-setup/docs-cloud-setup.ts`); and which cancelled
 * customers' data is due for deletion, and deletes it (`cloud-setup/docs-cloud-deletion.ts`).
 *
 * It holds what the API must not (ADR-0021 §3): the schema owner's credential, with CREATEDB, and the
 * directory's owner. It is given the API's own configuration besides, because provisioning runs the
 * API's real service, password policy and audit writer, as `provision.js` does.
 */
const EXIT = { CONFIGURATION: 2 } as const;
const TICK_MS = 30_000;
/**
 * A closed tenant's database waits this long: every API and worker process re-reads the directory
 * within 30 seconds and lets go of its pools within 30 more (`TenantDatabase.reap`).
 */
const RELEASE_AFTER_MS = 3 * 60_000;

/**
 * Either the three URLs below, or none of them and the owner's own `DATABASE_MIGRATION_URL` with
 * `TENANT_DIRECTORY_DATABASE` and `TENANT_CLOUD_DATABASE_TEMPLATE`, from which the same three are
 * made with the owner's one credential (so no second copy of it is kept).
 */
const setupSchema = z.object({
  DOCS_CLOUD_SETUP: z.literal('enabled'),
  /** The directory database as its owner: this task applies its schema and writes its rows. */
  DOCS_CLOUD_SETUP_DIRECTORY_URL: z.string().url().optional(),
  /** A role with CREATEDB on the cluster's maintenance database (`postgres`): `edms_owner`. */
  DOCS_CLOUD_SETUP_ADMIN_URL: z.string().url().optional(),
  /** The owner's URL for a customer's database, `{slug}` in place of the short name. */
  DOCS_CLOUD_SETUP_MIGRATION_URL_TEMPLATE: z.string().includes('{slug}').optional(),
  DATABASE_MIGRATION_URL: z.string().url().optional(),
  TENANT_DIRECTORY_DATABASE: z.string().optional(),
  TENANT_CLOUD_DATABASE_TEMPLATE: z.string().optional(),
});

interface SetupUrls {
  readonly DOCS_CLOUD_SETUP_DIRECTORY_URL: string;
  readonly DOCS_CLOUD_SETUP_ADMIN_URL: string;
  readonly DOCS_CLOUD_SETUP_MIGRATION_URL_TEMPLATE: string;
}

function setupUrlsOf(raw: z.infer<typeof setupSchema>): SetupUrls {
  const given = [
    raw.DOCS_CLOUD_SETUP_DIRECTORY_URL,
    raw.DOCS_CLOUD_SETUP_ADMIN_URL,
    raw.DOCS_CLOUD_SETUP_MIGRATION_URL_TEMPLATE,
  ];
  if (given.every((value) => value !== undefined)) {
    return {
      DOCS_CLOUD_SETUP_DIRECTORY_URL: given[0] as string,
      DOCS_CLOUD_SETUP_ADMIN_URL: given[1] as string,
      DOCS_CLOUD_SETUP_MIGRATION_URL_TEMPLATE: given[2] as string,
    };
  }
  if (given.some((value) => value !== undefined)) {
    fail('docs-cloud-setup: give all three DOCS_CLOUD_SETUP_*_URL settings, or none of them.');
  }
  const owner = raw.DATABASE_MIGRATION_URL;
  const directory = raw.TENANT_DIRECTORY_DATABASE;
  const template = raw.TENANT_CLOUD_DATABASE_TEMPLATE;
  if (owner === undefined || directory === undefined || template === undefined) {
    fail(
      'docs-cloud-setup needs DATABASE_MIGRATION_URL, TENANT_DIRECTORY_DATABASE and TENANT_CLOUD_DATABASE_TEMPLATE when the DOCS_CLOUD_SETUP_*_URL settings are not given.',
    );
  }
  return {
    DOCS_CLOUD_SETUP_DIRECTORY_URL: withDatabase(owner, directory),
    DOCS_CLOUD_SETUP_ADMIN_URL: withDatabase(owner, 'postgres'),
    DOCS_CLOUD_SETUP_MIGRATION_URL_TEMPLATE: withDatabase(owner, template),
  };
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(EXIT.CONFIGURATION);
}

/** Provisions through a fresh application context, exactly as `provision.js` does. */
class NestProvisioner implements ProvisionerPort {
  async provision(input: {
    readonly slug: string;
    readonly name: string;
    readonly email: string;
    readonly displayName: string;
  }): Promise<Provisioning> {
    // Imported here so the module graph (and its configuration check) loads once it is needed.
    const { AppModule } = await import('./app.module');
    const { ProvisioningService } =
      await import('./modules/identity/application/provisioning.service');
    const app = await NestFactory.createApplicationContext(AppModule, {
      logger: ['warn', 'error'],
    });
    try {
      const placement = await app.get<TenantRegistry>(TENANT_REGISTRY).bySlug(input.slug);
      if (placement === null) return 'not-ready';
      const readiness = await app.get(TenantDatabase).schemaReadiness(placement.id);
      if (!readiness.ready) return 'not-ready';
      await app.get(ProvisioningService).provision({
        slug: input.slug,
        name: input.name,
        adminEmail: input.email,
        adminPassword: null,
        adminDisplayName: input.displayName,
      });
      return 'done';
    } catch (error) {
      if (
        error instanceof DuplicateError &&
        error.message === 'That organisation already exists.'
      ) {
        return 'already';
      }
      process.stderr.write(
        `Provisioning failed: ${error instanceof Error ? error.name : 'error'}\n`,
      );
      return 'failed';
    } finally {
      await app.close();
    }
  }
}

async function main(): Promise<void> {
  const parsed = setupSchema.safeParse(process.env);
  if (!parsed.success) {
    fail(
      `docs-cloud-setup is not configured: ${parsed.error.issues
        .map((issue) => issue.path.join('.'))
        .join(', ')}`,
    );
  }
  const setup = setupUrlsOf(parsed.data);
  // The tenant being made is served to this process only (TENANT_DIRECTORY_SERVES).
  process.env['TENANT_DIRECTORY_SERVES'] = 'ACTIVE_AND_PROVISIONING';
  const config = loadConfig(process.env);
  const cloud = config.auth.munaxaSignIn.cloud ?? null;
  const issuer = config.auth.munaxaSignIn.issuer;
  const control = config.licensing.controlPlane;
  if (config.deployment.directoryUrl === null) fail('docs-cloud-setup needs TENANT_DIRECTORY_URL.');
  if (cloud === null || issuer === null) {
    fail('docs-cloud-setup needs MUNAXA_SIGN_IN_ISSUER and MUNAXA_SIGN_IN_CLOUD_CLIENT.');
  }
  if (control === null) fail('docs-cloud-setup needs LICENSING_MODE=CONTROL_PLANE.');

  const catalogue = catalogueFor(config);
  const databaseUrlOf = (tenant: { id: string; slug: string }): string => {
    const [placement] = resolveCatalogue({
      ...catalogue,
      tenants: [{ id: tenant.id, slug: tenant.slug }],
    });
    if (placement === undefined) throw new Error('The catalogue does not place this tenant');
    return placement.database.url;
  };
  const migrationUrlOf = (slug: string): string =>
    fillTemplate(setup.DOCS_CLOUD_SETUP_MIGRATION_URL_TEMPLATE, slug);

  // Review M-1: a new customer never gets a catalogue tenant's short name, nor a database name that
  // is the directory's, the cluster's own or a catalogue tenant's.
  const takenSlugs = new Set(catalogue.tenants.map((entry) => entry.slug));
  const takenDatabases = new Set([
    'postgres',
    'template0',
    'template1',
    databaseNameOf(setup.DOCS_CLOUD_SETUP_DIRECTORY_URL),
    databaseNameOf(config.deployment.directoryUrl),
    ...resolveCatalogue(catalogue).map((placement) => databaseNameOf(placement.database.url)),
  ]);
  const reserved = (slug: string): boolean => {
    if (takenSlugs.has(slug)) return true;
    try {
      const tenant = { id: '00000000-0000-4000-8000-000000000000', slug };
      return (
        takenDatabases.has(databaseNameOf(databaseUrlOf(tenant))) ||
        takenDatabases.has(databaseNameOf(migrationUrlOf(slug)))
      );
    } catch {
      return true;
    }
  };

  const repositoryRoot = resolve(__dirname, '..', '..', '..');
  const directory = new PostgresDirectoryWriter(setup.DOCS_CLOUD_SETUP_DIRECTORY_URL);
  await directory.applySchema(
    readFileSync(join(repositoryRoot, 'infra', 'sql', 'directory', '01-directory.sql'), 'utf8'),
  );
  const databases = new PostgresDatabases(
    setup.DOCS_CLOUD_SETUP_ADMIN_URL,
    databaseUrlOf,
    migrationUrlOf,
  );

  const worker = new DocsCloudSetup({
    control: new HttpControl(control.url, control.token),
    identity: new HttpIdentity(issuer, cloud.clientId, cloud.clientSecret),
    directory,
    databases,
    migrator: new ScriptMigrator(repositoryRoot, setup.DOCS_CLOUD_SETUP_MIGRATION_URL_TEMPLATE),
    provisioner: new NestProvisioner(),
    reserved,
    log: (level, message) => {
      (level === 'warn' ? process.stderr : process.stdout).write(`${message}\n`);
    },
  });

  const storage = storageAdapterFor(config, new SystemClockAdapter());
  const eraser = 'erasePrefix' in storage ? (storage as unknown as PrefixEraser) : null;
  const catalogued = new Set(catalogue.tenants.map((entry) => entry.id));
  const deletion = new DocsCloudDeletion({
    control: new HttpControl(control.url, control.token),
    identity: new HttpIdentity(issuer, cloud.clientId, cloud.clientSecret),
    directory,
    databases,
    storage: {
      eraseTenant: async (tenant) => {
        if (eraser === null) throw new Error('This deployment has no storage that can be erased');
        const [placement] = resolveCatalogue({ ...catalogue, tenants: [tenant] });
        if (placement === undefined) throw new Error('The catalogue does not place this tenant');
        return eraser.erasePrefix(`${placement.storage.prefix}/`);
      },
    },
    catalogued: (tenantId) => catalogued.has(tenantId),
    reserved,
    releaseAfterMs: RELEASE_AFTER_MS,
    now: () => Date.now(),
    log: (level, message) => {
      (level === 'warn' ? process.stderr : process.stdout).write(`${message}\n`);
    },
  });

  process.stdout.write('docs-cloud-setup started\n');
  let stopping = false;
  const stop = (): void => {
    stopping = true;
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  while (!stopping) {
    await worker.tick();
    await deletion.tick();
    for (let waited = 0; waited < TICK_MS && !stopping; waited += 1_000) {
      await new Promise((done) => setTimeout(done, 1_000));
    }
  }
  await Promise.allSettled([directory.close(), databases.close()]);
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `docs-cloud-setup stopped: ${error instanceof Error ? error.name : 'error'}\n`,
  );
  process.exitCode = 1;
});
