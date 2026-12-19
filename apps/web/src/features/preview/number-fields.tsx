'use client';

import { type ReactNode, useState } from 'react';

import { Button, Dialog, useToast } from '@munaxa/ui';

import {
  DOCUMENT_NUMBER_FIELDS,
  type DocumentNumberField,
  documentNumberFieldToken,
} from '@edms/domain';

import { useTranslate } from '../../app/providers';

/**
 * The document number fields, listed where people work, so nobody has to remember them.
 *
 * A company designs its own title block or footer in Word, Excel, PowerPoint or a drawing and puts
 * `{{DocNo}}`, `{{Revision}}` … wherever it wants; Docs fills them in the approved copy. This is
 * the list to pick from: each field with what it becomes, an example, and a copy button. A file
 * with none of them gets the standard footer instead, which the dialogue says.
 */
export function NumberFieldsButton({
  variant = 'outline',
}: {
  variant?: 'outline' | 'ghost';
}): ReactNode {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={variant}
        onClick={() => {
          setOpen(true);
        }}
      >
        {translate('preview.numberFields.open')}
      </Button>
      {open ? (
        <NumberFieldsDialog
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

const READY_FOOTER = 'Doc. No.: {{DocNo}}    Approved: {{ApprovedDate}}';

function NumberFieldsDialog({ onClose }: { onClose: () => void }): ReactNode {
  const translate = useTranslate();
  const toast = useToast();

  const copy = (value: string): void => {
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        toast.success(translate('preview.numberFields.copied', { value }));
      })
      .catch(() => {
        // A browser that refuses the clipboard: the field is on screen and selectable.
        toast.error(translate('preview.numberFields.copyFailed'));
      });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={translate('preview.numberFields.title')}
      description={translate('preview.numberFields.description')}
      footer={
        <Button type="button" onClick={onClose}>
          {translate('preview.numberFields.close')}
        </Button>
      }
    >
      <ul className="flex flex-col divide-y rounded-md border">
        {DOCUMENT_NUMBER_FIELDS.map((field) => (
          <FieldRow key={field} field={field} onCopy={copy} />
        ))}
      </ul>
      <div className="mt-4 flex flex-col gap-2 rounded-md bg-muted p-3">
        <span className="text-sm font-medium">{translate('preview.numberFields.readyTitle')}</span>
        <div className="flex items-center gap-2">
          <code className="flex-1 font-mono text-sm break-all select-all" dir="ltr">
            {READY_FOOTER}
          </code>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              copy(READY_FOOTER);
            }}
          >
            {translate('preview.numberFields.copy')}
          </Button>
        </div>
      </div>
      <p className="mt-4 text-sm opacity-80">{translate('preview.numberFields.noFields')}</p>
    </Dialog>
  );
}

function FieldRow({
  field,
  onCopy,
}: {
  field: DocumentNumberField;
  onCopy: (value: string) => void;
}): ReactNode {
  const translate = useTranslate();
  const token = documentNumberFieldToken(field);
  return (
    <li className="flex items-center gap-3 p-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-medium">{translate(`preview.numberFields.field.${field}.name`)}</span>
        <span className="text-sm opacity-80">
          {translate(`preview.numberFields.field.${field}.example`)}
        </span>
        <code className="font-mono text-sm select-all" dir="ltr">
          {token}
        </code>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={translate('preview.numberFields.copyField', { value: token })}
        onClick={() => {
          onCopy(token);
        }}
      >
        {translate('preview.numberFields.copy')}
      </Button>
    </li>
  );
}
