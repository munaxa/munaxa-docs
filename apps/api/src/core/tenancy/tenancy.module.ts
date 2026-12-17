import { Global, Logger, Module, type OnApplicationShutdown, Inject } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../config';
import { ConfigTenantRegistry, catalogueFor } from './config-tenant.registry';
import { DirectoryTenantRegistry } from './directory-tenant.registry';
import { PostgresTenantDirectory, type TenantDirectory } from './tenant-directory';
import { TENANT_REGISTRY, type TenantRegistry } from './tenant-registry.port';
import { TenantIsolationGuard } from './tenant-isolation.guard';

/** The cloud tenant directory, when this deployment has one (ADR-0027); otherwise null. */
export const TENANT_DIRECTORY = Symbol('TenantDirectory');

const logger = new Logger('TenantRegistry');

/**
 * The registry this deployment uses. Without a directory it is the configuration-backed adapter:
 * one placement derived from the environment on premise, a catalogue in the cloud. With one, the
 * catalogue plus the tenants Munaxa Control made since the process started, without a restart
 * ([ADR-0015](../../../../../docs/architecture/adr/0015-database-per-tenant.md),
 * [ADR-0027](../../../../../docs/architecture/adr/0027-cloud-tenant-directory.md)).
 */
export function registryFor(config: AppConfig, directory: TenantDirectory | null): TenantRegistry {
  if (directory === null) return new ConfigTenantRegistry(config);
  return new DirectoryTenantRegistry(catalogueFor(config), directory, {
    statuses: config.deployment.directoryServesProvisioning
      ? ['ACTIVE', 'PROVISIONING']
      : ['ACTIVE'],
    warn: (message, fields) => {
      logger.warn({ msg: message, ...fields });
    },
  });
}

class DirectoryShutdown implements OnApplicationShutdown {
  constructor(@Inject(TENANT_DIRECTORY) private readonly directory: TenantDirectory | null) {}

  async onApplicationShutdown(): Promise<void> {
    await this.directory?.close();
  }
}

@Global()
@Module({
  providers: [
    TenantIsolationGuard,
    {
      provide: TENANT_DIRECTORY,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): TenantDirectory | null =>
        config.deployment.directoryUrl === null
          ? null
          : new PostgresTenantDirectory(config.deployment.directoryUrl),
    },
    {
      provide: TENANT_REGISTRY,
      inject: [APP_CONFIG, TENANT_DIRECTORY],
      useFactory: registryFor,
    },
    DirectoryShutdown,
  ],
  exports: [TenantIsolationGuard, TENANT_REGISTRY, TENANT_DIRECTORY],
})
export class TenancyModule {}
