'use server';

import {
  type CompanyMailSignInResult,
  type CompanyMailSignInStart,
  type CompanyMailTestResult,
  completeCompanyMailSignInSchema,
  saveCompanyMailSchema,
  startCompanyMailSignInSchema,
  testCompanyMailSchema,
} from '@edms/contracts';

import type { ActionResult } from '../../lib/admin/action-result';
import { adminWrite } from '../../lib/admin/api';
import { validated } from '../../lib/admin/validated';

/**
 * Settings > Company email (20 Dec 2026). Server actions, like every write in this product, so the
 * access token stays in its `httpOnly` cookie. The password passes through here once, to the API,
 * and is never sent back to the browser.
 */

export async function saveCompanyEmail(input: unknown): Promise<ActionResult> {
  return validated(saveCompanyMailSchema, input, (body) =>
    adminWrite({ path: '/admin/company-email', method: 'PUT', body }),
  );
}

export async function testCompanyEmail(
  input: unknown,
): Promise<ActionResult<CompanyMailTestResult>> {
  return validated(testCompanyMailSchema, input, (body) =>
    adminWrite<CompanyMailTestResult>({ path: '/admin/company-email/test', method: 'POST', body }),
  );
}

export async function startCompanyEmailSignIn(
  input: unknown,
): Promise<ActionResult<CompanyMailSignInStart>> {
  return validated(startCompanyMailSignInSchema, input, (body) =>
    adminWrite<CompanyMailSignInStart>({
      path: '/admin/company-email/sign-in',
      method: 'POST',
      body,
    }),
  );
}

export async function completeCompanyEmailSignIn(
  input: unknown,
): Promise<ActionResult<CompanyMailSignInResult>> {
  return validated(completeCompanyMailSignInSchema, input, (body) =>
    adminWrite<CompanyMailSignInResult>({
      path: '/admin/company-email/sign-in/complete',
      method: 'POST',
      body,
    }),
  );
}

export async function disconnectCompanyEmail(): Promise<ActionResult> {
  return adminWrite({ path: '/admin/company-email/connection', method: 'DELETE' });
}
