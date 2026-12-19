import { describe, expect, it } from 'vitest';

import { printedDocumentReference, printedNumberCandidates } from './printed-number';

describe('printedDocumentReference', () => {
  it('joins a numeric revision to the number, like a paper form', () => {
    expect(printedDocumentReference('QMS-HR-F-2026-0042', 'R2')).toBe('QMS-HR-F-2026-0042-R2');
  });

  it('prints the first issue as R0', () => {
    expect(printedDocumentReference('QMS-HR-F-2026-0042', 'Original')).toBe(
      'QMS-HR-F-2026-0042-R0',
    );
  });

  it('keeps letters and major.minor labels apart from the number', () => {
    expect(printedDocumentReference('QMS-0042', 'B')).toBe('QMS-0042 Rev. B');
    expect(printedDocumentReference('QMS-0042', '2.0')).toBe('QMS-0042 Rev. 2.0');
  });
});

describe('printedNumberCandidates', () => {
  it('reads the printed form back to the stored number', () => {
    expect(printedNumberCandidates('QMS-HR-F-2026-0042-R2')).toEqual([
      'QMS-HR-F-2026-0042-R2',
      'QMS-HR-F-2026-0042',
    ]);
    expect(printedNumberCandidates('qms-0042 rev. b')).toEqual(['QMS-0042']);
  });

  it('offers the typed number itself when it has no revision', () => {
    expect(printedNumberCandidates(' QMS-0042 ')).toEqual(['QMS-0042']);
  });

  it('ignores ordinary search words', () => {
    expect(printedNumberCandidates('pump maintenance')).toEqual([]);
    expect(printedNumberCandidates('')).toEqual([]);
    expect(printedNumberCandidates('report 2026')).toEqual([]);
  });
});
