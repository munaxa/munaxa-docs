import { Inject, Injectable } from '@nestjs/common';

import {
  ActorChannel,
  type AnyId,
  AuditOutcome,
  AuditSubjectType,
  type DocumentId,
  type RevisionId,
  RevisionStatus,
  type RevisionStatusKey,
  Settings,
  type UserId,
  asId,
  calendarDay,
  printedDocumentReference,
} from '@edms/domain';
import type { PreviewContent, PreviewManifest, PreviewText } from '@edms/contracts';

import { READ_AUDIT_BUFFER, type ReadAuditBuffer } from '../../../core/audit/read-audit.port';
import { SETTINGS_READER, type SettingsReader } from '../../../core/settings/settings.port';
import { AdministeredWriter, AdministrativeOperation } from '../../../core/persistence';
import { ForbiddenError, NotFoundError } from '../../../core/errors/application-errors';
import { requireContext } from '../../../core/tenancy/tenant-context';
import { USER_DIRECTORY, type UserDirectory } from '../../identity/application/ports';
import { PreviewQueryService } from '../../preview/application/preview-query.service';
import { DocumentAudit } from '../domain/audit-actions';
import type { ConfidentialityView } from './configuration.port';
import { DOCUMENT_CONFIGURATION, type DocumentConfiguration } from './configuration.port';
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepository,
  type DocumentRow,
  REVISION_WRITER,
  type RevisionWriter,
} from './ports';

/**
 * The preview access decisions — 14 §4's sequence, owned where those words mean something.
 *
 * **Permission** is the route's (`document:view`; drafts additionally `document:history:view`;
 * print additionally `document:print`). **State** is decided here: a reader is served the
 * *current* (published) revision, exactly as downloads are, and a revision-addressed request is
 * refused unless the revision belongs to the document. **Confidentiality** is applied last and
 * only ever subtracts: `allow_print` finally means something, and `watermark` decides whether
 * the issued URL points at bytes that will carry the stamp.
 *
 * Preview deliberately does **not** require `document:download`, and a level's
 * `allow_download = false` does not block it — "readable, not downloadable" is the whole point
 * of the preview path (14 §1). What leaves through it is a rendition, watermarked where the
 * level demands, never the original file.
 *
 * Issuance is audited: a view through the existing `DOCUMENT_VIEWED` action — gated by
 * `audit.readEventsAboveRank`, its first consumer, and since Phase 9 written through 13 §5's
 * buffer rather than inline — and a print through 13 §2's `PRINTED` row, synchronously and
 * unconditionally, because 13 says prints always are. The `open()` use case keeps writing
 * `VIEWED` for the record being opened; this writes it for content actually served, which is
 * the fact a confidentiality level's "audit on read" is about.
 */
@Injectable()
export class DocumentPreviewService {
  constructor(
    private readonly writer: AdministeredWriter,
    @Inject(DOCUMENT_REPOSITORY) private readonly documents: DocumentRepository,
    @Inject(DOCUMENT_CONFIGURATION) private readonly configuration: DocumentConfiguration,
    @Inject(REVISION_WRITER) private readonly revisions: RevisionWriter,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(SETTINGS_READER) private readonly settings: SettingsReader,
    @Inject(READ_AUDIT_BUFFER) private readonly readAudit: ReadAuditBuffer,
    private readonly preview: PreviewQueryService,
  ) {}

  /** The viewer's manifest for the effective revision. */
  async manifest(documentId: string): Promise<PreviewManifest> {
    return this.writer.read(async () => {
      const resolved = await this.effective(documentId);
      return this.buildManifest(resolved, footerFor(resolved));
    });
  }

  /** The manifest for one named revision — history, behind `document:history:view`. */
  async revisionManifest(documentId: string, revisionId: string): Promise<PreviewManifest> {
    return this.writer.read(async () => {
      const resolved = await this.named(documentId, revisionId);
      return this.buildManifest(resolved, footerFor(resolved));
    });
  }

