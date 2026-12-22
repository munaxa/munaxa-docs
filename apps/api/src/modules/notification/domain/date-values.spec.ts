import { describe, expect, it } from 'vitest';

import { formatInstant, withReadableDates } from './date-values';

describe('dates in a notification', () => {
  it('writes an instant in English, in the organisation time zone', () => {
    expect(formatInstant('2026-12-29T12:00:00.000Z', 'en', 'Asia/Amman')).toBe(
      '29 Dec 2026, 15:00',
    );
  });

  it('writes a calendar date without a time', () => {
    expect(formatInstant('2026-09-01', 'en', 'Asia/Amman')).toBe('1 Sep 2026');
  });

  it('writes Arabic in Arabic, never the ISO text', () => {
    const text = formatInstant('2026-12-29T12:00:00.000Z', 'ar', 'Asia/Amman');
    expect(text).not.toContain('2026-12-29');
    expect(text).not.toContain('T12');
    expect(text).toMatch(/ديسمبر/);
  });

  it('leaves a value that is not a date alone', () => {
    expect(formatInstant('—', 'en', 'UTC')).toBe('—');
  });

  it('falls back to UTC for a zone the runtime does not know', () => {
    expect(formatInstant('2026-12-29T12:00:00.000Z', 'en', 'Not/AZone')).toBe('29 Dec 2026, 12:00');
  });

  it('rewrites only the date variables', () => {
    expect(
      withReadableDates(
        { dueAt: '2026-12-29T12:00:00.000Z', documentTitle: '2026-12-29T12:00:00.000Z' },
        'en',
        'UTC',
      ),
    ).toEqual({ dueAt: '29 Dec 2026, 12:00', documentTitle: '2026-12-29T12:00:00.000Z' });
  });
});
