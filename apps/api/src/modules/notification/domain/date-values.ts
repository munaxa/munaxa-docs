/**
 * Dates in a notification, written the way a person reads them — 22 Dec 2026 (owner).
 *
 * Events carry their instants as ISO strings (`2026-12-29T12:00:00.000Z`), and those strings went
 * into emails and the in-app inbox as they were. The template variables below are the only ones
 * that hold a date; each is rewritten at render time in the message's language and the
 * organisation's time zone (`locale.timezone`): "29 Dec 2026, 15:00" in English, the Arabic form in
 * Arabic. Only the value changes, so a template an administrator has edited keeps working.
 *
 * A value that is not a date (the "—" an event sends when there is no deadline) passes through
 * untouched, and so does every other variable.
 */
export const DATE_VARIABLES: ReadonlySet<string> = new Set([
  'dueAt',
  'startsAt',
  'endsAt',
  'expiresAt',
  'occurredAt',
]);

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * English is day first with a three-letter month ("1 Sep 2025"), the same as the web app's
 * `lib/dates.ts`. No English locale gives exactly that ("en-GB" writes "Sept"), so the US parts are
 * put in day-month-year order. Arabic keeps its own form.
 */
export function formatInstant(value: string, locale: string, timeZone: string): string {
  const dateOnly = DATE_ONLY.test(value);
  if (!dateOnly && !DATE_TIME.test(value)) {
    return value;
  }
  const at = new Date(dateOnly ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(at.getTime())) {
    return value;
  }
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    // A calendar date has no time and no zone: it is that day everywhere.
    timeZone: dateOnly ? 'UTC' : safeZone(timeZone),
    ...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' as const }),
  };
  if (!locale.startsWith('en')) {
    return new Intl.DateTimeFormat(locale, options).format(at);
  }
  const parts = new Intl.DateTimeFormat('en-US', options).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '';
  const date = `${part('day')} ${part('month')} ${part('year')}`;
  return dateOnly ? date : `${date}, ${part('hour')}:${part('minute')}`;
}

/** The values with every date variable written for a person; the rest as they were. */
export function withReadableDates(
  values: Readonly<Record<string, string>>,
  locale: string,
  timeZone: string,
): Record<string, string> {
  const out: Record<string, string> = { ...values };
  for (const name of DATE_VARIABLES) {
    const value = out[name];
    if (value !== undefined) {
      out[name] = formatInstant(value, locale, timeZone);
    }
  }
  return out;
}

/** A zone the runtime does not know falls back to UTC rather than failing the whole message. */
function safeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0);
    return timeZone;
  } catch {
    return 'UTC';
  }
}