  /** A short-lived URL onto the viewing artefact, audited as a view of the content. */
  async viewContent(documentId: string, revisionId?: string): Promise<PreviewContent> {
    const resolved = await this.writer.read(async () =>
      revisionId === undefined ? this.effective(documentId) : this.named(documentId, revisionId),
    );
    return this.issue(
      documentId,
      resolved.revision.id,
      resolved.level,
      'view',
      await this.footerWithFields(documentId, resolved),
    );
  }

  /**
   * A print, through the preview path and never the original (14 §4): the same rendition the
   * viewer draws, watermarked when the level demands, audited as 13 §2's `PRINTED`.
   */
  async printContent(documentId: string): Promise<PreviewContent> {
    const resolved = await this.writer.read(() => this.effective(documentId));
    if (!resolved.level.allowPrint) {
      // The level subtracts and never grants: holding `document:print` is not enough if the
      // classification forbids it — the same construction as downloads.
      throw new ForbiddenError('print this document');
    }
    return this.issue(
      documentId,
      resolved.revision.id,
      resolved.level,
      'print',
      await this.footerWithFields(documentId, resolved),
    );
  }

  /**
   * The approved copy: a file to keep, with the controlled-copy footer on it — what a person
   * emails, files or works from instead of the bare original.
   *
   * An editable Word, Excel or PowerPoint file comes back as that same file with the footer
   * written inside it, or the company's own variables (`{{DocNo}}` …) filled in, so the number
   * is still on the page when it is printed from Office later (`ooxml-footer.ts`). Anything
   * else — and an editable file at a level that demands a watermark, which only a PDF can
   * carry — is the stamped PDF rendition.
   *
   * Gated like a download (the route holds `document:download`, the level's `allow_download`
   * subtracts here), and only for a numbered, approved revision: a copy without its number on
   * it is just the original under another name.
   */
  async approvedCopy(documentId: string): Promise<PreviewContent> {
    const resolved = await this.writer.read(() => this.effective(documentId));
    if (!resolved.level.allowDownload) {
      throw new ForbiddenError('download this document');
    }
    const footer = footerFor(resolved);
    if (footer === null) {
      return notReady('UNSUPPORTED', 'Only an approved, numbered document has an approved copy.');
    }
    const variables = await this.writer.read(() => this.variablesFor(documentId, resolved));
    if (this.editableCopy(resolved)) {
      return this.issue(
        documentId,
        resolved.revision.id,
        resolved.level,
        'copy',
        {
          ...footer,
          variables,
        },
        resolved.source,
      );
    }
    return this.issue(documentId, resolved.revision.id, resolved.level, 'copy', {
      ...footer,
      variables,
    });
  }

  /**
   * The footer with what the document number fields become, for a PDF that may hold them (a DWG
   * rendition's title block). Null when the revision carries no footer: its fields then print as
   * typed.
   */
  private async footerWithFields(
    documentId: string,
    resolved: Resolved,
  ): Promise<ControlledCopyFooter | null> {
    const footer = footerFor(resolved);
    if (footer === null) {
      return null;
    }
    const variables = await this.writer.read(() => this.variablesFor(documentId, resolved));
    return { ...footer, variables };
  }

  /**
   * Whether the approved copy is the editable file itself: a Word, Excel or PowerPoint file, at
   * a level that does not demand a watermark (a mark lives only in a PDF, so such a level gets
   * the stamped PDF instead).
   */
  private editableCopy(resolved: Resolved): boolean {
    return this.preview.carriesInFileFooter(resolved.source.mimeType) && !resolved.level.watermark;
  }

  /** What `{{Number}}`, `{{Revision}}`, `{{ApprovedDate}}` and `{{Title}}` become. */
  private async variablesFor(
    documentId: string,
    resolved: Resolved,
  ): Promise<NonNullable<ControlledCopyFooter['variables']>> {
    const facts = await this.revisions.describe(documentId, resolved.revision.id);
    const approvedAt = facts?.publishedAt ?? null;
    let approvedDate = '';
    if (approvedAt !== null) {
      const [year, month, day] = calendarDay(
        approvedAt,
        await this.settings.get(Settings.TIMEZONE),
      ).split('-');
      approvedDate = `${day ?? ''}/${month ?? ''}/${year ?? ''}`;
    }
    return {
      number: resolved.documentNumber ?? '',
      revision: printedRevision(resolved.revision.label),
      approvedDate,
      title: resolved.title,
    };
  }

