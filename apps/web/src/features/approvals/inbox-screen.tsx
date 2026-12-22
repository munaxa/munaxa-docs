'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';

import { Badge, Button, Card, EmptyState } from '@munaxa/ui';

import type { ApprovalInboxItem } from '@edms/contracts';
import { ApprovalTaskState, TaskDecision, type TaskDecisionKey } from '@edms/domain';

import { useTranslate } from '../../app/providers';
import { askedBecause } from './asked-because';
import { DecisionDialog } from './decision-dialog';
import { useDates } from '../../lib/dates';
import { DeskBoard, DeskLead, DeskStat } from '../dashboard/stat-board';

/**
 * What needs this person's decision.
 *
 * The dashboard task list `07-workflow-architecture.md` implies and the phase asks for. Ordered by
 * deadline with the undated last, which is the API's ordering rather than this screen's — "overdue"
 * is computed server-side so that two people in two timezones cannot disagree about it.
 *
 * A decision can be taken from here without opening the document, and that is deliberate for the
 * ordinary case: an approver who has already read the document and is working through a backlog
 * should not have to navigate to agree. The title is a link for the case where they have not.
 *
 * `actionable` is respected rather than recomputed. A later step of an ordered stage is a task this
 * person genuinely has, and it is shown — with its buttons disabled and the reason stated — because
 * hiding it would make "where is my task" unanswerable.
 */
