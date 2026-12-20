import { Settings, type NotificationChannelKey } from '@edms/domain';

import { DefaultApiClientService } from '../modules/identity/application/api-client.service';
import { PrismaApiClientRepository } from '../modules/identity/infrastructure/prisma-api-client.repository';
import { ScryptPasswordHasher } from '../modules/identity/infrastructure/scrypt-password-hasher';
import { AuditSinkService } from '../modules/integration/application/audit-sink.service';
import { WebhookAdminService } from '../modules/integration/application/webhook-admin.service';
import { DefaultWebhookDeliveryService } from '../modules/integration/application/webhook-delivery.service';
import { PrismaAuditSinkRepository } from '../modules/integration/infrastructure/prisma-audit-sink.repository';
import { PrismaWebhookRepository } from '../modules/integration/infrastructure/prisma-webhook.repository';
import { AuditStreamSourceAdapter } from '../modules/audit/infrastructure/stream-source.adapter';
import { PrismaFederatedUserRepository } from '../modules/identity/infrastructure/prisma-federation.repository';
import {
  AllowListedHttpAdapter,
  isPublicAddress,
} from '../infrastructure/providers/allow-listed-http.adapter';
import type { TenantDatabase } from '../core/prisma/tenant-database';

import type { ClockPort } from '../ports/clock.port';
import type { DeliveryReceipt, NotificationPort } from '../ports/notification.port';
import { CompanyMailService } from '../modules/notification/application/company-mail.service';
import { DeliveryService } from '../modules/notification/application/delivery.service';
import { PrismaCompanyMailServerRepository } from '../modules/notification/infrastructure/prisma-company-mail.repository';
import { FakeCompanyMailTransport } from './fake-company-mail-transport';
import { DigestService } from '../modules/notification/application/digest.service';
import { NotificationAdminService } from '../modules/notification/application/notification-admin.service';
import { NotificationEventService } from '../modules/notification/application/notification-event.service';
import { DefaultNotificationService } from '../modules/notification/application/notification.service';
import { RecipientVisibilityService } from '../modules/notification/application/recipient-visibility.service';
import {
  PrismaNotificationBatchRepository,
  PrismaNotificationMessageRepository,
  PrismaNotificationPreferenceRepository,
  PrismaNotificationSuppressionRepository,
  PrismaNotificationTemplateRepository,
} from '../modules/notification/infrastructure/prisma-notification.repositories';
import type {
  DocumentLockRepository,
  DocumentRepository,
  DocumentService,
} from '../modules/document/application/ports';
import { AdministeredWriter } from '../core/persistence/administered-writer';
import { RecordStamps } from '../core/persistence/record-stamps';
import { PrismaOutboxWriter } from '../core/outbox/prisma-outbox.writer';
import type { UnitOfWork } from '../core/prisma/unit-of-work';
import type { ReadAuditBuffer } from '../core/audit/read-audit.port';
import { AccessDenialRecorder } from '../core/authorization/access-denial.recorder';
import { AuditExportService } from '../modules/audit/application/audit-export.service';
import { AuditReadService } from '../modules/audit/application/audit-read.service';
import { AuditVerificationService } from '../modules/audit/application/audit-verification.service';
import { BufferedReadAuditWriter } from '../modules/audit/infrastructure/buffered-read-audit.writer';
import { PrismaAuditExportRepository } from '../modules/audit/infrastructure/prisma-audit-export.repository';
import { StorageCheckpointStore } from '../modules/audit/infrastructure/storage-checkpoint.store';
import { ChainedAuditWriter } from '../modules/audit/infrastructure/chained-audit.writer';
import { PrismaAuditRepository } from '../modules/audit/infrastructure/prisma-audit.repository';
import { DefaultOrganizationService } from '../modules/organization/application/organization.service';
import { ScopeAdminService } from '../modules/organization/application/scope-admin.service';
import { PrismaScopeAdminRepository } from '../modules/organization/infrastructure/prisma-scope-admin.repository';
import { PrismaScopeRepository } from '../modules/organization/infrastructure/prisma-scope.repository';
import type { AppConfig } from '../core/config/configuration';
import type { AntivirusPort } from '../ports/antivirus.port';
import type { TenantRegistry } from '../core/tenancy/tenant-registry.port';
import type { Logger } from '../core/observability/logger';
import { LocalStorageAdapter } from '../infrastructure/storage/local.adapter';
import { S3StorageAdapter } from '../infrastructure/storage/s3.adapter';
import { TenantScopedStorage } from '../infrastructure/tenancy/tenant-scoped-storage';
import { ConfigurationService } from '../modules/administration/application/configuration.service';
import { NumberingAdminService } from '../modules/administration/application/numbering-admin.service';
import { NumberingIssueService } from '../modules/administration/application/numbering-issue.service';
import { PrismaConfigurationRepository } from '../modules/administration/infrastructure/prisma-configuration.repository';
import { PrismaNumberIssueRepository } from '../modules/administration/infrastructure/prisma-number-issue.repository';
import { DefaultDocumentNumberService } from '../modules/document/application/document-number.service';
import { DefaultDocumentService } from '../modules/document/application/document.service';
import { DocumentTemplateService } from '../modules/document/application/template.service';
import { AdministrationConfigurationAdapter } from '../modules/document/infrastructure/administration-configuration.adapter';
import { PrismaDocumentTemplateRepository } from '../modules/document/infrastructure/prisma-template.repository';
import { DocumentFolderContentsParticipant } from '../modules/document/infrastructure/folder-contents.participant';
import { LibraryPlacementAdapter } from '../modules/document/infrastructure/library-placement.adapter';
import { PrismaDocumentActivityRepository } from '../modules/document/infrastructure/prisma-document-activity.repository';
import { PrismaDocumentRepository } from '../modules/document/infrastructure/prisma-document.repository';
import { StorageContentGateAdapter } from '../modules/document/infrastructure/storage-content-gate.adapter';
import { DocumentPreviewService } from '../modules/document/application/document-preview.service';
import type { UserDirectory } from '../modules/identity/application/ports';
import { DefaultDelegationService } from '../modules/identity/application/delegation.service';
import { PrismaCredentialRepository } from '../modules/identity/infrastructure/prisma-credential.repository';
import { PrismaDelegationRepository } from '../modules/identity/infrastructure/prisma-delegation.repository';
import { PrismaUserDirectory } from '../modules/identity/infrastructure/prisma-user.directory';
import { UserAdminService } from '../modules/identity/application/user-admin.service';
import { PrismaIdentityAdminRepository } from '../modules/identity/infrastructure/prisma-identity-admin.repository';
import { RoleAdminService } from '../modules/identity/application/role-admin.service';
import { FolderContentsRegistry } from '../modules/library/application/folder-contents.port';
import { LibraryAdminService } from '../modules/library/application/library-admin.service';
import { PrismaLibraryAdminRepository } from '../modules/library/infrastructure/prisma-library-admin.repository';
import { PrismaRevisionWriter } from '../modules/revision/infrastructure/prisma-revision.writer';
import { DefaultStorageService } from '../modules/storage/application/storage.service';
import { PreviewOcrService } from '../modules/preview/application/ocr.service';
import { PreviewQueryService } from '../modules/preview/application/preview-query.service';
import { PreviewRenderService } from '../modules/preview/application/render.service';
import { NoOfficeConverter } from '../modules/preview/infrastructure/libreoffice.converter';
import { ImageRenderer } from '../modules/preview/infrastructure/image.renderer';
import { OfficeRenderer } from '../modules/preview/infrastructure/office.renderer';
import { PdfRenderer } from '../modules/preview/infrastructure/pdf.renderer';
import {
  DefaultRendererRegistry,
  RegistryPreviewAdapter,
} from '../modules/preview/infrastructure/renderer.registry';
import { TextRenderer } from '../modules/preview/infrastructure/text.renderer';
import {
  PrismaOcrResultRepository,
  PrismaPreviewArtifactRepository,
  PrismaPreviewRenderRepository,
} from '../modules/preview/infrastructure/prisma-preview.repository';
import type { OfficeConverter } from '../modules/preview/application/office-converter.port';
import type { OcrPort } from '../ports/ocr.port';
import type { StoragePort } from '../ports/storage.port';
import { ApprovalRoutingService } from '../modules/administration/application/approval-routing.service';
import { PrismaApprovalRoutingRepository } from '../modules/administration/infrastructure/prisma-approval-routing.repository';
import { ApprovalService } from '../modules/workflow/application/approval.service';
import { WorkflowAdminService } from '../modules/workflow/application/workflow-admin.service';
import { PrismaWorkflowAdminRepository } from '../modules/workflow/infrastructure/prisma-workflow-admin.repository';
import { ParticipantResolver } from '../modules/workflow/application/participant-resolver';
import type {
  WorkflowDelegationGate,
  WorkflowDirectory,
} from '../modules/workflow/application/ports';
import { WorkflowDelegationAdapter } from '../modules/workflow/infrastructure/workflow-delegation.adapter';
import { WorkflowEngine } from '../modules/workflow/application/workflow-engine.service';
import { WorkflowTimers } from '../modules/workflow/application/workflow-timers.service';
import { DocumentContextAdapter } from '../modules/workflow/infrastructure/document-context.adapter';
import { DocumentNumberAllocatorAdapter } from '../modules/workflow/infrastructure/document-number-allocator.adapter';
import { PrismaApprovalQueryRepository } from '../modules/workflow/infrastructure/prisma-approval-query.repository';
import { PrismaWorkflowEngineRepository } from '../modules/workflow/infrastructure/prisma-workflow-engine.repository';
import { PrismaWorkflowVersionReader } from '../modules/workflow/infrastructure/prisma-workflow-version.reader';
import { WorkflowCalendarAdapter } from '../modules/workflow/infrastructure/workflow-calendar.adapter';
import type { QueuePort } from '../ports/queue.port';
import { BullMqQueueAdapter } from '../infrastructure/queue/bullmq.adapter';
import { RecordingMetrics, RecordingQueue } from './fake-ports';
import type { EntitlementService } from '../core/licensing/entitlement.service';
import { unmeteredEntitlements } from './licensing';
import { DefaultReportingService } from '../modules/reporting/application/reporting.service';
import { ReportDefinitionService } from '../modules/reporting/application/report-definition.service';
import { ReportExportService } from '../modules/reporting/application/report-export.service';
import type { ReportSource, ReportSubjectReader } from '../modules/reporting/application/ports';
import {
  PrismaReportDefinitionRepository,
  PrismaReportExportRepository,
} from '../modules/reporting/infrastructure/prisma-reporting.repositories';
import { DocumentReportSource } from '../modules/document/infrastructure/report-source.adapter';
import { WorkflowReportSource } from '../modules/workflow/infrastructure/report-source.adapter';
import { StorageReportSource } from '../modules/storage/infrastructure/report-source.adapter';
import {
  IdentityReportSource,
  IdentityReportSubjectReader,
} from '../modules/identity/infrastructure/report-source.adapter';
import { OrganizationReportSource } from '../modules/organization/infrastructure/report-source.adapter';
import { RetentionReportSource } from '../modules/retention/infrastructure/report-source.adapter';
import { AuditReportSource } from '../modules/audit/infrastructure/report-source.adapter';
import { DefaultLegalHoldService } from '../modules/retention/application/legal-hold.service';
import type { DocumentDisposition, DocumentExpiry } from '../modules/retention/application/ports';
import { DefaultRecycleBinService } from '../modules/retention/application/recycle-bin.service';
import { RetentionSchedulerService } from '../modules/retention/application/retention-scheduler.service';
import { DefaultRetentionService } from '../modules/retention/application/retention.service';
import { PrismaRecycleBinRepository } from '../modules/retention/infrastructure/prisma-recycle-bin.repository';
import {
  PrismaLegalHoldRepository,
  PrismaRetentionPolicyReader,
  PrismaRetentionScheduleRepository,
  PrismaTombstoneRepository,
} from '../modules/retention/infrastructure/prisma-retention.repositories';
import { RetentionDispositionAdapter } from '../modules/document/infrastructure/retention-disposition.adapter';
import { StorageBlobReaper } from '../modules/storage/infrastructure/blob-reaper.adapter';
import { PrismaFileObjectRepository } from '../modules/storage/infrastructure/prisma-file-object.repository';
import { PrismaUploadSessionRepository } from '../modules/storage/infrastructure/prisma-upload-session.repository';
import { RevisionControlService } from '../modules/document/application/revision-control.service';
import { PrismaDocumentLockRepository } from '../modules/document/infrastructure/prisma-document-lock.repository';
import { PrismaDocumentSignatureRepository } from '../modules/document/infrastructure/prisma-signature.repository';
import { DocumentSignatureService } from '../modules/document/application/signature.service';
import { RevisionQueryService } from '../modules/revision/application/revision-query.service';
import { PrismaRevisionQueryRepository } from '../modules/revision/infrastructure/prisma-revision-query.repository';
import { PostgresIndexAdapter } from '../infrastructure/search/postgres-index.adapter';
import { PostgresSearchAdapter } from '../infrastructure/search/postgres-search.adapter';
import { TenantScopedSearch } from '../infrastructure/tenancy/tenant-scoped-search';
import { DefaultBulkExecutor } from '../core/bulk/bulk-executor';
import type { JobEnvelope, QueueConsumer } from '../ports/queue.port';
import { BulkLaneConsumer } from '../core/bulk/bulk-lane.consumer';
import { DefaultBulkPlanRegistry } from '../core/bulk/bulk-plan.registry';
import { BulkRequesterDirectoryAdapter } from '../modules/identity/infrastructure/bulk-requester.directory';
import { PrismaBulkOperationRepository } from '../core/bulk/prisma-bulk.repository';
import type { BulkOperationRepository, BulkRequesterDirectory } from '../core/bulk/bulk.port';
import { BulkDocumentService } from '../modules/document/application/bulk-document.service';
import { BulkExportService } from '../modules/document/application/bulk-export.service';
import { PrismaAclResolver } from '../modules/library/infrastructure/prisma-acl.resolver';
import { DefaultPermissionService } from '../modules/library/application/permission.service';
import { PrismaAclRepository } from '../modules/library/infrastructure/prisma-acl.repository';
import { PrismaAclSubjectNameReader } from '../modules/library/infrastructure/prisma-acl-subject-name.reader';
import { PrismaScopeChainReader } from '../modules/library/infrastructure/prisma-scope-chain.reader';
import { DefaultSearchService } from '../modules/search/application/search.service';
import { SavedSearchService } from '../modules/search/application/saved-search.service';
import { SearchProjectionService } from '../modules/search/application/search-projection.service';
import { SearchRebuildService } from '../modules/search/application/search-rebuild.service';
import { PrismaFacetLabelReader } from '../modules/search/infrastructure/prisma-facet-label.reader';
import { PrismaSearchSourceReader } from '../modules/search/infrastructure/prisma-search-source.reader';
import {
  PrismaRecentSearchRepository,
  PrismaSavedSearchRepository,
  PrismaSearchRebuildRepository,
} from '../modules/search/infrastructure/prisma-search.repositories';

