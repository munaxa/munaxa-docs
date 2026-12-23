'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { Route } from 'next';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import {
  Badge,
  Button,
  type ColumnDef,
  DataGrid,
  type DataGridLabels,
  type DataGridState,
  Dialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  Pagination,
  Select,
  Textarea,
  Toolbar,
  useToast,
} from '@munaxa/ui';

import type { DeletedFilter } from '@edms/contracts';
import type { MessageKey } from '@edms/i18n';

import { useTranslate } from '../../app/providers';
import type { ActionResult } from '../../lib/admin/action-result';
import type { ListState } from '../../lib/admin/list-state';
import { useListNavigation } from './list-url';

/**
 * One administered list: toolbar, grid, row menu, and the two confirmations.
 *
 * Every area of Administration lists records that are searched, sorted, paged, filtered, soft
 * deleted and restored, and every one of them shows a recycle bin. This is that behaviour once.
 *
 * What it deliberately does **not** own is forms. A company's form is two fields and a workflow's
 * is a stage editor; a component that tried to describe both would either constrain the second or
 * become a form framework. Each screen composes its own dialogue and hands the create and edit
 * affordances in as callbacks — so the shared piece is the part that is genuinely the same.
 *
 * `deleteBlocked` is why the row menu is here rather than assembled per screen. A confidentiality
 * level in use by a document type cannot be removed, and the honest way to say so is a disabled
 * item with the reason on it, not an action that fails when used.
 */
export interface ResourceListProps<TRow> {
  readonly rows: readonly TRow[];
  readonly total: number;
  readonly state: ListState;
  readonly columns: readonly ColumnDef<TRow>[];
  readonly getRowId: (row: TRow) => string;
  /** What the confirmations name, and what a screen reader announces for the row. */
  readonly getRowName: (row: TRow) => string;
  readonly isDeleted: (row: TRow) => boolean;
  /**
   * Opens the create form. Absent on a list nothing is added to directly — the permission
   * catalogue, which the product defines and no tenant edits.
   */
  readonly onCreate?: (() => void) | undefined;
  readonly onEdit?: ((row: TRow) => void) | undefined;
  readonly onDelete: (row: TRow, reason: string) => Promise<ActionResult>;
  /**
   * Makes the delete confirmation ask for a reason, and refuses to submit without one.
   *
   * Phase 10's rule is "delete reason mandatory", and it applies to **documents**: a controlled
   * record's removal is an act somebody has to answer for, and the recycle bin shows the sentence
   * beside the row. Administered configuration keeps its plain confirmation — a document type is
   * deleted on the screen that also shows what depends on it, and demanding a paragraph to retire
   * an unused category would be ceremony rather than evidence.
   */
  readonly deleteRequiresReason?: boolean | undefined;
  readonly onRestore: (row: TRow) => Promise<ActionResult>;
  /** A reason this row cannot be removed, or null when it can. */
  readonly deleteBlocked?: ((row: TRow) => string | null) | undefined;
  /** Actions beyond edit, delete and restore — publish a workflow, set a password, move a folder. */
  readonly extraActions?: ((row: TRow) => readonly RowAction[]) | undefined;
  /** Rendered in the toolbar, before the search box: the resource's own filters. */
  readonly filters?: ReactNode;
  /** Opening a row — the folder tree inside a library, the versions of a workflow. */
  readonly onRowActivate?: ((row: TRow) => void) | undefined;
  readonly searchPlaceholderKey?: MessageKey;
  /** What an empty list says when nothing is searched: Administration's words by default. */
  readonly emptyTitleKey?: MessageKey;
  readonly emptyHintKey?: MessageKey;
  readonly rowHeight?: number;
  /**
   * The bulk actions this list offers on a selection — Phase 16, and 16 §5's folder-browser row:
   * *"drag-select, bulk actions gated by `capabilities`"*, which had been promised since Phase 0
   * with nothing implementing it.
   *
   * **Absent by default, so no administered list gains a selection column it has no use for.**
   * Selection is not free: it adds a column, a keyboard mode and a bar that covers the page's
   * footer, and a list of confidentiality levels has nothing to do in bulk. A screen opts in by
   * passing actions.
   *
   * Each action decides for itself whether it is available, from the caller's own `capabilities` —
   * the gating 16 §5 asks for, and the reason `disabledReason` exists here as it does on a row
   * action: an affordance that is visible and refuses when used teaches somebody the product is
   * unreliable, while one that says why is an answer.
   */
  readonly bulkActions?: ((selected: readonly TRow[]) => readonly BulkAction[]) | undefined;
  /**
   * Hold the selection outside the list — Docs v2.
   *
   * By default the list owns its selection and draws the bulk bar under the grid. A screen whose
   * design puts the bar somewhere else (the library puts it in the page header, beside the primary
   * action) passes the selection in, and draws `BulkBar` itself; the inline bar is then not drawn,
   * so there is never a second one. Clearing on a new page, search or filter still happens here,
   * through `onChange`, because that rule belongs to the list rather than to wherever the bar is.
   */
  readonly selection?:
    | {
        readonly ids: readonly string[];
        readonly onChange: (ids: readonly string[]) => void;
      }
    | undefined;
  /** A single click on a row — showing it in a detail pane. See `DataGrid`'s `onRowClick`. */
  readonly onRowClick?: ((row: TRow) => void) | undefined;
  /** The row a detail pane is showing. See `DataGrid`'s `activeRowId`. */
  readonly activeRowId?: string | null | undefined;
  /** Column headings as small capitals — Docs v2's library. See `DataGrid`'s `headerStyle`. */
  readonly headerStyle?: 'sentence' | 'caps' | undefined;
}

