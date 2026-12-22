'use client';

import Link from 'next/link';
import type { Route } from 'next';
import type { ReactNode } from 'react';

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Grid,
  Page,
  PageHeader,
  Section,
  Stack,
} from '@munaxa/ui';

import type { AdministratorDashboard, DocumentSummary, UserDashboard } from '@edms/contracts';
import { formatFor } from '@edms/domain';
import type { MessageKey } from '@edms/i18n';

import { useSession, useTranslate } from '../../app/providers';
import { DocumentStateBadge } from '../documents/status-badge';
import { DeskBoard, DeskLead } from './stat-board';
import { BreakdownCard, CountStat, ListCard } from './tiles';
import { formatDate, readableAction } from '../../lib/dates';

/**
 * The workspace root — 16 §2's `page.tsx`, "dashboard: my tasks, my documents, recent activity".
 *
 * Phase 0.5 left an `EmptyState` here with a comment saying a mocked dashboard is indistinguishable
 * from a broken one the day the real data arrives. The data has arrived and the comment is spent.
 *
 * ---
 *
 * **Two panels on one route, not two routes.** The administrator half is a `Section` below the
 * user's rather than a screen under `/admin`, and that is a decision rather than a layout. `/admin`
 * is *configuration* — its own subtitle says "How this organisation is configured" — and a page of
 * counts configures nothing. More practically: an administrator is also a person with drafts and an
 * inbox, and putting the tenant's health one navigation away from their own work means they see one
 * of the two. Neither `lib/navigation.ts` nor `lib/admin/sections.ts` gains a row, because no route
 * was added.
 *
 * The panel renders only when the API says at least one tile is granted. Hiding it is a courtesy in
 * the same sense the navigation is — every figure inside it was already gated server-side, tile by
 * tile, and this check being wrong could hide a card but never reveal one.
 *
 * ---
 *
 * **Responsive, and how it was verified.** The brief asks for it and no test catches it, so: the
 * grids step 1 → 2 → 4 columns (`base`/`sm`/`xl`) through `Grid`'s own breakpoints, which come from
 * the shared tokens rather than from a media query written here; every card is `h-full` inside its
 * cell so a row of tiles is one height whatever its longest hint wraps to; and the two list columns
 * collapse to one below `lg` rather than becoming two narrow columns of truncated titles. It was
 * checked at 360, 768, 1024 and 1440 in both directions — the RTL pass is the one a widget grid is
 * easiest to get wrong (16 §8), and it holds because nothing here uses a physical direction: the
 * layout is `Grid` and `Stack`, the spacing is logical (`gap`, `justify-between`), and the only
 * text alignment is the default. There is no `ml-`, `pr-`, `left-` or `text-left` in this feature.
 */
/** How many sheets "On your desk" shows: one row on a wide screen. */
const DESK_SHEETS = 5;

