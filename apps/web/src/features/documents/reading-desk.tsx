'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';

import { Button, cn } from '@munaxa/ui';
import { Check } from '@munaxa/icons';

import type { DocumentWorkflow, RevisionHistory, WorkflowStageSummary } from '@edms/contracts';
import { TaskDecision, type TaskDecisionKey } from '@edms/domain';
import type { MessageKey } from '@edms/i18n';

import { useSession, useTranslate } from '../../app/providers';
import { useDates } from '../../lib/dates';
import { DecisionDialog } from '../approvals/decision-dialog';

/**
 * The document page's side panel and revision line — Docs "Reading desk", owner picked 22 Dec 2026
 * ("Reading desk + revision line").
 *
 * Everything here is read from what the page already loads: the workflow (`/documents/:id/workflow`)
 * and the revision history (`/documents/:id/revisions`). Nothing new is asked of the server, and the
 * decision buttons open the same dialog, and call the same action, as the Approvals tab.
 */

type StepState = 'done' | 'now' | 'next' | 'off';

function stepStateOf(stage: WorkflowStageSummary): StepState {
  switch (stage.status) {
    case 'COMPLETED':
      return 'done';
    case 'ACTIVE':
      return 'now';
    case 'PENDING':
      return 'next';
    default:
      return 'off';
  }
}

function StepDot({ state }: { readonly state: StepState }): ReactNode {
  return (
    <span
      aria-hidden
      className={cn(
        'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full',
        state === 'done' && 'docs-step-done',
        state === 'now' && 'docs-step-now',
        (state === 'next' || state === 'off') && 'docs-step-next',
      )}
    >
      {state === 'done' ? <Check className="size-3" /> : null}
    </span>
  );
}

/**
 * "Where it is": the approval the document is in, one line per step — done, now, still to come.
 * The submission is the first line, so a reader sees when it started as well as where it stands.
 */
