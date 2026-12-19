import { AclEffect, Permission, type PermissionKey } from '@edms/domain';

/**
 * The library and folder Access screen's three answers — 19 Dec 2026 (walkthrough finding C-1).
 *
 * The permissions screen speaks in catalogue keys, which is right for investigating one document
 * and wrong for "who may work in this library": a new customer should not have to know that adding
 * a document takes five keys. A level is a fixed bundle of keys written as plain `ACL` entries, so
 * the server, the audit trail and the advanced screen still see exactly what was granted.
 *
 * Every key here is one `RbacGuard` honours as a node grant (`NODE_GRANTABLE_PERMISSIONS`), so a
 * level means the same thing for a person whose role holds nothing.
 */
export const AccessLevel = {
  READ: 'READ',
  CONTRIBUTE: 'CONTRIBUTE',
  NONE: 'NONE',
} as const;
export type AccessLevelKey = (typeof AccessLevel)[keyof typeof AccessLevel];

export const READ_KEYS: readonly PermissionKey[] = [
  Permission.LIBRARY_VIEW,
  Permission.DOCUMENT_VIEW,
  Permission.DOCUMENT_DOWNLOAD,
  Permission.DOCUMENT_PRINT,
  Permission.DOCUMENT_HISTORY_VIEW,
];

export const CONTRIBUTE_KEYS: readonly PermissionKey[] = [
  ...READ_KEYS,
  Permission.DOCUMENT_CREATE,
  Permission.DOCUMENT_EDIT,
  Permission.DOCUMENT_SUBMIT,
  Permission.DOCUMENT_CHECKOUT,
  Permission.DOCUMENT_CHECKIN,
  Permission.DOCUMENT_DELETE,
];

/** "No access" is a deny on seeing: a deny anywhere on the chain wins (08 §3). */
export const NONE_KEYS: readonly PermissionKey[] = [
  Permission.LIBRARY_VIEW,
  Permission.DOCUMENT_VIEW,
];

/** Every key a level writes — what a level change replaces for one subject, and nothing else. */
export const LEVEL_KEYS: ReadonlySet<string> = new Set<string>(CONTRIBUTE_KEYS);

export interface EntryLike {
  readonly subjectType: string;
  readonly subjectId: string;
  readonly permission: string;
  readonly effect: string;
}

export interface Plain {
  readonly subjectType: string;
  readonly subjectId: string;
  readonly permission: string;
  readonly effect: string;
}

/** The level one subject's entries amount to, or `CUSTOM` when they match none exactly. */
export function levelOf(entries: readonly EntryLike[]): AccessLevelKey | 'CUSTOM' {
  const denies = new Set(
    entries.filter((entry) => entry.effect === AclEffect.DENY).map((e) => e.permission),
  );
  const allows = new Set(
    entries.filter((entry) => entry.effect === AclEffect.ALLOW).map((e) => e.permission),
  );
  if (NONE_KEYS.every((key) => denies.has(key)) && allows.size === 0) {
    return AccessLevel.NONE;
  }
  if (denies.size > 0) {
    return 'CUSTOM';
  }
  const same = (keys: readonly string[]): boolean =>
    keys.length === allows.size && keys.every((key) => allows.has(key));
  if (same(CONTRIBUTE_KEYS)) {
    return AccessLevel.CONTRIBUTE;
  }
  if (same(READ_KEYS)) {
    return AccessLevel.READ;
  }
  return 'CUSTOM';
}

/** The entries one level writes for one subject. */
export function entriesFor(
  subjectType: string,
  subjectId: string,
  level: AccessLevelKey,
): readonly Plain[] {
  const keys =
    level === AccessLevel.NONE
      ? NONE_KEYS
      : level === AccessLevel.CONTRIBUTE
        ? CONTRIBUTE_KEYS
        : READ_KEYS;
  const effect = level === AccessLevel.NONE ? AclEffect.DENY : AclEffect.ALLOW;
  return keys.map((permission) => ({ subjectType, subjectId, permission, effect }));
}

/**
 * The node's whole entry set after one subject is given one level (or removed, with `null`).
 *
 * Only that subject's level keys are replaced; anything else written on the node — another
 * subject, or a key outside the levels set on the advanced screen — is carried over untouched.
 */
export function withLevel(
  current: readonly EntryLike[],
  subjectType: string,
  subjectId: string,
  level: AccessLevelKey | null,
): readonly Plain[] {
  const kept = current
    .filter(
      (entry) =>
        !(
          entry.subjectType === subjectType &&
          entry.subjectId === subjectId &&
          LEVEL_KEYS.has(entry.permission)
        ),
    )
    .map(({ subjectType: t, subjectId: s, permission, effect }) => ({
      subjectType: t,
      subjectId: s,
      permission,
      effect,
    }));
  return level === null ? kept : [...kept, ...entriesFor(subjectType, subjectId, level)];
}