  /** The extracted text — the viewer's text pane and its in-document search. */
  async text(documentId: string, revisionId?: string): Promise<PreviewText | null> {
    const resolved = await this.writer.read(async () =>
      revisionId === undefined ? this.effective(documentId) : this.named(documentId, revisionId),
    );
    const pages = await this.preview.textPages(resolved.revision.id);
    return pages === null
      ? null
      : { source: pages.source, lowConfidence: pages.lowConfidence, pages: [...pages.pages] };
  }

  private async buildManifest(
    resolved: Resolved,
    footer: ControlledCopyFooter | null,
  ): Promise<PreviewManifest> {
    const { level } = resolved;
    const revisionId = resolved.revision.id;
    const facts = await this.preview.facts(revisionId);
    return {
      revisionId,
      state: facts.state === 'READY' && facts.mode === null ? 'UNSUPPORTED' : facts.state,
      reason: facts.reason,
      pageCount: facts.pageCount,
      mode: facts.mode,
      hasText: facts.hasText,
      ocr: facts.ocr,
      confidentiality: {
        downloadAllowed: level.allowDownload,
        printAllowed: level.allowPrint,
        watermark: level.watermark,
      },
      // The footer lives inside the PDF rendition, or inside an editable Office file itself.
      controlledCopy:
        footer !== null &&
        (facts.mode === 'PDF' || (facts.state === 'READY' && this.editableCopy(resolved))),
    };
  }

