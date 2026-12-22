'use client';

import { useSession } from '../app/providers';

/**
 * One way to write a date in Docs — 19 Dec 2026 walkthrough, L-6.
 *
 * The product wrote "12/19/2026" in some places (the browser's own default) and "Dec 19, 2026" in
 * others. Every date now goes through here, in the person's language: "19 Dec 2026" in English (the
 * owner's way of writing a date, 22 Dec 2026 redesign) and "19 ديسمبر 2026" in Arabic.
 *
 * A calendar date is formatted in UTC, as the list columns always were: the first paint comes from
 * the server, and a date in the machine's zone differs between server and browser (a hydration
 * mismatch). A date *and time* is the person's own clock, because "14:05" in UTC is the wrong time
 * for somebody in Amman.
 */
const DAY_MONTH_YEAR = { day: 'numeric', month: 'short', year: 'numeric' } as const;

/**
 * English is written day first with a three-letter month ("1 Sep 2025"). No English locale gives
 * exactly that ("en-GB" writes "Sept"), so the US parts are put in day-month-year order. Arabic keeps
 * its own form.
 */
function format(value: string | Date, locale: string, options: Intl.DateTimeFormatOptions): string {
  if (!locale.startsWith('en')) {
    return new Intl.DateTimeFormat(locale, options).format(new Date(value));
  }
  const parts = new Intl.DateTimeFormat('en-US', { ...options, hourCycle: 'h23' }).formatToParts(
    new Date(value),
  );
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '';
  const date = `${part('day')} ${part('month')} ${part('year')}`;
  return options.hour === undefined ? date : `${date}, ${part('hour')}:${part('minute')}`;
}

export function formatDate(value: string | Date, locale: string): string {
  return format(value, locale, { ...DAY_MONTH_YEAR, timeZone: 'UTC' });
}

export function formatDateTime(value: string | Date, locale: string): string {
  return format(value, locale, { ...DAY_MONTH_YEAR, hour: '2-digit', minute: '2-digit' });
}

/** The two formatters, bound to the signed-in person's language. */
export function useDates(): {
  readonly date: (value: string | Date) => string;
  readonly dateTime: (value: string | Date) => string;
} {
  const { locale } = useSession();
  return {
    date: (value) => formatDate(value, locale),
    dateTime: (value) => formatDateTime(value, locale),
  };
}

/**
 * `DOCUMENT_VIEWED` -> "Document viewed": the audit trail's own word, readable. Beside the dates
 * because the two are how an activity line is written everywhere (Home, the library panel).
 */
export function readableAction(code: string): string {
  const words = code.toLowerCase().replaceAll('_', ' ').replaceAll('.', ' ').trim();
  return words.length === 0 ? code : words.charAt(0).toUpperCase() + words.slice(1);
}
