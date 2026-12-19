import { describe, expect, it } from 'vitest';

import { askedBecause } from './asked-because';

const translate = (key: string, values?: Readonly<Record<string, string | number>>): string =>
  values === undefined ? key : `${key}(${Object.values(values).join(',')})`;

describe('askedBecause', () => {
  it('names the group rather than showing the engine code', () => {
    expect(askedBecause('GROUP:qa-reviewers', translate)).toBe(
      'approvals.reason.GROUP(qa-reviewers)',
    );
  });
  it('drops the scope from a role', () => {
    expect(askedBecause('ROLE:APPROVER@TENANT', translate)).toBe('approvals.reason.ROLE(APPROVER)');
  });
  it('tells a department manager apart', () => {
    expect(askedBecause('DEPARTMENT:abc:managers', translate)).toBe(
      'approvals.reason.DEPARTMENT_MANAGERS',
    );
    expect(askedBecause('DEPARTMENT:abc', translate)).toBe('approvals.reason.DEPARTMENT');
  });
  it('never shows an unknown code', () => {
    expect(askedBecause('SOMETHING_NEW:x', translate)).toBe('approvals.reason.UNKNOWN');
  });
});