import { AuditActivityReader } from '../modules/audit/infrastructure/audit-activity.reader';
import { DefaultDashboardService } from '../modules/dashboard/application/dashboard.service';
import type {
  DashboardDelegationMetrics,
  DashboardDocumentMetrics,
  DashboardNotificationMetrics,
} from '../modules/dashboard/application/ports';
import { DocumentDashboardMetrics } from '../modules/document/infrastructure/dashboard-metrics.adapter';
import { IdentityDashboardMetrics } from '../modules/identity/infrastructure/dashboard-metrics.adapter';
import { OrganizationDashboardMetrics } from '../modules/organization/infrastructure/dashboard-metrics.adapter';
import { RetentionDashboardMetrics } from '../modules/retention/infrastructure/dashboard-metrics.adapter';
import { StorageDashboardMetrics } from '../modules/storage/infrastructure/dashboard-metrics.adapter';
import { WorkflowDashboardMetrics } from '../modules/workflow/infrastructure/dashboard-metrics.adapter';
import type { CachePort } from '../ports/cache.port';
import { FakeCache } from './fake-ports';
/**
 * Real collaborators, wired the way the container wires them.
 *
 * This exists for one reason, and it is a boundary reason rather than a convenience one. An
 * integration test for the organisation module needs the **real** audit writer, because half of what
 * it is asserting is that the audit event and the change commit together — and a double cannot be
 * wrong about that, since it is written from the same belief as the code it stands in for. But a test
 * living under `src/modules/organization/` may not import `src/modules/audit/infrastructure/`: that
 * is the cross-module boundary `eslint.config.mjs` enforces, and it enforces it for tests too,
 * correctly, because a test that reaches into another module's internals is a test that will keep
 * passing after that module's contract changes.
 *
 * So the composition lives here, outside `src/modules/`, which is the layer whose *job* is to know
 * how the pieces fit together. `tsconfig.build.json` excludes this directory, so nothing here can be
 * reached from production code by accident.
 *
 * The alternative — building each test through `Test.createTestingModule(AppModule)` — is what
 * `auth.e2e.integration.spec.ts` does and is right for an end-to-end test of the HTTP surface. For a
 * test about one service's transactional behaviour it would mean booting Redis, the token verifier
 * and every provider in the application to assert something about two tables.
 */

/**
 * The audit writer the application binds: append-only, hash-chained, joins the caller's
 * transaction.
 */
export function realAuditWriter(clock: ClockPort, unitOfWork: UnitOfWork): ChainedAuditWriter {
  return new ChainedAuditWriter(new PrismaAuditRepository(), clock, unitOfWork);
}

/**
 * The signature service, composed for the one path that needs no ceremony — Slice 94.
 *
 * `withdraw` touches exactly two of the nine collaborators: the repository it claims through and
 * the administered writer that records the act. The other seven are the signing ceremony's — the
 * authenticator, the content gate, the revision writer — and a withdrawal reaches none of them, so
 * they are loud placeholders rather than doubles: a path that started using one fails by name here
 * instead of quietly passing against a stub nobody wrote assertions for. It is the same trade
 * `realRetention` makes for `storageService`.
 */
export function realDocumentSignatures(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  /** The repository, exposed so a suite can wrap it to order two callers. */
  readonly signatures?: PrismaDocumentSignatureRepository;
  /**
   * What `verify` reads besides the row — the revision, its file's digest and the witness key —
   * for a suite that verifies. Slice 131. Still absent otherwise, and still loud.
   */
  readonly verifying?: { readonly storage: DefaultStorageService; readonly config: AppConfig };
}): {
  readonly service: DocumentSignatureService;
  readonly signatures: PrismaDocumentSignatureRepository;
} {
  const { stamps, outbox, writer } = realWriteStack(options.clock, options.unitOfWork);
  const signatures = options.signatures ?? new PrismaDocumentSignatureRepository();
  const absent = null as never;
  const verifying = options.verifying;
  return {
    service: new DocumentSignatureService(
      signatures,
      absent,
      verifying === undefined ? absent : new PrismaRevisionWriter(stamps, outbox),
      verifying === undefined ? absent : new StorageContentGateAdapter(verifying.storage),
      absent,
      absent,
      absent,
      verifying === undefined ? absent : verifying.config,
      writer,
    ),
    signatures,
  };
}

/**
 * Everything an administered service needs to write: the transaction boundary, the audit trail, the
 * record stamps, and the outbox.
 *
 * Returned as a bundle because a test that assembled them individually would be free to assemble
 * them differently from the container — and then it would be testing a composition nothing ships.
 */
export function realWriteStack(
  clock: ClockPort,
  unitOfWork: UnitOfWork,
): {
  readonly stamps: RecordStamps;
  readonly audit: ChainedAuditWriter;
  readonly readAudit: BufferedReadAuditWriter;
  readonly outbox: PrismaOutboxWriter;
  readonly writer: AdministeredWriter;
} {
  const stamps = new RecordStamps(clock);
  const audit = realAuditWriter(clock, unitOfWork);
  return {
    stamps,
    audit,
    readAudit: realReadAuditBuffer(clock, unitOfWork, audit),
    outbox: new PrismaOutboxWriter(stamps),
    writer: new AdministeredWriter(unitOfWork, audit, stamps),
  };
}

/**
 * The real read-audit buffer, flushed by the test rather than by its timer.
 *
 * A double would defeat the point: what these suites assert about `VIEWED` is that a buffered
 * event is *still hash-chained and still contiguous* when it lands, and only the real flush
 * against a real database can answer that. The interval is set beyond any test's lifetime so
 * nothing flushes behind the assertions' back; a suite calls `flush()` when it wants the rows.
 */
export function realReadAuditBuffer(
  clock: ClockPort,
  unitOfWork: UnitOfWork,
  audit: ChainedAuditWriter,
): BufferedReadAuditWriter {
  return new BufferedReadAuditWriter(
    new PrismaAuditRepository(),
    audit,
    unitOfWork,
    clock,
    {
      audit: {
        readBufferSize: 1_000,
        readBufferMax: 10_000,
        readFlushIntervalMs: 3_600_000,
      },
    } as AppConfig,
    silentLogger(),
  );
}

/** Logs nowhere. A suite's output is its assertions, not a service's info lines. */
function silentLogger(): Logger {
  return {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
  } as unknown as Logger;
}

/**
 * The organisation module's read side, over the real scope tree.
 *
 * Anything that owns a scope — a library, a numbering rule, a permission grant — asks this service
 * whether the node it was handed exists and what kind of node it is. A double would answer from the
 * same belief as the code under test, so it could not catch the case that matters: a caller naming a
 * node of the wrong kind, or one belonging to another tenant.
 */
/**
 * The discriminator `realScopeAdmin`'s own methods take — Slice 121.
 *
 * Re-exported for the same reason the service is composed here: a suite outside `organization/`
 * may not import that module's `domain/`, and `delete`, `restore` and `getNode` all take this
 * key. Handing back the service without the vocabulary it speaks would leave a caller spelling
 * `'DEPARTMENT'` as a bare string and losing the compiler's check that it is one of the four.
 */
export { OrganizationNodeKind } from '../modules/organization/domain/node-kind';
export type { OrganizationNodeKindKey } from '../modules/organization/domain/node-kind';

/**
 * The organisation tree's write side — Slice 36.
 *
 * Composed here rather than in a suite because `no-restricted-imports` stops anything under
 * `src/modules/**` reaching into another module's `infrastructure/`, which is the rule that keeps
 * cross-module calls on application services and domain events. This file is the sanctioned place
 * for that composition and already does it for the document library.
 *
 * The resolver is here only so a move can clear the ACL cache; pass the cache a suite reads from
 * if it wants to observe that, and omit it otherwise.
 */
export function realScopeAdmin(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config?: AppConfig;
  readonly cache?: CachePort;
}): ScopeAdminService {
  const { stamps, outbox, writer } = realWriteStack(options.clock, options.unitOfWork);
  return new ScopeAdminService(
    new PrismaScopeAdminRepository(stamps),
    outbox,
    realAclResolver(options),
    writer,
  );
}

/**
 * Administering people — Slice 37.
 *
 * Here for `realScopeAdmin`'s reason: a suite outside `identity/` may not import that module's
 * `infrastructure/`, and the membership write this composes is one that other modules' suites need
 * to perform. The resolver is passed the suite's cache so "the change cleared it" is observable;
 * the repository is given the same one, because `bumpPermissionVersion` clears its own entry there.
 *
 * A real `ScryptPasswordHasher`, like every other collaborator in this file. It is only reached by
 * `setPassword`, so a suite that never sets one never pays for it.
 */
export function realUserAdmin(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config?: AppConfig;
  readonly cache?: CachePort;
}): UserAdminService {
  const { stamps, writer } = realWriteStack(options.clock, options.unitOfWork);
  const cache = options.cache ?? new FakeCache(options.clock);
  return new UserAdminService(
    new PrismaIdentityAdminRepository(stamps, cache),
    new ScryptPasswordHasher(),
    writer,
    realAclResolver({ ...options, cache }),
    unmeteredEntitlements(options.clock),
  );
}

/**
 * Administering roles — Slice 38.
 *
 * Beside `realUserAdmin` and for the same boundary reason. The resolver is here because changing a
 * role's permission set changes what `visibilityFilter`'s tenant-wide region covers, and the key
 * names the role's identifiers rather than what it grants; pass the suite's cache to observe that
 * the write cleared it.
 */
export function realRoleAdmin(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config?: AppConfig;
  readonly cache?: CachePort;
}): RoleAdminService {
  const { stamps, writer } = realWriteStack(options.clock, options.unitOfWork);
  const cache = options.cache ?? new FakeCache(options.clock);
  return new RoleAdminService(
    new PrismaIdentityAdminRepository(stamps, cache),
    writer,
    realAclResolver({ ...options, cache }),
  );
}

export function realOrganizationService(): DefaultOrganizationService {
  return new DefaultOrganizationService(new PrismaScopeRepository());
}

// --- Phase 3: the document library ---------------------------------------------------------
//
// The same boundary reason as everything above, and it bites harder here. A document-library test
// needs the *real* storage service, the real configuration service, the real folder tree and the
// real revision writer, because most of what it asserts is that those four commit together — and a
// double for any of them would be written from the same belief as the code it stands in for. But a
// suite living under `src/modules/document/` may not import `src/modules/storage/infrastructure/`,
// `src/modules/library/infrastructure/` or `src/infrastructure/`: that is the cross-module boundary
// `eslint.config.mjs` enforces, and it enforces it for tests too, correctly.
//
// So the composition lives here, in the layer whose job is knowing how the pieces fit together.