export function ApprovalInboxScreen({
  rows,
  decided,
  total,
}: {
  readonly rows: readonly ApprovalInboxItem[];
  /** How many there are in all; `rows` is the first page. Defaults to the page's length. */
  readonly total?: number;
  /** True when this list is the person's history rather than their queue. */
  readonly decided: boolean;
}): ReactNode {
  const translate = useTranslate();
  const dates = useDates();
  const router = useRouter();
  const [deciding, setDeciding] = useState<{ taskId: string; decision: TaskDecisionKey } | null>(
    null,
  );

  if (rows.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        {decided ? null : <InboxBoard rows={rows} total={total ?? 0} />}
        <div>
          <InboxSwitch decided={decided} />
          <div className="docs-link-panel">
            <EmptyState
              title={translate(decided ? 'approvals.emptyDecided' : 'approvals.empty')}
              description={translate('approvals.description')}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {decided ? null : <InboxBoard rows={rows} total={total ?? rows.length} />}
      <div>
        <InboxSwitch decided={decided} />
        <ul className="docs-link-panel flex flex-col gap-3">
          {rows.map((row) => (
            <li key={row.id}>
              <Card className="docs-card flex flex-col gap-2.5 p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href={`/documents/${row.documentId}` as Route}
                    className="text-foreground min-w-[200px] flex-1 truncate text-[15px] font-semibold hover:underline"
                  >
                    {row.documentTitle}
                  </Link>
                  {row.documentNumber !== null && (
                    <Badge tone="muted" className="font-mono tabular-nums">
                      {row.documentNumber}
                    </Badge>
                  )}
                  <Badge tone="muted">{row.documentTypeName}</Badge>
                  {row.overdue && <Badge tone="danger">{translate('approvals.overdue')}</Badge>}
                  {/*
                  Phase 11. This row is here because the caller holds a delegation, not because the
                  task is theirs — the task is still the delegator's, and `assigneeId` says so
                  beside this badge. `approvals.onBehalfOf` is the key Phase 4 wrote for exactly
                  this moment and left in both catalogues unused.

                  Rendered from the row rather than by comparing `assigneeId` to the signed-in
                  user, because that comparison is the one that would silently be wrong the day
                  somebody reads another person's inbox.
                */}
                  {row.onBehalfOf !== null && (
                    <Badge tone="muted">
                      {translate('approvals.onBehalfOf', {
                        name: row.onBehalfOf.delegatorName ?? row.onBehalfOf.delegatorId,
                      })}
                    </Badge>
                  )}
                </div>

                {/* The muted token rather than `opacity-70`: a fade of the foreground is a contrast
                  ratio nobody chose, and on the Docs v2 canvas it measured below the muted text it
                  was imitating. */}
                <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                  <span>
                    {translate('approvals.stage')}: {row.stageName}
                  </span>
                  <span>
                    {row.dueAt === null
                      ? translate('approvals.noDeadline')
                      : translate('approvals.due', {
                          date: dates.date(row.dueAt),
                        })}
                  </span>
                  {/* Why this person, and not somebody else. The engine records the resolver that
                    produced them, and it is the only answer to "why am I being asked". */}
                  <span>
                    {translate('approvals.resolvedBy', {
                      reason: askedBecause(row.resolvedBy, translate),
                    })}
                  </span>
                </div>

                {row.decision !== null && (
                  <div className="flex items-center gap-2 text-sm">
                    <Badge
                      tone={
                        row.decision === TaskDecision.APPROVED
                          ? 'success'
                          : row.decision === TaskDecision.CHANGES_REQUESTED
                            ? 'warning'
                            : 'danger'
                      }
                    >
                      {translate(`approvals.decision${row.decision}`)}
                    </Badge>
                    {row.comment !== null && (
                      <span className="text-muted-foreground">{row.comment}</span>
                    )}
                  </div>
                )}

                {!decided && row.decision === null && (
                  <div className="flex flex-wrap items-center gap-2">
                    {row.actionable ? (
                      (
                        [
                          TaskDecision.APPROVED,
                          TaskDecision.CHANGES_REQUESTED,
                          TaskDecision.REJECTED,
                        ] as const
                      ).map((decision) => (
                        <Button
                          key={decision}
                          variant={decision === TaskDecision.APPROVED ? 'default' : 'outline'}
                          size="sm"
                          // Rejection is the one decision that ends the document's run, so its label
                          // carries the danger colour — on an outline button, because a red fill
                          // beside Approve would compete with the primary action.
                          className={
                            decision === TaskDecision.REJECTED
                              ? 'text-destructive-strong'
                              : undefined
                          }
                          onClick={() => {
                            setDeciding({ taskId: row.id, decision });
                          }}
                        >
                          {translate(`approvals.${verbFor(decision)}`)}
                        </Button>
                      ))
                    ) : (
                      <span className="text-muted-foreground text-sm">
                        {translate('approvals.notYourTurn')}
                      </span>
                    )}
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      </div>

      <DecisionDialog
        taskId={deciding?.taskId ?? ''}
        decision={deciding?.decision ?? null}
        onClose={() => {
          setDeciding(null);
        }}
        onDecided={() => {
          setDeciding(null);
          // Refreshed rather than patched in place, so what the list shows always came from the
          // server — a decision can complete a stage, which changes rows this screen does not own.
          router.refresh();
        }}
      />
    </div>
  );
}

/**
 * The figures over the queue, in the owner's look (22 Dec 2026): how many wait for the caller as
 * the big card, then the overdue ones, the ones due within a week and the ones asked of somebody
 * the caller covers. All four are read off the rows the page already has — nothing new is fetched.
 */
function InboxBoard({
  rows,
  total,
}: {
  readonly rows: readonly ApprovalInboxItem[];
  readonly total: number;
}): ReactNode {
  const translate = useTranslate();
  const weekAhead = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const overdue = rows.filter((row) => row.overdue).length;
  const dueSoon = rows.filter(
    (row) => !row.overdue && row.dueAt !== null && new Date(row.dueAt).getTime() <= weekAhead,
  ).length;
  const covering = rows.filter((row) => row.onBehalfOf !== null).length;
  return (
    <DeskBoard
      lead={
        <DeskLead
          label={translate('approvals.board.waiting')}
          hint={translate('approvals.board.waitingHint')}
          value={total}
        />
      }
    >
      <DeskStat
        label={translate('approvals.overdue')}
        hint={translate('approvals.board.overdueHint')}
        value={overdue}
        alert={overdue > 0}
      />
      <DeskStat
        label={translate('approvals.board.dueSoon')}
        hint={translate('approvals.board.dueSoonHint')}
        value={dueSoon}
      />
      <DeskStat
        label={translate('approvals.board.covering')}
        hint={translate('approvals.board.coveringHint')}
        value={covering}
      />
    </DeskBoard>
  );
}

/**
 * Awaiting you · Decided — folder tabs since the 22 Dec 2026 redesign.
 *
 * The inbox has answered both questions since Phase 4 (`?state=DECIDED`). They are two URLs, so
 * this is two links marked with `aria-current` rather than a tab widget: a tab panel switches content
 * in place, and this navigates — back and forward work, and either view is a link somebody can send.
 */
function InboxSwitch({ decided }: { readonly decided: boolean }): ReactNode {
  const translate = useTranslate();
  return (
    <nav aria-label={translate('approvals.title')} className="docs-link-tabs">
      <Link href="/approvals" aria-current={decided ? undefined : 'page'}>
        {translate('approvals.inbox')}
      </Link>
      <Link
        href={`/approvals?state=${ApprovalTaskState.DECIDED}` as Route}
        aria-current={decided ? 'page' : undefined}
      >
        {translate('approvals.decided')}
      </Link>
    </nav>
  );
}

function verbFor(decision: TaskDecisionKey): 'approve' | 'reject' | 'requestChanges' {
  switch (decision) {
    case TaskDecision.APPROVED:
      return 'approve';
    case TaskDecision.REJECTED:
      return 'reject';
    default:
      return 'requestChanges';
  }
}
