'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';

import { Alert, Panel } from '@munaxa/ui';
import { DoorOpen, Lock } from '@munaxa/icons';

import type { StoredAclEntry } from '@edms/contracts';

import { WorkspacePage } from '../../components/workspace-page';
import { useTranslate } from '../../app/providers';
import { setFolderInheritance } from '../permissions/actions';
import type { Named } from '../permissions/permissions-screen';
import { AccessList } from './access-list';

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

  const [working, setWorking] = useState(false);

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

      <AccessList
        scopeType="FOLDER"
        scopeId={folderId}
        explicit={explicit}
        canManage={canManage}
        people={people}
        roles={roles}
        departments={departments}
        hint={translate(inherits ? 'access.listHintOpen' : 'access.listHintClosed')}
        footer={
          isLibrary ? null : (
            <p className="mt-2 text-sm">
              <Link className="underline" href={backHref as Route}>
                {translate('access.back')}
              </Link>
            </p>
          )
        }
      />
    </WorkspacePage>
  );
}