export interface DocumentLibraryStack {
  readonly storage: DefaultStorageService;
  readonly documents: DefaultDocumentService;
  /** The repository the service reads and writes through — exposed so a suite can wrap it. */
  readonly documentRepository: DocumentRepository;
  /** Check-out, check-in and publication — what Phase 10's cascade assertions need revisions from. */
  readonly control: RevisionControlService;
  readonly libraries: LibraryAdminService;
  readonly configuration: ConfigurationService;
  readonly numbering: NumberingAdminService;
  /** The filesystem adapter underneath the scoping, for asserting against the disk itself. */
  readonly localStorage: LocalStorageAdapter;
  /** The scoped port the service writes through — what the preview stack fetches bytes with. */
  readonly storagePort: TenantScopedStorage;
  /**
   * The read-audit buffer the document service records views through — Phase 17's addition.
   *
   * Exposed so a suite can flush it deterministically. 13 §5's buffer batches reads and flushes on
   * an interval, and a test that waited for the interval would be a test that sleeps.
   */
  readonly readAudit: BufferedReadAuditWriter;
  /**
   * The administered writer this stack writes through — Phase 6.1's addition.
   *
   * Exposed so `realDisposition` can be composed with the *same* writer rather than a second one.
   * The retention disposition now writes an `ARCHIVED` row on the document's timeline, and two
   * writers in one suite would mean two audit-writer instances chaining the same tenant's events —
   * which is a composition nothing ships.
   */
  readonly writer: AdministeredWriter;
  /**
   * Authoring templates and starting documents from them — Slice 102.
   *
   * Composed here rather than in a suite because it needs six collaborators this stack has already
   * assembled, the content gate among them: what a template's body reference is worth is only
   * answerable against the same `file_object` rows the documents made from it touch.
   */
  readonly templates: DocumentTemplateService;
  /**
   * Numbering, composed the way the container composes it — Slice 105A.
   *
   * The workflow stack has carried this pair since Phase 5, and this one had no numbering at all,
   * which is why no suite outside Workflow had ever drawn a number through the product. A
   * retention suite needs it for the plainest of reasons: what a disposition does to an *assigned*
   * number is only answerable against a reservation the real issuance path wrote.
   *
   * `numbers` is Document's service — manual assignment and assignment at approval. `issuance` is
   * Administration's engine underneath it, for the held blocks and the voided values a suite has
   * to be able to tell a purged one apart from.
   */
  readonly numbers: DefaultDocumentNumberService;
  readonly issuance: NumberingIssueService;
}

export interface DocumentLibraryOptions {
  /**
   * The document repository, when a suite needs to hold one lifecycle transition against another
   * — Slice 50. The real one by default; a suite that passes its own passes the real one wrapped.
   */
  readonly documentRepository?: DocumentRepository;
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config: AppConfig;
  readonly registry: TenantRegistry;
  /** Where the filesystem driver writes. A temporary directory, per suite. */
  readonly storageRoot: string;
  readonly signingSecret: string;
  readonly antivirus: AntivirusPort;
  /** Answers `userExists`. Identity's own admin service needs a database this suite has not seeded. */
  readonly users: Pick<UserAdminService, 'get'>;
  /** Overrides for the settings Document reads — Phase 6.1's `locale.timezone`. */
  readonly documentSettings?: Readonly<Record<string, unknown>>;
  /** Overrides for Phase 10's retention settings — the recycle-bin window, the blob grace. */
  readonly retentionSettings?: Readonly<Record<string, unknown>>;
  /**
   * The cache the document service's ACL resolver clears when a document moves — Slice 34.
   *
   * Shared with a suite's own resolver so that "the move cleared it" is observable, which is the
   * arrangement two processes have over one Redis. Omitted, the stack gets a cache of its own and
   * the invalidation is real but unobserved.
   */
  readonly aclCache?: CachePort;
  /**
   * The upload-time thumbnailer — Slice 103.
   *
   * Absent, the stack gets a double that draws nothing, which is right for the fifteen suites that
   * upload PDFs. A suite that uploads a real PNG and cares what the artefact does to the reference
   * count passes `new ThumbnailService(...)`, or simply the real one this factory now builds.
   */
  readonly thumbnailer?: {
    generate(revisionId: string, fileObjectId: string, mimeType: string): Promise<void>;
  };
}

/**
 * The object store the S3 driver talks to, under the real tenant scoping — for a suite whose
 * property belongs to the store rather than to our code (a tamper, a reclamation, an orphan).
 *
 * The production adapter and the production wrapper, composed as the container composes them for
 * `STORAGE_DRIVER=S3`. Needs the MinIO from `infra/docker-compose.yml`, which CI's integration job
 * runs; the credentials are the job's own.
 */
export function realS3TenantStorage(registry: TenantRegistry): {
  readonly scoped: TenantScopedStorage;
} {
  const s3 = new S3StorageAdapter({
    driver: 'S3',
    bucket: process.env['STORAGE_BUCKET'] ?? 'munaxa-docs',
    region: 'us-east-1',
    endpoint: process.env['STORAGE_ENDPOINT'] ?? 'http://127.0.0.1:9000',
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env['STORAGE_ACCESS_KEY_ID'] ?? 'edms-local',
      secretAccessKey: process.env['STORAGE_SECRET_ACCESS_KEY'] ?? 'local-development-only',
    },
    now: () => new Date(),
  } as never);
  return { scoped: new TenantScopedStorage(s3, registry, new RecordingMetrics()) };
}

/**
 * Everything the document library is, wired the way the container wires it.
 *
 * The storage adapter is the real filesystem one *under the real tenant scoping*, so an upload in a
 * suite using this genuinely writes bytes to a genuinely prefixed path — which is what makes the
 * isolation assertions about the filesystem rather than about a wrapper.
 */
export function realDocumentLibrary(options: DocumentLibraryOptions): DocumentLibraryStack {
  const { stamps, outbox, readAudit, writer } = realWriteStack(options.clock, options.unitOfWork);

  const localStorage = new LocalStorageAdapter({
    root: options.storageRoot,
    transferUrl: 'http://localhost:3001/api/v1/storage/local',
    signingSecret: options.signingSecret,
    now: () => options.clock.now(),
  });
  const scopedStorage = new TenantScopedStorage(
    localStorage,
    options.registry,
    new RecordingMetrics(),
  );
  const storage = new DefaultStorageService(
    new PrismaFileObjectRepository(stamps),
    new PrismaUploadSessionRepository(stamps),
    scopedStorage,
    options.antivirus,
    options.clock,
    outbox,
    options.config,
    writer,
    unmeteredEntitlements(options.clock),
  );

  const configurationRepository = new PrismaConfigurationRepository(stamps);
  const configuration = new ConfigurationService(configurationRepository, outbox, writer);
  // The registry Library holds and Document fills at boot. Filled below, once the participant
  // has the collaborators it needs — so a folder delete in a suite genuinely cascades to the
  // documents inside it, which is the property Phase 10 added.
  const folderContents = new FolderContentsRegistry();
  const libraries = new LibraryAdminService(
    new PrismaLibraryAdminRepository(stamps),
    realOrganizationService(),
    outbox,
    realAclResolver({
      clock: options.clock,
      unitOfWork: options.unitOfWork,
      config: options.config,
      ...(options.aclCache !== undefined && { cache: options.aclCache }),
    }),
    folderContents,
    writer,
  );

  /*
   * The suite's cache reaches the *document repository's* resolver too — Slice 39.
   *
   * The two collaborators above already map `aclCache` onto the factory's `cache`; this line did
   * not, and `realAclResolver` falls back to a `FakeCache` of its own when it is absent. So the
   * resolver behind `documents.list` held a cache no mutation in the stack could clear, and a suite
   * that warmed a filter through the list and then performed a write saw the write invalidate a
   * different map. In the container there is one `CACHE_PORT`, and this is what says so.
   *
   * Harmless until now only because every suite using this stack runs it at `cacheTtlSeconds: 0`,
   * where the resolver reads and writes nothing either way.
   */
  const builtDocumentRepository = realDocumentRepository({
    ...options,
    ...(options.aclCache !== undefined && { cache: options.aclCache }),
  });
  const documentRepository = options.documentRepository ?? builtDocumentRepository;
  const documents = new DefaultDocumentService(
    documentRepository,
    new PrismaDocumentActivityRepository(builtDocumentRepository),
    new AdministrationConfigurationAdapter(
      configuration,
      realOrganizationService(),
      options.users as UserAdminService,
    ),
    new LibraryPlacementAdapter(libraries),
    realOrganizationService(),
    new StorageContentGateAdapter(storage),
    new PrismaRevisionWriter(stamps, outbox),
    // The thumbnailer's whole contract is that it never fails a document, and Phase 3 draws one only
    // for PNG. A suite uploading PDFs would get nothing from the real implementation, so a double
    // that does nothing is honest about that rather than pretending to render.
    //
    // A suite that uploads a real PNG passes the real one — Slice 103. What the thumbnailer does to
    // `file_object.ref_count` is only answerable against the real implementation, and this double
    // being the default everywhere is why nothing had ever asked. The default stays, because
    // changing it would change fifteen suites that upload PDFs and get nothing either way.
    options.thumbnailer ?? { generate: () => Promise.resolve() },
    // Phase 10's two seams, both real: the hold that refuses a delete and the scheduler that
    // writes the clock a delete starts. Doubles would defeat the point — what the suites assert is
    // that the refusal and the schedule commit with the delete.
    new DefaultLegalHoldService(
      new PrismaLegalHoldRepository(stamps),
      new PrismaRetentionScheduleRepository(stamps),
      outbox,
      writer,
    ),
    realRetentionScheduler({
      clock: options.clock,
      unitOfWork: options.unitOfWork,
      ...(options.retentionSettings !== undefined && { settings: options.retentionSettings }),
    }),
    outbox,
    readAudit,
    // Phase 6.1: the expiry sweep resolves `locale.timezone` through this. A suite that needs a
    // different zone passes `documentSettings`, exactly as `retentionSettings` overrides Phase
    // 10's — the catalogue default (`UTC`) otherwise.
    settingsReaderFor(options.documentSettings ?? {}),
    realAclResolver({
      clock: options.clock,
      unitOfWork: options.unitOfWork,
      config: options.config,
      ...(options.aclCache !== undefined && { cache: options.aclCache }),
    }),
    writer,
  );

  // The container does this in `DocumentModule.onModuleInit`; a suite that skipped it would have
  // a folder delete that silently left its documents live — the Phase 2 behaviour Phase 10 fixed.
  folderContents.register(
    new DocumentFolderContentsParticipant(
      documentRepository,
      new PrismaRevisionWriter(stamps, outbox),
      new StorageContentGateAdapter(storage),
      new DefaultLegalHoldService(
        new PrismaLegalHoldRepository(stamps),
        new PrismaRetentionScheduleRepository(stamps),
        outbox,
        writer,
      ),
      realRetentionScheduler({
        clock: options.clock,
        unitOfWork: options.unitOfWork,
        ...(options.retentionSettings !== undefined && { settings: options.retentionSettings }),
      }),
      outbox,
      stamps,
    ),
  );

  /*
   * Numbering, wired as the container wires it — Slice 105A.
   *
   * Administration's issuance engine over the real counters and reservations, and Document's
   * number service over that, resolving the document's own codes through the same two adapters
   * `documents` above is given. Identical composition to the workflow stack's, which is the point:
   * a number drawn here is a number drawn the way the product draws one.
   *
   * This stack had no numbering at all, which is why no suite outside Workflow had ever drawn a
   * number through the product — and why what a retention disposition does to an *assigned* one
   * had never been asked. The settings reader is the catalogue's defaults with the suite's
   * overrides on top, like every other reader here.
   */
  const issuance = new NumberingIssueService(
    new PrismaNumberIssueRepository(),
    settingsReaderFor(options.documentSettings ?? {}),
    writer,
  );
  const documentNumbers = new DefaultDocumentNumberService(
    documentRepository,
    new AdministrationConfigurationAdapter(
      configuration,
      realOrganizationService(),
      options.users as UserAdminService,
    ),
    new LibraryPlacementAdapter(libraries),
    realOrganizationService(),
    issuance,
    outbox,
    writer,
  );

  return {
    documentRepository,
    storage,
    documents,
    control: new RevisionControlService(
      documentRepository,
      new PrismaDocumentLockRepository(stamps),
      new PrismaRevisionWriter(stamps, outbox),
      new StorageContentGateAdapter(storage),
      new AdministrationConfigurationAdapter(
        configuration,
        realOrganizationService(),
        options.users as UserAdminService,
      ),
      documents,
      settingsReaderFor({}),
      realRetentionScheduler({
        clock: options.clock,
        unitOfWork: options.unitOfWork,
        ...(options.retentionSettings !== undefined && { settings: options.retentionSettings }),
      }),
      outbox,
      writer,
    ),
    libraries,
    configuration,
    numbering: new NumberingAdminService(configurationRepository, outbox, writer),
    localStorage,
    storagePort: scopedStorage,
    readAudit,
    writer,
    templates: new DocumentTemplateService(
      new PrismaDocumentTemplateRepository(stamps),
      new AdministrationConfigurationAdapter(
        configuration,
        realOrganizationService(),
        options.users as UserAdminService,
      ),
      new LibraryPlacementAdapter(libraries),
      new StorageContentGateAdapter(storage),
      // Templates sit behind a feature flag whose catalogue default is off, so a suite composing
      // this stack would get "turned off for this organisation" from every call. On here, and
      // overridable through `documentSettings` like every other setting this stack reads.
      settingsReaderFor({
        [Settings.FEATURE_DOCUMENT_TEMPLATES.key]: true,
        ...(options.documentSettings ?? {}),
      }),
      documents,
      writer,
    ),
    numbers: documentNumbers,
    issuance,
  };
}

