/**
 * Messages sent before 22 Dec 2026 carry their dates as the server wrote them then
 * (`2026-12-29T09:07:57.935Z`). New messages arrive already written for a person; this rewrites
 * the old ones the same way when they are shown, so the inbox reads alike.
 *
 * A message is written in the organisation's language, which need not be the reader's, so the date
 * follows the message: Arabic text gets an Arabic date and English text an English one. Otherwise
 * an English sentence would end in an Arabic date and read backwards.
 */
const ISO_INSTANT = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z\b/g;
const ARABIC = /[\u0600-\u06FF]/;

export function readableBody(
  body: string,
  dateTime: (value: string, locale: string) => string,
): string {
  const locale = ARABIC.test(body) ? 'ar' : 'en';
  return body.replace(ISO_INSTANT, (instant) => dateTime(instant, locale));
}