export function DashboardScreen({
  user,
  administrator,
  recent,
  favorites,
  displayName = null,
}: {
  readonly user: UserDashboard;
  readonly administrator: AdministratorDashboard;
  /** Resolved from the identifiers the dashboard returned, through the ordinary document list. */
  readonly recent: readonly DocumentSummary[];
  readonly favorites: readonly DocumentSummary[];
  /** The reader's own name, for the greeting. `null` when the session carries none (an API client). */
  readonly displayName?: string | null;
}): ReactNode {
  const translate = useTranslate();
  const { locale, userId } = useSession();

  /**
   * "My documents", as a link the library actually honours.
   *
   * `ownerUserId` is a real filter on both the API and the library screen, so the tile's number and
   * the rows behind this link are the same query. When there is no session user there is nothing to
   * link to — the count would be unanswerable too — so the tile renders without a link rather than
   * with one that widens to the whole library.
   */
  const mine = (status: string): Route | undefined =>
    userId === null ? undefined : (`/documents?ownerUserId=${userId}&status=${status}` as Route);

  /**
   * A server enum, turned into a word — and what happens when it cannot be.
   *
   * These three are the only place in the product where a *value* becomes a translation key.
   * Everywhere else a key is a literal the compiler checks; here the key is built from whatever the
   * API returned, so `MessageKey` is a cast rather than a guarantee and the type system cannot help.
   *
   * `translate` returns the key itself when it finds nothing (`translate.ts`, "return key"), which
   * is the right default for a literal — a developer sees the missing string immediately. It is the
   * wrong one here: a status the catalogue has not learned yet reaches the reader as
   * `dashboard.admin.userState.SUSPENDED`, an internal path printed on a dashboard.
   *
   * Phase 7.6A found exactly that rendered in the dashboard baseline. So a miss falls back to the
   * enum value itself. `SUSPENDED` is not English and is not pretending to be; it is the word the
   * API used, which is at least a name for the thing being counted rather than a description of how
   * the product failed to name it. The catalogue is still the fix — this is what the screen does
   * while it waits for one.
   */
  const labelled = (key: MessageKey, fallback: string): string => {
    const text = translate(key);
    return text === key ? fallback : text;
  };

  const documentStatus = (key: string): string =>
    labelled(`documents.status.${key}` as MessageKey, key);
  const instanceState = (key: string): string =>
    labelled(`approvals.instance${key}` as MessageKey, key);
  const userState = (key: string): string =>
    labelled(`dashboard.admin.userState.${key}` as MessageKey, key);

  return (
    <Page gap={6}>
      {/*
        Docs "Reading desk" — owner picked 22 Dec 2026. Home greets the reader, puts the one figure
        that is a claim on their time in the big card, and shows the documents they opened last as
        sheets of paper. Every figure and every document is the same one the old grid showed; only
        the look and the order changed.
      */}
      <PageHeader
        title={
          displayName === null || displayName === ''
            ? translate('dashboard.title')
            : translate('dashboard.welcome', { name: displayName })
        }
        description={translate('dashboard.subtitle')}
      />

      <DeskBoard
        lead={
          <DeskLead
            value={user.pending.count === null ? '—' : user.pending.count.toLocaleString()}
            label={translate('dashboard.user.pending')}
            hint={
              user.pending.state === 'FORBIDDEN'
                ? translate('dashboard.tile.forbidden')
                : user.pending.state === 'UNAVAILABLE'
                  ? translate('dashboard.tile.unavailable')
                  : translate('dashboard.user.pendingHint')
            }
            action={
              (user.pending.count ?? 0) > 0
                ? { label: translate('dashboard.startReviewing'), href: '/approvals' as Route }
                : undefined
            }
          />
        }
      >
        <CountStat
          labelKey="dashboard.user.rejected"
          hintKey="dashboard.user.rejectedHint"
          tile={user.rejected}
          href={
            userId === null
              ? undefined
              : (`/documents?ownerUserId=${userId}&sentBack=true` as Route)
          }
        />
        <CountStat
          labelKey="dashboard.user.overdue"
          hintKey="dashboard.user.overdueHint"
          tile={user.overdue}
          href={'/approvals?overdue=true'}
          tone={(user.overdue.count ?? 0) > 0 ? 'danger' : 'muted'}
        />
        <CountStat
          labelKey="dashboard.user.drafts"
          hintKey="dashboard.user.draftsHint"
          tile={user.drafts}
          href={mine('DRAFT')}
        />
        <CountStat
          labelKey="dashboard.user.checkedOut"
          hintKey="dashboard.user.checkedOutHint"
          tile={user.checkedOut}
          href={'/documents?lockedByMe=true'}
        />
        <CountStat
          labelKey="dashboard.user.favorites"
          tile={user.favorites}
          href={'/documents?favorite=true'}
        />
        <CountStat
          labelKey="dashboard.user.unread"
          tile={user.unreadNotifications}
          href={'/notifications?unread=true'}
        />
      </DeskBoard>

      <section aria-labelledby="desk-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <h2 id="desk-title" className="text-xl font-semibold">
              {translate('dashboard.desk.title')}
            </h2>
            <p className="text-muted-foreground text-sm">{translate('dashboard.desk.hint')}</p>
          </div>
          <Link href={'/documents/recent'} className="text-primary-strong text-sm font-semibold">
            {translate('dashboard.seeAll')}
          </Link>
        </div>
        {recent.length === 0 ? (
          <Card className="docs-card">
            <EmptyState title={translate('dashboard.recent.empty')} className="py-8" />
          </Card>
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {recent.slice(0, DESK_SHEETS).map((document) => (
              <li key={document.id}>
                <DocumentSheet document={document} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <Grid cols={{ base: 1, lg: 3 }} gap={4}>
        <ListCard
          titleKey="dashboard.favorites.title"
          emptyKey="dashboard.favorites.empty"
          isEmpty={favorites.length === 0}
          action={
            <Link href={'/documents?favorite=true'} className="text-primary-strong text-xs">
              {translate('dashboard.seeAll')}
            </Link>
          }
        >
          <DocumentLines documents={favorites} locale={locale} />
        </ListCard>

        {/*
          Phase 9's "no activity feed screen", discharged — as the caller's own feed and nothing
          wider. It is a projection of the audit trail rather than a second log, so it can show
          nothing the trail does not contain; and it is `forActor(caller)`, so it can show nothing
          this person did not do. A tenant-wide feed is the audit search at `/audit`, behind
          `audit:view`, and a second one here differing only in permission is how the two come to
          disagree.
        */}
        <ListCard
          titleKey="dashboard.activity.title"
          hintKey="dashboard.activity.hint"
          emptyKey="dashboard.activity.empty"
          isEmpty={user.activity.length === 0}
        >
          <ul className="flex flex-col gap-2 text-sm">
            {user.activity.map((entry) => (
              <li key={entry.id} className="flex items-baseline justify-between gap-3">
                {/*
                  The action code, spaced into words ("Login succeeded") with the exact code kept
                  as the tooltip. Originally verbatim, exactly as the audit timeline renders it, for the
                  same reason (see `audit-timeline.tsx`): `DOCUMENT_APPROVED` is 13 §2's own
                  vocabulary — what an auditor filters by and what an evidence export contains — and
                  a translated copy here would give one event two names, one on a screen and one in
                  the bundle. The activity feed is a projection of the trail, so it inherits the
                  trail's vocabulary rather than acquiring a second one.
                */}
                <span className="truncate text-xs" title={entry.action}>
                  {readableAction(entry.action)}
                </span>
                <time
                  dateTime={entry.occurredAt}
                  className="text-muted-foreground shrink-0 text-xs tabular-nums"
                >
                  {formatDate(entry.occurredAt, locale)}
                </time>
              </li>
            ))}
          </ul>
        </ListCard>

        {/*
          Phase 11's "no delegation widget on the dashboard", discharged — as the caller's own
          arrangements in either direction. There is deliberately no tenant-wide "who is covering
          for whom": that is a report on everybody's absences, and no permission in the catalogue
          currently means it.
        */}
        <ListCard
          titleKey="dashboard.delegations.title"
          emptyKey="dashboard.delegations.empty"
          isEmpty={user.delegations.length === 0}
          action={
            <Link href={'/delegations'} className="text-primary-strong text-xs">
              {translate('dashboard.seeAll')}
            </Link>
          }
        >
          <ul className="flex flex-col gap-2 text-sm">
            {user.delegations.map((delegation) => (
              <li key={delegation.id} className="flex items-baseline justify-between gap-3">
                <span className="truncate">
                  {translate(
                    delegation.direction === 'GIVEN'
                      ? 'dashboard.delegations.given'
                      : 'dashboard.delegations.received',
                    {
                      name:
                        delegation.counterpartName ??
                        translate('dashboard.delegations.unknownPerson'),
                    },
                  )}
                </span>
                <span className="text-muted-foreground shrink-0 text-xs">
                  {delegation.endsAt === null
                    ? translate('dashboard.delegations.indefinite')
                    : translate('dashboard.delegations.until', {
                        date: formatDate(delegation.endsAt, locale),
                      })}
                </span>
              </li>
            ))}
          </ul>
        </ListCard>
      </Grid>

      {administrator.anyGranted ? (
        <Section
          title={translate('dashboard.organisation')}
          description={translate('dashboard.organisationHint')}
        >
          <Grid cols={{ base: 1, sm: 2, xl: 4 }} gap={3}>
            <BreakdownCard
              titleKey="dashboard.admin.documents"
              hintKey="dashboard.admin.documentsHint"
              tile={administrator.documents}
              labelFor={documentStatus}
            />
            <BreakdownCard
              titleKey="dashboard.admin.workflow"
              hintKey="dashboard.admin.workflowHint"
              tile={administrator.workflow}
              labelFor={instanceState}
            />
            <BreakdownCard
              titleKey="dashboard.admin.users"
              tile={administrator.users}
              labelFor={userState}
            />
            <StorageCard tile={administrator.storage} />
          </Grid>

          {/*
            Five columns for five tiles — Phase 7.6A, the same repair as the two rows above.

            At `md: 4` these five wrapped to 4 + 1 and the section ended with a single tile alone on
            a row, which reads as a card that failed to load rather than as the last of five.
            `Columns` includes `5`, so the row simply fits; nothing is padded and no tile was
            invented to square it off.
          */}
          <Grid cols={{ base: 2, md: 3, xl: 5 }} gap={3}>
            <CountStat
              labelKey="dashboard.admin.approvalsPending"
              tile={{
                state: administrator.approvals.state,
                count: administrator.approvals.pending,
              }}
            />
            <CountStat
              labelKey="dashboard.admin.approvalsOverdue"
              tile={{
                state: administrator.approvals.state,
                count: administrator.approvals.overdue,
              }}
              tone={(administrator.approvals.overdue ?? 0) > 0 ? 'danger' : 'muted'}
            />
            <CountStat
              labelKey="dashboard.admin.departments"
              tile={administrator.departments}
              href={'/admin/departments'}
            />
            {/*
              Phase 10's "no disposition or hold screens beyond the API" — the numbers, each behind
              its own permission. The queue and the register themselves are the retention screen's,
              which is where these two link.
            */}
            <CountStat
              labelKey="dashboard.admin.dispositions"
              tile={administrator.dispositionsDue}
              href={'/admin/retention'}
            />
            <CountStat labelKey="dashboard.admin.legalHolds" tile={administrator.legalHolds} />
          </Grid>
        </Section>
      ) : null}
    </Page>
  );
}

/**
 * The storage card.
 *
 * Three figures and no gauge. A percentage needs a denominator, and the only denominator available
 * would be one this phase invented: Phase 10 recorded "no quota accounting" as a deliberate limit,
 * and what a tenant may store is ADR-0012's data and Phase 21's enforcement. What is honest here is
 * what deduplication saved, which is arithmetic over rows that exist.
 */
function StorageCard({ tile }: { readonly tile: AdministratorDashboard['storage'] }): ReactNode {
  const translate = useTranslate();
  const { locale } = useSession();

  const note =
    tile.state === 'FORBIDDEN'
      ? translate('dashboard.tile.forbidden')
      : tile.state === 'UNAVAILABLE'
        ? translate('dashboard.tile.unavailable')
        : null;

  const saved =
    tile.referencedBytes === null || tile.storedBytes === null
      ? null
      : Math.max(0, tile.referencedBytes - tile.storedBytes);

  return (
    <Card className="h-full">
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-sm">{translate('dashboard.admin.storage')}</CardTitle>
      </CardHeader>
      <CardContent className="p-4 pt-0">
        {note !== null ? (
          <p className="text-muted-foreground text-sm">{note}</p>
        ) : (
          <dl className="flex flex-col gap-1.5 text-sm">
            <Figure
              label={translate('dashboard.admin.stored')}
              value={bytes(tile.storedBytes, locale)}
            />
            <Figure label={translate('dashboard.admin.saved')} value={bytes(saved, locale)} />
            <Figure
              label={translate('dashboard.admin.blobs', { count: tile.blobCount ?? 0 })}
              value={translate('dashboard.admin.unreferenced', {
                count: tile.unreferencedBlobs ?? 0,
              })}
            />
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

function Figure({ label, value }: { readonly label: string; readonly value: string }): ReactNode {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground truncate">{label}</dt>
      <dd className="shrink-0 font-medium tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * Bytes, in the reader's own locale.
 *
 * `Intl.NumberFormat`'s `unit: 'byte'` with `notation: 'compact'` rather than a hand-rolled
 * `KB`/`MB` ladder: the unit names, the separator and the rounding are all locale decisions, and a
 * ladder written here would render Arabic numerals with English abbreviations.
 */
function bytes(value: number | null, locale: string): string {
  if (value === null) {
    return '—';
  }
  return new Intl.NumberFormat(locale, {
    notation: 'compact',
    style: 'unit',
    unit: 'byte',
    unitDisplay: 'narrow',
    maximumFractionDigits: 1,
  }).format(value);
}

/** A short list of documents, each a link to its record. */
function DocumentLines({
  documents,
  locale,
}: {
  readonly documents: readonly DocumentSummary[];
  readonly locale: string;
}): ReactNode {
  return (
    <ul className="flex flex-col gap-3 text-sm">
      {documents.map((document) => {
        const format = document.file === null ? null : formatFor(document.file.mimeType);
        return (
          <li key={document.id}>
            <Link
              href={`/documents/${document.id}` as Route}
              className="focus-visible:ring-ring hover:bg-muted/50 -mx-2 flex flex-col gap-1 rounded-md px-2 py-1.5 focus-visible:ring-2 focus-visible:outline-none"
            >
              {/* Line one: what it is, and what state it is in. */}
              <Stack direction="horizontal" gap={2} align="center" justify="between">
                <span className="min-w-0 truncate font-medium">{document.title}</span>
                <DocumentStateBadge
                  status={document.status}
                  publishedLabel={document.publishedLabel}
                />
              </Stack>

              {/* Line two: where it lives, what it is, what it is called, when it moved. */}
              <Stack
                direction="horizontal"
                gap={2}
                align="center"
                wrap
                className="text-muted-foreground text-xs"
              >
                {format === null ? null : (
                  <span className="shrink-0 font-medium">{format.family}</span>
                )}
                <span className="min-w-0 truncate">{document.folderName}</span>
                {document.documentNumber === null ? null : (
                  <span className="shrink-0 tabular-nums">{document.documentNumber}</span>
                )}
                <time dateTime={document.updatedAt} className="shrink-0 tabular-nums">
                  {formatDate(document.updatedAt, locale)}
                </time>
              </Stack>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * One document on the desk, drawn as a sheet of paper — Docs "Reading desk", 22 Dec 2026.
 *
 * Number and revision on top in the number face, the title, where it lives, and at the foot its
 * state in words and its file format. The grey lines are a drawing of a page, not its text: no page
 * picture is made today, and the owner was told a real one would be new server work.
 */
function DocumentSheet({ document }: { readonly document: DocumentSummary }): ReactNode {
  const format = document.file === null ? null : formatFor(document.file.mimeType);
  return (
    <Link
      href={`/documents/${document.id}` as Route}
      className="docs-sheet focus-visible:ring-ring flex h-52 flex-col gap-1 p-4 transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:outline-none motion-reduce:transition-none"
    >
      <span className="text-primary-strong font-mono text-xs tabular-nums">
        <bdi>
          {[document.documentNumber, document.publishedLabel]
            .filter((part) => part !== null && part !== '')
            .join(' · ') || '\u00a0'}
        </bdi>
      </span>
      <span className="line-clamp-2 text-[15px] leading-snug font-semibold">{document.title}</span>
      <span className="text-muted-foreground truncate text-xs">{document.folderName}</span>
      <span aria-hidden className="mt-2 flex flex-col gap-2">
        <span className="docs-sheet-line w-[92%]" />
        <span className="docs-sheet-line w-[78%]" />
        <span className="docs-sheet-line w-[85%]" />
      </span>
      <span className="mt-auto flex items-center justify-between gap-2">
        <DocumentStateBadge status={document.status} publishedLabel={null} />
        {format === null ? null : (
          <span className="border-primary-300 text-primary-strong rounded-md border px-1.5 font-mono text-[11px] font-medium">
            {format.family}
          </span>
        )}
      </span>
    </Link>
  );
}
