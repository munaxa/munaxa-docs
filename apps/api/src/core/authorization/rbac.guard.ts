import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import type { PermissionKey } from '@edms/domain';

import { ForbiddenError } from '../errors/application-errors';
import { currentContext } from '../tenancy/tenant-context';
import { PUBLIC_ROUTE } from '../auth/public.decorator';
import { ANY_OF_PERMISSIONS, REQUIRED_PERMISSIONS } from './permission.decorator';
import {
  NODE_GRANTABLE_PERMISSIONS,
  SCOPED_GRANT_READER,
  type ScopedGrantReader,
} from './scoped-grant.port';

/**
 * Question one of three: does the caller hold this permission at all?
 *
 * Reach (does it apply on *this* node) is `AclGuard`'s job, and state is the use case's. A
 * caller who fails here never reaches either.
 *
 * **"At all" includes a grant on a node** — 19 Dec 2026. A key the caller's roles do not hold
 * tenant-wide still passes when it is one of `NODE_GRANTABLE_PERMISSIONS` and an `ALLOW` entry on
 * some library, folder or document gives it to them (the matrix's `S` cells). Passing here is not
 * reach: `AclGuard` and the use cases then decide on the object itself, exactly as they do for a
 * tenant-wide holder whose library is closed to them. Keys outside that list still need a role.
 */
@Injectable()
export class RbacGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(SCOPED_GRANT_READER) private readonly grants: ScopedGrantReader,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<string | undefined>(PUBLIC_ROUTE, targets)) {
      return true;
    }

    const held = new Set(currentContext()?.permissions ?? []);

    const required =
      this.reflector.getAllAndOverride<readonly PermissionKey[] | undefined>(
        REQUIRED_PERMISSIONS,
        targets,
      ) ?? [];
    const missing = required.filter((permission) => !held.has(permission));
    if (missing.length > 0 && !(await this.heldOnNodes(missing, 'all'))) {
      throw new ForbiddenError('perform this action', { requires: missing.join(', ') });
    }

    const anyOf =
      this.reflector.getAllAndOverride<readonly PermissionKey[] | undefined>(
        ANY_OF_PERMISSIONS,
        targets,
      ) ?? [];
    if (
      anyOf.length > 0 &&
      !anyOf.some((permission) => held.has(permission)) &&
      !(await this.heldOnNodes(anyOf, 'any'))
    ) {
      throw new ForbiddenError('perform this action', { requires: anyOf.join(' or ') });
    }
    return true;
  }

  /** Whether node grants make up for keys the roles lack: every one of them, or any one. */
  private async heldOnNodes(
    permissions: readonly PermissionKey[],
    mode: 'all' | 'any',
  ): Promise<boolean> {
    const grantable = permissions.filter((permission) =>
      NODE_GRANTABLE_PERMISSIONS.has(permission),
    );
    if (mode === 'all' && grantable.length !== permissions.length) {
      return false;
    }
    if (grantable.length === 0 || (currentContext()?.userId ?? null) === null) {
      return false;
    }
    const found = new Set(await this.grants.heldOnSomeNode(grantable));
    return mode === 'all'
      ? grantable.every((permission) => found.has(permission))
      : grantable.some((permission) => found.has(permission));
  }
}
