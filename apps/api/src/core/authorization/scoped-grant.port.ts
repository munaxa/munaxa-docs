import type { PermissionKey } from '@edms/domain';

import { Permission } from '@edms/domain';

export const SCOPED_GRANT_READER = Symbol('ScopedGrantReader');

/**
 * "Does this caller hold the permission on *some* node?" — the question `RbacGuard` asks when the
 * caller's roles do not hold it tenant-wide.
 *
 * `08-permission-model.md` §6 marks most of the Author, Approver and Reader columns `S`: "only where
 * explicitly granted on a node". Until 19 Dec 2026 nothing honoured that: `RbacGuard` read only the
 * role-held keys in the token, so a grant on a library reached `AclGuard` only for people whose
 * role already held the key everywhere — a library access entry could narrow, never widen. Found
 * by the new-customer walkthrough (finding C-1, `2026-12-19-docs-new-customer-walkthrough`).
 */
export interface ScopedGrantReader {
  /** Which of these permissions the caller holds through at least one `ALLOW` entry on a node. */
  heldOnSomeNode(permissions: readonly PermissionKey[]): Promise<readonly PermissionKey[]>;
}

/**
 * The keys a node grant can confer past `RbacGuard`.
 *
 * Deliberately a list rather than "every `S` cell": each key here is one whose every unscoped route
 * was checked to answer reach itself — the document list, recent list, duplicate check, search and
 * dashboard filter through `ACL_RESOLVER.visibilityFilter`; creating a document resolves
 * `document:create` on the target folder; bulk routes resolve each item; the audit timeline
 * resolves the subject. A route bound with `@ScopedTo` is answered by `AclGuard` on its object.
 *
 * Left out on purpose until their unscoped routes get the same check: the library manager's
 * administrative keys (`library:manage`, `folder:manage`, `document:permission:manage`,
 * `document:publish`, `document:move` …), `report:view` and `audit:view`. Those still need the
 * key on a role.
 */
export const NODE_GRANTABLE_PERMISSIONS: ReadonlySet<PermissionKey> = new Set<PermissionKey>([
  Permission.DOCUMENT_VIEW,
  Permission.DOCUMENT_DOWNLOAD,
  Permission.DOCUMENT_PRINT,
  Permission.DOCUMENT_CREATE,
  Permission.DOCUMENT_EDIT,
  Permission.DOCUMENT_SUBMIT,
  Permission.DOCUMENT_CHECKOUT,
  Permission.DOCUMENT_CHECKIN,
  Permission.DOCUMENT_DELETE,
  Permission.DOCUMENT_HISTORY_VIEW,
  Permission.LIBRARY_VIEW,
]);
