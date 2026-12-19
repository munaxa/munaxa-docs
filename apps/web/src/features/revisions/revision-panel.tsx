'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';

import { Alert, Badge, Button, Dropzone, Panel, Progress, Select, useToast } from '@munaxa/ui';
import { GitBranch } from '@munaxa/icons';

import type {
  Document,
  RevisionCompare,
  RevisionHistory,
  RevisionHistoryEntry,
} from '@edms/contracts';
import { SUPPORTED_EXTENSIONS } from '@edms/domain';

import { useSession, useTranslate } from '../../app/providers';
import { submitForApproval } from '../approvals/actions';
import type { ActionResult } from '../../lib/admin/action-result';
import {
  FormDialog,
  SwitchField,
  TextAreaField,
  TextField,
  flag,
  optionalText,
  text,
} from '../admin-shared';
import {
  type StoredFile,
  type UploadProgress,
  localRejectionFor,
  uploadFile,
} from '../documents/upload';
import {
  cancelCheckOut,
  checkInDocument,
  checkOutDocument,
  compareRevisions,
  forceCheckIn,
  publishDocument,
  requestRevisionDownload,
  restoreRevision,
} from './actions';
import { useDates } from '../../lib/dates';

/**
 * Revision control on the document screen: who holds the pen, the timeline, and the compare.
 *
 * The action buttons are gated on the server's own facts — the document's status, the live
 * lock, `availableTransitions` — never on a status list this file invents: §5 of
 * `06-document-lifecycle.md` says the UI renders exactly what the API offers, and a button the
 * API would refuse is a button that teaches people the product is broken.
 *
 * The timeline is the document's revision history, newest first, discarded drafts included and
 * labelled — history with unexplained gaps is the opposite of evidence. The compare summarises
 * what the compare API can answer today (content by checksum, metadata by published snapshot)
 * and says plainly that text comparison arrives with the preview pipeline.
 */
