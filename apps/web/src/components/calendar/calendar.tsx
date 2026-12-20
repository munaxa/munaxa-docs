'use client';

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

import {
  Grid,
  Header,
  WORDS,
  languageAt,
  monthOf,
  nextChoice,
  prompt,
  shownDate,
  step,
  valid,
  type Choice,
  type Language,
  type Month,
} from './calendar-parts';

export { shownDate } from './calendar-parts';

/**
 * One pop-up calendar for every date on Munaxa's websites (owner test, 20 Dec 2026: "the date
 * picker should be one calendar view ... like we did in mobile app calendar, make all calendars
 * like this"). It works like the Work app's range calendar:
 *
 * - a period: tap the first day, then the last day; both are coloured, the days between are
 *   shaded, and OK sets them. With `submitOnOk` the list updates at once, with no Enter to press;
 * - one date: tap the day, then OK.
 *
 * Cancel, Escape or a tap outside closes it and keeps what was there. The chosen dates travel in
 * ordinary form fields under the names given, as `yyyy-mm-dd`, so the forms and the server code
 * behind them stay as they were. The week starts on Sunday, as in Jordan. Month and day names
 * follow the page's language, read from the nearest `lang` attribute; digits stay Latin.
 *
 * The same two files (calendar.tsx, calendar-parts.tsx) are copied into every Munaxa website (Work
 * admin, /me, /team, Docs, School, Control), so each shows the same calendar. Change them together.
 */

interface PickerProps {
  readonly range: boolean;
  readonly committed: Choice;
  readonly min?: string | undefined;
  readonly max?: string | undefined;
  readonly required: boolean;
  readonly onCommit: (choice: Choice) => void;
  readonly triggerLabel?: string | undefined;
  readonly id?: string | undefined;
  readonly describedBy?: string | undefined;
  readonly disabled?: boolean | undefined;
}

const triggerText = (range: boolean, committed: Choice, empty: string): string => {
  if (!range) return shownDate(committed.start) || empty;
  if (committed.start === undefined) return `${empty} → ${empty}`;
  return `${shownDate(committed.start)} → ${shownDate(committed.end ?? committed.start)}`;
};

const Actions = ({
  language,
  ready,
  required,
  onClear,
  onCancel,
  onOk,
}: {
  readonly language: Language;
  readonly ready: boolean;
  readonly required: boolean;
  readonly onClear: () => void;
  readonly onCancel: () => void;
  readonly onOk: () => void;
}): ReactNode => {
  const words = WORDS[language];
  return (
    <div className="flex items-center justify-between gap-2">
      {required ? (
        <span />
      ) : (
        <button
          type="button"
          className="text-sm text-muted-foreground hover:underline"
          onClick={onClear}
        >
          {words['clear']}
        </button>
      )}
      <span className="flex gap-2">
        <button
          type="button"
          className="h-9 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
          onClick={onCancel}
        >
          {words['cancel']}
        </button>
        <button
          type="button"
          disabled={!ready}
          className="h-9 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-40"
          onClick={onOk}
        >
          {words['ok']}
        </button>
      </span>
    </div>
  );
};

const Trigger = (
  props: PickerProps & { readonly language: Language; readonly onOpen: () => void },
): ReactNode => (
  <button
    type="button"
    id={props.id}
    aria-describedby={props.describedBy}
    aria-label={props.triggerLabel}
    aria-haspopup="dialog"
    disabled={props.disabled}
    className="flex h-10 w-full items-center gap-2 rounded-md border border-input bg-background px-3 text-start text-sm tabular-nums shadow-xs hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
    onClick={props.onOpen}
  >
    <span aria-hidden="true">📅</span>
    <span className={props.committed.start === undefined ? 'text-muted-foreground' : ''}>
      {triggerText(props.range, props.committed, WORDS[props.language]['empty'] ?? '')}
    </span>
  </button>
);

const Picker = (props: PickerProps): ReactNode => {
  const { range, committed, required, onCommit } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [language, setLanguage] = useState<Language>('en');
  const [choice, setChoice] = useState<Choice>(committed);
  const [shown, setShown] = useState<Month>(monthOf(committed.start));
  const open = (): void => {
    setLanguage(languageAt(dialog.current));
    setChoice(committed);
    setShown(monthOf(committed.start));
    dialog.current?.showModal();
  };
  useEffect(() => {
    setLanguage(languageAt(dialog.current));
  }, []);
  const close = (): void => dialog.current?.close();
  const ready = range ? choice.start !== undefined : choice.start !== undefined || !required;
  return (
    <>
      <Trigger {...props} language={language} onOpen={open} />
      <dialog
        ref={dialog}
        className="m-auto w-[min(22rem,94vw)] rounded-2xl border border-border bg-card p-4 text-foreground shadow-2xl backdrop:bg-black/40"
        onClick={(event) => {
          if (event.target === dialog.current) close();
        }}
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{prompt(range, choice, language)}</p>
          <Header shown={shown} language={language} onMove={(by) => setShown(step(shown, by))} />
          <Grid
            shown={shown}
            choice={choice}
            language={language}
            min={props.min}
            max={props.max}
            onDay={(day) => setChoice(nextChoice(range, choice, day))}
          />
          <Actions
            language={language}
            ready={ready}
            required={required}
            onClear={() => setChoice({ start: undefined, end: undefined })}
            onCancel={close}
            onOk={() => {
              onCommit(
                range && choice.end === undefined ? { ...choice, end: choice.start } : choice,
              );
              close();
            }}
          />
        </div>
      </dialog>
    </>
  );
};

