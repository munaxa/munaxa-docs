'use client';

import { type ReactNode, useState } from 'react';

import { Alert, Dropzone, Progress } from '@munaxa/ui';

import { SUPPORTED_EXTENSIONS } from '@edms/domain';

import { useTranslate } from '../../app/providers';
import type { ActionResult } from '../../lib/admin/action-result';
import { FormDialog, TextAreaField, optionalText } from '../admin-shared';
import {
  type StoredFile,
  type UploadProgress,
  localRejectionFor,
  uploadFile,
} from '../documents/upload';
import { reopenDocument } from './actions';

/**
 * Reopen after Request changes or Reject — 19 Dec 2026 (walkthrough finding C-3).
 *
 * The file is optional: a corrected file becomes the new draft revision, and with none the same
 * draft comes back so its details can be fixed. The same upload handshake as check-in, so the
 * bytes go straight to storage and the antivirus gate decides.
 */
export function ReopenDialog({
  documentId,
  onClose,
  onSaved,
}: {
  readonly documentId: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactNode {
  const translate = useTranslate();
  const [stored, setStored] = useState<StoredFile | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const accept = (files: File[]): void => {
    const file = files[0];
    if (file === undefined) {
      return;
    }
    const rejection = localRejectionFor(file);
    if (rejection !== null) {
      setProblem(translate(`documents.upload.rejected.${rejection}`));
      return;
    }
    setProblem(null);
    setStored(null);
    void uploadFile(file, setProgress).then((outcome) => {
      setProgress(null);
      if ('reason' in outcome) {
        setProblem(outcome.reason);
      } else {
        setStored(outcome);
      }
    });
  };

  const submit = (data: FormData): Promise<ActionResult<unknown>> => {
    const note = optionalText(data, 'changeNote');
    return reopenDocument(documentId, {
      ...(stored !== null && {
        fileObjectId: stored.fileObjectId,
        filename: stored.filename,
        ...(note !== undefined && { changeNote: note }),
      }),
    });
  };

  return (
    <FormDialog
      open
      title={translate('approvals.reopenTitle')}
      description={translate('approvals.reopenDescription')}
      submitLabel={translate('approvals.reopen')}
      onClose={onClose}
      onSubmit={submit}
      onSaved={onSaved}
    >
      <Dropzone
        accept={SUPPORTED_EXTENSIONS.join(',')}
        onFiles={accept}
        labels={{
          prompt: translate('approvals.reopenFilePrompt'),
          browse: translate('documents.upload.browse'),
        }}
      />
      {progress !== null && <Progress value={Math.round(progress.fraction * 100)} />}
      {problem !== null && <Alert tone="danger">{problem}</Alert>}
      {stored !== null && (
        <Alert tone="info">
          {translate('revisions.checkIn.stored', { name: stored.filename })}
        </Alert>
      )}
      {stored !== null && (
        <TextAreaField name="changeNote" label={translate('approvals.reopenChangeNote')} />
      )}
    </FormDialog>
  );
}
