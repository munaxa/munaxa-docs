'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Panel,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@munaxa/ui';
import { Users } from '@munaxa/icons';

import type { StoredAclEntry } from '@edms/contracts';
import { AclSubjectType } from '@edms/domain';

import { useTranslate } from '../../app/providers';
import { replaceScopeAcl } from '../permissions/actions';
import { type Named, SubjectPicker } from '../permissions/permissions-screen';
import { AccessLevel, type AccessLevelKey, levelOf, withLevel } from './access-levels';

/**
 * Who may use one node, and how much: Read, Add and edit, or No access.
 *
 * Shared by the library and folder Access screen and, since 22 Dec 2026, by a single document's
 * Permissions page (owner: "the same as folder access, no permission list"). A level is a fixed
 * bundle of ordinary `ACL` entries written with the node's one `PUT`, so the server, the audit
 * trail and the effective-permissions table see exactly what was granted. Entries that match no
 * level (written before this screen existed, or through the API) show as "Custom" and can still be
 * removed.
 */
export function AccessList({
  scopeType,
  scopeId,
  explicit,
  canManage,
  people,
  roles,
  departments,
  hint,
  footer,
}: {
  readonly scopeType: 'FOLDER' | 'DOCUMENT';
  readonly scopeId: string;
  readonly explicit: readonly StoredAclEntry[];
  readonly canManage: boolean;
  readonly people: readonly Named[];
  readonly roles: readonly Named[];
  readonly departments: readonly Named[];
  /** The sentence under the title, which differs between an open folder, a closed one and a document. */
  readonly hint: string;
  readonly footer?: ReactNode;
}): ReactNode {
  const translate = useTranslate();
  const router = useRouter();
  // Said in the panel rather than in a toast: the outcome of a change to who can see something
  // belongs next to the list it changed.
  const [notice, setNotice] = useState<{ readonly ok: boolean; readonly text: string } | null>(
    null,
  );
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
    const result = await replaceScopeAcl(scopeType, scopeId, { entries: next });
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
          scopeType,
          scopeId,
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

  const levelLabel = (value: AccessLevelKey | 'CUSTOM'): string =>
    translate(`access.level.${value}` as 'access.level.READ');

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <Users className="size-4" />
          {translate('access.listTitle')}
        </span>
      }
    >
      {notice ? (
        <Alert tone={notice.ok ? 'success' : 'danger'} live="status">
          {notice.text}
        </Alert>
      ) : null}
      <p className="text-sm">{hint}</p>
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
            <option value={AclSubjectType.DEPARTMENT}>{translate('permissions.department')}</option>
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
      {footer}
    </Panel>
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