export function WhereItIs({ workflow }: { readonly workflow: DocumentWorkflow }): ReactNode {
  const translate = useTranslate();
  const dates = useDates();
  const { userId } = useSession();

  if (!workflow.requiresApproval) {
    return (
      <p className="text-muted-foreground text-sm">{translate('approvals.noApprovalNeeded')}</p>
    );
  }
  const current = workflow.current;
  if (current === null) {
    return (
      <p className="text-muted-foreground text-sm">
        {workflow.history.length === 0
          ? translate('approvals.notSubmitted')
          : translate(`documents.status.${workflow.status}` as MessageKey)}
      </p>
    );
  }

  return (
    <ol className="flex flex-col gap-3">
      <li className="flex gap-3">
        <StepDot state="done" />
        <span className="flex min-w-0 flex-col">
          <span className="font-medium">{translate('documents.desk.sent')}</span>
          <span className="text-muted-foreground text-[13px]">
            {translate('approvals.startedBy', { date: dates.date(current.startedAt) })}
          </span>
        </span>
      </li>
      {current.stages.map((stage) => {
        const state = stepStateOf(stage);
        const waiting = stage.tasks.filter((task) => task.decision === null);
        const mine = waiting.some((task) => task.assigneeId === userId);
        const names = (state === 'done' ? stage.tasks : waiting)
          .map((task) => (state === 'done' ? task.decidedByName : task.assigneeName))
          .filter((name): name is string => name !== null && name !== '');
        return (
          <li key={stage.id} className="flex gap-3">
            <StepDot state={state} />
            <span className="flex min-w-0 flex-col">
              <span className={cn(state === 'now' ? 'font-semibold' : 'font-medium')}>
                {stage.name}
                {state === 'now' && mine ? (
                  <span className="text-primary-strong"> · {translate('documents.desk.you')}</span>
                ) : null}
              </span>
              <span className="text-muted-foreground text-[13px]">
                {[
                  state === 'off'
                    ? translate(`approvals.stageStatus${stage.status}` as MessageKey)
                    : null,
                  names.length > 0 ? [...new Set(names)].join(', ') : null,
                  state === 'done' && stage.completedAt !== null
                    ? dates.date(stage.completedAt)
                    : null,
                  state !== 'done' && stage.dueAt !== null
                    ? translate('approvals.due', { date: dates.date(stage.dueAt) })
                    : null,
                ]
                  .filter((part): part is string => part !== null)
                  .join(' · ')}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * "Your decision": shown only when this reader holds a task on the document that is theirs to
 * decide now. The same three answers, the same dialog and the same permission checks as the task
 * row on the Approvals tab.
 */
export function YourDecision({
  workflow,
  canApprove,
  canReject,
}: {
  readonly workflow: DocumentWorkflow;
  readonly canApprove: boolean;
  readonly canReject: boolean;
}): ReactNode {
  const translate = useTranslate();
  const dates = useDates();
  const router = useRouter();
  const { userId } = useSession();
  const [deciding, setDeciding] = useState<TaskDecisionKey | null>(null);

  const stage = workflow.current?.stages.find((candidate) =>
    candidate.tasks.some(
      (task) => task.assigneeId === userId && task.decision === null && task.actionable,
    ),
  );
  const task = stage?.tasks.find(
    (candidate) =>
      candidate.assigneeId === userId && candidate.decision === null && candidate.actionable,
  );
  if (!canApprove || stage === undefined || task === undefined) {
    return null;
  }

  return (
    <section aria-labelledby="your-decision" className="docs-stat flex flex-col gap-3 p-5">
      <div className="flex flex-col gap-0.5">
        <h2 id="your-decision" className="text-base font-semibold">
          {translate('documents.desk.yourDecision')}
        </h2>
        <p className="text-muted-foreground text-[13px]">
          {stage.dueAt === null
            ? stage.name
            : `${stage.name} · ${translate('approvals.due', { date: dates.date(stage.dueAt) })}`}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          className="flex-1"
          onClick={() => {
            setDeciding(TaskDecision.APPROVED);
          }}
        >
          <Check className="size-4" aria-hidden />
          {translate('approvals.approve')}
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setDeciding(TaskDecision.CHANGES_REQUESTED);
          }}
        >
          {translate('approvals.requestChanges')}
        </Button>
        {canReject && (
          <Button
            variant="outline"
            className="text-destructive-strong"
            onClick={() => {
              setDeciding(TaskDecision.REJECTED);
            }}
          >
            {translate('approvals.reject')}
          </Button>
        )}
      </div>
      <DecisionDialog
        taskId={task.id}
        decision={deciding}
        onClose={() => {
          setDeciding(null);
        }}
        onDecided={() => {
          setDeciding(null);
          router.refresh();
        }}
      />
    </section>
  );
}

/** How many revisions the line shows; older ones stay on the Revisions tab. */
const LINE_STATIONS = 5;

/**
 * "Life of this document": its revisions as stations on one line, oldest first, the newest one
 * marked. Read from the revision history the Revisions tab already shows.
 */
export function RevisionLine({ history }: { readonly history: RevisionHistory }): ReactNode {
  const translate = useTranslate();
  const dates = useDates();

  const ordered = [...history.revisions].sort((a, b) => a.ordinal - b.ordinal);
  const shown = ordered.slice(-LINE_STATIONS);
  const earlier = ordered.length - shown.length;
  if (shown.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="revision-line" className="docs-card bg-card flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="revision-line" className="text-base font-semibold">
          {translate('documents.desk.life')}
        </h2>
        {earlier > 0 ? (
          <span className="text-muted-foreground text-[13px]">
            {translate('documents.desk.earlier', { count: earlier })}
          </span>
        ) : null}
      </div>
      <ol className="relative flex">
        {shown.map((revision, index) => {
          const last = index === shown.length - 1;
          return (
            <li key={revision.id} className="relative flex min-w-0 flex-1 flex-col gap-1 pe-3">
              {last ? null : (
                <span
                  aria-hidden
                  className="docs-line absolute inset-x-0 top-[9px] h-1 rounded-full"
                />
              )}
              <span
                aria-hidden
                className={cn(
                  'relative z-[1] size-[22px] rounded-full',
                  last ? 'docs-step-now' : 'docs-step-done',
                )}
              />
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <span className="font-semibold tabular-nums">
                  <bdi>{revision.label}</bdi>
                </span>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-xs font-medium',
                    revision.status === 'PUBLISHED'
                      ? 'bg-primary-100 text-primary-800'
                      : 'bg-muted text-muted-foreground',
                  )}
                >
                  {translate(`revisions.status.${revision.status}` as MessageKey)}
                </span>
              </span>
              <span className="text-muted-foreground truncate text-[13px]">
                {[dates.date(revision.publishedAt ?? revision.createdAt), revision.createdByName]
                  .filter((part): part is string => part !== null && part !== '')
                  .join(' · ')}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
