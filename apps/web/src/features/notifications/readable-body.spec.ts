import { describe, expect, it } from 'vitest';

import { readableBody } from './readable-body';

describe('a notification written before dates were readable', () => {
  it('rewrites every ISO instant in the text and nothing else', () => {
    const seen: string[] = [];
    const text = readableBody(
      'Deadline: 2026-12-29T09:07:57.935Z. Code QM-2026-01.',
      (value, locale) => {
        seen.push(`${locale} ${value}`);
        return '29 Dec 2026, 12:07';
      },
    );
    expect(text).toBe('Deadline: 29 Dec 2026, 12:07. Code QM-2026-01.');
    expect(seen).toEqual(['en 2026-12-29T09:07:57.935Z']);
  });

  it('writes the date in the language of the message, not of the reader', () => {
    const seen: string[] = [];
    readableBody('الموعد النهائي: 2026-12-29T09:07:57.935Z', (value, locale) => {
      seen.push(locale);
      return value;
    });
    expect(seen).toEqual(['ar']);
  });
});