// --- Phase 4: the workflow engine ------------------------------------------------------------
//
// The same boundary reason again, and the sharpest instance of it yet. Almost everything the engine
// suite asserts is a property of the *database*: a task decided once under concurrency, a quorum
// counted correctly while two people decide at the same instant, a rolled-back decision leaving no
// trace, a paused timer resuming with the duration it had left. A repository double cannot be asked
// any of those, because it is written from the same belief as the code it stands in for.
//
// So the engine is composed here with its real repositories, the real audit writer, the real outbox
// and the real transaction boundary — and only the two genuinely external things are stood in for:
// the queue, because Redis is not what these assertions are about, and the directory, because who
// works here is Identity's suite to prove.

export interface WorkflowEngineStack {
  readonly engine: WorkflowEngine;
  readonly approvals: ApprovalService;
  readonly routing: ApprovalRoutingService;
  /**
   * Phase 5's numbering, composed the way the container composes it — the issuance service over
   * the real sequences and reservations, and Document's number service over that. Null when the
   * stack was built `withoutNumbering`, which is Phase 4's deliberately unbound state.
   */
  readonly numbers: DefaultDocumentNumberService | null;
  /** The issuance engine underneath it, for held blocks and the reservation listing. */
  readonly issuance: NumberingIssueService | null;
  /**
   * Phase 2's definition administration, composed here too.
   *
   * The engine suite needs a *published* version to bind to, and seeding one directly would
   * sidestep the trigger that refuses a draft binding — which is one of the properties the suite
   * asserts. So a definition is authored and published through the real service, exactly as an
   * administrator would.
   */
  readonly definitions: WorkflowAdminService;
  /** Every job the engine handed to the queue, in order. The scheduling assertions read this. */
  readonly enqueued: EnqueuedTimerJob[];
  /** The timers and the repository under the engine, for composing D-13's recovery beside it. */
  readonly timers: WorkflowTimers;
  readonly repository: PrismaWorkflowEngineRepository;
  /** Job identifiers the engine asked to cancel — what "cancelling a stage cancels its timers" is. */
  readonly cancelled: string[];
}

export interface EnqueuedTimerJob {
  readonly queue: string;
  readonly jobId: string;
  readonly delayMs: number;
}

export interface WorkflowEngineOptions {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  /**
   * Phase 14: every document repository now carries the resolver, which reads its bounds here.
   * Optional, because a suite about approval routing has no opinion about the ACL cache — see
   * `UNCACHED_ACL_CONFIG`, which is what it gets.
   */
  readonly config?: AppConfig;
  readonly documents: DefaultDocumentService;
  readonly configuration: ConfigurationService;
  /**
   * Who works here.
   *
   * A double rather than the real `PrismaUserDirectory`, and deliberately: a suite about the engine
   * seeds two or three people directly and asserts about routing, not about whether Identity reads
   * `user_role` correctly — which is `identity-admin.integration.spec.ts`'s job. The one thing it
   * must be honest about is `activeAmong`, because "a resolver that yields nobody fails loudly" is a
   * property this suite does assert.
   */
  readonly directory: WorkflowDirectory;
  /**
   * Composes the engine with `DOCUMENT_NUMBER_ALLOCATOR` unbound — Phase 4's state, kept
   * composable because "an approval completes honestly unnumbered when nothing is bound" is
   * still a property of the engine worth asserting.
   */
  readonly withoutNumbering?: boolean;
  /**
   * Phase 11's gate, from `realDelegation`. Absent composes the engine the way Phase 4 shipped it,
   * where only the assignee decides — which is still a property worth asserting, and is what the
   * engine's own suite continues to exercise.
   */
  readonly delegations?: WorkflowDelegationGate | undefined;
  /**
   * A real queue underneath the recording one — RC validation, D-13. Absent, jobs are recorded and
   * go nowhere, which is what every assertion about *when* a job is handed over wants. Present,
   * they are recorded *and* handed to it, for a suite whose property is what the broker holds.
   */
  readonly queue?: QueuePort;
}

// --- Phase 6: revision control ---------------------------------------------------------------
//
// The same boundary reason a third time. What this suite asserts is what only the database can
// answer: two check-outs racing against `uq_document_lock_live`, two publishes racing against
// `uq_revision_published`, a restore that costs a reference rather than a copy, and the frozen-
// content refusal while CHECKED_OUT — so the service is composed here with its real lock
// repository, its real revision writer, the real content gate and the real transaction boundary.

export interface RevisionControlStack {
  readonly control: RevisionControlService;
  readonly revisionQueries: RevisionQueryService;
  /**
   * The lock repository this stack is using — exposed so a suite can wrap it, not replace it.
   *
   * The boundary lint forbids a suite outside `modules/document/` constructing that module's
   * infrastructure, and wrapping the *real* one is the only honest way to hold one check-out
   * against another: a double would answer from the same belief as the code under test.
   */
  readonly locks: DocumentLockRepository;
}

export interface RevisionControlOptions {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly documents: DefaultDocumentService;
  readonly configuration: ConfigurationService;
  readonly storage: DefaultStorageService;
  /** The scoped port, for the compare API's text section reading artefact blobs back. */
  readonly storagePort: StoragePort;
  readonly config: AppConfig;
  /** Answers `userExists`, the way the library stack takes it. */
  readonly users: Pick<UserAdminService, 'get'>;
  /**
   * The lock repository, when a suite needs to hold one check-out against another — Slice 49.
   *
   * The real one by default. A suite that passes its own passes the *real* one wrapped, because
   * the interleaving worth proving is the one where both callers read a live lock and only one
   * release lands, and nothing in the service is a seam between those two moments.
   */
  readonly locks?: DocumentLockRepository;
  /**
   * The revision writer, on the same terms as `locks` — Slice 98.
   *
   * The real one by default, and a suite that passes its own passes the real one *subclassed*:
   * what is worth proving is the interleaving where two callers both read one working draft as
   * `DRAFT` and only one of them discards it, and nothing in the service is a seam between those
   * two moments.
   */
  readonly revisions?: PrismaRevisionWriter;
}

/**
 * The real revision writer, held on the way out of `describe` — Slice 98.
 *
 * Composed here rather than in a suite because it needs the same stamps and outbox
 * `realRevisionControl` builds, and a subclass rather than a double because what is under test is
 * what PostgreSQL does with two callers ending one working draft: `super.describe` runs the real
 * query inside the caller's real transaction and the hold only decides when the rest follows.
 *
 * `discardWorkingDraft` is the only caller that describes a *draft on a lock*, so the hold is
 * given the revision it just read and a suite can park on exactly the one it means.
 */
export function parkedRevisionWriter(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly hold: (revisionId: string) => Promise<void>;
}): PrismaRevisionWriter {
  const { stamps, outbox } = realWriteStack(options.clock, options.unitOfWork);
  const hold = options.hold;
  class HeldRevisionWriter extends PrismaRevisionWriter {
    override async describe(documentId: string, revisionId: string) {
      const facts = await super.describe(documentId, revisionId);
      await hold(revisionId);
      return facts;
    }
  }
  return new HeldRevisionWriter(stamps, outbox);
}

export function realRevisionControl(options: RevisionControlOptions): RevisionControlStack {
  const { stamps, outbox, writer } = realWriteStack(options.clock, options.unitOfWork);

  // The catalogue defaults, the same way the engine stack answers settings for a tenant with no
  // override — the lock expiry these suites exercise is the product's own default.
  const settings = {
    get: (definition: { defaultValue: unknown }) => Promise.resolve(definition.defaultValue),
  } as never;

  const locks = options.locks ?? new PrismaDocumentLockRepository(stamps);
  const control = new RevisionControlService(
    realDocumentRepository(options),
    locks,
    options.revisions ?? new PrismaRevisionWriter(stamps, outbox),
    new StorageContentGateAdapter(options.storage),
    new AdministrationConfigurationAdapter(
      options.configuration,
      realOrganizationService(),
      options.users as UserAdminService,
    ),
    options.documents,
    settings,
    realRetentionScheduler({ clock: options.clock, unitOfWork: options.unitOfWork }),
    outbox,
    writer,
  );

  return {
    control,
    locks,
    revisionQueries: new RevisionQueryService(
      new PrismaRevisionQueryRepository(),
      writer,
      realPreviewQuery(options),
    ),
  };
}

// --- Phase 7: the preview pipeline -----------------------------------------------------------
//
// The same boundary reason once more. What the preview suite asserts is what only the database
// and the filesystem can answer: a render refused before the scan verdict is CLEAN, artefact
// rows that do not duplicate under redelivery, derived blobs under the derived/ prefix and
// excluded from the source's accounting — so the stack is composed here from the real
// repositories, the real renderers and the real storage service, with only the queue recorded.

/**
 * The real ACL resolver, with the real walk behind it.
 *
 * Phase 14 gave `PrismaAclResolver` four collaborators where it had one, and five call sites in this
 * file constructed it by hand. One factory instead, so a suite cannot accidentally assemble a
 * resolver over a *different* chain reader or a warm cache and then assert a permission answer from
 * it — which would be a suite testing something other than the product.
 *
 * The cache defaults to a `FakeCache` over the suite's own clock, so a test that wants to assert
 * cold-cache equivalence sets `ACL_CACHE_TTL_SECONDS=0` in its config, and one that wants to assert
 * invalidation can inspect this instance.
 */
/**
 * The write half of the ACL model, over the same collaborators the container binds.
 *
 * Assembled here rather than in the suite for the reason every other stack is: the boundary lint
 * forbids a test in one module reaching into another module's `infrastructure/`, and an ACL suite
 * composing itself would have to reach into two.
 *
 * The resolver is shared with whatever else the suite builds, and that is deliberate — the service
 * refuses an edit on a node the caller cannot itself reach, and it asks the *same* resolver the
 * guard would. Two instances would let a suite pass with a privilege-escalation check that never
 * saw the entries the test had just written.
 */
export function realPermissions(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config?: AppConfig;
  readonly cache?: CachePort;
  readonly resolver?: PrismaAclResolver;
}): {
  readonly permissions: DefaultPermissionService;
  readonly resolver: PrismaAclResolver;
  readonly chains: PrismaScopeChainReader;
  readonly cache: CachePort;
  readonly enqueuedJobs: {
    readonly queue: string;
    readonly jobId: string;
    readonly payload: unknown;
  }[];
} {
  const cache = options.cache ?? new FakeCache(options.clock);
  const resolver = options.resolver ?? realAclResolver({ ...options, cache });
  const stamps = new RecordStamps(options.clock);
  const { outbox, writer } = realWriteStack(options.clock, options.unitOfWork);
  const chains = new PrismaScopeChainReader(new PrismaScopeRepository());
  const enqueuedJobs: { queue: string; jobId: string; payload: unknown }[] = [];

  return {
    permissions: new DefaultPermissionService(
      new PrismaAclRepository(stamps),
      // The real reader, like every other collaborator here: a suite exercising the permission
      // service exercises the subject-name projection too, tenant clause and all.
      new PrismaAclSubjectNameReader(),
      chains,
      resolver,
      outbox,
      writer,
    ),
    resolver,
    chains,
    cache,
    enqueuedJobs,
  };
}

/**
 * The real document repository, with a place to stand inside a delete — Slice 117.
 *
 * `setDeleted` is where an individual delete takes its row, and a suite proving what a folder
 * cascade does to a document somebody is deleting underneath it needs to hold one transaction
 * open there while the other runs. Every statement below the override is the production one; the
 * seam lives here rather than in the suite because a module's test may not reach into another
 * module's internals, and the cascade is Document's while the folder is Library's.
 */
export class ParkingDocumentRepository extends PrismaDocumentRepository {
  /** Settled once the target's row is taken and this transaction is still open. */
  reached: (() => void) | null = null;
  /** Awaited before the delete goes on, so the caller decides when it commits. */
  admit: Promise<void> | null = null;
  /** Whose delete to park on; a suite deletes plenty of other documents. */
  target: string | null = null;

