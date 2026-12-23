'use client';

import { type FormEvent, type ReactNode, useId, useState } from 'react';

import { Alert, Button, Dialog } from '@munaxa/ui';

import { useTranslate } from '../../app/providers';
import type { ActionResult } from '../../lib/admin/action-result';

/**
 * A create-or-edit dialogue over a real `<form>`.
 *
 * The form element is not decoration. It is what makes Enter submit, what makes the browser's own
 * `required` and `max` checks run before a request is made, and what makes `FormData` — rather than
 * a controlled value per field — the natural way to read a submission. Fields that genuinely need
 * to be controlled (a switch, a picker, a sub-editor) mirror themselves into a hidden input, so
 * every screen reads its submission the same way.
 *
 * The submit button lives in the dialogue's footer and reaches the form by `form=`, because the
 * footer is rendered outside the children. That is an HTML feature rather than a workaround: a
 * submit button is associated with a form by id, not by nesting.
 *
 * A failed submission keeps the dialogue open with the server's sentence above the fields. Closing
 * it would throw away what the administrator typed in order to show them an error about it.
 *
 * ## Fitting the screen
 *
 * The platform's `Dialog` centres its panel in a fixed, non-scrolling overlay and puts no ceiling
 * on its height. A form taller than the viewport therefore lost its top and its footer off-screen
 * with no way to reach them, which is what the add-document dialogue did on a laptop. The form body
 * is capped here at the viewport minus the dialogue's own chrome (title, description, footer and
 * the overlay's padding, 12.5rem measured), and scrolls inside itself, so the title and the submit
 * button stay visible whatever the form holds. `dvh` rather than `vh` so a phone's collapsing
 * address bar does not push the footer under it.
 *
 * `size="wide"` is for forms with enough fields to lay out in columns rather than one long run.
 */
export function FormDialog({
  open,
  title,
  description,
  onClose,
  onSubmit,
  onSaved,
  submitLabel,
  size = 'default',
  children,
}: {
  open: boolean;
  title: string;
  description?: string | undefined;
  onClose: () => void;
  onSubmit: (data: FormData) => Promise<ActionResult<unknown>>;
  /** Called once the write succeeded — where a screen refreshes its list. */
  onSaved: () => void;
  submitLabel?: string | undefined;
  /** `wide` widens the panel to 64rem (full width on a narrow screen), for multi-column forms. */
  size?: 'default' | 'wide' | undefined;
  children: ReactNode;
}): ReactNode {
  const translate = useTranslate();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setProblem(null);
    const result = await onSubmit(new FormData(event.currentTarget));
    setSaving(false);
    if (result.ok) {
      onSaved();
      onClose();
      return;
    }
    setProblem(result.detail ?? translate(`error.${result.code}`));
  }

  return (
    <Dialog
      open
      onClose={() => {
        if (!saving) {
          onClose();
        }
      }}
      title={title}
      {...(description !== undefined && { description })}
      {...(size === 'wide' && { className: 'max-w-5xl' })}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => {
              if (!saving) {
                onClose();
              }
            }}
          >
            {translate('admin.actions.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={saving}>
            {saving
              ? translate('admin.actions.saving')
              : (submitLabel ?? translate('admin.actions.save'))}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate={false}
        // `-mx-1 px-1` keeps focus rings at the edges from being clipped by the scroll container.
        className="-mx-1 flex max-h-[calc(100dvh-12.5rem)] flex-col gap-4 overflow-y-auto px-1 pb-1"
        onSubmit={(event) => {
          void submit(event);
        }}
        onInput={(event) => {
          fillCodeAndKey(event.currentTarget, event.target);
        }}
      >
        {problem === null ? null : (
          <Alert tone="danger" live="alert">
            {problem}
          </Alert>
        )}
        {children}
      </form>
    </Dialog>
  );
}

/**
 * Fills an empty Code or Key from the Name as it is typed (owner test, 23 Dec 2026: "I don't
 * understand how to fill the key or code").
 *
 * Code: the initials of a name of several words ("Standard Operating Procedure" → `SOP`), or the
 * word itself for one word ("Internal" → `INTERNAL`). Key: the name in lower case with hyphens
 * ("Quality Procedures" → `quality-procedures`). Only Latin letters and digits are used, because
 * that is all either may hold, so an Arabic name leaves them for the person to type.
 *
 * A field is filled only while it is empty or still holds what this wrote. Once the person types
 * in it, it is theirs, and an existing record's code (already filled) is never touched.
 */
function fillCodeAndKey(form: HTMLFormElement, target: EventTarget): void {
  if (
    !(target instanceof HTMLInputElement) ||
    (target.name !== 'name' && target.name !== 'label')
  ) {
    if (target instanceof HTMLInputElement && (target.name === 'code' || target.name === 'key')) {
      // Typed by the person: stop filling it.
      target.dataset['filled'] = 'person';
    }
    return;
  }
  const words = target.value
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((word) => word !== '');

  const code = words.length > 1 ? words.map((word) => word.charAt(0)).join('') : (words[0] ?? '');
  const key = words
    .join('-')
    .toLowerCase()
    .replace(/^[^a-z]+/, '');

  fill(form, 'code', code.toUpperCase().slice(0, 16));
  fill(form, 'key', key.slice(0, 64).replace(/-+$/, ''));
}

function fill(form: HTMLFormElement, name: string, value: string): void {
  const field = form.elements.namedItem(name);
  if (!(field instanceof HTMLInputElement) || field.readOnly || field.disabled) {
    return;
  }
  const ours = field.dataset['filled'] === 'auto';
  if (field.dataset['filled'] === 'person' || (!ours && field.value !== '')) {
    return;
  }
  field.value = value;
  field.dataset['filled'] = 'auto';
}
