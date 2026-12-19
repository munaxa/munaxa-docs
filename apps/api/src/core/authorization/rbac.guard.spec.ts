import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';

import { Permission } from '@edms/domain';

import { ForbiddenError } from '../errors/application-errors';
import { aRequestContext } from '../../testing/factories';
import { runWithContext } from '../tenancy/tenant-context';
import { PUBLIC_ROUTE } from '../auth/public.decorator';
import { ANY_OF_PERMISSIONS, REQUIRED_PERMISSIONS } from './permission.decorator';
import { RbacGuard } from './rbac.guard';
import type { ScopedGrantReader } from './scoped-grant.port';

/** A grant reader that answers from a fixed list — the keys an access entry gives the caller. */
function grantsOnNodes(held: readonly string[] = []): ScopedGrantReader & { asked: number } {
  const reader = {
    asked: 0,
    heldOnSomeNode: (permissions: readonly string[]) => {
      reader.asked += 1;
      return Promise.resolve(permissions.filter((p) => held.includes(p)) as never);
    },
  };
  return reader;
}

/** A reflector that answers from a fixed map, standing in for route metadata. */
function reflectorReturning(metadata: Record<string, unknown>): Reflector {
  return {
    getAllAndOverride: (key: string) => metadata[key],
  } as unknown as Reflector;
}

const anyContext = {
  getHandler: () => () => undefined,
  getClass: () => class {},
} as unknown as ExecutionContext;

describe('RbacGuard', () => {
  it('lets a public route through without a permission', async () => {
    const guard = new RbacGuard(
      reflectorReturning({ [PUBLIC_ROUTE]: 'health checks' }),
      grantsOnNodes(),
    );
    await expect(guard.canActivate(anyContext)).resolves.toBe(true);
  });

  it('allows a caller holding every required permission', async () => {
    const guard = new RbacGuard(
      reflectorReturning({ [REQUIRED_PERMISSIONS]: [Permission.DOCUMENT_VIEW] }),
      grantsOnNodes(),
    );
    await runWithContext(aRequestContext({ permissions: [Permission.DOCUMENT_VIEW] }), async () => {
      await expect(guard.canActivate(anyContext)).resolves.toBe(true);
    });
  });

  it('refuses a caller missing one of several required permissions', async () => {
    const guard = new RbacGuard(
      reflectorReturning({
        [REQUIRED_PERMISSIONS]: [Permission.DOCUMENT_ARCHIVE, Permission.DOCUMENT_PUBLISH],
      }),
      grantsOnNodes(),
    );
    await runWithContext(
      aRequestContext({ permissions: [Permission.DOCUMENT_ARCHIVE] }),
      async () => {
        await expect(guard.canActivate(anyContext)).rejects.toThrowError(ForbiddenError);
      },
    );
  });

  it('is closed by default: no context means no permissions', async () => {
    const guard = new RbacGuard(
      reflectorReturning({ [REQUIRED_PERMISSIONS]: [Permission.DOCUMENT_VIEW] }),
      grantsOnNodes(),
    );
    await expect(guard.canActivate(anyContext)).rejects.toThrowError(ForbiddenError);
  });

  it('lets a node grant stand in for a key the roles lack (C-1, 19 Dec 2026)', async () => {
    const grants = grantsOnNodes([Permission.DOCUMENT_VIEW]);
    const guard = new RbacGuard(
      reflectorReturning({ [REQUIRED_PERMISSIONS]: [Permission.DOCUMENT_VIEW] }),
      grants,
    );
    await runWithContext(aRequestContext({ permissions: [] }), async () => {
      await expect(guard.canActivate(anyContext)).resolves.toBe(true);
    });
    expect(grants.asked).toBe(1);
  });

  it('never lets a node grant stand in for an administrative key', async () => {
    const grants = grantsOnNodes([Permission.DOCUMENT_PUBLISH]);
    const guard = new RbacGuard(
      reflectorReturning({ [REQUIRED_PERMISSIONS]: [Permission.DOCUMENT_PUBLISH] }),
      grants,
    );
    await runWithContext(aRequestContext({ permissions: [] }), async () => {
      await expect(guard.canActivate(anyContext)).rejects.toThrowError(ForbiddenError);
    });
    expect(grants.asked).toBe(0);
  });

  it('does not ask about node grants when the roles already hold the key', async () => {
    const grants = grantsOnNodes();
    const guard = new RbacGuard(
      reflectorReturning({ [REQUIRED_PERMISSIONS]: [Permission.DOCUMENT_VIEW] }),
      grants,
    );
    await runWithContext(aRequestContext({ permissions: [Permission.DOCUMENT_VIEW] }), async () => {
      await expect(guard.canActivate(anyContext)).resolves.toBe(true);
    });
    expect(grants.asked).toBe(0);
  });

  it('refuses when a node grant covers only some of the required keys', async () => {
    const guard = new RbacGuard(
      reflectorReturning({
        [REQUIRED_PERMISSIONS]: [Permission.DOCUMENT_VIEW, Permission.DOCUMENT_DOWNLOAD],
      }),
      grantsOnNodes([Permission.DOCUMENT_VIEW]),
    );
    await runWithContext(aRequestContext({ permissions: [] }), async () => {
      await expect(guard.canActivate(anyContext)).rejects.toThrowError(ForbiddenError);
    });
  });

  it('accepts any one key of an any-of route', async () => {
    const guard = new RbacGuard(
      reflectorReturning({
        [ANY_OF_PERMISSIONS]: [Permission.CONFIGURATION_VIEW, Permission.DOCUMENT_CREATE],
      }),
      grantsOnNodes(),
    );
    await runWithContext(
      aRequestContext({ permissions: [Permission.DOCUMENT_CREATE] }),
      async () => {
        await expect(guard.canActivate(anyContext)).resolves.toBe(true);
      },
    );
    await runWithContext(aRequestContext({ permissions: [Permission.DOCUMENT_VIEW] }), async () => {
      await expect(guard.canActivate(anyContext)).rejects.toThrowError(ForbiddenError);
    });
  });
});
