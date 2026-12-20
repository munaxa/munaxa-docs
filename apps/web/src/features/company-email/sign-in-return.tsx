'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Alert, Button } from '@munaxa/ui';
import { useRouter } from 'next/navigation';

import { useTranslate } from '../../app/providers';
import { AdminScreen } from '../admin-shared';
import { completeCompanyEmailSignIn } from './actions';

/** Finishes a Microsoft or Google sign-in, then returns to Company email. */
export function CompanyEmailSignInReturn({
  code,
  state,
  providerError,
}: {
  code: string | null;
  state: string | null;
  providerError: string | null;
}): ReactNode {
  const translate = useTranslate();
  const router = useRouter();
  const started = useRef(false);
  const [problem, setProblem] = useState<string | null>(
    providerError ?? (code === null || state === null ? '' : null),
  );

  useEffect(() => {
    if (started.current || code === null || state === null || providerError !== null) {
      return;
    }
    // Once: the state is single use, and a second call would be refused and show an error.
    started.current = true;
    void completeCompanyEmailSignIn({ code, state }).then((result) => {
      if (result.ok) {
        router.replace(
          `/admin/company-email?connected=${encodeURIComponent(result.value.account)}`,
        );
        return;
      }
      setProblem(result.detail ?? translate(`error.${result.code}`));
    });
  }, [code, state, providerError, router, translate]);

  return (
    <AdminScreen
      titleKey="admin.companyEmail.title"
      descriptionKey="admin.companyEmail.description"
    >
      {problem === null ? (
        <Alert tone="info" live="status">
          {translate('admin.companyEmail.signingIn')}
        </Alert>
      ) : (
        <Alert
          tone="danger"
          live="alert"
          title={translate('admin.companyEmail.signInFailed')}
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                router.push('/admin/company-email');
              }}
            >
              {translate('admin.companyEmail.backToCompanyEmail')}
            </Button>
          }
        >
          {problem.slice(0, 300)}
        </Alert>
      )}
    </AdminScreen>
  );
}