  override async setDeleted(
    id: Parameters<PrismaDocumentRepository['setDeleted']>[0],
    expectedVersion: number,
    deleted: boolean,
    marks?: Parameters<PrismaDocumentRepository['setDeleted']>[3],
  ): Promise<void> {
    await super.setDeleted(id, expectedVersion, deleted, marks);
    const gate = this.admit;
    if (gate !== null && deleted && String(id) === this.target) {
      this.admit = null;
      this.reached?.();
      await gate;
    }
  }
}

export function realDocumentRepository(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config?: AppConfig;
  readonly cache?: CachePort;
}): PrismaDocumentRepository {
  return new PrismaDocumentRepository(new RecordStamps(options.clock), realAclResolver(options));
}

export function realAclResolver(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config?: AppConfig;
  readonly cache?: CachePort;
}): PrismaAclResolver {
  const stamps = new RecordStamps(options.clock);
  return new PrismaAclResolver(
    options.unitOfWork,
    new PrismaAclRepository(stamps),
    new PrismaScopeChainReader(new PrismaScopeRepository()),
    options.cache ?? new FakeCache(options.clock),
    withAclDefaults(options.config),
  );
}

/**
 * The suite's config, with an `acl` section if it did not state one.
 *
 * Merged rather than substituted, because most suites hand these factories a hand-built partial
 * `AppConfig` carrying only the two or three sections they care about — and a resolver that
 * silently used a *whole* different config than the rest of the stack would be the subtlest
 * possible way for a suite to stop testing the product.
 */
function withAclDefaults(config: AppConfig | undefined): AppConfig {
  const base = config ?? ({} as AppConfig);
  return { ...base, acl: base.acl ?? UNCACHED_ACL };
}

/**
 * The resolver's configuration for a suite that has not stated one: **the cache off**.
 *
 * Deliberately not the production default. A suite that seeds an ACL entry and then asserts what a
 * caller sees must be asking the database, not a decision this process cached thirty seconds ago
 * under a different set of rows — and the difference between those two is invisible in a green
 * build. The suites that assert the cache is *correct* pass a config with a TTL and a `FakeCache`
 * they can inspect, which is the only way to test a cache without also testing through it.
 */
const UNCACHED_ACL: AppConfig['acl'] = { cacheTtlSeconds: 0, maxSubjectEntries: 5_000 };

export interface PreviewStackOptions {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly storage: DefaultStorageService;
  readonly storagePort: StoragePort;
  readonly config: AppConfig;
  /** `NONE` by default — the honest CI shape; a suite that has LibreOffice passes the real one. */
  readonly officeConverter?: OfficeConverter;
  readonly ocr?: OcrPort;
}

export interface PreviewStack {
  readonly render: PreviewRenderService;
  readonly ocr: PreviewOcrService;
  readonly queries: PreviewQueryService;
  /** What the render decided to hand the slow lane. */
  readonly enqueuedOcrJobs: {
    readonly queue: string;
    readonly jobId: string;
    readonly payload: unknown;
  }[];
}

export function realPreviewStack(options: PreviewStackOptions): PreviewStack {
  const { stamps, outbox } = realWriteStack(options.clock, options.unitOfWork);
  const registry = new DefaultRendererRegistry();
  registry.register(new PdfRenderer());
  registry.register(new OfficeRenderer(options.officeConverter ?? new NoOfficeConverter()));
  registry.register(new ImageRenderer());
  registry.register(new TextRenderer());

  const enqueuedOcrJobs: PreviewStack['enqueuedOcrJobs'] = [];
  const queue = {
    enqueue: (queueName: string, payload: object, jobOptions: { jobId: string }) => {
      enqueuedOcrJobs.push({ queue: queueName, jobId: jobOptions.jobId, payload });
      return Promise.resolve({
        queue: queueName,
        jobId: jobOptions.jobId,
        availableAt: options.clock.now(),
      });
    },
    cancel: () => Promise.resolve(false),
    depth: () => Promise.resolve({ queue: '', waiting: 0, active: 0, delayed: 0, failed: 0 }),
  } as never;
  const silentLogger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  } as never;

  const artifacts = new PrismaPreviewArtifactRepository(stamps);
  const renders = new PrismaPreviewRenderRepository(stamps);
  const ocrResults = new PrismaOcrResultRepository(stamps);

  const ocrPort: OcrPort = options.ocr ?? {
    engine: 'none',
    supports: () => false,
    extract: () => Promise.reject(new Error('No OCR engine in this suite.')),
  };

  return {
    render: new PreviewRenderService(
      options.unitOfWork,
      options.storage,
      new RegistryPreviewAdapter(registry),
      artifacts,
      renders,
      ocrResults,
      outbox,
      queue,
      options.config,
      silentLogger,
    ),
    ocr: new PreviewOcrService(
      options.unitOfWork,
      options.storage,
      ocrPort,
      artifacts,
      ocrResults,
      outbox,
      options.config,
      silentLogger,
    ),
    queries: realPreviewQuery(options),
    enqueuedOcrJobs,
  };
}

/**
 * The preview access decisions, composed with the same real pieces the container binds — so
 * "permission → state → confidentiality" and the audit rows it writes are asserted against the
 * real repositories and the real hash chain, with only the user directory a seeded double.
 */
export function realDocumentPreview(options: {
  clock: ClockPort;
  unitOfWork: UnitOfWork;
  /**
   * The read-audit buffer to record `VIEWED` into.
   *
   * Passed in rather than created here so a suite can *flush* it: since Phase 9 a view is buffered
   * (13 §5), so a test asserting that a view was recorded has to say when the batch lands. One
   * built here would be one the test could not reach, and the assertion would be about nothing.
   *
   * Typed as the core port rather than the class, so a suite under `modules/preview/` can hold one
   * without importing the audit module's internals — which the boundary lint forbids, for tests as
   * much as for code.
   */
  readAudit?: ReadAuditBuffer;
  storage: DefaultStorageService;
  storagePort: StoragePort;
  config: AppConfig;
  configuration: ConfigurationService;
  users: Pick<UserAdminService, 'get'>;
  directory: UserDirectory;
}): DocumentPreviewService {
  const stack = realWriteStack(options.clock, options.unitOfWork);
  const { stamps, writer } = stack;
  const readAudit = options.readAudit ?? stack.readAudit;
  const settings = {
    get: (definition: { defaultValue: unknown }) => Promise.resolve(definition.defaultValue),
  } as never;
  return new DocumentPreviewService(
    writer,
    realDocumentRepository(options),
    new AdministrationConfigurationAdapter(
      options.configuration,
      realOrganizationService(),
      options.users as UserAdminService,
    ),
    new PrismaRevisionWriter(stamps, new PrismaOutboxWriter(stamps)),
    options.directory,
    settings,
    readAudit,
    realPreviewQuery(options),
  );
}

function realPreviewQuery(options: {
  clock: ClockPort;
  unitOfWork: UnitOfWork;
  storage: DefaultStorageService;
  storagePort: StoragePort;
  config: AppConfig;
}): PreviewQueryService {
  const stamps = new RecordStamps(options.clock);
  return new PreviewQueryService(
    options.unitOfWork,
    new PrismaPreviewArtifactRepository(stamps),
    new PrismaPreviewRenderRepository(stamps),
    new PrismaOcrResultRepository(stamps),
    options.storage,
    options.storagePort,
    options.config,
    options.clock,
  );
}

/**
 * The production BullMQ adapter over a real Redis — RC validation, D-13.
 *
 * For a suite whose property is what the broker holds after it loses everything: a timer's delayed
 * job, a lane's schedule. `redisUrl` should name a database of the suite's own, because the suite
 * flushes it.
 */
export function realQueue(redisUrl: string): BullMqQueueAdapter {
  const logger = silentLogger();
  return new BullMqQueueAdapter(
    { redis: { url: redisUrl }, queue: { consumersEnabled: true } } as unknown as AppConfig,
    logger,
    { increment: () => undefined, observe: () => undefined, gauge: () => undefined },
    // `elapsedMs` too: the worker's `finally` records the job's duration before it releases the
    // tenant's slot, and a clock without it strands the slot (`scheduler-execution` says why).
    { now: () => new Date(), timestamp: () => Date.now(), elapsedMs: () => 0 },
  );
}

export function realWorkflowEngine(options: WorkflowEngineOptions): WorkflowEngineStack {
  const { stamps, outbox, writer } = realWriteStack(options.clock, options.unitOfWork);
  const repository = new PrismaWorkflowEngineRepository(stamps);
  const enqueued: EnqueuedTimerJob[] = [];
  const cancelled: string[] = [];

  // The queue, recorded rather than run. Redis is not what these assertions are about, and what
  // *is* — that a job is handed over only after the transaction commits, and that cancelling a
  // stage cancels exactly its timers — is visible in what was asked of it.
  const underneath = options.queue;
  const queue: QueuePort = {
    enqueue: (queueName, payload, jobOptions) => {
      enqueued.push({
        queue: queueName,
        jobId: jobOptions.jobId,
        delayMs: jobOptions.delayMs ?? 0,
      });
      if (underneath !== undefined) {
        return underneath.enqueue(queueName, payload, jobOptions);
      }
      return Promise.resolve({
        queue: queueName,
        jobId: jobOptions.jobId,
        availableAt: options.clock.now(),
      });
    },
    cancel: (queueName, jobId) => {
      cancelled.push(jobId);
      return underneath === undefined ? Promise.resolve(true) : underneath.cancel(queueName, jobId);
    },
    depth: (queueName) =>
      Promise.resolve({ queue: queueName, waiting: 0, active: 0, delayed: 0, failed: 0 }),
    // The engine declares no schedules; these exist so the double still satisfies the port.
    schedule: () => Promise.resolve(),
    unschedule: () => Promise.resolve(),
  };

  const routingRepository = new PrismaApprovalRoutingRepository(stamps);
  const routing = new ApprovalRoutingService(routingRepository, writer);

  const logger = {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  } as unknown as Logger;

  const timers = new WorkflowTimers(repository, queue, logger, stamps);

  // The tenant's timezone, answered the way the settings reader answers it for a tenant with no
  // override: the catalogue default. UTC, so the deadline and numbering assertions read as the
  // dates somebody would check on a wall calendar.
  const settings = {
    get: (definition: { defaultValue: unknown }) => Promise.resolve(definition.defaultValue),
  } as never;

  // Phase 5's numbering, wired as the container wires it: Administration's issuance service over
  // the real counters and reservations, Document's number service resolving the document's own
  // codes, and the workflow adapter over that — bound to the engine's seam.
  const issuance = options.withoutNumbering
    ? null
    : new NumberingIssueService(new PrismaNumberIssueRepository(), settings, writer);
  const numbers =
    issuance === null
      ? null
      : new DefaultDocumentNumberService(
          realDocumentRepository(options),
          new AdministrationConfigurationAdapter(
            options.configuration,
            realOrganizationService(),
            // `userExists` is the one question this adapter would ask Identity, and numbering never
            // asks it.
            { get: () => Promise.resolve(null) } as never,
          ),
          new LibraryPlacementAdapter(
            new LibraryAdminService(
              new PrismaLibraryAdminRepository(stamps),
              realOrganizationService(),
              outbox,
              realAclResolver({ clock: options.clock, unitOfWork: options.unitOfWork }),
              new FolderContentsRegistry(),
              writer,
            ),
          ),
          realOrganizationService(),
          issuance,
          outbox,
          writer,
        );

  const engine = new WorkflowEngine(
    repository,
    new DocumentContextAdapter(options.documents),
    new PrismaWorkflowVersionReader(),
    new WorkflowCalendarAdapter(routing, settings),
    outbox,
    logger,
    new ParticipantResolver(options.directory),
    timers,
    writer,
    realAclResolver({ clock: options.clock, unitOfWork: options.unitOfWork }),
    numbers === null ? null : new DocumentNumberAllocatorAdapter(numbers),
    options.delegations ?? null,
  );

  return {
    engine,
    approvals: new ApprovalService(new PrismaApprovalQueryRepository(stamps), writer),
    routing,
    definitions: new WorkflowAdminService(new PrismaWorkflowAdminRepository(stamps), writer),
    numbers,
    issuance,
    enqueued,
    cancelled,
    timers,
    repository,
  };
}

// --- Phase 8: search --------------------------------------------------------------------------
//
// The same boundary reason, at its sharpest: nearly everything the search suite asserts is a
// property of the database — a permission predicate refusing rows inside the query, facet
// counts that cannot leak, tsvector matches across Arabic spellings, a rebuild swapping under
// a live reader. So the stack is the real resolver, the real projection, the real PostgreSQL
// adapters under the real tenant scoping, with only the queue recorded.