/** One action over a selection. Its own type, because it acts on many rows rather than on one. */
export interface BulkAction {
  readonly id: string;
  readonly label: string;
  readonly onSelect: (selected: readonly string[]) => void;
  readonly destructive?: boolean;
  /** Present when unavailable — a missing permission, a selection the action cannot take. */
  readonly disabledReason?: string | null;
}

export interface RowAction {
  readonly id: string;
  readonly label: string;
  readonly onSelect: () => void;
  readonly destructive?: boolean;
  /** Present when the action is unavailable; shown instead of doing nothing on a click. */
  readonly disabledReason?: string | null;
}

const DELETED_FILTERS: readonly DeletedFilter[] = ['live', 'deleted', 'all'];

export function ResourceList<TRow>({
  rows,
  total,
  state,
  columns,
  getRowId,
  getRowName,
  isDeleted,
  onCreate,
  onEdit,
  onDelete,
  onRestore,
  deleteRequiresReason = false,
  deleteBlocked,
  extraActions,
  filters,
  onRowActivate,
  searchPlaceholderKey = 'admin.list.searchPlaceholder',
  emptyTitleKey = 'admin.list.empty',
  emptyHintKey = 'admin.list.emptyHint',
  rowHeight,
  bulkActions,
  selection,
  onRowClick,
  activeRowId,
  headerStyle,
}: ResourceListProps<TRow>): ReactNode {
  const translate = useTranslate();
  const toast = useToast();
  const { pending, apply, refresh } = useListNavigation(state);

  // `?add=1` is how a setup warning elsewhere ("Add at least one numbering rule before this") links
  // straight to the add form here. It opens the form once and then leaves the address bar, so
  // reloading or going back does not open it again.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const openedFromLink = useRef(false);
  useEffect(() => {
    if (openedFromLink.current || onCreate === undefined || searchParams.get('add') !== '1') {
      return;
    }
    openedFromLink.current = true;
    onCreate();
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete('add');
    const query = rest.toString();
    router.replace(`${pathname}${query === '' ? '' : `?${query}`}` as Route, { scroll: false });
  }, [onCreate, pathname, router, searchParams]);

  // Column visibility and dragged widths are the reader's view of the table, not a description of
  // which rows matter. They stay local: putting them in the URL would make every shared link carry
  // one person's column preferences.
  const [view, setView] = useState<Pick<DataGridState, 'hiddenColumns' | 'columnWidths'>>({
    hiddenColumns: [],
    columnWidths: {},
  });
  const [confirming, setConfirming] = useState<{ row: TRow; kind: 'delete' | 'restore' } | null>(
    null,
  );
  const [working, setWorking] = useState(false);
  const [reason, setReason] = useState('');
  /**
   * The selection.
   *
   * Local rather than in the URL, like the column widths above and for the same reason: what
   * somebody has ticked is a moment in their work, not a description of the page, and a shared
   * link carrying forty identifiers would be a link that means nothing to whoever opens it.
   *
   * Cleared on every navigation — `state` changes when the page, the search or a filter does —
   * because a selection that survived a filter change would let somebody act on rows they can no
   * longer see. That is the client-side counterpart of the API's own rule: a bulk operation acts
   * on what the caller can reach *now*.
   */
  const [ownSelection, setOwnSelection] = useState<readonly string[]>([]);
  const selected = selection?.ids ?? ownSelection;
  const setSelected = selection?.onChange ?? setOwnSelection;
  const selectable = bulkActions !== undefined;
  const selectionKey = `${state.search}|${String(state.page)}|${state.deleted}|${JSON.stringify(state.filters)}`;
  const [lastKey, setLastKey] = useState(selectionKey);
  if (lastKey !== selectionKey) {
    setLastKey(selectionKey);
    if (selected.length > 0) {
      setSelected([]);
    }
  }
  const selectedRows = rows.filter((row) => selected.includes(getRowId(row)));

  const gridState: DataGridState = {
    sort: state.sortBy === null ? null : { columnId: state.sortBy, direction: state.sortDirection },
    search: state.search,
    page: state.page,
    pageSize: state.pageSize,
    ...view,
  };

  const pageCount = Math.max(1, Math.ceil(total / state.pageSize));

  const reasonMissing = deleteRequiresReason && reason.trim() === '';

  async function run(row: TRow, kind: 'delete' | 'restore'): Promise<void> {
    setWorking(true);
    const result = await (kind === 'delete' ? onDelete(row, reason.trim()) : onRestore(row));
    setWorking(false);
    if (result.ok) {
      setConfirming(null);
      setReason('');
      // The list is server-rendered, so the row's disappearance comes from re-running the request
      // rather than from editing an array here. One source of truth for what the page shows.
      refresh();
      return;
    }
    // The dialogue stays open on failure. A version conflict is fixed by reloading and looking
    // again, and closing the dialogue would hide the sentence that says so.
    toast.error(result.detail ?? translate(`error.${result.code}`));
  }

  const labels: DataGridLabels = {
    search: translate('admin.list.search'),
    searchPlaceholder: translate(searchPlaceholderKey),
    columns: translate('admin.list.columns'),
    selectAll: translate('admin.grid.selectAll'),
    selectRow: (label) => translate('admin.grid.selectRow', { name: label }),
    sortedAscending: translate('admin.grid.sortedAscending'),
    sortedDescending: translate('admin.grid.sortedDescending'),
    notSorted: translate('admin.grid.notSorted'),
    resizeColumn: (label) => translate('admin.grid.resizeColumn', { name: label }),
    rowCount: (count) => translate('admin.grid.rowCount', { count }),
    loading: translate('admin.list.loading'),
    empty: translate(emptyTitleKey),
    actions: translate('admin.actions.rowActions'),
  };

  return (
    // `docs-list`: the owner's table look (globals.css) — the grid's own row count is hidden there,
    // because the line under the table already says how many of how many.
    <div className="docs-list flex flex-col gap-4">
      <Toolbar label={translate('admin.list.search')}>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Input
            type="search"
            defaultValue={state.search}
            aria-label={translate('admin.list.search')}
            placeholder={translate(searchPlaceholderKey)}
            className="w-56"
            // Committed on Enter and on blur rather than per keystroke. Each change is a navigation
            // and a server render; searching on every letter would queue a request per letter and
            // show the answer to a prefix the reader has already moved past.
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                apply({ search: event.currentTarget.value.trim() });
              }
            }}
            onBlur={(event) => {
              if (event.currentTarget.value.trim() !== state.search) {
                apply({ search: event.currentTarget.value.trim() });
              }
            }}
          />
          <Select
            value={state.deleted}
            aria-label={translate('admin.list.show')}
            className="w-40"
            onChange={(event) => {
              apply({ deleted: event.currentTarget.value as DeletedFilter });
            }}
          >
            {DELETED_FILTERS.map((filter) => (
              <option key={filter} value={filter}>
                {translate(DELETED_FILTER_LABELS[filter])}
              </option>
            ))}
          </Select>
          {filters}
        </div>
        {onCreate === undefined ? null : (
          <Button type="button" onClick={onCreate}>
            {translate('admin.actions.create')}
          </Button>
        )}
      </Toolbar>

      <DataGrid<TRow>
        rows={[...rows]}
        columns={[...columns]}
        getRowId={getRowId}
        getRowLabel={getRowName}
        mode="server"
        rowCount={total}
        state={gridState}
        onStateChange={(next) => {
          setView({ hiddenColumns: next.hiddenColumns, columnWidths: next.columnWidths });
          if (
            next.sort?.columnId !== state.sortBy ||
            next.sort?.direction !== state.sortDirection
          ) {
            apply(
              next.sort === null
                ? { sortBy: null }
                : { sortBy: next.sort.columnId, sortDirection: next.sort.direction },
            );
          }
        }}
        // The grid's own search and pagination are off: both are server state here, and the toolbar
        // above and the control below own them so their labels can be translated.
        searchable={false}
        paginated={false}
        columnMenu
        loading={pending}
        labels={labels}
        {...(rowHeight !== undefined && { rowHeight })}
        {...(onRowActivate !== undefined && { onRowActivate })}
        {...(onRowClick !== undefined && { onRowClick })}
        {...(activeRowId !== undefined && { activeRowId })}
        {...(headerStyle !== undefined && { headerStyle })}
        aria-label={translate('admin.title')}
        emptyState={
          <EmptyState
            title={translate(state.search === '' ? emptyTitleKey : 'admin.list.emptySearch')}
            description={translate(
              state.search === '' ? emptyHintKey : 'admin.list.emptySearchHint',
            )}
          />
        }
        rowActions={(row) => (
          <RowMenu
            actions={menuFor(row)}
            label={translate('admin.actions.rowActions')}
            disabled={working}
          />
        )}
        {...(selectable && {
          selectionMode: 'multiple' as const,
          selectedIds: [...selected],
          onSelectionChange: (next: readonly string[]) => {
            setSelected([...next]);
          },
        })}
      />

      {!selectable || selection !== undefined || selected.length === 0 ? null : (
        <BulkBar
          selected={selected}
          actions={bulkActions?.(selectedRows) ?? []}
          busy={working}
          onClear={() => {
            setSelected([]);
          }}
        />
      )}

      <div className="flex items-center justify-between gap-4">
        <p className="text-muted-foreground text-sm">
          {translate('admin.list.count', { count: rows.length, total })}
        </p>
        <Pagination
          page={state.page}
          pageCount={pageCount}
          onPageChange={(page) => {
            apply({ page });
          }}
          labels={{
            nav: translate('admin.grid.pagination'),
            previous: translate('admin.grid.previousPage'),
            next: translate('admin.grid.nextPage'),
            page: translate('admin.grid.page'),
          }}
        />
      </div>

      {confirming === null ? null : (
        <Dialog
          open
          onClose={() => {
            if (!working) {
              setConfirming(null);
              setReason('');
            }
          }}
          title={translate(
            confirming.kind === 'delete'
              ? 'admin.actions.confirmDelete'
              : 'admin.actions.confirmRestore',
            { name: getRowName(confirming.row) },
          )}
          description={translate(
            confirming.kind === 'delete'
              ? 'admin.actions.confirmDeleteHint'
              : 'admin.actions.confirmRestoreHint',
          )}
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={working}
                onClick={() => {
                  setConfirming(null);
                  setReason('');
                }}
              >
                {translate('admin.actions.cancel')}
              </Button>
              <Button
                type="button"
                variant={confirming.kind === 'delete' ? 'destructive' : 'default'}
                disabled={working || (confirming.kind === 'delete' && reasonMissing)}
                onClick={() => {
                  void run(confirming.row, confirming.kind);
                }}
              >
                {translate(
                  confirming.kind === 'delete' ? 'admin.actions.delete' : 'admin.actions.restore',
                )}
              </Button>
            </>
          }
        >
          {confirming.kind === 'delete' && deleteRequiresReason ? (
            <label className="flex flex-col gap-2 text-sm">
              <span className="font-medium">{translate('admin.actions.deleteReason')}</span>
              <Textarea
                rows={3}
                maxLength={500}
                required
                autoFocus
                value={reason}
                placeholder={translate('admin.actions.deleteReasonPlaceholder')}
                onChange={(event) => {
                  setReason(event.currentTarget.value);
                }}
              />
              <span className="text-muted-foreground">
                {translate('admin.actions.deleteReasonHint')}
              </span>
            </label>
          ) : null}
        </Dialog>
      )}
    </div>
  );

  function menuFor(row: TRow): readonly RowAction[] {
    if (isDeleted(row)) {
      return [
        {
          id: 'restore',
          label: translate('admin.actions.restore'),
          onSelect: () => {
            setConfirming({ row, kind: 'restore' });
          },
        },
      ];
    }

    const blocked = deleteBlocked?.(row) ?? null;
    return [
      ...(onEdit === undefined
        ? []
        : [
            {
              id: 'edit',
              label: translate('admin.actions.edit'),
              onSelect: () => {
                onEdit(row);
              },
            },
          ]),
      ...(extraActions?.(row) ?? []),
      {
        id: 'delete',
        label: translate('admin.actions.delete'),
        destructive: true,
        disabledReason: blocked,
        onSelect: () => {
          setConfirming({ row, kind: 'delete' });
        },
      },
    ];
  }
}

