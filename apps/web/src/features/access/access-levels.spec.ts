import { describe, expect, it } from 'vitest';

import { AclEffect, AclSubjectType, Permission } from '@edms/domain';

import { AccessLevel, CONTRIBUTE_KEYS, entriesFor, levelOf, withLevel } from './access-levels';

const ROLE = AclSubjectType.ROLE;

describe('access levels', () => {
  it('reads back the level it wrote', () => {
    for (const level of [AccessLevel.READ, AccessLevel.CONTRIBUTE, AccessLevel.NONE]) {
      expect(levelOf(entriesFor(ROLE, 'r1', level))).toBe(level);
    }
  });

  it('calls anything else custom', () => {
    expect(
      levelOf([
        {
          subjectType: ROLE,
          subjectId: 'r1',
          permission: Permission.DOCUMENT_VIEW,
          effect: 'ALLOW',
        },
      ]),
    ).toBe('CUSTOM');
  });

  it('replaces only that subject’s level keys', () => {
    const other = {
      subjectType: ROLE,
      subjectId: 'r2',
      permission: Permission.DOCUMENT_VIEW,
      effect: AclEffect.ALLOW,
    };
    const advanced = {
      subjectType: ROLE,
      subjectId: 'r1',
      permission: Permission.DOCUMENT_PUBLISH,
      effect: AclEffect.ALLOW,
    };
    const start = [other, advanced, ...entriesFor(ROLE, 'r1', AccessLevel.READ)];
    const next = withLevel(start, ROLE, 'r1', AccessLevel.CONTRIBUTE);
    expect(next).toContainEqual(other);
    expect(next).toContainEqual(advanced);
    expect(next.filter((e) => e.subjectId === 'r1').length).toBe(CONTRIBUTE_KEYS.length + 1);
    expect(withLevel(next, ROLE, 'r1', null)).toEqual([other, advanced]);
  });
});
