import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { en } from '@edms/i18n';

import { federationOrganisation } from '../../../../lib/auth';
import { safeDestination } from '../../../../lib/destination';
import { CompanyForm } from './company-form';

export const metadata: Metadata = {
  title: `${en.auth.signInWithMunaxa} · ${en.app.name}`,
};

/**
 * Sign-in through Munaxa Identity (Identity ADR-0008). `?failed=1` after a refused callback. One
 * button when this Docs knows the organisation (owner, 1 Dec 2026: no organisation to type);
 * otherwise the address and the organisation, as before.
 */
/** PASSWORD_SIGN_IN, as the sign-in page reads it: the Docs password link only where it can work. */
const passwordSignIn = (): 'enabled' | 'disabled' | 'emergency' => {
  const value = process.env['PASSWORD_SIGN_IN'];
  if (value === 'enabled' || value === 'disabled' || value === 'emergency') return value;
  return process.env.NODE_ENV === 'production' ? 'disabled' : 'enabled';
};

export default async function CompanySignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactNode> {
  const params = await searchParams;
  // `?organisation=` (even empty) asks for the organisation instead of the one-click sign-in: how a
  // customer Munaxa Control made in the cloud reaches its own Docs (ADR-0027). Only a short name
  // is prefilled; anything else is dropped, and the API decides what the name means.
  const asked = params.organisation;
  const named = typeof asked === 'string';
  const organisation = named && /^[a-z0-9][a-z0-9-]{0,62}$/.test(asked) ? asked : '';
  return (
    <CompanyForm
      next={safeDestination(params.next)}
      failed={params.failed === '1'}
      oneClick={!named && (await federationOrganisation()) === 'optional'}
      organisation={organisation}
      passwordLink={passwordSignIn() !== 'disabled'}
    />
  );
}