const DELETED_FILTER_LABELS: Readonly<Record<DeletedFilter, MessageKey>> = {
  live: 'admin.list.showLive',
  deleted: 'admin.list.showDeleted',
  all: 'admin.list.showAll',
};

/**
 * The row's actions.
 *
 * A blocked action is rendered and disabled with its reason as the accessible description, rather
 * than omitted. An action that disappears leaves somebody looking for it; one that says why it
 * cannot be used tells them what to change.
 */
function RowMenu({
  actions,
  label,
  disabled,
}: {
  actions: readonly RowAction[];
  label: string;
  disabled: boolean;
}): ReactNode {
  if (actions.length === 0) {
    return null;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={label} disabled={disabled}>
          <span aria-hidden>⋯</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actions.map((action) => {
          const unavailable = action.disabledReason !== undefined && action.disabledReason !== null;
          return (
            <DropdownMenuItem
              key={action.id}
              disabled={unavailable}
              {...(action.destructive === true && { destructive: true })}
              {...(unavailable && { title: action.disabledReason ?? undefined })}
              onSelect={() => {
                if (!unavailable) {
                  action.onSelect();
                }
              }}
            >
              {action.label}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A short badge column for a row's lifecycle state, shared by every list that has one. */
export function StateBadges({
  deleted,
  system,
  inactive,
}: {
  deleted: boolean;
  system?: boolean;
  inactive?: boolean;
}): ReactNode {
  const translate = useTranslate();
  return (
    <span className="flex flex-wrap gap-1">
      {deleted ? <Badge tone="danger">{translate('admin.list.deletedBadge')}</Badge> : null}
      {system === true ? <Badge tone="muted">{translate('admin.list.systemBadge')}</Badge> : null}
      {inactive === true ? (
        <Badge tone="warning">{translate('admin.list.inactiveBadge')}</Badge>
      ) : null}
    </span>
  );
}

/**
 * The bar that acts on a selection — "3 selected", the actions, and Clear.
 *
 * Exported so a screen that holds the selection itself (`ResourceList`'s `selection` prop) draws
 * the same bar with the same gating, rather than a second one. `compact` is the size that sits in a
 * page header beside a button, which is where the library puts it.
 */
export function BulkBar({
  selected,
  actions,
  onClear,
  busy = false,
  compact = false,
}: {
  readonly selected: readonly string[];
  readonly actions: readonly BulkAction[];
  readonly onClear: () => void;
  readonly busy?: boolean;
  readonly compact?: boolean;
}): ReactNode {
  const translate = useTranslate();
  const size = compact ? 'sm' : undefined;
  const buttons = (
    <div className="flex flex-wrap items-center gap-2">
      {actions.map((action) => {
        const blocked = action.disabledReason ?? null;
        return (
          <Button
            key={action.id}
            type="button"
            {...(size !== undefined && { size })}
            variant={
              action.destructive === true ? 'destructive' : compact ? 'outline' : 'secondary'
            }
            disabled={blocked !== null || busy}
            {...(blocked !== null && { title: blocked })}
            onClick={() => {
              action.onSelect([...selected]);
            }}
          >
            {action.label}
          </Button>
        );
      })}
      <Button type="button" variant="ghost" {...(size !== undefined && { size })} onClick={onClear}>
        {translate('bulk.bar.clear')}
      </Button>
    </div>
  );

  return compact ? (
    // `role="toolbar"` and the same name as the inline bar: it is the same control in another place,
    // and a screen reader should find it by the same words.
    <div
      role="toolbar"
      aria-label={translate('bulk.bar.label')}
      className="border-primary-200 bg-accent flex flex-wrap items-center gap-2 rounded-lg border py-1 ps-3 pe-1"
    >
      <p className="text-accent-foreground text-sm font-semibold whitespace-nowrap">
        {translate('bulk.bar.selected', { count: selected.length })}
      </p>
      {buttons}
    </div>
  ) : (
    <Toolbar label={translate('bulk.bar.label')}>
      <p className="text-sm font-medium">
        {translate('bulk.bar.selected', { count: selected.length })}
      </p>
      {buttons}
    </Toolbar>
  );
}
