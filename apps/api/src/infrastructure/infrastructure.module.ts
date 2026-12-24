import { Global, Module } from '@nestjs/common';

import { API_PREFIX } from '@edms/contracts';

import { APP_CONFIG, type AppConfig } from '../core/config';
import { StorageUnavailableError } from '../core/errors/application-errors';
import { LOGGER, type Logger } from '../core/observability/logger';
import { METRICS, type Metrics } from '../core/observability/metrics';
import { METRICS_REGISTRY, type MetricsRegistry } from '../core/observability/metrics-registry';
import { ANTIVIRUS_PORT, type AntivirusPort } from '../ports/antivirus.port';
import { CACHE_PORT } from '../ports/cache.port';
import { CLOCK_PORT, type ClockPort } from '../ports/clock.port';
import { COMPANY_MAIL_TRANSPORT } from '../ports/company-mail.port';
import { NOTIFICATION_PORT, type NotificationPort } from '../ports/notification.port';
import { OUTBOUND_HTTP_PORT } from '../ports/outbound-http.port';
import { QUEUE_CONSUMER, QUEUE_PORT, QUEUE_RECOVERY } from '../ports/queue.port';
import { OCR_PORT, type OcrPort } from '../ports/ocr.port';
import { INDEX_PORT, SEARCH_PORT, type IndexPort } from '../ports/search.port';
import { STORAGE_PORT, type StoragePort } from '../ports/storage.port';
import { TENANT_REGISTRY, type TenantRegistry } from '../core/tenancy/tenant-registry.port';
import { RedisCacheAdapter } from './cache/redis-cache.adapter';
import { BullMqQueueAdapter } from './queue/bullmq.adapter';
import { SystemClockAdapter } from './clock/system-clock.adapter';
import { NoOpMetricsAdapter } from './observability/no-op-metrics.adapter';
import { PrometheusMetricsAdapter } from './observability/prometheus-metrics.adapter';
import { AllowListedHttpAdapter } from './providers/allow-listed-http.adapter';
import { DefaultCompanyMailTransport } from './providers/company-mail/company-mail.transport';
import { IcapAntivirusAdapter } from './providers/icap/icap-antivirus.adapter';
import { ResendMailAdapter } from './providers/resend-mail.adapter';
import { SmtpMailAdapter } from './providers/smtp/smtp-mail.adapter';
import { TesseractOcrAdapter } from './providers/tesseract-ocr.adapter';
import { TesseractWasmOcrAdapter } from './providers/tesseract-wasm/tesseract-wasm-ocr.adapter';
import {
  UnconfiguredAntivirusAdapter,
  UnconfiguredNotificationAdapter,
  UnconfiguredOcrAdapter,
  UnconfiguredStorageAdapter,
} from './providers/unconfigured.adapters';
import { PostgresIndexAdapter } from './search/postgres-index.adapter';
import { PostgresSearchAdapter } from './search/postgres-search.adapter';
import { LocalTransferController } from './storage/local-transfer.controller';
import { LOCAL_TRANSFER_PATH } from './storage/local-transfer-token';
import { LocalStorageAdapter } from './storage/local.adapter';
import { EcsTaskCredentialProvider } from './storage/ecs-task-credentials';
import { type S3AdapterOptions, S3StorageAdapter } from './storage/s3.adapter';
import { LOCAL_STORAGE_ADAPTER } from './storage/storage.tokens';
import { PLACED_SEARCH_PORT, TenantScopedSearch } from './tenancy/tenant-scoped-search';
import { TenantScopedStorage } from './tenancy/tenant-scoped-storage';

/**
 * The composition root for external capabilities.
 *
 * This is the only file in the application that knows which provider is in use. A use case
 * asks for `STORAGE_PORT`; whether that is S3, Azure Blob or a local directory is decided
 * here, from validated configuration (`docs/architecture/02-backend-architecture.md` §4).
 *
 * **Phase 4 binds the queue**, which is the first thing in the product to run work outside a
 * request. `QUEUE_PORT` was declared in Phase 0.5 with its lanes and retry policies written down
 * beside it and nothing bound to it, so the outbox accumulated events nothing consumed and the
 * deadline half of the workflow architecture did not exist. One adapter provides both halves —
 * producing and consuming — because they share a connection pool and a shutdown.
 *
 * Phase 0.5 bound the two adapters that carry no vendor decision — the system clock and Redis —
 * and bound every other port to the adapter that fails naming the environment variable that would
 * configure it. **Phase 3 fills in storage**, which is the first port to get a real vendor adapter:
 * one filesystem driver for a single-server installation, and one S3 driver that serves AWS, MinIO
 * and Cloudflare R2 alike. Everything else is unchanged and still refuses.
 *
 * **Phase 2.5 wraps storage and search in their tenant scoping here**, and that placement is the point.
 * The vendor adapters written in this phase are bound *underneath* the wrapper, so they inherit
 * isolation neither of them had to implement — and cannot opt out of, because nothing above this file
 * can reach them directly ([ADR-0015](../../../../docs/architecture/adr/0015-database-per-tenant.md)).
 * Neither adapter contains the word "tenant", which is the check that this held.
 */

