import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import type {
  Collection,
  DepartmentOption,
  ExplicitAcl,
  Folder,
  PersonOption,
  RoleOption,
} from '@edms/contracts';
import { DomainError, ErrorCode, Permission } from '@edms/domain';

import { AdminForbidden } from '../admin-shared';
import { adminAccess, adminGet, adminRead } from '../../lib/admin/api';
import { AccessScreen } from './access-screen';

/**
 * The Access screen for one folder — a library's top folder, or any folder below it.
 *
 * Same request graph as the document permissions page (see its notes): the entries are
 * render-critical and throw; the three pickers are optional and degrade to empty lists. Gated on
 * `document:permission:manage`, the key the write itself requires.
 */
export async function AccessPage({
  folderId,
  name,
  isLibrary,
  backHref,
}: {
  readonly folderId: string;
  readonly name: string;
  readonly isLibrary: boolean;
  readonly backHref: string;
}): Promise<ReactNode> {
  const access = await adminAccess(Permission.DOCUMENT_PERMISSION_MANAGE);
  if (!access.granted) {
    return <AdminForbidden />;
  }

  let explicit: ExplicitAcl;
  try {
    explicit = await adminGet<ExplicitAcl>(`/scopes/folder/${folderId}/permissions`);
  } catch (error) {
    if (error instanceof DomainError && error.code === ErrorCode.NOT_FOUND) {
      notFound();
    }
    throw error;
  }

  const [people, roles, departments] = await Promise.all([
    adminRead<Collection<PersonOption>>(`/directory/people?${OPTIONS}&sortBy=displayName`),
    adminRead<Collection<RoleOption>>(`/acl/roles?${OPTIONS}&sortBy=name`),
    adminRead<Collection<DepartmentOption>>(`/directory/departments?${OPTIONS}&sortBy=name`),
  ]);

  const closedAbove = explicit.chain.some((node) => node.breaksInheritance && node.id !== folderId);

  return (
    <AccessScreen
      folderId={folderId}
      name={name}
      isLibrary={isLibrary}
      backHref={backHref}
      explicit={explicit.entries}
      inherits={explicit.folderInheritsAcl ?? true}
      closedAbove={closedAbove}
      canManage={access.granted}
      people={people.ok ? people.value.data.map((p) => ({ id: p.id, name: p.displayName })) : []}
      roles={roles.ok ? roles.value.data.map((role) => ({ id: role.id, name: role.name })) : []}
      departments={
        departments.ok ? departments.value.data.map((d) => ({ id: d.id, name: d.name })) : []
      }
    />
  );
}

/** A folder, or `notFound()` for one that is missing or out of reach. */
export async function folderOrNotFound(folderId: string): Promise<Folder> {
  try {
    return await adminGet<Folder>(`/admin/folders/${folderId}`);
  } catch (error) {
    if (error instanceof DomainError && error.code === ErrorCode.NOT_FOUND) {
      notFound();
    }
    throw error;
  }
}

const OPTIONS = 'page=1&pageSize=100&sortDirection=asc';
