import { SetMetadata } from '@nestjs/common';

import type { PermissionKey, ScopeTypeKey } from '@edms/domain';

export const REQUIRED_PERMISSIONS = 'edms:required-permissions';
export const PERMISSION_SCOPE = 'edms:permission-scope';
export const ANY_OF_PERMISSIONS = 'edms:any-of-permissions';

/**
 * Declares what the caller must hold to reach this route.
 *
 * Every mutating endpoint carries one; `RoutePermissionRegistry` fails the boot if one does
 * not, so the gap is found at startup rather than by whoever finds the unguarded route
 * first (`docs/architecture/08-permission-model.md` §7).
 */
export const RequirePermission = (
  ...permissions: readonly [PermissionKey, ...PermissionKey[]]
): MethodDecorator & ClassDecorator => SetMetadata(REQUIRED_PERMISSIONS, permissions);

/**
 * Lets a caller through who holds **any one** of these, instead of all of them.
 *
 * For read-only projections that several kinds of work need, such as `/configuration/*`: the
 * labels a person filing a document picks from. It is checked by `RbacGuard` only; a route that
 * also needs reach on an object keeps `@RequirePermission` + `@ScopedTo`.
 */
export const RequireAnyPermission = (
  ...permissions: readonly [PermissionKey, PermissionKey, ...PermissionKey[]]
): MethodDecorator & ClassDecorator => SetMetadata(ANY_OF_PERMISSIONS, permissions);

export interface ScopeBinding {
  /** The route parameter naming the object, e.g. `documentId`. */
  readonly param: string;
  readonly scopeType: ScopeTypeKey;
}

/**
 * Binds the permission check to a specific object, so the ACL guard resolves the scope chain
 * for *that* document or folder before the use case runs. Without it a permission is only
 * checked tenant-wide, which is right for `settings:manage` and wrong for `document:edit`.
 */
export const ScopedTo = (param: string, scopeType: ScopeTypeKey): MethodDecorator =>
  SetMetadata(PERMISSION_SCOPE, { param, scopeType } satisfies ScopeBinding);