/** A form field the browser checks for `required`, out of sight; the button above stands for it. */
const Carried = ({
  name,
  value,
  required,
}: {
  readonly name: string;
  readonly value: string | undefined;
  readonly required: boolean;
}): ReactNode => (
  <input
    type="date"
    name={name}
    value={value ?? ''}
    required={required}
    tabIndex={-1}
    aria-hidden="true"
    className="pointer-events-none absolute h-px w-px opacity-0"
    onChange={() => undefined}
  />
);

/** Submits the form around `anchor` once the chosen dates are in its fields. */
const useSubmitAfter = (
  anchor: RefObject<HTMLSpanElement | null>,
  enabled: boolean,
): (() => void) => {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled || count === 0) return;
    anchor.current?.closest('form')?.requestSubmit();
  }, [anchor, count, enabled]);
  return (): void => setCount((value) => value + 1);
};

/** One date: tap the day, then OK. */
export const DateField = ({
  name,
  defaultValue,
  required = false,
  min,
  max,
  submitOnOk = false,
  id,
  label,
  ...aria
}: {
  readonly name: string;
  readonly defaultValue?: string | undefined;
  readonly required?: boolean | undefined;
  readonly min?: string | undefined;
  readonly max?: string | undefined;
  readonly submitOnOk?: boolean | undefined;
  readonly id?: string | undefined;
  /** Read out on the button where no visible label names it. */
  readonly label?: string | undefined;
  readonly 'aria-describedby'?: string | undefined;
}): ReactNode => {
  const anchor = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState(valid(defaultValue));
  const submit = useSubmitAfter(anchor, submitOnOk);
  return (
    <span ref={anchor} className="relative block">
      <Picker
        range={false}
        committed={{ start: value, end: undefined }}
        min={min}
        max={max}
        required={required}
        id={id}
        triggerLabel={label}
        describedBy={aria['aria-describedby']}
        onCommit={(choice) => {
          setValue(choice.start);
          submit();
        }}
      />
      <Carried name={name} value={value} required={required} />
    </span>
  );
};

/** A period: tap the first day, then the last, then OK. */
export const DateRangeField = ({
  fromName,
  toName,
  defaultFrom,
  defaultTo,
  required = false,
  min,
  max,
  submitOnOk = false,
  label,
}: {
  readonly fromName: string;
  readonly toName: string;
  readonly defaultFrom?: string | undefined;
  readonly defaultTo?: string | undefined;
  readonly required?: boolean | undefined;
  readonly min?: string | undefined;
  readonly max?: string | undefined;
  /** Update the list at once on OK (filters), instead of waiting for a Save button. */
  readonly submitOnOk?: boolean | undefined;
  readonly label?: string | undefined;
}): ReactNode => {
  const anchor = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState<Choice>({
    start: valid(defaultFrom),
    end: valid(defaultTo) ?? valid(defaultFrom),
  });
  const submit = useSubmitAfter(anchor, submitOnOk);
  return (
    <span ref={anchor} className="relative block">
      <Picker
        range
        committed={value}
        min={min}
        max={max}
        required={required}
        triggerLabel={label}
        onCommit={(choice) => {
          setValue(choice);
          submit();
        }}
      />
      <Carried name={fromName} value={value.start} required={required} />
      <Carried name={toName} value={value.end} required={required} />
    </span>
  );
};

/** One date the page holds itself (no form field): tap the day, then OK. */
export const DateValue = ({
  value,
  onChange,
  required = false,
  disabled = false,
  min,
  max,
  id,
  label,
  className,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly required?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly min?: string | undefined;
  readonly max?: string | undefined;
  readonly id?: string | undefined;
  readonly label?: string | undefined;
  readonly className?: string | undefined;
}): ReactNode => (
  <span className={className ?? 'block'}>
    <Picker
      range={false}
      committed={{ start: valid(value), end: undefined }}
      min={min}
      max={max}
      required={required}
      disabled={disabled}
      id={id}
      triggerLabel={label}
      onCommit={(choice) => onChange(choice.start ?? '')}
    />
  </span>
);

/** A period the page holds itself (no form fields): first day, last day, then OK. */
export const DateRangeValue = ({
  from,
  to,
  onChange,
  required = false,
  min,
  max,
  label,
}: {
  readonly from: string;
  readonly to: string;
  readonly onChange: (from: string, to: string) => void;
  readonly required?: boolean | undefined;
  readonly min?: string | undefined;
  readonly max?: string | undefined;
  readonly label?: string | undefined;
}): ReactNode => (
  <Picker
    range
    committed={{ start: valid(from), end: valid(to) ?? valid(from) }}
    min={min}
    max={max}
    required={required}
    triggerLabel={label}
    onCommit={(choice) => onChange(choice.start ?? '', choice.end ?? choice.start ?? '')}
  />
);