export interface SearchStackOptions {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config: AppConfig;
  readonly registry: TenantRegistry;
  readonly storage: DefaultStorageService;
  readonly storagePort: StoragePort;
  /**
   * The source reader the stack is built on. Defaults to the real one, and a suite that supplies
   * its own is expected to supply a *subclass* of the real one — the seam exists so an ordering
   * proof can park inside a real read, not so a double can answer from the same belief as the
   * code it stands in for.
   */
  readonly source?: PrismaSearchSourceReader;
  /**
   * The rebuild's own record, on the same terms as `source`: a suite supplying its own supplies a
   * wrapper over the real repository, so an ordering proof parks around a real read rather than
   * around a double's idea of one.
   */
  readonly rebuildRepository?: PrismaSearchRebuildRepository;
}

export interface SearchStack {
  readonly search: DefaultSearchService;
  /** The scoped engine itself, for asserting the tenant-overwrite behaviour directly. */
  readonly engine: TenantScopedSearch;
  readonly projection: SearchProjectionService;
  readonly rebuilds: SearchRebuildService;
  readonly savedSearches: SavedSearchService;
  readonly acl: PrismaAclResolver;
  readonly index: PostgresIndexAdapter;
  readonly source: PrismaSearchSourceReader;
  readonly rebuildRepository: PrismaSearchRebuildRepository;
  /** What a rebuild request handed the lane. */
  readonly enqueuedJobs: {
    readonly queue: string;
    readonly jobId: string;
    readonly payload: unknown;
  }[];
}

export function realSearchStack(options: SearchStackOptions): SearchStack {
  const { stamps, audit, outbox, writer } = realWriteStack(options.clock, options.unitOfWork);

  const source = options.source ?? new PrismaSearchSourceReader(options.unitOfWork);
  const acl = realAclResolver(options);
  const index = new PostgresIndexAdapter(options.clock);
  const engine = new TenantScopedSearch(new PostgresSearchAdapter(), options.registry);
  const rebuildRepository = options.rebuildRepository ?? new PrismaSearchRebuildRepository(stamps);
  const previews = realPreviewQuery(options);

  const projection = new SearchProjectionService(
    source,
    acl,
    index,
    rebuildRepository,
    outbox,
    options.unitOfWork,
    options.config,
    previews,
    stamps,
  );

  const enqueuedJobs: SearchStack['enqueuedJobs'] = [];
  const queue = {
    enqueue: (queueName: string, payload: object, jobOptions: { jobId: string }) => {
      enqueuedJobs.push({ queue: queueName, jobId: jobOptions.jobId, payload });
      return Promise.resolve({
        queue: queueName,
        jobId: jobOptions.jobId,
        availableAt: options.clock.now(),
      });
    },
    cancel: () => Promise.resolve(false),
    depth: () => Promise.resolve({ queue: '', waiting: 0, active: 0, delayed: 0, failed: 0 }),
  } as never;

  return {
    search: new DefaultSearchService(
      engine,
      acl,
      source,
      // The real reader, like every other collaborator here: a suite exercising search exercises
      // the label projection too, tenant clause and all.
      new PrismaFacetLabelReader(),
      new PrismaRecentSearchRepository(),
      audit,
      options.unitOfWork,
      options.config,
      stamps,
    ),
    projection,
    rebuilds: new SearchRebuildService(
      rebuildRepository,
      source,
      index,
      queue,
      outbox,
      options.unitOfWork,
      options.config,
      projection,
      writer,
    ),
    savedSearches: new SavedSearchService(
      new PrismaSavedSearchRepository(stamps),
      new PrismaRecentSearchRepository(),
      options.config,
      writer,
    ),
    engine,
    acl,
    index,
    source,
    rebuildRepository,
    enqueuedJobs,
  };
}

// --- Phase 9: audit and compliance -------------------------------------------------------------
//
// The same boundary reason once more, and the assertions are as database-shaped as they get: a
// chain that verifies over rows a *real* writer appended under a *real* advisory lock, a tampered
// row the table itself refuses, a gap the sequence makes visible, a timeline the real resolver
// refuses, and a bundle whose manifest digests match bytes that genuinely went to a filesystem.
//
// The checkpoint store is deliberately the real one over a real filesystem adapter. A double would
// answer from the same belief as the code, and the property under test — that a checkpoint written
// *outside* the database is signed and refused when forged — is exactly the one a double erases.

export interface AuditStackOptions {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config: AppConfig;
  readonly storage: DefaultStorageService;
  readonly storagePort: StoragePort;
}

export interface AuditStack {
  readonly repository: PrismaAuditRepository;
  readonly writer: ChainedAuditWriter;
  readonly readAudit: BufferedReadAuditWriter;
  readonly read: AuditReadService;
  readonly verification: AuditVerificationService;
  readonly exports: AuditExportService;
  readonly exportRepository: PrismaAuditExportRepository;
  readonly checkpoints: StorageCheckpointStore;
  readonly acl: PrismaAclResolver;
  /** What an export request handed the lane. */
  readonly enqueuedJobs: { readonly queue: string; readonly jobId: string }[];
}

export function realAuditStack(options: AuditStackOptions): AuditStack {
  const { audit, outbox, writer } = realWriteStack(options.clock, options.unitOfWork);
  const repository = new PrismaAuditRepository();
  const acl = realAclResolver(options);
  const logger = silentLogger();
  const denials = new AccessDenialRecorder(audit, logger, new RecordingMetrics());

  const checkpoints = new StorageCheckpointStore(options.storagePort, options.config, logger);
  const verification = new AuditVerificationService(
    repository,
    checkpoints,
    outbox,
    options.unitOfWork,
    options.clock,
    options.config,
    logger,
    new RecordingMetrics(),
  );

  const enqueuedJobs: AuditStack['enqueuedJobs'] = [];
  const queue = {
    enqueue: (queueName: string, _payload: object, jobOptions: { jobId: string }) => {
      enqueuedJobs.push({ queue: queueName, jobId: jobOptions.jobId });
      return Promise.resolve({
        queue: queueName,
        jobId: jobOptions.jobId,
        availableAt: options.clock.now(),
      });
    },
    cancel: () => Promise.resolve(true),
    depth: (queueName: string) =>
      Promise.resolve({ queue: queueName, waiting: 0, active: 0, delayed: 0, failed: 0 }),
    schedule: () => Promise.resolve(),
    unschedule: () => Promise.resolve(),
  } satisfies QueuePort;

  const exportRepository = new PrismaAuditExportRepository();

  return {
    repository,
    writer: audit,
    readAudit: realReadAuditBuffer(options.clock, options.unitOfWork, audit),
    read: new AuditReadService(repository, acl, denials, writer),
    verification,
    exportRepository,
    exports: new AuditExportService(
      exportRepository,
      repository,
      checkpoints,
      options.storage,
      queue,
      outbox,
      options.unitOfWork,
      options.clock,
      options.config,
      logger,
      verification,
      writer,
    ),
    checkpoints,
    acl,
    enqueuedJobs,
  };
}

// --- Phase 10: soft delete and retention ------------------------------------------------------
//
// The same boundary reason a fifth time, and the sharpest yet: almost everything Phase 10 asserts
// is a property of the *database* — a cascade that takes exactly one delete's rows, a reference
// count that reaches zero across four revisions, a purge that removes eleven relations in one
// transaction while `audit_event` refuses to be one of them, and a hold whose refusal holds inside
// the transaction that would destroy. A double for any of the collaborators would be written from
// the same belief as the code it stands in for.

export interface RetentionStack {
  readonly scheduler: RetentionSchedulerService;
  readonly holds: DefaultLegalHoldService;
  readonly retention: DefaultRetentionService;
  readonly bin: DefaultRecycleBinService;
  readonly schedules: PrismaRetentionScheduleRepository;
  readonly tombstones: PrismaTombstoneRepository;
  readonly reaper: StorageBlobReaper;
}

export interface RetentionOptions {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  /** Overrides for the two settings this phase adds. Absent means the catalogue default. */
  readonly settings?: Readonly<Record<string, unknown>>;
}

/**
 * The scheduler half — what Document's own delete, restore and publication call.
 *
 * Built separately from the rest because that is exactly how the container builds it: this half
 * sits below Document and the disposition half sits above it, and a test composing them as one
 * object would be testing a composition nothing ships.
 */
export function realRetentionScheduler(options: RetentionOptions): RetentionSchedulerService {
  const { stamps, outbox, writer } = realWriteStack(options.clock, options.unitOfWork);
  return new RetentionSchedulerService(
    new PrismaRetentionScheduleRepository(stamps),
    new PrismaLegalHoldRepository(stamps),
    new PrismaRetentionPolicyReader(),
    settingsReaderFor(options.settings ?? {}),
    outbox,
    writer,
  );
}

export function realRetention(
  options: RetentionOptions & {
    readonly disposition: DocumentDisposition;
    readonly storage: StoragePort;
    /**
     * The storage *service*, for Phase 18's integrity sweep.
     *
     * Optional so that the fifteen suites which never fire that schedule are unchanged; the cast
     * below is what a suite gets if it calls the sweep without supplying one, which fails loudly
     * at the call rather than quietly reporting a pass that never ran.
     */
    readonly storageService?: DefaultStorageService;
    /**
     * The legal-hold repository, when a suite needs its own — the same door `disposition` uses.
     *
     * A suite proving what the sweep does with a hold that arrives *between* the read that forms
     * its belief and the transaction that acts on it needs somewhere to stand between the two, and
     * `listLiveFor` is where the belief is formed. What a suite passes is this real repository
     * subclassed, so every statement underneath is still the production one.
     */
    readonly holds?: PrismaLegalHoldRepository;
    /**
     * The schedule repository, for the same reason and through the same door — Slice 90.
     *
     * `purge` forms its belief from guard reads and then writes; a suite proving what two sweeps
     * holding the same schedule do to each other needs somewhere to stand between the last guard
     * and the first write, and `deleteForDocument` is that statement.
     */
    readonly schedules?: PrismaRetentionScheduleRepository;
    /**
     * Phase 6.1's `DOCUMENT_EXPIRY`. Optional for the same reason `storageService` is: the suites
     * that never fire `documents.expire-effective` are unchanged, and one that calls the sweep
     * without supplying it fails by name rather than by reporting a pass that never ran.
     */
    readonly documentExpiry?: DocumentExpiry;
  },
): RetentionStack {
  const { stamps, outbox, writer } = realWriteStack(options.clock, options.unitOfWork);
  const schedules = options.schedules ?? new PrismaRetentionScheduleRepository(stamps);
  const holdRepository = options.holds ?? new PrismaLegalHoldRepository(stamps);
  const tombstones = new PrismaTombstoneRepository();
  const reaper = new StorageBlobReaper(
    options.storage,
    options.unitOfWork,
    silentLogger(),
    options.storageService ?? (null as unknown as DefaultStorageService),
    stamps,
  );

  return {
    scheduler: new RetentionSchedulerService(
      schedules,
      holdRepository,
      new PrismaRetentionPolicyReader(),
      settingsReaderFor(options.settings ?? {}),
      outbox,
      writer,
    ),
    holds: new DefaultLegalHoldService(holdRepository, schedules, outbox, writer),
    retention: new DefaultRetentionService(
      schedules,
      holdRepository,
      tombstones,
      options.disposition,
      reaper,
      options.documentExpiry ?? {
        expireEffective: () => {
          throw new Error(
            'This suite called the effective-window sweep without supplying `documentExpiry`.',
          );
        },
      },
      settingsReaderFor(options.settings ?? {}),
      outbox,
      silentLogger(),
      writer,
    ),
    bin: new DefaultRecycleBinService(new PrismaRecycleBinRepository(), writer),
    schedules,
    tombstones,
    reaper,
  };
}

// --- Phase 11: delegation ---------------------------------------------------------------------
//
// The same boundary reason again, and it is the sharpest case yet. What this phase's suite asserts
// is entirely about the database at an instant: a delegation revoked mid-flight refusing the very
// next decision, a delegator's authority disappearing between creation and use, a chain refused by
// a graph walk over live rows, and a period that has passed authorising nothing. Every one of those
// is a question about what is in the table *now*, and a repository double would answer each of them
// from the same belief as the code under test.
//
// So the service is composed with its real repository, the real credential repository — because
// "what does the delegator hold right now" has to be read from `user_role` and `role_permission`
// rather than asserted — the real user directory, the real outbox and the real transaction
// boundary. Only the settings reader is stood in for, because what these suites vary is a number
// and the catalogue is where the number comes from.

export interface DelegationStack {
  readonly delegations: DefaultDelegationService;
  readonly repository: PrismaDelegationRepository;
  /** The adapter the engine binds, so a suite can hand the same object to `realWorkflowEngine`. */
  readonly gate: WorkflowDelegationAdapter;
}

export function realDelegation(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  /** Overrides for the four settings this phase adds. Absent means the catalogue default. */
  readonly settings?: Readonly<Record<string, unknown>>;
}): DelegationStack {
  const { stamps, outbox, writer } = realWriteStack(options.clock, options.unitOfWork);
  const repository = new PrismaDelegationRepository(stamps);
  const service = new DefaultDelegationService(
    repository,
    new PrismaCredentialRepository(),
    new PrismaUserDirectory(),
    settingsReaderFor(options.settings ?? {}),
    outbox,
    writer,
  );
  return {
    delegations: service,
    repository,
    gate: new WorkflowDelegationAdapter(service),
  };
}

