'use client';

import type { ReactNode } from 'react';

/** The pieces of the pop-up calendar in `calendar.tsx` (owner test, 20 Dec 2026). */

export type Language = 'en' | 'ar';

export const WORDS: Readonly<Record<Language, Readonly<Record<string, string>>>> = {
  en: {
    ok: 'OK',
    cancel: 'Cancel',
    clear: 'Clear',
    previous: 'Previous month',
    next: 'Next month',
    pickDay: 'Choose a day',
    pickFirst: 'Tap the first day',
    pickLast: 'Now tap the last day',
    empty: 'dd/mm/yyyy',
  },
  ar: {
    ok: 'موافق',
    cancel: 'إلغاء',
    clear: 'مسح',
    previous: 'الشهر السابق',
    next: 'الشهر التالي',
    pickDay: 'اختر يوماً',
    pickFirst: 'اختر اليوم الأول',
    pickLast: 'الآن اختر اليوم الأخير',
    empty: 'يوم/شهر/سنة',
  },
};

const ISO = /^\d{4}-\d{2}-\d{2}$/u;

const pad = (value: number): string => String(value).padStart(2, '0');

const isoOf = (year: number, month: number, day: number): string =>
  `${String(year)}-${pad(month)}-${pad(day)}`;

export const valid = (value: string | undefined): string | undefined =>
  value !== undefined && ISO.test(value) ? value : undefined;

/** `24/12/2026`: the way dates are written across Munaxa. */
export const shownDate = (value: string | undefined): string => {
  const date = valid(value);
  if (date === undefined) return '';
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
};

const todayIso = (): string => {
  const now = new Date();
  return isoOf(now.getFullYear(), now.getMonth() + 1, now.getDate());
};

export interface Month {
  readonly year: number;
  readonly month: number;
}

export const monthOf = (value: string | undefined): Month => {
  const date = valid(value) ?? todayIso();
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
};

export const step = ({ year, month }: Month, by: number): Month => {
  const index = year * 12 + (month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
};

const locale = (language: Language): string => (language === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB');

const monthTitle = ({ year, month }: Month, language: Language): string =>
  new Intl.DateTimeFormat(locale(language), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));

/** Sunday first; 4 Jan 1970 was a Sunday. */
const weekdays = (language: Language): readonly string[] =>
  Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(locale(language), { weekday: 'short', timeZone: 'UTC' }).format(
      new Date(Date.UTC(1970, 0, 4 + index)),
    ),
  );

/** The month's days, after blanks for the weekdays before the 1st. */
const cellsOf = ({ year, month }: Month): readonly (string | undefined)[] => {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return [
    ...Array.from({ length: first }, () => undefined),
    ...Array.from({ length: days }, (_, index) => isoOf(year, month, index + 1)),
  ];
};

export const languageAt = (element: Element | null): Language =>
  (element?.closest('[lang]')?.getAttribute('lang') ?? 'en').startsWith('ar') ? 'ar' : 'en';

export interface Choice {
  readonly start: string | undefined;
  readonly end: string | undefined;
}

const outside = (day: string, min?: string, max?: string): boolean =>
  (min !== undefined && day < min) || (max !== undefined && day > max);

const dayTone = (day: string, choice: Choice, today: string): string => {
  const { start, end } = choice;
  if (day === start || day === end) return 'bg-primary font-semibold text-primary-foreground';
  if (start !== undefined && end !== undefined && day > start && day < end) {
    return 'bg-primary/15 text-foreground';
  }
  return day === today ? 'ring-1 ring-primary text-foreground' : 'text-foreground hover:bg-muted';
};

export const Grid = ({
  shown,
  choice,
  language,
  min,
  max,
  onDay,
}: {
  readonly shown: Month;
  readonly choice: Choice;
  readonly language: Language;
  readonly min?: string | undefined;
  readonly max?: string | undefined;
  readonly onDay: (day: string) => void;
}): ReactNode => {
  const today = todayIso();
  return (
    <div className="grid grid-cols-7 gap-1 text-center text-sm" role="grid">
      {weekdays(language).map((name) => (
        <span key={name} className="py-1 text-xs font-semibold text-muted-foreground">
          {name}
        </span>
      ))}
      {cellsOf(shown).map((day, index) =>
        day === undefined ? (
          <span key={`blank-${String(index)}`} />
        ) : (
          <button
            key={day}
            type="button"
            disabled={outside(day, min, max)}
            aria-pressed={day === choice.start || day === choice.end}
            aria-label={shownDate(day)}
            className={`h-9 rounded-full tabular-nums disabled:opacity-30 ${dayTone(day, choice, today)}`}
            onClick={() => onDay(day)}
          >
            {Number(day.slice(8, 10))}
          </button>
        ),
      )}
    </div>
  );
};

export const Header = ({
  shown,
  language,
  onMove,
}: {
  readonly shown: Month;
  readonly language: Language;
  readonly onMove: (by: number) => void;
}): ReactNode => {
  const words = WORDS[language];
  const arrow = 'grid size-9 place-items-center rounded-full text-lg hover:bg-muted';
  return (
    <div className="flex items-center justify-between gap-2">
      <button
        type="button"
        aria-label={words['previous']}
        className={arrow}
        onClick={() => onMove(-1)}
      >
        <span aria-hidden="true">{language === 'ar' ? '›' : '‹'}</span>
      </button>
      <span className="font-semibold">{monthTitle(shown, language)}</span>
      <button type="button" aria-label={words['next']} className={arrow} onClick={() => onMove(1)}>
        <span aria-hidden="true">{language === 'ar' ? '‹' : '›'}</span>
      </button>
    </div>
  );
};

export const nextChoice = (range: boolean, choice: Choice, day: string): Choice => {
  if (!range) return { start: day, end: undefined };
  if (choice.start === undefined || choice.end !== undefined) return { start: day, end: undefined };
  return day < choice.start ? { start: day, end: choice.start } : { start: choice.start, end: day };
};

export const prompt = (range: boolean, choice: Choice, language: Language): string => {
  const words = WORDS[language];
  if (!range) return words['pickDay'] ?? '';
  return (
    (choice.start === undefined || choice.end !== undefined
      ? words['pickFirst']
      : words['pickLast']) ?? ''
  );
};