/** AWS's own endpoint for a region, when a deployment names none of its own. */
function defaultS3Endpoint(region: string): string {
  return `https://s3.${region}.amazonaws.com`;
}

export function storageAdapterFor(config: AppConfig, clock: ClockPort): StoragePort {
  switch (config.storage.driver) {
    case 'LOCAL':
      return new LocalStorageAdapter({
        root: config.storage.localRoot,
        transferUrl: localTransferUrl(config),
        // The deployment's own signing material rather than a second secret to manage. The token
        // is domain-separated inside `local-transfer-token.ts`, so a transfer capability is not a
        // token anything else will accept.
        signingSecret: config.auth.accessSecret,
        now: () => clock.now(),
      });
    case 'S3':
    case 'R2':
      // One adapter, two driver names. They differ in endpoint and addressing style, which is
      // configuration — so `R2` selects the same code and exists as its own value because naming
      // the provider in an environment file is how an operator says what they are running.
      return new S3StorageAdapter({
        driver: config.storage.driver,
        bucket: requireBucket(config),
        region: config.storage.region ?? 'us-east-1',
        endpoint:
          config.storage.endpoint ?? defaultS3Endpoint(config.storage.region ?? 'us-east-1'),
        forcePathStyle: config.storage.forcePathStyle,
        credentials: signingCredentials(config, clock),
        now: () => clock.now(),
      });
    // AZURE_BLOB and GCS each get their adapter in the phase that needs one; until then the
    // driver is accepted by configuration and fails at first use, rather than silently
    // pretending to store bytes.
    case 'NONE':
    default:
      return new UnconfiguredStorageAdapter();
  }
}

/**
 * The filesystem adapter, or null.
 *
 * Built twice under `LOCAL` — once as the port, once here — which is deliberate rather than
 * careless: the transfer endpoints need the adapter's own streaming methods, and re-resolving the
 * bound `STORAGE_PORT` would hand them the tenant-scoping wrapper instead. The wrapper is the one
 * thing the endpoints must *not* have, because by the time a token is redeemed the key it names is
 * already scoped and prefixing it a second time would address `acme/acme/…`.
 */
function localAdapterFor(config: AppConfig, clock: ClockPort): LocalStorageAdapter | null {
  return config.storage.driver === 'LOCAL'
    ? new LocalStorageAdapter({
        root: config.storage.localRoot,
        transferUrl: localTransferUrl(config),
        signingSecret: config.auth.accessSecret,
        now: () => clock.now(),
      })
    : null;
}

function localTransferUrl(config: AppConfig): string {
  // The API cannot infer its own public address from the socket it listens on when it sits behind
  // a reverse proxy, so `STORAGE_PUBLIC_URL` says it. Falling back to the loopback address is
  // right for development and wrong in front of a proxy, which is why the variable exists.
  const base = (config.storage.publicUrl ?? `http://localhost:${String(config.app.port)}`).replace(
    /\/$/,
    '',
  );
  return `${base}/${API_PREFIX}/${LOCAL_TRANSFER_PATH}`;
}

/**
 * Where the S3 adapter's signing credentials come from — `STORAGE_CREDENTIALS_SOURCE`.
 *
 * - `STATIC` (the default): the configured key pair, with its session token if one is given.
 * - `ECS_TASK_ROLE`: the ECS task role's temporary credentials, read from the task's own credential
 *   endpoint and refreshed before they expire (`ecs-task-credentials.ts`).
 *
 * Nothing here ever signs with empty credentials. Under `STATIC` with no key pair configured — which
 * boot validation still allows, so a deployment that never stores anything keeps starting — the
 * first request that needs a signature fails with a 503 naming the missing configuration, rather
 * than sending an empty signature for the store to reject.
 *
 * No instance metadata endpoint, IRSA token or other provider chain is consulted: an EC2 instance
 * role is **not** read under either source. The ECS task endpoint is the one role-based source, and
 * only when it is asked for by name — see `sigv4.ts` for why the SDK's chain was not taken.
 */
