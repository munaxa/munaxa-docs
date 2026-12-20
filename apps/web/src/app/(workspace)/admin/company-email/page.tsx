import type { ReactNode } from 'react';

import type { CompanyMailView } from '@edms/contracts';
import { Permission } from '@edms/domain';

import { CompanyEmailScreen } from '../../../../features/company-email/company-email-screen';
import { AdminForbidden } from '../../../../features/admin-shared';
import { adminAccess, adminGet } from '../../../../lib/admin/api';

/**
 * Settings > Company email (20 Dec 2026): which server sends this company's notification emails.
 * Behind `settings:manage`, which only the company's Tenant admin holds.
 */
export default async function CompanyEmailPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactNode> {
  const access = await adminAccess(Permission.SETTINGS_MANAGE);
  if (!access.granted) {
    return <AdminForbidden />;
  }
  const [view, params] = await Promise.all([
    adminGet<CompanyMailView>('/admin/company-email'),
    searchParams,
  ]);
  const connected = typeof params['connected'] === 'string' ? params['connected'] : null;
  return <CompanyEmailScreen view={view} justConnected={connected} />;
}
