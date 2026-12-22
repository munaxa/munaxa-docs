'use client';

import type { ReactNode } from 'react';

import { useTranslate } from '../../app/providers';
import { permissionNameKey } from './permission-names';

/**
 * A permission as a person reads it (owner, 22 Dec 2026): its plain name in their language, with
 * the technical key underneath in small text for whoever configures roles through the API. A key
 * the catalogue does not know yet shows as itself, so nothing is ever hidden.
 */
export function PermissionLabel({ permission }: { readonly permission: string }): ReactNode {
  const translate = useTranslate();
  const key = permissionNameKey(permission);
  const name = translate(key);
  if (name === key) {
    return <span className="font-mono text-xs">{permission}</span>;
  }
  return (
    <span className="flex flex-col">
      <span>{name}</span>
      <span className="text-muted-foreground font-mono text-xs">{permission}</span>
    </span>
  );
}