export function RevisionPanel({
  document,
  history,
  availableTransitions,
  canCheckout,
  canCheckin,
  canForce,
  canPublish,
  canDownload,
}: {
  readonly document: Document;
  /** Null when the caller lacks `document:history:view`; the panel then omits the timeline. */
  readonly history: RevisionHistory | null;
  readonly availableTransitions: readonly string[];
  readonly canCheckout: boolean;
  readonly canCheckin: boolean;
  readonly canForce: boolean;
  readonly canPublish: boolean;
  readonly canDownload: boolean;
}): ReactNode {
  const translate = useTranslate();
  const dates = useDates();
  const router = useRouter();
  const toast = useToast();
  const session = useSession();
  const [checkingIn, setCheckingIn] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [forcing, setForcing] = useState(false);
  const [restoring, setRestoring] = useState<RevisionHistoryEntry | null>(null);

  const lock = document.liveLock;
  const holdsLock = lock !== null && lock.lockedBy === session.userId;
  const lockExpired = lock !== null && new Date(lock.expiresAt).getTime() < Date.now();

  const refresh = (): void => {
    router.refresh();
  };

  const run = (work: Promise<ActionResult<unknown>>): void => {
    void work.then((result) => {
      if (result.ok) {
        refresh();
      } else {
        toast.error(result.detail ?? translate(`error.${result.code}`));
      }
    });
  };

  const offerCheckOut =
    canCheckout &&
    (availableTransitions.includes('CHECKED_OUT') || (lock !== null && lockExpired && !holdsLock));
  const offerCheckIn = canCheckin && holdsLock;
  const offerCancel = canCheckout && holdsLock;
  const offerForce = canForce && lock !== null && !holdsLock;
  const offerPublish =
    canPublish && document.status === 'APPROVED' && availableTransitions.includes('PUBLISHED');

  return (
    // `Panel` — Phase 7.2, for the reason the four sections beside it use it: one heading treatment
    // from the design system, one rule between a section's title and its contents, and a labelled
    // region a screen-reader user can jump to. The actions move into the panel's own header slot,
    // at `sm`, because a section's actions should not carry the weight of the page's.
    <Panel
      title={
        <span className="flex items-center gap-2">
          <GitBranch className="size-4 opacity-70" aria-hidden />
          {translate('revisions.title')}
        </span>
      }
      actions={
        <div className="flex flex-wrap gap-1">
          {offerCheckOut && (
            <Button type="button" size="sm" onClick={() => run(checkOutDocument(document.id))}>
              {translate('revisions.actions.checkOut')}
            </Button>
          )}
          {offerCheckIn && (
            <Button type="button" size="sm" onClick={() => setCheckingIn(true)}>
              {translate('revisions.actions.checkIn')}
            </Button>
          )}
          {offerCancel && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => run(cancelCheckOut(document.id))}
            >
              {translate('revisions.actions.cancelCheckOut')}
            </Button>
          )}
          {offerForce && (
            <Button type="button" size="sm" variant="destructive" onClick={() => setForcing(true)}>
              {translate('revisions.actions.forceCheckIn')}
            </Button>
          )}
          {offerPublish && (
            <Button type="button" size="sm" onClick={() => setPublishing(true)}>
              {translate('revisions.actions.publish')}
            </Button>
          )}
        </div>
      }
    >
      {lock !== null && (
        <Alert tone={holdsLock ? 'info' : 'warning'} className="mb-3">
          {translate(
            holdsLock
              ? 'revisions.lock.heldByYou'
              : lockExpired
                ? 'revisions.lock.expired'
                : 'revisions.lock.heldByOther',
            {
              name: lock.lockedByName ?? lock.lockedBy,
              until: dates.dateTime(lock.expiresAt),
            },
          )}
        </Alert>
      )}

      {history !== null && (
        <RevisionTimeline
          document={document}
          history={history}
          canDownload={canDownload}
          canRestore={canCheckout && document.status === 'PUBLISHED'}
          onRestore={(entry) => setRestoring(entry)}
        />
      )}

      {history !== null && history.revisions.length > 1 && (
        <CompareSection document={document} history={history} />
      )}

      {checkingIn && (
        <CheckInDialog
          document={{ id: document.id, file: document.currentRevision?.file ?? null }}
          onClose={() => setCheckingIn(false)}
          onSaved={() => {
            setCheckingIn(false);
            refresh();
          }}
        />
      )}

      {publishing && (
        <FormDialog
          open
          title={translate('revisions.actions.publish')}
          description={translate('revisions.publish.description')}
          submitLabel={translate('revisions.actions.publish')}
          onClose={() => setPublishing(false)}
          onSubmit={(data) =>
            publishDocument(document.id, {
              ...(optionalText(data, 'effectiveFrom') !== undefined && {
                effectiveFrom: text(data, 'effectiveFrom'),
              }),
              ...(optionalText(data, 'effectiveTo') !== undefined && {
                effectiveTo: text(data, 'effectiveTo'),
              }),
            })
          }
          onSaved={refresh}
        >
          <TextField
            name="effectiveFrom"
            type="date"
            label={translate('revisions.publish.effectiveFrom')}
            hint={translate('revisions.publish.effectiveFromHint')}
          />
          <TextField
            name="effectiveTo"
            type="date"
            label={translate('revisions.publish.effectiveTo')}
          />
        </FormDialog>
      )}

      {forcing && (
        <FormDialog
          open
          title={translate('revisions.actions.forceCheckIn')}
          description={translate('revisions.force.description', {
            name: lock?.lockedByName ?? lock?.lockedBy ?? '',
          })}
          submitLabel={translate('revisions.actions.forceCheckIn')}
          onClose={() => setForcing(false)}
          onSubmit={(data) =>
            forceCheckIn(document.id, {
              note: text(data, 'note'),
              discardDraft: flag(data, 'discardDraft'),
            })
          }
          onSaved={refresh}
        >
          <TextAreaField name="note" label={translate('revisions.force.note')} required />
          <SwitchField
            name="discardDraft"
            label={translate('revisions.force.discardDraft')}
            hint={translate('revisions.force.discardDraftHint')}
          />
        </FormDialog>
      )}

      {restoring !== null && (
        <FormDialog
          open
          title={translate('revisions.actions.restore')}
          description={translate('revisions.restore.description', { label: restoring.label })}
          submitLabel={translate('revisions.actions.restore')}
          onClose={() => setRestoring(null)}
          onSubmit={(data) =>
            restoreRevision(document.id, restoring.id, {
              ...(optionalText(data, 'changeNote') !== undefined && {
                changeNote: text(data, 'changeNote'),
              }),
            })
          }
          onSaved={() => {
            setRestoring(null);
            refresh();
          }}
        >
          <TextAreaField name="changeNote" label={translate('revisions.restore.changeNote')} />
        </FormDialog>
      )}
    </Panel>
  );
}