function signingCredentials(config: AppConfig, clock: ClockPort): S3AdapterOptions['credentials'] {
  if (config.storage.credentialsSource === 'ECS_TASK_ROLE') {
    const relativeUri = config.storage.ecsCredentialsRelativeUri;
    if (relativeUri === null) {
      // Boot validation already refuses this; the check keeps the type honest.
      throw new StorageUnavailableError(
        'STORAGE_CREDENTIALS_SOURCE=ECS_TASK_ROLE requires AWS_CONTAINER_CREDENTIALS_RELATIVE_URI.',
      );
    }
    return new EcsTaskCredentialProvider({ relativeUri, now: () => clock.now() });
  }

  const credentials = config.storage.credentials;
  if (credentials === null) {
    return {
      resolve: () =>
        Promise.reject(
          new StorageUnavailableError(
            'No object-storage credentials are configured: set STORAGE_ACCESS_KEY_ID and STORAGE_SECRET_ACCESS_KEY, or STORAGE_CREDENTIALS_SOURCE=ECS_TASK_ROLE on ECS.',
          ),
        ),
    };
  }
  return {
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    ...(credentials.sessionToken !== null && { sessionToken: credentials.sessionToken }),
  };
}

/**
 * The OCR engine, chosen by configuration.
 *
 * `HOSTED` is accepted by the schema — Phase 0.5's promise of a cloud engine — and refused
 * here, at boot, because no hosted adapter exists yet and a value that boots but never
 * extracts would be `NONE` wearing a different name. The refusal names the variable.
 */
function ocrAdapterFor(config: AppConfig): OcrPort {
  switch (config.providers.ocr) {
    case 'TESSERACT':
      return new TesseractOcrAdapter(config.ocr.tesseractPath);
    case 'TESSERACT_WASM':
      return new TesseractWasmOcrAdapter();
    case 'HOSTED':
      throw new Error(
        'OCR_DRIVER=HOSTED has no adapter yet; use TESSERACT, TESSERACT_WASM or NONE.',
      );
    case 'NONE':
    default:
      return new UnconfiguredOcrAdapter();
  }
}

/**
 * The malware scanner, chosen by configuration — RC D-3.
 *
 * This was `useClass: UnconfiguredAntivirusAdapter`, whatever `AV_DRIVER` said, so a production
 * deployment configured for ICAP booted and recorded every upload `SKIPPED`. Now the driver selects
 * the adapter, and the only way to the unconfigured refusal is `AV_DRIVER=NONE` — which production
 * validation refuses at boot.
 *
 * The adapter reads what it scans through the bound `STORAGE_PORT`, which is the tenant wrapper, so
 * it can only ever read the calling tenant's objects. `HOSTED` is refused by configuration
 * validation before this runs; the throw here is the same refusal, for a caller that built an
 * `AppConfig` by hand. There is no test-only scanner anywhere in this selection.
 */
export function antivirusAdapterFor(config: AppConfig, storage: StoragePort): AntivirusPort {
  switch (config.providers.antivirus) {
    case 'ICAP': {
      const endpoint = config.antivirus.icap;
      if (endpoint === null) {
        throw new Error('AV_DRIVER=ICAP requires AV_ICAP_URL.');
      }
      return new IcapAntivirusAdapter(
        { endpoint, maxBytes: config.antivirus.maxBytes, timeoutMs: config.antivirus.timeoutMs },
        storage,
      );
    }
    case 'HOSTED':
      throw new Error('AV_DRIVER=HOSTED has no adapter in this build; use ICAP.');
    case 'NONE':
    default:
      return new UnconfiguredAntivirusAdapter();
  }
}

/**
 * The search engine, chosen by configuration — Phase 8 replaces the unconfigured refusal.
 *
 * `OPENSEARCH` is accepted by the schema — ADR-0008's promise of the second generation — and
 * refused here, at boot, because no OpenSearch adapter exists yet and a value that boots but
 * never answers would be an outage discovered at the first query rather than the deployment.
 * The refusal names the variable — the `OCR_DRIVER=HOSTED` precedent, exactly.
 */
