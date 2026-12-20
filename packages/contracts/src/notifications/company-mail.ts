import { z } from 'zod';

/**
 * Settings > Company email (20 Dec 2026, owner decision; report `2026-12-20-docs-company-smtp`).
 *
 * A company administrator chooses whether Docs sends its notification emails from Munaxa's sender
 * (the default) or from the company's own mail server: SMTP with a username and password, or a
 * Microsoft 365 or Google mailbox the administrator signs in with.
 *
 * **The password is write-only.** It is in the save body and in nothing the API returns; the view
 * says only whether one is saved and when. Leaving it out of a save keeps the stored one.
 */

/** A display name for the From line. No line breaks, angle brackets, quotes or backslashes. */
const senderName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\r\n<>"\\@]+$/, 'A sender name cannot contain line breaks, quotes, @ or < >.');

/** An address as SMTP carries it: ASCII, no spaces, no angle brackets, no line breaks. */
export const mailAddressSchema = z
  .string()
  .trim()
  .max(254)
  .regex(/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/, {
    message: 'Enter an email address like name@yourcompany.com.',
  })
  .transform((value) => value.toLowerCase());

const hostName = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[A-Za-z0-9.-]+$/, 'Enter only the server name, like smtp.yourcompany.com.')
  .transform((value) => value.toLowerCase());

export const companyMailMethodSchema = z.enum(['SMTP', 'MICROSOFT', 'GOOGLE']);
export type CompanyMailMethodValue = z.infer<typeof companyMailMethodSchema>;

export const saveCompanyMailSchema = z.object({
  enabled: z.boolean(),
  method: companyMailMethodSchema,
  host: hostName.nullable().default(null),
  port: z
    .union([z.literal(587), z.literal(465)])
    .nullable()
    .default(null),
  security: z.enum(['STARTTLS', 'TLS']).nullable().default(null),
  username: z.string().trim().min(1).max(254).nullable().default(null),
  /** Absent or empty keeps the stored password. Never returned. */
  password: z.string().max(1024).optional(),
  fromName: senderName,
  fromAddress: mailAddressSchema.nullable().default(null),
  replyTo: mailAddressSchema.nullable().default(null),
  fallbackToMunaxa: z.boolean().default(true),
});

export type SaveCompanyMailBody = z.infer<typeof saveCompanyMailSchema>;

/** "Send test email": the settings as they are on the form (saved or not), and one recipient. */
export const testCompanyMailSchema = saveCompanyMailSchema.extend({ to: mailAddressSchema });
export type TestCompanyMailBody = z.infer<typeof testCompanyMailSchema>;

export const startCompanyMailSignInSchema = z.object({
  method: z.enum(['MICROSOFT', 'GOOGLE']),
});
export type StartCompanyMailSignInBody = z.infer<typeof startCompanyMailSignInSchema>;

export const completeCompanyMailSignInSchema = z.object({
  state: z.string().min(16).max(256),
  code: z.string().min(1).max(4096),
});
export type CompleteCompanyMailSignInBody = z.infer<typeof completeCompanyMailSignInSchema>;

export interface CompanyMailView {
  /** Which sending methods this deployment offers. A method that is off is shown as unavailable. */
  readonly available: {
    readonly smtp: boolean;
    readonly microsoft: boolean;
    readonly google: boolean;
  };
  /** Munaxa's own sender, used by default and as the fallback. */
  readonly munaxaFromAddress: string | null;
  readonly settings: {
    readonly enabled: boolean;
    readonly method: CompanyMailMethodValue;
    readonly host: string | null;
    readonly port: number | null;
    readonly security: 'STARTTLS' | 'TLS' | null;
    readonly username: string | null;
    /** Whether a password or sign-in is saved. The value itself is never sent. */
    readonly secretSaved: boolean;
    /** True when a saved secret can no longer be opened (the deployment's key changed). */
    readonly secretUnreadable: boolean;
    readonly secretSetAt: string | null;
    readonly connectedAccount: string | null;
    readonly fromName: string;
    readonly fromAddress: string | null;
    readonly replyTo: string | null;
    readonly fallbackToMunaxa: boolean;
  } | null;
  readonly status: {
    readonly lastSuccessAt: string | null;
    readonly lastFailureAt: string | null;
    readonly lastFailureReason: string | null;
    readonly lastFallbackAt: string | null;
    readonly pausedUntil: string | null;
    readonly consecutiveFailures: number;
  } | null;
}

export interface CompanyMailTestResult {
  readonly ok: boolean;
  /** The server's or provider's own words when it failed. Never contains the password. */
  readonly failureReason: string | null;
}

export interface CompanyMailSignInStart {
  /** Where to send the administrator's browser: Microsoft's or Google's own sign-in page. */
  readonly url: string;
}

export interface CompanyMailSignInResult {
  readonly account: string;
}