function RevisionTimeline({
  document,
  history,
  canDownload,
  canRestore,
  onRestore,
}: {
  readonly document: Document;
  readonly history: RevisionHistory;
  readonly canDownload: boolean;
  readonly canRestore: boolean;
  readonly onRestore: (entry: RevisionHistoryEntry) => void;
}): ReactNode {
  const translate = useTranslate();
  const dates = useDates();
  const toast = useToast();

  const download = (entry: RevisionHistoryEntry): void => {
    void requestRevisionDownload(document.id, entry.id).then((result) => {
      if (!result.ok) {
        toast.error(result.detail ?? translate(`error.${result.code}`));
        return;
      }
      window.location.assign(result.value.url);
    });
  };

  // Newest first: the question the timeline answers most often is "what changed lately".
  const entries = [...history.revisions].reverse();

  return (
    <ol className="mt-4 flex flex-col gap-3">
      {entries.map((entry) => (
        <li key={entry.id} className="border-s-2 ps-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{entry.label}</span>
            <Badge tone={toneFor(entry.status)}>
              {translate(`revisions.status.${entry.status}`)}
            </Badge>
            {entry.restoredFromLabel !== null && (
              <Badge tone="muted">
                {translate('revisions.restoredFrom', { label: entry.restoredFromLabel })}
              </Badge>
            )}
          </div>
          {entry.changeNote !== null && <p className="mt-1 text-sm">{entry.changeNote}</p>}
          <p className="mt-1 text-sm opacity-70">
            {translate('revisions.createdLine', {
              name: entry.createdByName ?? '—',
              date: dates.dateTime(entry.createdAt),
            })}
            {entry.publishedAt !== null &&
              ` · ${translate('revisions.publishedLine', {
                date: dates.date(entry.publishedAt),
              })}`}
            {entry.effectiveFrom !== null &&
              ` · ${
                entry.effectiveTo === null
                  ? translate('revisions.effectiveFromLine', {
                      from: dates.date(entry.effectiveFrom),
                    })
                  : translate('revisions.effectiveLine', {
                      from: dates.date(entry.effectiveFrom),
                      to: dates.date(entry.effectiveTo),
                    })
              }`}
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            {canDownload && entry.file.reachable && (
              <Button type="button" variant="ghost" onClick={() => download(entry)}>
                {translate('documents.actions.download')}
              </Button>
            )}
            {canRestore && entry.status !== 'PUBLISHED' && (
              <Button type="button" variant="ghost" onClick={() => onRestore(entry)}>
                {translate('revisions.actions.restore')}
              </Button>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * The compare, as far as the API can honestly answer it today: content by checksum, metadata by
 * published snapshot, and a plain sentence that text comparison arrives with Phase 7's
 * artefacts rather than a spinner that never resolves.
 */
function CompareSection({
  document,
  history,
}: {
  readonly document: Document;
  readonly history: RevisionHistory;
}): ReactNode {
  const translate = useTranslate();
  const toast = useToast();
  const ordinals = history.revisions.map((entry) => entry.ordinal);
  const [from, setFrom] = useState(String(ordinals[0] ?? 0));
  const [to, setTo] = useState(String(ordinals[ordinals.length - 1] ?? 0));
  const [result, setResult] = useState<RevisionCompare | null>(null);

  const choices = history.revisions.map((entry) => ({
    value: String(entry.ordinal),
    label: entry.label,
  }));

  const compare = (): void => {
    compareRevisions(document.id, Number(from), Number(to))
      .then(setResult)
      .catch(() => {
        toast.error(translate('revisions.compare.failed'));
      });
  };

  return (
    <div className="mt-6 border-t pt-4">
      <h3 className="text-sm font-medium opacity-70">{translate('revisions.compare.title')}</h3>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-sm">
          {translate('revisions.compare.from')}
          <Select className="mt-1" value={from} onChange={(event) => setFrom(event.target.value)}>
            {choices.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col text-sm">
          {translate('revisions.compare.to')}
          <Select className="mt-1" value={to} onChange={(event) => setTo(event.target.value)}>
            {choices.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </Select>
        </label>
        <Button type="button" variant="outline" onClick={compare}>
          {translate('revisions.compare.run')}
        </Button>
      </div>

      {result !== null && (
        <div className="mt-3 flex flex-col gap-2 text-sm">
          <p>
            {result.content.identical
              ? translate('revisions.compare.identical')
              : translate('revisions.compare.changed', {
                  delta: String(result.content.sizeDelta),
                })}
            {result.content.filenameChanged &&
              ` · ${translate('revisions.compare.filenameChanged')}`}
            {result.content.mimeChanged && ` · ${translate('revisions.compare.mimeChanged')}`}
          </p>
          {result.metadata.available ? (
            result.metadata.changes.length === 0 ? (
              <p className="opacity-70">{translate('revisions.compare.metadataUnchanged')}</p>
            ) : (
              <ul className="list-inside list-disc">
                {result.metadata.changes.map((change) => (
                  <li key={change.key}>
                    {change.name}: {change.from ?? '—'} → {change.to ?? '—'}
                  </li>
                ))}
              </ul>
            )
          ) : (
            <p className="opacity-70">{translate('revisions.compare.metadataUnavailable')}</p>
          )}
          <TextCompare result={result} />
        </div>
      )}
    </div>
  );
}

/**
 * The text section — Phase 6 shipped it stating `UNAVAILABLE`; Phase 7's artefacts fill the
 * state in. Paragraphs from the extracted text, word-level highlighting inside changed pairs,
 * `PENDING` while a side still renders (10 §4's queued comparison, said out loud), and the
 * side-by-side offer where both sides have pages to look at.
 */
function TextCompare({ result }: { readonly result: RevisionCompare }): ReactNode {
  const translate = useTranslate();

  if (result.text.state === 'PENDING') {
    return <p className="opacity-70">{translate('revisions.compare.textPending')}</p>;
  }
  if (result.text.state === 'UNAVAILABLE') {
    return (
      <div className="flex flex-col gap-1">
        <p className="opacity-70">{translate('revisions.compare.textUnavailable')}</p>
        {result.pages.comparable && (
          <p className="opacity-70">{translate('revisions.compare.pagesHint')}</p>
        )}
      </div>
    );
  }
  if (result.text.identical === true) {
    return <p className="opacity-70">{translate('revisions.compare.textIdentical')}</p>;
  }
  const changes = result.text.changes.filter((change) => change.kind !== 'EQUAL');
  return (
    <div className="flex flex-col gap-2" dir="auto">
      {result.text.source === 'OCR' || result.text.source === 'MIXED' ? (
        <p className="text-xs opacity-70">{translate('revisions.compare.textFromOcr')}</p>
      ) : null}
      {result.text.truncated && (
        <p className="text-xs opacity-70">{translate('revisions.compare.textTruncated')}</p>
      )}
      <ul className="flex max-h-80 list-none flex-col gap-2 overflow-auto rounded border p-3">
        {changes.map((change, index) => (
          <li key={index} className="text-sm leading-relaxed">
            {/*
              `bg-destructive/10` and `bg-success/10` — Phase 7.9, and the only raw colours the
              product had left.

              These were `bg-red-500/10` and `bg-green-500/10`: Tailwind's own palette, which is
              theme-blind. They do not change between light and dark, they do not move when the Docs
              palette is retuned upstream, and `ARCHITECTURE.md`'s rule is that nothing in this
              repository hardcodes a colour. `--destructive` and `--success` are the platform's
              existing semantic tokens for exactly "this was taken away" and "this was added", and
              they carry dark values.

              The meaning does not rest on the colour either way: `<del>` and `<ins>` are what tell
              a screen reader which is which, and they are unchanged.
            */}
            {change.kind === 'REMOVED' && (
              <del className="bg-destructive/10 rounded px-1 no-underline opacity-80">
                {change.from}
              </del>
            )}
            {change.kind === 'ADDED' && (
              <ins className="bg-success/10 rounded px-1 no-underline">{change.to}</ins>
            )}
            {change.kind === 'CHANGED' && (
              <span>
                {(change.toWords ?? []).map((word, wordIndex) =>
                  word.changed ? (
                    <mark key={wordIndex} className="rounded px-0.5">
                      {word.text}{' '}
                    </mark>
                  ) : (
                    <span key={wordIndex}>{word.text} </span>
                  ),
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Check-in: one file through the same upload handshake as creation — the bytes go straight to
 * storage, the antivirus gate decides, and only a reference crosses the server action.
 */
/**
 * Checking in the next revision. Exported for the library row's Check in (26 Nov 2026): the same
 * dialogue from both places, so the two cannot ask for different things. Only the identifier is
 * read — the document's fields stay as they are, because a check-in is a new revision of the same
 * document, not a new document.
 */
export function CheckInDialog({
  document,
  onClose,
  onSaved,
}: {
  readonly document: Pick<Document, 'id'> & {
    /** The current file: a new version must carry the same name (owner decision, 19 Dec 2026). */
    readonly file?: { readonly filename: string } | null;
  };
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactNode {
  const translate = useTranslate();
  const expected = document.file?.filename ?? null;
  const [stored, setStored] = useState<StoredFile | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const accept = (files: File[]): void => {
    const file = files[0];
    if (file === undefined) {
      return;
    }
    if (
      expected !== null &&
      file.name.trim().toLocaleLowerCase('en') !== expected.trim().toLocaleLowerCase('en')
    ) {
      // Refused before uploading anything: the server refuses it too, but a wrong file should not
      // be sent at all.
      setStored(null);
      setProblem(translate('revisions.checkIn.wrongName', { expected, chosen: file.name }));
      return;
    }
    const rejection = localRejectionFor(file);
    if (rejection !== null) {
      setProblem(translate(`documents.upload.rejected.${rejection}`));
      return;
    }
    setProblem(null);
    setStored(null);
    void uploadFile(file, setProgress).then((outcome) => {
      if ('reason' in outcome) {
        setProblem(outcome.reason);
        setProgress(null);
      } else {
        setStored(outcome);
        setProgress(null);
      }
    });
  };

  const submit = async (data: FormData): Promise<ActionResult<unknown>> => {
    if (stored === null) {
      return Promise.resolve({
        ok: false,
        code: 'VALIDATION_FAILED',
        detail: translate('revisions.checkIn.fileMissing'),
      });
    }
    const changeNote = text(data, 'changeNote');
    const keepCheckedOut = flag(data, 'keepCheckedOut');
    const checkedIn = await checkInDocument(document.id, {
      fileObjectId: stored.fileObjectId,
      filename: stored.filename,
      changeNote,
      keepCheckedOut,
    });
    if (!checkedIn.ok || keepCheckedOut) {
      return checkedIn;
    }
    // Checking in finishes the change, so it goes for approval straight away (owner decision,
    // 19 Dec 2026). A type with no workflow, or a refusal here, leaves the new version as a draft
    // with its own Submit button, so nothing checked in is lost.
    await submitForApproval(document.id, { comment: changeNote });
    return checkedIn;
  };

  return (
    <FormDialog
      open
      title={translate('revisions.actions.checkIn')}
      description={
        expected === null
          ? translate('revisions.checkIn.description')
          : translate('revisions.checkIn.descriptionNamed', { name: expected })
      }
      submitLabel={translate('revisions.actions.checkIn')}
      onClose={onClose}
      onSubmit={submit}
      onSaved={onSaved}
    >
      <Dropzone
        accept={SUPPORTED_EXTENSIONS.join(',')}
        onFiles={accept}
        labels={{
          prompt: translate('revisions.checkIn.prompt'),
          browse: translate('documents.upload.browse'),
        }}
      />
      {progress !== null && <Progress value={Math.round(progress.fraction * 100)} />}
      {problem !== null && <Alert tone="danger">{problem}</Alert>}
      {stored !== null && (
        <Alert
          tone={
            stored.scanStatus === 'CLEAN' || stored.scanStatus === 'PENDING' ? 'info' : 'warning'
          }
        >
          {translate('revisions.checkIn.stored', { name: stored.filename })}
        </Alert>
      )}
      <TextAreaField name="changeNote" label={translate('revisions.checkIn.changeNote')} required />
      <SwitchField
        name="keepCheckedOut"
        label={translate('revisions.checkIn.keepCheckedOut')}
        hint={translate('revisions.checkIn.keepCheckedOutHint')}
      />
    </FormDialog>
  );
}

function toneFor(
  status: RevisionHistoryEntry['status'],
): 'muted' | 'warning' | 'success' | 'danger' {
  switch (status) {
    case 'PUBLISHED':
      return 'success';
    case 'IN_APPROVAL':
      return 'warning';
    case 'SUPERSEDED':
      return 'muted';
    case 'DISCARDED':
      return 'danger';
    case 'DRAFT':
      return 'muted';
  }
}
