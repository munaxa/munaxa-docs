'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Panel,
  Select,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
} from '@munaxa/ui';
import { DoorOpen, Lock, Users } from '@munaxa/icons';

import type { StoredAclEntry } from '@edms/contracts';
import { AclSubjectType } from '@edms/domain';

import { WorkspacePage } from '../../components/workspace-page';
import { useTranslate } from '../../app/providers';
import { replaceScopeAcl, setFolderInheritance } from '../permissions/actions';
import { type Named, SubjectPicker } from '../permissions/permissions-screen';
import { AccessLevel, type AccessLevelKey, levelOf, withLevel } from './access-levels';

/**
 * Who may work in a library or folder — 19 Dec 2026 (walkthrough finding C-1).
 *
 * The answer to "I made a library; how do I let the Quality team in and keep everyone else out?",
 * which until now had no screen: the only access screen was per document, in catalogue keys.
 *
 * Two decisions, in the order a person makes them:
 *
 * 1. **Open or closed.** Open means everyone whose role reads documents reads here too (the
 *    built-in roles do). Closed breaks inheritance on this folder — for a library, its top folder —
 *    so only the people, roles and departments listed below reach it.
 * 2. **Who, and how much.** Read, Add and edit, or No access, per person, role or department.
 *
 * Every level is ordinary `ACL` entries on this folder; nothing here is a second permission
 * model, and the screen decides nothing the server does not decide again.
 */