  private async issue(
    documentId: string,
    revisionId: RevisionId,
    level: ConfidentialityView,
    purpose: 'view' | 'print' | 'copy',
    footer: ControlledCopyFooter | null,
    /** For an approved copy of an editable file: the uploaded file itself, stamped on the way out. */
    source?: { readonly fileObjectId: string; readonly mimeType: string },
  ): Promise<PreviewContent> {
    const build = async (): Promise<PreviewContent> => {
      const facts = await this.preview.facts(revisionId);
      if (facts.state !== 'READY') {
        return notReady(facts.state, facts.reason);
      }
      if (source !== undefined) {
        const original = await this.preview.sourceTarget(source.fileObjectId);
        if (original === null) {
          return notReady('UNSUPPORTED', 'The uploaded file is not available.');
        }
        const issued = this.preview.issueStreamUrl(original, {
          disposition: 'attachment',
          watermark: null,
          footer,
        });
        return {
          state: 'READY',
          reason: null,
          url: issued.url,
          expiresAt: issued.expiresAt.toISOString(),
          contentType: original.mimeType,
          mode: null,
        };
      }
      const target = await this.preview.viewTarget(revisionId);

      if (purpose === 'copy' && target?.mode !== 'PDF') {
        // An approved copy is the stamped PDF or nothing: an image or a text pane served bare
        // would carry no number, which is the whole of what the copy is for.
        return notReady('UNSUPPORTED', 'This format has no PDF rendition to put the number on.');
      }
      if (target === null) {
        // Text-only renders (a Word document with no converter, plain text) have no artefact to
        // stream; the viewer's text pane is the presentation, and printing it prints the pane.
        return {
          state: 'READY',
          reason: null,
          url: null,
          expiresAt: null,
          contentType: null,
          mode: null,
        };
      }
      if (level.watermark && target.mode !== 'PDF') {
        // A mark must live inside the bytes, and only the PDF rendition can carry one. An image
        // format with no rendition is honestly not previewable at this level.
        return notReady(
          'UNSUPPORTED',
          'This confidentiality level requires a watermark, and this format has no rendition to stamp.',
        );
      }
      const issued = this.preview.issueStreamUrl(target, {
        disposition: purpose === 'copy' ? 'attachment' : 'inline',
        watermark: level.watermark ? await this.watermarkFor(documentId) : null,
        footer: target.mode === 'PDF' && footer !== null ? footer : null,
      });
      return {
        state: 'READY',
        reason: null,
        url: issued.url,
        expiresAt: issued.expiresAt.toISOString(),
        contentType: target.mimeType,
        mode: target.mode,
      };
    };

    // A print is always audited (13 §2 — prints unconditionally); a view is audited at or above
    // the tenant's `audit.readEventsAboveRank` — the setting's first consumer. Below the rank,
    // the issuance happens in a plain read: serving a preview of an unclassified notice must
    // not cost a hash-chained row per page turn.
    const audited =
      purpose !== 'view' ||
      level.rank >= (await this.settings.get(Settings.AUDIT_READS_ABOVE_CONFIDENTIALITY_RANK));
    if (!audited) {
      return this.writer.read(build);
    }

    // A print is a synchronous, transactional write; a view goes to the buffer. That is not an
    // inconsistency but 13 §5's own split: `VIEWED` is the one event the specification exempts
    // from synchronous writing because "it must not cost a transaction per page view", and a
    // print is rare, deliberate, and the thing a confidentiality level most wants a hard record
    // of. Phase 9 makes the exemption real; until then every page turn took the tenant's audit
    // advisory lock.
    if (purpose !== 'view') {
      // A print and an approved copy are both deliberate, rare acts that put the document on
      // paper or in someone's files: both are written synchronously. The copy is recorded as a
      // view of the content, marked as the approved copy, since what was served is the same
      // rendition the viewer draws.
      return this.writer.write<PreviewContent>(async () => {
        const content = await build();
        return {
          result: content,
          change: {
            action:
              purpose === 'print' ? DocumentAudit.DOCUMENT_PRINTED : DocumentAudit.DOCUMENT_VIEWED,
            subjectType: AuditSubjectType.DOCUMENT,
            subjectId: asId<AnyId>(documentId),
            operation: AdministrativeOperation.UPDATED,
            after: {
              preview: true,
              revisionId,
              served: content.url !== null,
              watermark: level.watermark,
              controlledCopy: footer !== null,
              ...(purpose === 'copy' && { approvedCopy: true }),
            },
          },
        };
      });
    }

    const content = await this.writer.read(build);
    const context = requireContext();
    await this.readAudit.record(
      {
        tenantId: context.tenantId,
        userId: context.userId,
        channel: context.channel ?? ActorChannel.WEB,
        ...(context.apiClientId !== undefined && { apiClientId: context.apiClientId }),
        correlationId: context.correlationId,
        ipAddress: null,
        userAgent: null,
      },
      {
        action: DocumentAudit.DOCUMENT_VIEWED,
        subjectType: AuditSubjectType.DOCUMENT,
        subjectId: asId<AnyId>(documentId),
        outcome: AuditOutcome.SUCCESS,
        payload: {
          operation: AdministrativeOperation.UPDATED,
          after: {
            preview: true,
            revisionId,
            served: content.url !== null,
            watermark: level.watermark,
          },
        },
      },
    );
    return content;
  }

  /** 14 §4's parameters: who is looking, at which controlled document. */
  private async watermarkFor(
    documentId: string,
  ): Promise<{ viewer: string; viewerFallback: string; reference: string }> {
    const document = await this.documents.findById(asId<DocumentId>(documentId), false);
    const userId = requireContext().userId;
    const contact = userId === null ? null : await this.users.contactFor(asId<UserId>(userId));
    return {
      // The preview layer picks whichever of the two its stamp can actually encode.
      viewer: contact?.displayName ?? 'system',
      viewerFallback: contact?.email ?? 'system',
      reference: document?.documentNumber ?? document?.title ?? documentId,
    };
  }

  private async effective(documentId: string): Promise<Resolved> {
    const document = await this.require(documentId);
    const revision = document.currentRevision ?? document.latestRevision;
    if (revision === null) {
      throw new NotFoundError('The requested file');
    }
    return {
      revision: {
        id: asId<RevisionId>(revision.id),
        label: revision.label,
        status: revision.status,
      },
      source: { fileObjectId: revision.file.fileObjectId, mimeType: revision.file.mimeType },
      documentNumber: document.documentNumber,
      title: document.title,
      level: await this.level(document),
    };
  }

