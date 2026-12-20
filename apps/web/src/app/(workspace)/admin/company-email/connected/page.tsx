import type { ReactNode } from 'react';

import { Permission } from '@edms/domain';

import { CompanyEmailSignInReturn } from '../../../../../features/company-email/sign-in-return';
import { AdminForbidden } from '../../../../../features/admin-shared';
import { adminAccess } from '../../../../../lib/admin/api';

/**
 * Where Microsoft or Google send the administrator back after "Sign in with …".
 *
 * The page itself does nothing with the code: it hands the code and the state to the API through a
 * server action, as the signed-in administrator, and the API checks that the state is one this
 * administrator started in the last ten minutes and has not been used. A link opened by anyone
 * else, or twice, is refused there.
 */
export default async function CompanyEmailConnectedPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactNode> {
  const access = await adminAccess(Permission.SETTINGS_MANAGE);
  if (!access.granted) {
    return <AdminForbidden />;
  }
  const params = await searchParams;
  const pick = (key: string): string | null =>
    typeof params[key] === 'string' ? params[key] : null;
  return (
    <CompanyEmailSignInReturn
      code={pick('code')}
      state={pick('state')}
      providerError={pick('error_description') ?? pick('error')}
    />
  );
}