/**
 * The mail provider, chosen by configuration.
 *
 * Phase 12 replaced the unconfigured refusal with the hosted driver and left `SMTP` refused at
 * boot, on testability grounds rather than preference. **Phase 18 builds the SMTP adapter**,
 * because on-premise deployment is that phase's subject and 18 §3 has asked for this row since
 * Phase 0 — and it answers the testability objection rather than overruling it: the message
 * building is pure and unit-tested, the session is driven against transcripts of real servers over
 * a loopback socket, and transport security is `node:tls`.
 *
 * `NONE` keeps the Phase 0.5 refusal, which is the correct behaviour for an unconfigured
 * deployment and the one CI runs under: the delivery service records a refusal like any other
 * failure, and nothing is silently dropped.
 */
function mailAdapterFor(config: AppConfig): NotificationPort {
  const { fromAddress } = config.mail;
  switch (config.providers.mail) {
    case 'RESEND': {
      const { resendApiKey } = config.mail;
      if (resendApiKey === null || fromAddress === null) {
        // Production validation already requires both. This covers the other environments, where a
        // half-configured driver would otherwise send from `undefined`.
        throw new Error('MAIL_DRIVER=RESEND requires MAIL_RESEND_API_KEY and MAIL_FROM_ADDRESS.');
      }
      return new ResendMailAdapter({
        apiKey: resendApiKey,
        endpoint: config.mail.resendEndpoint,
        fromAddress,
        fromName: config.mail.fromName,
        timeoutMs: config.mail.timeoutMs,
      });
    }
    case 'SMTP': {
      const { smtp } = config.mail;
      if (smtp.host === null || fromAddress === null) {
        throw new Error('MAIL_DRIVER=SMTP requires MAIL_SMTP_HOST and MAIL_FROM_ADDRESS.');
      }
      return new SmtpMailAdapter({
        host: smtp.host,
        port: smtp.port,
        security: smtp.security,
        username: smtp.username,
        password: smtp.password,
        clientName: smtp.clientName,
        rejectUnauthorized: smtp.rejectUnauthorized,
        timeoutMs: config.mail.timeoutMs,
        fromAddress,
        fromName: config.mail.fromName,
      });
    }
    case 'NONE':
    default:
      return new UnconfiguredNotificationAdapter();
  }
}

/**
 * The metrics exporter, chosen by configuration — Phase 18 binds the port Phase 0.5 declared.
 *
 * The registry is built **once** and provided under two tokens, which is the point of the split:
 * `METRICS` is what everything in the product records through, and `METRICS_REGISTRY` is what the
 * one controller renders from. Two instances would mean a scrape body describing a registry
 * nothing wrote to — the failure mode that looks exactly like "there is no traffic".
 *
 * `NONE` returns a no-op rather than an adapter that refuses, which is the one place in this file
 * that departs from the Phase 0.5 posture. `no-op-metrics.adapter.ts` argues why.
 */
function metricsRegistryFor(config: AppConfig, log: Logger): MetricsRegistry | null {
  return config.observability.metricsDriver === 'PROMETHEUS'
    ? new PrometheusMetricsAdapter({ maxSeries: config.observability.metricsMaxSeries }, log)
    : null;
}

function searchAdapterFor(config: AppConfig): PostgresSearchAdapter {
  switch (config.providers.search) {
    case 'OPENSEARCH':
      throw new Error('SEARCH_DRIVER=OPENSEARCH has no adapter yet; use POSTGRES.');
    case 'POSTGRES':
    default:
      return new PostgresSearchAdapter();
  }
}

function indexAdapterFor(config: AppConfig, clock: ClockPort): IndexPort {
  switch (config.providers.search) {
    case 'OPENSEARCH':
      throw new Error('SEARCH_DRIVER=OPENSEARCH has no adapter yet; use POSTGRES.');
    case 'POSTGRES':
    default:
      return new PostgresIndexAdapter(clock);
  }
}

function requireBucket(config: AppConfig): string {
  // Boot validation already refuses a remote driver with no bucket, so this narrows rather than
  // decides — and it throws rather than defaulting, because a default bucket name is a default
  // place to put another customer's documents.
  if (config.storage.bucket === null) {
    throw new Error('STORAGE_BUCKET is required for this storage driver.');
  }
  return config.storage.bucket;
}

