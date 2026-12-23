'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { Alert, Button, Field, Input } from '@munaxa/ui';

import { useTranslate } from '../../../providers';
import { type CompanySignInState, companySignInAction } from './actions';

const EMPTY: CompanySignInState = { reason: null };

/**
 * Sign-in through Munaxa Identity. With `oneClick` (this Docs knows the organisation) one button and
 * nothing to type, like Work and School; otherwise the work address and the organisation. The
 * person's own sign-in (Munaxa password, Microsoft or Google, with MFA) happens at Identity.
 */
export function CompanyForm({
  next,
  failed = false,
  oneClick = false,
  organisation = '',
}: {
  next: string;
  failed?: boolean;
  oneClick?: boolean;
  /** Prefilled organisation (`?organisation=`), e.g. from the link a new cloud customer gets. */
  organisation?: string;
}): React.ReactNode {
  const translate = useTranslate();
  const [state, action] = useActionState<CompanySignInState, FormData>(companySignInAction, EMPTY);
  const message =
    state.reason === 'NOT_OFFERED'
      ? translate(oneClick ? 'auth.federationNotSetUp' : 'auth.federationNotOffered')
      : state.reason === 'UNAVAILABLE'
        ? translate('auth.signInUnavailable')
        : failed
          ? translate('auth.federationFailed')
          : null;

  return (
    <form action={action} className="flex flex-col gap-6" noValidate>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{translate('auth.signInWithMunaxa')}</h1>
        <p className="text-muted-foreground text-sm">
          {translate(oneClick ? 'auth.signInWithMunaxaOneStep' : 'auth.signInWithMunaxaHint')}
        </p>
      </header>

      {message ? (
        <Alert tone={state.reason === 'NOT_OFFERED' ? 'info' : 'danger'} live="alert">
          {message}
        </Alert>
      ) : null}

      <input type="hidden" name="next" value={next} />

      {oneClick ? (
        <input type="hidden" name="munaxa" value="1" />
      ) : (
        <>
          <Field label={translate('auth.emailLabel')} required>
            <Input name="email" type="email" autoComplete="username" required autoFocus />
          </Field>

          <Field
            label={translate('auth.organisationLabel')}
            hint={translate('auth.organisationHint')}
            required
          >
            <Input
              name="tenant"
              autoComplete="organization"
              spellCheck={false}
              defaultValue={organisation}
              required
            />
          </Field>
        </>
      )}

      <Submit oneClick={oneClick} />

      {oneClick ? (
        // One click signs in to this Docs' own organisation. A customer Munaxa Control made in the
        // cloud (ADR-0027) is another organisation on the same Docs: it names itself here, and the
        // API signs it in with the cloud client for that organisation only.
        <Link
          className="text-sm underline"
          href={`/login/company?organisation=&next=${encodeURIComponent(next)}` as Route}
        >
          {translate('auth.signInToOtherOrganisation')}
        </Link>
      ) : null}

      <Link
        className="text-sm underline"
        href={`/login?password=1&next=${encodeURIComponent(next)}` as Route}
      >
        {translate('auth.signInWithPassword')}
      </Link>
    </form>
  );
}

function Submit({ oneClick }: { oneClick: boolean }): React.ReactNode {
  const translate = useTranslate();
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending
        ? translate('auth.signingIn')
        : translate(oneClick ? 'auth.signInWithMunaxaButton' : 'auth.federationContinue')}
    </Button>
  );
}
