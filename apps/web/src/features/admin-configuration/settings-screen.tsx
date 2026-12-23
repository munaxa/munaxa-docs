'use client';

import { type ReactNode, useState } from 'react';

import {
  Alert,
  Badge,
  Button,
  Field,
  Input,
  Panel,
  Section,
  Select,
  Switch,
  useToast,
} from '@munaxa/ui';
import { useRouter } from 'next/navigation';

import type { SearchRebuild, Setting, SettingsResponse } from '@edms/contracts';
import type { MessageKey } from '@edms/i18n';

import { useTranslate } from '../../app/providers';
import type { ActionResult } from '../../lib/admin/action-result';
import { AdminScreen, SWITCH_FIELD_LAYOUT } from '../admin-shared';
import { requestSearchRebuild, resetSetting, updateSetting } from './actions';

const GROUP_LABELS: Readonly<Record<string, MessageKey>> = {
  locale: 'admin.settings.groupLocale',
  security: 'admin.settings.groupSecurity',
  audit: 'admin.settings.groupAudit',
  retention: 'admin.settings.groupRetention',
  delegation: 'admin.settings.groupDelegation',
  documents: 'admin.settings.groupDocuments',
  notification: 'admin.settings.groupNotification',
  bulk: 'admin.settings.groupBulk',
  feature: 'admin.settings.groupFeature',
  signature: 'admin.settings.groupSignature',
  webhook: 'admin.settings.groupWebhook',
};

/**
 * Tenant settings.
 *
 * Not a list, and deliberately not built on `ResourceList`: a setting is not a record. There is nothing
 * to create, nothing to delete, no recycle bin, and the whole catalogue fits on one screen. What it
 * needs instead is per-setting saving, because each key is written on its own — the API merges in the
 * database, so two administrators changing different settings at the same time cannot drop each
 * other's change.
 *
 * The control for each setting comes from its declared `kind`, which the API sends. That is why this
 * screen has no per-key mapping to fall out of step with the catalogue: adding a setting to
 * `@edms/domain` makes it appear here, with bounds and choices the catalogue owns.
 *
 * The diagnostics are shown rather than swallowed. A setting silently falling back to its default is a
 * tenant running on a configuration they did not choose, and the only way anyone finds out is if
 * somebody says so.
 */
export function SettingsScreen({
  settings,
  searchRebuild,
}: {
  settings: SettingsResponse;
  /** The most recent rebuild, or null when this tenant has never run one. */
  searchRebuild: SearchRebuild | null;
}): ReactNode {
  const translate = useTranslate();
  const toast = useToast();
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);

  const groups = new Map<string, Setting[]>();
  for (const setting of settings.data) {
    const group = setting.key.split('.')[0] ?? 'other';
    const bucket = groups.get(group);
    if (bucket === undefined) {
      groups.set(group, [setting]);
    } else {
      bucket.push(setting);
    }
  }

  const run = (key: string, action: () => Promise<ActionResult<SettingsResponse>>): void => {
    setPending(key);
    void action().then((result) => {
      setPending(null);
      if (result.ok) {
        // Refreshed rather than patched from the response, so `isOverridden` and the diagnostics come
        // from the same read as everything else on the screen.
        router.refresh();
        return;
      }
      toast.error(result.detail ?? translate(`error.${result.code}`));
    });
  };

  return (
    <AdminScreen titleKey="admin.settings.title" descriptionKey="admin.settings.description">
      {settings.diagnostics.fellBack.length === 0 ? null : (
        <Alert tone="warning" live="status">
          {translate('admin.settings.fellBack', {
            keys: settings.diagnostics.fellBack.join(', '),
          })}
        </Alert>
      )}
      {settings.diagnostics.unrecognised.length === 0 ? null : (
        <Alert tone="info" live="status">
          {translate('admin.settings.unrecognised', {
            keys: settings.diagnostics.unrecognised.join(', '),
          })}
        </Alert>
      )}

      {/*
        Unknown groups are named by their own key, not all collapsed into "System" — Phase 8.15.

        `Section` renders `role="region"` with the title as its accessible name, so two unrecognised
        groups both falling back to one label produced two landmarks a screen-reader user could not
        tell apart (`landmark-unique`). The key is also simply more useful: an administrator looking
        at a setting the UI has no label for is better served by its real group name than by
        "System".
      */}
      {[...groups.entries()].map(([group, items]) => (
        <Section key={group} title={GROUP_LABELS[group] ? translate(GROUP_LABELS[group]) : group}>
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {items.map((setting) => (
              <SettingRow
                key={setting.key}
                setting={setting}
                busy={pending === setting.key}
                onSave={(value) => {
                  run(setting.key, () => updateSetting({ key: setting.key, value }));
                }}
                onReset={() => {
                  run(setting.key, () => resetSetting({ key: setting.key }));
                }}
              />
            ))}
          </div>
        </Section>
      ))}

      <SearchIndexSection latest={searchRebuild} />
    </AdminScreen>
  );
}

