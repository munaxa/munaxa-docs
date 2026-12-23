import type { NextRequest } from 'next/server';

import {
  abandonFederatedSignIn,
  completeFederatedSignIn,
  startFederatedSignIn,
} from '../../../../lib/auth';
import { safeDestination } from '../../../../lib/destination';

/**
 * Where Munaxa Identity (or the organisation's provider) sends the browser back to, and the value
 * of the API's `FEDERATION_REDIRECT_URI` (`<WEB_BASE_URL>/auth/federation/callback`).
 *
 * A provider error, a missing code or a browser that did not start this flow all end on the
 * company sign-in page with one message; which it was is in the API's log, not in the address bar.
 * Redirects are relative (`Location: /path`), so they never depend on the request's Host header.
 */
const seeOther = (path: string): Response =>
  new Response(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store' } });

const FAILED = '/login/company?failed=1';

export async function GET(request: NextRequest): Promise<Response> {
  const params = request.nextUrl.searchParams;
  const error = params.get('error');
  if (error !== null) {
    const abandoned = await abandonFederatedSignIn(params.get('state'));
    // One-step sign-in found no customer organisation for this person: this Docs' own one, once.
    // A second refusal ends on the failure page, because that flow is not one-step.
    if (error === 'access_denied' && abandoned.oneStep) {
      const started = await startFederatedSignIn({
        email: '',
        tenant: '',
        next: safeDestination(abandoned.next),
        internal: true,
      });
      if (started.ok) return seeOther(started.authorizationUrl);
    }
    return seeOther(FAILED);
  }
  const outcome = await completeFederatedSignIn({
    code: params.get('code'),
    state: params.get('state'),
  });
  return seeOther(outcome.ok ? safeDestination(outcome.next) : FAILED);
}