  private async named(documentId: string, revisionId: string): Promise<Resolved> {
    const document = await this.require(documentId);
    const facts = await this.revisions.describe(documentId, revisionId);
    if (facts === null) {
      // Cross-document addressing gets the same answer as nonexistence, deliberately.
      throw new NotFoundError('The requested revision');
    }
    return {
      revision: { id: asId<RevisionId>(facts.id), label: facts.label, status: facts.status },
      source: {
        fileObjectId: facts.fileObjectId,
        mimeType: (await this.preview.sourceTarget(facts.fileObjectId))?.mimeType ?? '',
      },
      documentNumber: document.documentNumber,
      title: document.title,
      level: await this.level(document),
    };
  }

  private async level(document: DocumentRow): Promise<ConfidentialityView> {
    const level = await this.configuration.confidentiality(document.confidentialityId);
    if (level !== null) {
      return level;
    }
    // A document whose level was deleted keeps the safest reading: nothing subtracted from
    // viewing, nothing granted for print or download.
    return {
      id: document.confidentialityId,
      name: document.confidentialityName,
      rank: document.confidentialityRank,
      allowDownload: false,
      allowPrint: false,
      watermark: true,
      requireReason: false,
    };
  }

  private async require(id: string): Promise<DocumentRow> {
    const document = await this.documents.findById(asId<AnyId>(id) as never, false);
    if (document === null) {
      throw new NotFoundError('The requested document');
    }
    return document;
  }
}

/** What the controlled-copy footer prints, and in which language. */
interface ControlledCopyFooter {
  readonly reference: string;
  readonly locale: string;
  /** Only on an approved copy of an editable file: what its own variables become. */
  readonly variables?: {
    readonly number: string;
    readonly revision: string;
    readonly approvedDate: string;
    readonly title: string;
  } | null;
}

/** One revision as the preview decisions see it. */
interface Resolved {
  readonly revision: {
    readonly id: RevisionId;
    readonly label: string;
    readonly status: RevisionStatusKey;
  };
  /** The uploaded file itself. */
  readonly source: { readonly fileObjectId: string; readonly mimeType: string };
  readonly documentNumber: string | null;
  readonly title: string;
  readonly level: ConfidentialityView;
}

/** The revision as `{{Revision}}` prints it: the first revision reads R0, like the footer. */
function printedRevision(label: string): string {
  return label === 'Original' ? 'R0' : label;
}

/** The footer's language. */
const FOOTER_LOCALE = 'en';

/** The revisions a footer may name: the approved ones, current or since replaced. */
const APPROVED_REVISION_STATES: readonly RevisionStatusKey[] = [
  RevisionStatus.PUBLISHED,
  RevisionStatus.SUPERSEDED,
];

/**
 * The footer for the revision being served, or null when it must carry none.
 *
 * A document has a number only once approved (ADR-0004), and only an approved revision is a
 * controlled copy: a draft or a revision still in approval is served bare, even on a numbered
 * document, because paper reading `-R3` for a revision nobody approved is exactly the mistake the
 * footer exists to prevent. Drawn from the revision being served, so a new approval changes the
 * footer by itself and an old revision opened from history prints its own label.
 */
function footerFor(resolved: {
  readonly revision: { readonly label: string; readonly status: RevisionStatusKey };
  readonly documentNumber: string | null;
}): ControlledCopyFooter | null {
  if (resolved.documentNumber === null) {
    return null;
  }
  if (!APPROVED_REVISION_STATES.includes(resolved.revision.status)) {
    return null;
  }
  return {
    reference: printedDocumentReference(resolved.documentNumber, resolved.revision.label),
    // Always English, whatever the reader's language (owner, 19 Dec 2026): one wording on every
    // paper copy, so whoever finds it reads the same label. The Arabic layout stays in the
    // stamping code for the day that changes.
    locale: FOOTER_LOCALE,
  };
}

function notReady(state: PreviewContent['state'], reason: string | null): PreviewContent {
  return { state, reason, url: null, expiresAt: null, contentType: null, mode: null };
}