@Global()
@Module({
  controllers: [LocalTransferController],
  providers: [
    SystemClockAdapter,
    RedisCacheAdapter,
    BullMqQueueAdapter,
    NoOpMetricsAdapter,
    {
      provide: METRICS_REGISTRY,
      useFactory: metricsRegistryFor,
      inject: [APP_CONFIG, LOGGER],
    },
    {
      // One instance, two tokens. The recorder is the registry when there is one, and the no-op
      // when there is not — so no call site in the product ever branches on whether metrics are on.
      provide: METRICS,
      useFactory: (registry: MetricsRegistry | null, noOp: NoOpMetricsAdapter): Metrics =>
        registry ?? noOp,
      inject: [METRICS_REGISTRY, NoOpMetricsAdapter],
    },
    { provide: CLOCK_PORT, useExisting: SystemClockAdapter },
    { provide: CACHE_PORT, useExisting: RedisCacheAdapter },
    // Both halves of the queue are one adapter, and one instance: the producers and the workers
    // share a connection pool and a shutdown, and two instances would mean two of each.
    { provide: QUEUE_PORT, useExisting: BullMqQueueAdapter },
    { provide: QUEUE_CONSUMER, useExisting: BullMqQueueAdapter },
    // And the third: rebuilding what Redis lost from what the database and the catalogue hold (D-13).
    { provide: QUEUE_RECOVERY, useExisting: BullMqQueueAdapter },
    {
      // The vendor adapter, chosen by configuration, then wrapped so every key it is given carries the
      // tenant's prefix and every key it answers with is checked against it.
      provide: STORAGE_PORT,
      useFactory: (
        config: AppConfig,
        registry: TenantRegistry,
        clock: ClockPort,
        metrics: Metrics,
      ): StoragePort =>
        new TenantScopedStorage(storageAdapterFor(config, clock), registry, metrics),
      inject: [APP_CONFIG, TENANT_REGISTRY, CLOCK_PORT, METRICS],
    },
    {
      provide: LOCAL_STORAGE_ADAPTER,
      useFactory: localAdapterFor,
      inject: [APP_CONFIG, CLOCK_PORT],
    },
    // The engine, chosen by configuration, bound *underneath* the tenant scoping — the
    // Phase 2.5 wrapper is untouched, so the adapter inherits isolation it cannot opt out of.
    {
      provide: PLACED_SEARCH_PORT,
      useFactory: searchAdapterFor,
      inject: [APP_CONFIG],
    },
    { provide: SEARCH_PORT, useClass: TenantScopedSearch },
    {
      provide: INDEX_PORT,
      useFactory: indexAdapterFor,
      inject: [APP_CONFIG, CLOCK_PORT],
    },
    // `PREVIEW_PORT` and `RENDERER_REGISTRY` are bound by the Preview module, which is what
    // "binds in core" has meant in its contract since Phase 0.5: the renderers are that
    // module's plugins, and this file would otherwise have to import them all.
    { provide: OCR_PORT, useFactory: ocrAdapterFor, inject: [APP_CONFIG] },
    { provide: NOTIFICATION_PORT, useFactory: mailAdapterFor, inject: [APP_CONFIG] },
    // A company's own mail server (Settings > Company email). A factory, because the transport's
    // last arguments are the network (fetch, DNS, the SMTP session), defaulted so production wiring
    // names none of them and a test can replace each.
    {
      provide: COMPANY_MAIL_TRANSPORT,
      useFactory: (config: AppConfig) => new DefaultCompanyMailTransport(config),
      inject: [APP_CONFIG],
    },
    {
      provide: ANTIVIRUS_PORT,
      useFactory: antivirusAdapterFor,
      inject: [APP_CONFIG, STORAGE_PORT],
    },
    // Phase 17: the only thing in the product that may reach a tenant-chosen address, and the
    // whole of 17 §6's SSRF row. One binding, so there is no second way out.
    {
      // A factory rather than `useClass`, because the adapter's last two constructor arguments are
      // the network itself — `fetch` and the DNS resolver — defaulted to the globals so that
      // production wiring names neither, and injectable by a test so that a suite asserting the
      // SSRF checks never opens a socket. Nest cannot supply a defaulted parameter it has no token
      // for, so the two are left to their defaults here.
      provide: OUTBOUND_HTTP_PORT,
      useFactory: (config: AppConfig, log: Logger) => new AllowListedHttpAdapter(config, log),
      inject: [APP_CONFIG, LOGGER],
    },
  ],
  exports: [
    METRICS,
    METRICS_REGISTRY,
    CLOCK_PORT,
    CACHE_PORT,
    QUEUE_PORT,
    QUEUE_CONSUMER,
    QUEUE_RECOVERY,
    STORAGE_PORT,
    LOCAL_STORAGE_ADAPTER,
    SEARCH_PORT,
    INDEX_PORT,
    OCR_PORT,
    NOTIFICATION_PORT,
    COMPANY_MAIL_TRANSPORT,
    OUTBOUND_HTTP_PORT,
    ANTIVIRUS_PORT,
  ],
})
export class InfrastructureModule {}