export function AccessScreen({
  folderId,
  name,
  isLibrary,
  backHref,
  explicit,
  inherits,
  closedAbove,
  canManage,
  people,
  roles,
  departments,
}: {
  readonly folderId: string;
  readonly name: string;
  /** A library's access is its top folder's; the words differ, the node does not. */
  readonly isLibrary: boolean;
  readonly backHref: string;
  readonly explicit: readonly StoredAclEntry[];
  /** Whether this folder still takes grants from above (open). */
  readonly inherits: boolean;
  /** A folder higher up is closed, so "open" here only opens to what that folder lets in. */
  readonly closedAbove: boolean;
  readonly canManage: boolean;
  readonly people: readonly Named[];
  readonly roles: readonly Named[];
  readonly departments: readonly Named[];
}): ReactNode {
  const translate = useTranslate();
  // Said on the page rather than in a toast: this screen is a page of its own, and the outcome
  // of a change to who can see a library belongs next to the list it changed.
  const [notice, setNotice] = useState<{ readonly ok: boolean; readonly text: string } | null>(
    null,
  );
  const router = useRouter();

  const [entries, setEntries] = useState<readonly StoredAclEntry[]>(explicit);
  // The server's copy, captioned, after every refresh.
  useEffect(() => {
    setEntries(explicit);
  }, [explicit]);
  const [working, setWorking] = useState(false);
  const [subjectType, setSubjectType] = useState<string>(AclSubjectType.ROLE);
  const [subjectId, setSubjectId] = useState('');
  const [level, setLevel] = useState<AccessLevelKey>(AccessLevel.READ);

  const poolFor = (type: string): readonly Named[] =>
    type === AclSubjectType.USER
      ? people
      : type === AclSubjectType.DEPARTMENT
        ? departments
        : roles;

  /** One row per subject, with the level their entries amount to. */
  const rows = useMemo(() => {
    const bySubject = new Map<string, StoredAclEntry[]>();
    for (const entry of entries) {
      const key = `${entry.subjectType}:${entry.subjectId}`;
      bySubject.set(key, [...(bySubject.get(key) ?? []), entry]);
    }
    return [...bySubject.values()].map((group) => {
      const first = group[0] as StoredAclEntry;
      return {
        subjectType: first.subjectType,
        subjectId: first.subjectId,
        name:
          first.subjectName ??
          poolFor(first.subjectType).find((candidate) => candidate.id === first.subjectId)?.name ??
          first.subjectId,
        level: levelOf(group),
        count: group.length,
      };
    });
  }, [entries, people, roles, departments]);

  const save = async (
    nextType: string,
    nextId: string,
    nextLevel: AccessLevelKey | null,
  ): Promise<void> => {
    const next = withLevel(entries, nextType, nextId, nextLevel);
    setWorking(true);
    setNotice(null);
    const result = await replaceScopeAcl('FOLDER', folderId, { entries: next });
    setWorking(false);
    if (result.ok) {
      setNotice({ ok: true, text: translate('access.saved') });
      setSubjectId('');
      router.refresh();
      // The server's copy comes back with the refresh; until then show what was sent.
      setEntries(
        next.map((entry) => ({
          ...entry,
          id: `${entry.subjectType}:${entry.subjectId}:${entry.permission}`,
          scopeType: 'FOLDER',
          scopeId: folderId,
          createdAt: new Date().toISOString(),
          createdBy: null,
          subjectName:
            entries.find((e) => e.subjectId === entry.subjectId)?.subjectName ??
            poolFor(entry.subjectType).find((c) => c.id === entry.subjectId)?.name ??
            null,
        })) as unknown as StoredAclEntry[],
      );
      return;
    }
    setNotice({ ok: false, text: result.detail ?? translate(`error.${result.code}`) });
  };

  const setOpen = async (open: boolean): Promise<void> => {
    setWorking(true);
    setNotice(null);
    const result = await setFolderInheritance(folderId, { inheritAcl: open });
    setWorking(false);
    if (result.ok) {
      setNotice({ ok: true, text: translate('access.saved') });
      router.refresh();
      return;
    }
    setNotice({ ok: false, text: result.detail ?? translate(`error.${result.code}`) });
  };

  const levelLabel = (value: AccessLevelKey | 'CUSTOM'): string =>
    translate(`access.level.${value}` as 'access.level.READ');

  return (
    <WorkspacePage
      title={translate(isLibrary ? 'access.libraryTitle' : 'access.folderTitle', { name })}
      description={translate('access.subtitle')}
      breadcrumb={[
        { label: translate('admin.libraries.title'), href: '/admin/libraries' },
        { label: name, href: backHref as Route },
      ]}
    >
      {notice ? (
        <Alert tone={notice.ok ? 'success' : 'danger'} live="status">
          {notice.text}
        </Alert>
      ) : null}
      <Panel
        title={
          <span className="flex items-center gap-2">
            {inherits ? <DoorOpen className="size-4" /> : <Lock className="size-4" />}
            {translate('access.whoTitle')}
          </span>
        }
      >
        <div
          className="flex flex-col gap-3"
          role="radiogroup"
          aria-label={translate('access.whoTitle')}
        >
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="open"
              className="mt-1"
              checked={inherits}
              disabled={!canManage || working}
              onChange={() => {
                void setOpen(true);
              }}
            />
            <span>
              <strong>{translate('access.open')}</strong>
              <span className="text-muted-foreground block">
                {translate(isLibrary ? 'access.openHintLibrary' : 'access.openHintFolder')}
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="open"
              className="mt-1"
              checked={!inherits}
              disabled={!canManage || working}
              onChange={() => {
                void setOpen(false);
              }}
            />
            <span>
              <strong>{translate('access.closed')}</strong>
              <span className="text-muted-foreground block">{translate('access.closedHint')}</span>
            </span>
          </label>
          {closedAbove ? <p className="text-sm">{translate('access.closedAbove')}</p> : null}
        </div>
      </Panel>

      <Panel
        title={
          <span className="flex items-center gap-2">
            <Users className="size-4" />
            {translate('access.listTitle')}
          </span>
        }
      >
        <p className="text-sm">
          {translate(inherits ? 'access.listHintOpen' : 'access.listHintClosed')}
        </p>
        {rows.length === 0 ? (
          <EmptyState title={translate('access.empty')} />
        ) : (
          <Table className="mt-3">
            <THead>
              <TR>
                <TH>{translate('access.who')}</TH>
                <TH>{translate('access.kind')}</TH>
                <TH>{translate('access.levelHeader')}</TH>
                {canManage ? <TH>{translate('permissions.actions')}</TH> : null}
              </TR>
            </THead>
            <TBody>
              {rows.map((row) => (
                <TR key={`${row.subjectType}:${row.subjectId}`}>
                  <TD>{row.name}</TD>
                  <TD>{translate(kindKey(row.subjectType))}</TD>
                  <TD>
                    {canManage && row.level !== 'CUSTOM' ? (
                      <Select
                        className="w-48"
                        aria-label={translate('access.levelFor', { name: row.name })}
                        value={row.level}
                        disabled={working}
                        onChange={(event) => {
                          void save(
                            row.subjectType,
                            row.subjectId,
                            event.currentTarget.value as AccessLevelKey,
                          );
                        }}
                      >
                        {LEVELS.map((value) => (
                          <option key={value} value={value}>
                            {levelLabel(value)}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Badge tone={row.level === AccessLevel.NONE ? 'danger' : 'muted'}>
                        {row.level === 'CUSTOM'
                          ? translate('access.custom', { count: row.count })
                          : levelLabel(row.level)}
                      </Badge>
                    )}
                  </TD>
                  {canManage ? (
                    <TD>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={working}
                        onClick={() => {
                          void save(row.subjectType, row.subjectId, null);
                        }}
                      >
                        {translate('permissions.revoke')}
                      </Button>
                    </TD>
                  ) : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}

        {canManage ? (
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <Select
              className="w-40"
              aria-label={translate('access.kind')}
              value={subjectType}
              onChange={(event) => {
                setSubjectType(event.currentTarget.value);
                setSubjectId('');
              }}
            >
              <option value={AclSubjectType.ROLE}>{translate('permissions.role')}</option>
              <option value={AclSubjectType.USER}>{translate('permissions.user')}</option>
              <option value={AclSubjectType.DEPARTMENT}>
                {translate('permissions.department')}
              </option>
            </Select>
            <SubjectPicker
              className="w-64"
              label={translate('access.who')}
              subjectType={subjectType}
              initial={poolFor(subjectType)}
              value={subjectId}
              onChange={setSubjectId}
            />
            <Select
              className="w-48"
              aria-label={translate('access.levelHeader')}
              value={level}
              onChange={(event) => {
                setLevel(event.currentTarget.value as AccessLevelKey);
              }}
            >
              {LEVELS.map((value) => (
                <option key={value} value={value}>
                  {levelLabel(value)}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              disabled={working || subjectId === ''}
              onClick={() => {
                void save(subjectType, subjectId, level);
              }}
            >
              {translate('access.add')}
            </Button>
          </div>
        ) : null}
        <p className="text-muted-foreground mt-4 text-xs">{translate('access.levelsHint')}</p>
        {isLibrary ? null : (
          <p className="mt-2 text-sm">
            <Link className="underline" href={backHref as Route}>
              {translate('access.back')}
            </Link>
          </p>
        )}
      </Panel>
    </WorkspacePage>
  );
}

const LEVELS: readonly AccessLevelKey[] = [
  AccessLevel.READ,
  AccessLevel.CONTRIBUTE,
  AccessLevel.NONE,
];

function kindKey(type: string): 'permissions.user' | 'permissions.role' | 'permissions.department' {
  return type === AclSubjectType.USER
    ? 'permissions.user'
    : type === AclSubjectType.DEPARTMENT
      ? 'permissions.department'
      : 'permissions.role';
}