/**
 * Rebuilding the search index — an operator action, on the screen operators already have.
 *
 * **Why here and not on a page of its own.** 12 §12 separates user features from operator ones, and
 * this is squarely the second: nobody rebuilds an index as part of doing their job, and a
 * destination in the menu would advertise it as something to do. The two routes behind it have
 * declared `settings:manage` since Phase 8 — the same permission this screen already requires — so
 * placing it here needs no new permission, no new destination and no new guard. Creating an
 * operations console for one button is what §12 tells this phase not to do.
 *
 * **Asynchronous, and shown as such.** `POST /search/rebuild` answers `202`; the work runs on the
 * search lane and is resumable. This renders the state the API reports and nothing it computes
 * itself — a client that inferred "probably finished by now" from a start time would be inventing a
 * status model beside the one that exists.
 *
 * The button is not disabled while a rebuild is running. The API decides whether a second request
 * is admissible, and a client that guessed would either block a legitimate re-run after a failure
 * or let one through against a service that had already refused it. What it does instead is say
 * plainly that one is in progress.
 */
function SearchIndexSection({ latest }: { latest: SearchRebuild | null }): ReactNode {
  const translate = useTranslate();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const request = (): void => {
    setBusy(true);
    void requestSearchRebuild().then((result) => {
      setBusy(false);
      if (result.ok) {
        toast.success(translate('admin.settings.searchRebuildRequested'));
        router.refresh();
        return;
      }
      toast.error(result.detail ?? translate(`error.${result.code}`));
    });
  };

  return (
    <Section title={translate('admin.settings.searchIndex')}>
      <Panel className="docs-stat">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            {translate('admin.settings.searchIndexDescription')}
          </p>
          <p className="text-sm" data-testid="search-rebuild-state">
            {latest === null ? (
              translate('admin.settings.searchNeverRebuilt')
            ) : (
              <>
                <Badge tone={TONE_FOR_REBUILD[latest.state]}>
                  {translate(REBUILD_STATE_LABELS[latest.state])}
                </Badge>{' '}
                {translate('admin.settings.searchRebuildSummary', {
                  count: latest.documentsIndexed,
                  startedAt: latest.startedAt,
                })}
              </>
            )}
          </p>
          {latest?.error === null || latest?.error === undefined ? null : (
            // Shown rather than swallowed, for the same reason the settings diagnostics above are:
            // a rebuild that failed silently is an index quietly serving stale answers.
            <Alert tone="danger" live="status">
              {latest.error}
            </Alert>
          )}
          <div>
            <Button type="button" onClick={request} disabled={busy}>
              {translate('admin.settings.rebuildSearchIndex')}
            </Button>
          </div>
        </div>
      </Panel>
    </Section>
  );
}

const REBUILD_STATE_LABELS: Readonly<Record<SearchRebuild['state'], MessageKey>> = {
  RUNNING: 'admin.settings.searchRebuildRunning',
  COMPLETED: 'admin.settings.searchRebuildCompleted',
  FAILED: 'admin.settings.searchRebuildFailed',
};

const TONE_FOR_REBUILD: Readonly<Record<SearchRebuild['state'], 'muted' | 'success' | 'danger'>> = {
  RUNNING: 'muted',
  COMPLETED: 'success',
  FAILED: 'danger',
};

/**
 * One setting, with its own save button.
 *
 * The value is held locally while it is being edited and compared against what the server sent, so the
 * save button is only offered when there is something to save — and "using the default" is shown from
 * the server's `isOverridden` rather than by comparing values here. Equality is not identity for a
 * non-primitive value, and a client that guessed would be wrong for exactly the settings that matter.
 */
