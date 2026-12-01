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
export default async function CompanySignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactNode> {
  const params = await searchParams;
  return (
    <CompanyForm
      next={safeDestination(params.next)}
      failed={params.failed === '1'}
      oneClick={(await federationOrganisation()) === 'optional'}
    />
  );
}