/** The purge, composed the way `DocumentModule` binds `DOCUMENT_DISPOSITION`. */
export function realDisposition(
  clock: ClockPort,
  storage: DefaultStorageService,
  writer: AdministeredWriter,
): RetentionDispositionAdapter {
  const stamps = new RecordStamps(clock);
  return new RetentionDispositionAdapter(
    new StorageContentGateAdapter(storage),
    stamps,
    // The caller's own, not a fresh one: the `ARCHIVED` row this adapter writes has to land on the
    // same hash chain as everything else the suite writes.
    writer,
  );
}

/**
 * The catalogue defaults, with the overrides a suite states.
 *
 * The real `CachedSettingsReader` would need Administration's repository and a seeded settings
 * row to answer "thirty days"; what these suites vary is the *number*, and the catalogue is where
 * the number comes from when nobody overrides it.
 */
function settingsReaderFor(overrides: Readonly<Record<string, unknown>>) {
  return {
    get: (definition: { key: string; defaultValue: unknown }) =>
      Promise.resolve(overrides[definition.key] ?? definition.defaultValue),
    all: () => Promise.resolve(overrides),
    invalidate: () => Promise.resolve(),
  } as never;
}

// --- Notifications (Phase 12) ------------------------------------------------------------------

/** Records what it was asked to send, and answers however the suite needs. */
export class RecordingTransport implements NotificationPort {
  readonly channel: NotificationChannelKey = 'EMAIL';
  readonly sent: {
    address: string;
    subject: string;
    bodyHtml: string | null;
    sender?: { displayName: string; replyTo: string | null };
  }[] = [];
  receipt: DeliveryReceipt = {
    accepted: true,
    providerMessageId: 'provider-1',
    failureReason: null,
    permanentFailure: false,
  };

  send(message: {
    recipient: { address: string };
    subject: string;
    bodyHtml: string | null;
    sender?: { displayName: string; replyTo: string | null };
  }): Promise<DeliveryReceipt> {
    this.sent.push({
      address: message.recipient.address,
      subject: message.subject,
      bodyHtml: message.bodyHtml,
      ...(message.sender === undefined ? {} : { sender: message.sender }),
    });
    return Promise.resolve(this.receipt);
  }
}

export interface NotificationStack {
  readonly notifications: DefaultNotificationService;
  readonly delivery: DeliveryService;
  readonly digests: DigestService;
  readonly events: NotificationEventService;
  readonly admin: NotificationAdminService;
  readonly messages: PrismaNotificationMessageRepository;
  readonly preferences: PrismaNotificationPreferenceRepository;
  readonly suppressions: PrismaNotificationSuppressionRepository;
  readonly batches: PrismaNotificationBatchRepository;
  readonly transport: RecordingTransport;
  /** Settings > Company email (20 Dec 2026): the service, its table and a scripted transport. */
  readonly companyMail: CompanyMailService;
  readonly companyMailServers: PrismaCompanyMailServerRepository;
  readonly companyMailTransport: FakeCompanyMailTransport;
  /** Phase 6.4's delivery-failure counter, so a suite can assert what an operator would see. */
  readonly metrics: RecordingMetrics;
  /**
   * 18 §4's disclosure filter, exposed so a suite can ask it directly — Slice 23.
   *
   * It reaches Identity's `USER_DIRECTORY` and Library's ACL resolver, and the boundary lint quite
   * rightly refuses a Notification spec that imports either. This factory already builds all three
   * and lives outside the module boundaries, so exposing the one it composes is what keeps
   * "recipient and caller get the same answer" testable without a spec reaching across modules.
   */
  readonly visibility: RecipientVisibilityService;
  /**
   * The very resolver `visibility` was given, so a suite can ask it the same question directly and
   * compare the two answers. That comparison *is* 18 §4's invariant: a recipient is judged by the
   * rule a caller is judged by, and nothing else.
   */
  readonly aclResolver: PrismaAclResolver;
}

/**
 * Everything the notification module is, wired the way `NotificationModule` wires it.
 *
 * Real repositories, the real ACL resolver and the real renderer; a recording transport, because
 * the one thing a suite must not do is send mail. `DOCUMENT_SERVICE` is passed in rather than
 * built here, so a suite that has a real document library asserts against real documents and one
 * that has none can supply a double — which is the difference between the visibility assertions
 * and the rest.
 */
export function realNotifications(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config: AppConfig;
  readonly documents: DocumentService;
  readonly settings?: Readonly<Record<string, unknown>>;
  /**
   * Passed through to the ACL resolver. `decisionKey` is built from the tenant, the user, the
   * roles, the scope and the permission and **not** from the departments, so two subjects for one
   * person that differ only there share an entry — a suite comparing those two answers measures
   * the cache unless it supplies one that stores nothing.
   */
  readonly cache?: CachePort;
  /**
   * The message repository, when a suite needs to park a worker inside one — Slice 52 follow-up.
   *
   * A *subclass of the real one*, never a substitute for it: the only thing a suite may do here is
   * override `claimDue` to hold a pass between selecting a row and claiming it, then delegate to
   * `super`. That instant is not reachable from outside — `claimQueued` is atomic to its caller —
   * and it is the instant the affected-row count exists for, so without this a suite can order two
   * whole claims but cannot make two passes select the same row before either claims it.
   *
   * Defaulted, so every existing caller composes the real repository exactly as before.
   */
  readonly messages?: PrismaNotificationMessageRepository;
}): NotificationStack {
  const { writer } = realWriteStack(options.clock, options.unitOfWork);
  const settings = settingsReaderFor(options.settings ?? {});
  const logger = silentLogger();

  const messages = options.messages ?? new PrismaNotificationMessageRepository();
  const preferences = new PrismaNotificationPreferenceRepository();
  const templates = new PrismaNotificationTemplateRepository();
  const suppressions = new PrismaNotificationSuppressionRepository();
  const batches = new PrismaNotificationBatchRepository();
  const directory = new PrismaUserDirectory();

  const notifications = new DefaultNotificationService(
    messages,
    preferences,
    templates,
    suppressions,
    directory,
    settings,
    options.clock,
    logger,
  );
  const transport = new RecordingTransport();
  const metrics = new RecordingMetrics();
  const companyConfig = {
    ...options.config,
    mail: {
      ...options.config.mail,
      fromAddress: options.config.mail?.fromAddress ?? 'docs@mail.example.test',
      fromName: options.config.mail?.fromName ?? 'Munaxa Docs',
      company: options.config.mail?.company ?? {
        sealingKey: 'company-mail-sealing-key-for-tests-only-0123456789',
        microsoft: null,
        google: null,
        oauthRedirectUrl: 'http://localhost:3000/admin/company-email/connected',
      },
    },
  } as AppConfig;
  const companyMailServers = new PrismaCompanyMailServerRepository(
    companyConfig,
    new RecordStamps(options.clock),
  );
  const companyMailTransport = new FakeCompanyMailTransport();
  const companyMail = new CompanyMailService(
    companyMailServers,
    companyMailTransport,
    notifications,
    directory,
    options.clock,
    options.unitOfWork,
    companyConfig,
    logger,
    writer,
  );
  const delivery = new DeliveryService(
    messages,
    suppressions,
    notifications,
    transport,
    settings,
    options.clock,
    options.unitOfWork,
    directory,
    logger,
    metrics,
    writer,
    companyMail,
  );
  const digests = new DigestService(
    messages,
    templates,
    directory,
    settings,
    options.clock,
    options.unitOfWork,
    logger,
  );
  const aclResolver = realAclResolver({
    ...options,
    ...(options.cache === undefined ? {} : { cache: options.cache }),
  });
  const visibility = new RecipientVisibilityService(aclResolver, directory, logger);
  const events = new NotificationEventService(
    notifications,
    batches,
    options.documents,
    directory,
    settings,
    options.config,
    options.clock,
    options.unitOfWork,
    logger,
    visibility,
  );
  const admin = new NotificationAdminService(
    preferences,
    templates,
    suppressions,
    settings,
    writer,
  );

  return {
    notifications,
    delivery,
    digests,
    events,
    admin,
    messages,
    preferences,
    suppressions,
    batches,
    transport,
    companyMail,
    companyMailServers,
    companyMailTransport,
    metrics,
    visibility,
    aclResolver,
  };
}

// --- Phase 13: the dashboard ------------------------------------------------------------------

export interface DashboardStack {
  readonly dashboard: DefaultDashboardService;
  /** The repository the library itself serves from — so a suite can compare a tile to its list. */
  readonly documents: PrismaDocumentRepository;
  readonly acl: PrismaAclResolver;
}

/**
 * The dashboard, wired the way `DashboardModule` wires it.
 *
 * Seven real adapters over seven real modules, the real `PrismaAclResolver` and the real
 * `ACTIVITY_READER`. That composition is the point rather than a convenience: the phase's whole
 * claim is that the dashboard's numbers are *somebody else's* — the list's, the inbox's, the
 * resolver's — and a stack of doubles would assert only that the suite and the code share a belief.
 *
 * Delegation and notifications are passed in, because each is optional in the real composition and
 * a suite needs to be able to run without them: `null` is a deployment that does not have the
 * capability, which must render as `UNAVAILABLE` rather than as zero.
 *
 * It lives here rather than in the suite for the reason every other stack does — the boundary lint
 * forbids one module reaching into another's `infrastructure/`, and a dashboard suite composing
 * itself would have to reach into seven.
 */
export function realDashboard(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  /** Phase 14: the resolver reads its cache TTL and its walk bounds from here. */
  readonly config?: AppConfig;
  readonly delegations?: DashboardDelegationMetrics | null;
  readonly notifications?: DashboardNotificationMetrics | null;
  /** Overridden by the suite that asserts a failing source degrades one card, not the page. */
  readonly documentMetrics?: DashboardDocumentMetrics;
}): DashboardStack {
  const stamps = new RecordStamps(options.clock);
  const documents = realDocumentRepository(options);
  const acl = realAclResolver(options);

  const dashboard = new DefaultDashboardService(
    options.unitOfWork,
    acl,
    new AuditActivityReader(new PrismaAuditRepository()),
    options.documentMetrics ?? new DocumentDashboardMetrics(documents),
    new WorkflowDashboardMetrics(stamps),
    new StorageDashboardMetrics(),
    new IdentityDashboardMetrics(),
    new OrganizationDashboardMetrics(),
    new RetentionDashboardMetrics(),
    silentLogger(),
    options.clock,
    options.delegations ?? null,
    options.notifications ?? null,
  );

  return { dashboard, documents, acl };
}

/**
 * Reporting, wired the way the container wires it — Phase 15.
 *
 * Seven **real** source adapters, the real ACL resolver, the real document repository. A stubbed
 * source would be asserting the suite's own belief about what a report contains, and the entire
 * claim of this phase is that a report's rows are *somebody else's* predicate: the document list's,
 * the inbox's, the audit reader's.
 *
 * The queue and the subject reader are the two seams a suite genuinely needs to hold. The queue is
 * recorded rather than run, so `requestExport` can be asserted to have **queued** rather than
 * produced — the property `REPORTING_SERVICE`'s own contract states. The subject reader is real by
 * default and overridable, because "whose reach does a queued export run under" is the question the
 * export half of the suite exists to ask.
 */
export interface ReportingStack {
  readonly reports: DefaultReportingService;
  readonly exports: ReportExportService;
  readonly definitions: ReportDefinitionService;
  readonly documents: PrismaDocumentRepository;
  readonly acl: PrismaAclResolver;
  readonly queue: RecordingQueue;
}

export function realReporting(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config: AppConfig;
  readonly storage: DefaultStorageService;
  readonly subjects?: ReportSubjectReader;
  /** Share it with whatever performs a write, to observe that the write cleared it — Slice 38. */
  readonly cache?: CachePort;
}): ReportingStack {
  const { stamps, outbox, writer } = realWriteStack(options.clock, options.unitOfWork);
  const acl = realAclResolver(options);
  const documents = new PrismaDocumentRepository(stamps, acl);
  const queue = new RecordingQueue();
  const exportRepository = new PrismaReportExportRepository(stamps);

  const sources: Record<string, ReportSource> = {
    document: new DocumentReportSource(documents),
    workflow: new WorkflowReportSource(stamps, acl),
    storage: new StorageReportSource(),
    people: new IdentityReportSource(),
    organization: new OrganizationReportSource(),
    retention: new RetentionReportSource(stamps, acl),
    audit: new AuditReportSource(
      new AuditReadService(
        new PrismaAuditRepository(),
        acl,
        new AccessDenialRecorder(
          realAuditWriter(options.clock, options.unitOfWork),
          silentLogger(),
          new RecordingMetrics(),
        ),
        writer,
      ),
    ),
  };
  const source = (key: string): ReportSource => sources[key] as ReportSource;

  return {
    reports: new DefaultReportingService(
      acl,
      exportRepository,
      source('document'),
      source('workflow'),
      source('storage'),
      source('people'),
      source('organization'),
      source('retention'),
      source('audit'),
      queue,
      options.storage,
      writer,
    ),
    exports: new ReportExportService(
      exportRepository,
      options.subjects ?? new IdentityReportSubjectReader(),
      acl,
      source('document'),
      source('workflow'),
      source('storage'),
      source('people'),
      source('organization'),
      source('retention'),
      source('audit'),
      options.storage,
      outbox,
      options.unitOfWork,
      options.clock,
      options.config,
      silentLogger(),
      writer,
    ),
    definitions: new ReportDefinitionService(new PrismaReportDefinitionRepository(stamps), writer),
    documents,
    acl,
    queue,
  };
}

