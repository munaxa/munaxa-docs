'use client';

import { useSession } from '../app/providers';

/**
 * One way to write a date in Docs — 19 Dec 2026 walkthrough, L-6.
 *
 * The product wrote "12/19/2026" in some places (the browser's own default) and "Dec 19, 2026" in
 * others. Every date now goes through here, in the person's language: "Dec 19, 2026" in English and
 * the Arabic equivalent in Arabic.
 *
 * A calendar date is formatted in UTC, as the list columns always were: the first paint comes from
 * the server, and a date in the machine's zone differs between server and browser (a hydration
 * mismatch). A date *and time* is the person's own clock, because "14:05" in UTC is the wrong time
 * for somebody in Amman.
 */
export function formatDate(value: string | Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(value),
  );
}

export function formatDateTime(value: string | Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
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