function SettingRow({
  setting,
  busy,
  onSave,
  onReset,
}: {
  setting: Setting;
  busy: boolean;
  onSave: (value: unknown) => void;
  onReset: () => void;
}): ReactNode {
  const translate = useTranslate();
  const [draft, setDraft] = useState<string>(asText(setting.value));
  const [enabled, setEnabled] = useState<boolean>(setting.value === true);

  const dirty =
    setting.kind === 'boolean'
      ? enabled !== (setting.value === true)
      : draft !== asText(setting.value);

  // A name and a sentence a person reads (22 Dec 2026 redesign), in their language; the technical key
  // stays visible underneath for whoever configures it from the API. A key the catalogue does not
  // know yet keeps the server's own words.
  const id = setting.key.replaceAll('.', '_');
  const nameKey = `admin.settings.names.${id}.name` as MessageKey;
  const hintKey = `admin.settings.names.${id}.hint` as MessageKey;
  const named = translate(nameKey);
  const known = named !== nameKey;

  const save = (): void => {
    onSave(setting.kind === 'boolean' ? enabled : coerce(setting, draft));
  };

  // One light card per setting (22 Dec 2026, owner: "redesign the cards in setting"): the name and
  // a short sentence first, the status as a word, then the value with its Save beside it. The
  // technical key and the default sit quietly at the foot.
  return (
    <article className="docs-stat docs-setting">
      <span className="docs-stat-bar docs-setting-bar" aria-hidden />
      <header className="flex items-start justify-between gap-3">
        <h3 className="text-base leading-snug font-semibold">{known ? named : setting.key}</h3>
        <span
          className={
            setting.isOverridden ? 'docs-setting-state docs-setting-changed' : 'docs-setting-state'
          }
        >
          {translate(
            setting.isOverridden ? 'admin.settings.overridden' : 'admin.settings.usingDefault',
          )}
        </span>
      </header>
      <p className="text-muted-foreground text-sm">
        {known ? translate(hintKey) : setting.description}
      </p>

      <div className="docs-setting-control mt-auto flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field
            label={known ? named : setting.key}
            {...(setting.kind === 'boolean' && { className: SWITCH_FIELD_LAYOUT })}
          >
            {setting.kind === 'boolean' ? (
              <Switch checked={enabled} onCheckedChange={setEnabled} disabled={busy} />
            ) : setting.kind === 'choice' ? (
              <Select
                value={draft}
                disabled={busy}
                onChange={(event) => {
                  setDraft(event.currentTarget.value);
                }}
              >
                {(setting.allowed ?? []).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                type={setting.kind === 'integer' ? 'number' : 'text'}
                value={draft}
                disabled={busy}
                // The bounds are the catalogue's, sent with the setting. Stating them here would be a
                // second copy of a rule the API enforces and the product owns.
                min={setting.minimum}
                max={setting.maximum}
                onChange={(event) => {
                  setDraft(event.currentTarget.value);
                }}
              />
            )}
          </Field>
        </div>
        <Button type="button" disabled={busy || !dirty} onClick={save}>
          {busy ? translate('admin.actions.saving') : translate('admin.actions.save')}
        </Button>
      </div>

      <footer className="text-muted-foreground flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <span>
          {translate('admin.settings.defaultValue')}: {asText(setting.defaultValue)}
          <span className="font-mono opacity-80"> · {setting.key}</span>
        </span>
        {setting.isOverridden ? (
          <button
            type="button"
            className="text-foreground font-medium underline underline-offset-2"
            disabled={busy}
            onClick={onReset}
          >
            {translate('admin.settings.reset')}
          </button>
        ) : null}
      </footer>
    </article>
  );
}

function asText(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/**
 * Turns the edited text back into the kind the setting declares.
 *
 * An integer that does not parse is sent as the text it was, so the API refuses it with the
 * catalogue's own message rather than this screen quietly substituting a zero.
 */
function coerce(setting: Setting, draft: string): unknown {
  if (setting.kind !== 'integer') {
    return draft;
  }
  const parsed = Number.parseInt(draft, 10);
  return Number.isFinite(parsed) ? parsed : draft;
}