// --- Phase 16: bulk operations ---------------------------------------------------------------
//
// The executor and the record, wired the way `BulkModule` wires them, over the *real* ACL
// resolver. A double would defeat the point of every assertion the phase's suite makes: what is
// under test is that the caller's reach is resolved **per object**, and a stub resolver would be
// asserting the suite's own belief about permissions rather than the product's.

export interface BulkStack {
  readonly executor: DefaultBulkExecutor;
  readonly operations: BulkOperationRepository;
  readonly documents: BulkDocumentService;
  readonly exports: BulkExportService;
  readonly acl: PrismaAclResolver;
  /** Phase 6.2: the registry, so a suite can assert every kind can be rebuilt. */
  readonly plans: DefaultBulkPlanRegistry;
  /**
   * Phase 6.2: the lane's consumer, composed the way `BulkDispatchModule` composes it.
   *
   * Built here rather than in the suite because it needs Identity's credential repository, and a
   * Document suite reaching into Identity's infrastructure is the cross-module import the boundary
   * lint forbids — `src/testing/` is the one place that composes across modules on purpose.
   *
   * The queue is a double that captures the handler instead of subscribing to Redis; everything
   * below that is the shipped consumer.
   */
  readonly deliver: (operationId: string, tenantId: string, times?: number) => Promise<void>;
}

export function realBulk(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly config: AppConfig;
  readonly library: DocumentLibraryStack;
  readonly settings?: Readonly<Record<string, unknown>>;
  /**
   * The operation record, exposed so a suite can wrap it to order two deliveries.
   *
   * The executor and the lane's consumer are both given whatever is passed here, which is what
   * makes a wrapper able to hold one delivery where the shipped code would have been holding it —
   * between two of its own transactions — rather than somewhere only a test goes.
   */
  readonly operations?: BulkOperationRepository;
  /**
   * Runs before the requester's authority is read, so a suite can hold a delivery exactly where
   * the consumer looks its requester up — a point between transactions, holding nothing, which is
   * what lets another delivery run past it.
   *
   * A hook rather than a replacement port: composing the real adapter needs Identity's credential
   * repository, and a Document suite reaching into Identity's infrastructure is the cross-module
   * import the boundary lint forbids. This file is the one place that composes across modules on
   * purpose, so the wrapping happens here and the suite supplies only the ordering.
   */
  readonly beforeAuthorityRead?: (userId: string) => Promise<void>;
}): BulkStack {
  const { stamps, audit, outbox } = realWriteStack(options.clock, options.unitOfWork);
  const acl = realAclResolver(options);
  const operations = options.operations ?? new PrismaBulkOperationRepository(stamps);
  // Phase 6.2: the registry the modules fill. Real rather than a double — what the suites assert
  // about the queued path is that it runs *the same plan* the synchronous path builds, and a stub
  // registry would be a second source for exactly the thing under test.
  const plans = new DefaultBulkPlanRegistry();
  const executor = new DefaultBulkExecutor(
    options.unitOfWork,
    acl,
    operations,
    plans,
    audit,
    outbox,
    settingsReaderFor(options.settings ?? {}),
    stamps,
    silentLogger(),
  );
  const documents = new BulkDocumentService(
    executor,
    plans,
    realDocumentRepository(options),
    options.unitOfWork,
    options.library.documents,
  );
  const exports = new BulkExportService(
    executor,
    plans,
    operations,
    realDocumentRepository(options),
    new StorageContentGateAdapter(options.library.storage),
    options.unitOfWork,
    acl,
  );
  // The container calls these at `onModuleInit`; a suite that skipped them would have an executor
  // that cannot build any plan at all.
  documents.onModuleInit();
  exports.onModuleInit();

  const realRequesters = new BulkRequesterDirectoryAdapter(
    new PrismaCredentialRepository(),
    options.unitOfWork,
  );
  const hold = options.beforeAuthorityRead;
  const requesters: BulkRequesterDirectory =
    hold === undefined
      ? realRequesters
      : {
          currentAuthority: async (userId: string) => {
            await hold(userId);
            return realRequesters.currentAuthority(userId);
          },
        };
  const deliver = async (operationId: string, tenantId: string, times = 1): Promise<void> => {
    let handler: ((job: JobEnvelope) => Promise<void>) | null = null;
    const consumer = new BulkLaneConsumer(
      {
        subscribe: (_queue: string, handle: (job: JobEnvelope) => Promise<void>) => {
          handler = handle;
          return Promise.resolve();
        },
      } as unknown as QueueConsumer,
      operations,
      plans,
      requesters,
      options.unitOfWork,
      executor,
      { queue: { consumersEnabled: true } } as unknown as AppConfig,
      silentLogger(),
    );
    await consumer.onApplicationBootstrap();
    if (handler === null) {
      throw new Error('The bulk consumer did not subscribe to its lane.');
    }
    const handle = handler as (job: JobEnvelope) => Promise<void>;
    for (let attempt = 0; attempt < times; attempt += 1) {
      // The envelope the outbox dispatcher produces for `bulk.operation-queued`.
      await handle({
        jobId: `job-${operationId}-${String(attempt)}`,
        payload: {
          tenantId,
          eventType: 'bulk.operation-queued',
          payload: { operationId },
        },
      } as unknown as JobEnvelope);
    }
  };

  return { executor, operations, documents, exports, acl, plans, deliver };
}

// --- Integration platform (Phase 17) -----------------------------------------------------------

/**
 * An outbound HTTP port a suite can steer, and a *stand-in for the network* rather than for the
 * allow-list.
 *
 * The distinction matters. `AllowListedHttpAdapter` is where the SSRF decision lives, and a fake
 * that also faked the allow-list would let a suite "prove" a refusal that the real class never
 * made. So this fake **has no allow-list at all**: it answers whatever the suite tells it to, and
 * the refusal assertions are made against the real adapter with a real allow-list and a stubbed
 * resolver instead.
 */
export class RecordingHttp {
  readonly sent: {
    url: string;
    method: string;
    headers: Readonly<Record<string, string>>;
    body: string | undefined;
  }[] = [];

  /** What the next send answers. A suite flips this to exercise retry and dead-lettering. */
  status = 200;
  fail: 'REFUSED' | 'TIMEOUT' | 'NETWORK' | null = null;
  responseBody = '{}';

  permits(): Promise<{ allowed: boolean; reason: string | null }> {
    return Promise.resolve({ allowed: this.fail !== 'REFUSED', reason: null });
  }

  send(request: {
    url: string;
    method: string;
    headers?: Readonly<Record<string, string>>;
    body?: string;
  }): Promise<unknown> {
    this.sent.push({
      url: request.url,
      method: request.method,
      headers: request.headers ?? {},
      body: request.body,
    });
    if (this.fail !== null) {
      return Promise.resolve({
        ok: false,
        failure: { kind: this.fail, reason: 'stubbed', durationMs: 1 },
      });
    }
    return Promise.resolve({
      ok: true,
      response: { status: this.status, body: this.responseBody, durationMs: 1 },
    });
  }
}

export interface WebhookStack {
  readonly repository: PrismaWebhookRepository;
  readonly admin: WebhookAdminService;
  readonly delivery: DefaultWebhookDeliveryService;
  readonly http: RecordingHttp;
}

export function realWebhooks(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly http?: RecordingHttp;
  readonly entitlements?: EntitlementService;
}): WebhookStack {
  const http = options.http ?? new RecordingHttp();
  const repository = new PrismaWebhookRepository();
  const { writer } = realWriteStack(options.clock, options.unitOfWork);
  return {
    repository,
    http,
    admin: new WebhookAdminService(repository, http as never, options.clock, writer),
    delivery: new DefaultWebhookDeliveryService(
      repository,
      http as never,
      settingsReaderFor(options.settings ?? {}),
      options.clock,
      options.unitOfWork,
      silentLogger(),
      options.entitlements ?? unmeteredEntitlements(options.clock),
    ),
  };
}

/**
 * Re-exported for the suites that compose a subclass of it.
 *
 * This file is where tests are allowed to reach production internals; a spec in another module is
 * not, and `ApiClientStack` already names this type. Exporting the class rather than making every
 * caller import it directly is what keeps `no-restricted-imports` meaning what it says.
 */
export { PrismaApiClientRepository };

export interface ApiClientStack {
  readonly service: DefaultApiClientService;
  readonly repository: PrismaApiClientRepository;
  readonly hasher: ScryptPasswordHasher;
}

export function realApiClients(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly databases: TenantDatabase;
  readonly settings?: Readonly<Record<string, unknown>>;
  /**
   * A repository to compose instead of a fresh one — the whole real service around a subclass that
   * only adds a place to stand before one of its own writes. The service, hasher, writer, settings
   * and logger are the ones every other caller of this helper gets.
   */
  readonly repository?: PrismaApiClientRepository;
}): ApiClientStack {
  const repository = options.repository ?? new PrismaApiClientRepository(options.databases);
  const hasher = new ScryptPasswordHasher();
  const { writer } = realWriteStack(options.clock, options.unitOfWork);
  return {
    repository,
    hasher,
    service: new DefaultApiClientService(
      repository,
      new PrismaCredentialRepository(),
      hasher,
      options.clock,
      options.unitOfWork,
      settingsReaderFor(options.settings ?? {}),
      writer,
      silentLogger(),
    ),
  };
}

export interface AuditSinkStack {
  readonly service: AuditSinkService;
  readonly repository: PrismaAuditSinkRepository;
  readonly http: RecordingHttp;
}

/**
 * The sink over the **real** `AuditStreamSourceAdapter` and the real audit repository.
 *
 * The adapter is composed here rather than in the suite for the boundary reason every helper in
 * this file exists for: a suite under `modules/integration/` may not import
 * `modules/audit/infrastructure/`, and that rule applies to tests. Composing it here is what lets
 * the assertion be about the *chain* — one reader, shared with the verifier and the evidence
 * exporter — rather than about a double written from the same belief as the code.
 */
export function realAuditSink(options: {
  readonly clock: ClockPort;
  readonly unitOfWork: UnitOfWork;
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly http?: RecordingHttp;
  readonly entitlements?: EntitlementService;
}): AuditSinkStack {
  const http = options.http ?? new RecordingHttp();
  const repository = new PrismaAuditSinkRepository();
  const { writer } = realWriteStack(options.clock, options.unitOfWork);
  return {
    repository,
    http,
    service: new AuditSinkService(
      repository,
      new AuditStreamSourceAdapter(new PrismaAuditRepository()),
      http as never,
      settingsReaderFor(options.settings ?? {}),
      options.clock,
      writer,
      silentLogger(),
      options.entitlements ?? unmeteredEntitlements(options.clock),
    ),
  };
}

/** The federated-user repository, for the same boundary reason. */
export function realFederatedUsers(): PrismaFederatedUserRepository {
  return new PrismaFederatedUserRepository();
}

/**
 * The **real** outbound adapter, with the network stubbed and the allow-list real.
 *
 * The allow-list is deliberately *not* faked: it is where the SSRF decision lives, and a fake with
 * its own would let a suite prove a refusal the real class never made. What is injected is `fetch`
 * — which rejects, so a check that failed to refuse would fail loudly rather than silently opening
 * a socket — and the resolver, so the address checks are exercised without DNS.
 */
export function realOutboundHttp(options: {
  readonly allowList: readonly string[];
  readonly allowInsecure?: boolean;
  readonly resolve: (host: string) => Promise<readonly string[]>;
}): AllowListedHttpAdapter {
  return new AllowListedHttpAdapter(
    {
      outbound: {
        allowList: options.allowList,
        allowInsecure: options.allowInsecure ?? false,
        maxResponseBytes: 1_024,
      },
    } as unknown as AppConfig,
    silentLogger(),
    () => Promise.reject(new Error('a suite must never reach the network')),
    options.resolve,
  );
}

/** Re-exported so a suite can assert the range table without importing an adapter directly. */
export { isPublicAddress };
