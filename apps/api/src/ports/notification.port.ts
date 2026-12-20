import type { NotificationChannelKey } from '@edms/domain';

/**
 * Outbound notification.
 *
 * One port per capability, not per vendor: SMTP, a hosted mail API and the in-app writer are
 * three adapters of the same interface (`docs/architecture/18-notification-architecture.md`).
 * Rendering is the notification module's job; the adapter only delivers.
 */
export const NOTIFICATION_PORT = Symbol('NotificationPort');

export interface NotificationRecipient {
  /** Channel-specific address: an email address, a device token, a webhook URL. */
  readonly address: string;
  readonly displayName: string | null;
  readonly locale: string;
}

export interface NotificationMessage {
  /** Deterministic per (message, recipient, channel): delivery is at-least-once. */
  readonly idempotencyKey: string;
  readonly recipient: NotificationRecipient;
  readonly subject: string;
  readonly bodyText: string;
  readonly bodyHtml: string | null;
  /** Never carries document content or personal data beyond what the recipient may already see. */
  readonly metadata: Readonly<Record<string, string>>;
  /**
   * The company's own sender name and reply-to address, when its mail goes out through Munaxa's
   * sender because its own server could not take it (Settings > Company email, 20 Dec 2026).
   *
   * Only the *name* and the reply address change. The sending address stays the deployment's own,
   * because a company address sent through Munaxa's servers would fail that company's SPF and
   * DMARC and land in spam. Both values are validated when the administrator saves them: no line
   * breaks, no angle brackets, no quotes.
   */
  readonly sender?: { readonly displayName: string; readonly replyTo: string | null };
}

export interface DeliveryReceipt {
  readonly accepted: boolean;
  readonly providerMessageId: string | null;
  readonly failureReason: string | null;
  /** Set when the provider says a retry is pointless (hard bounce, suppression list). */
  readonly permanentFailure: boolean;
}

export interface NotificationPort {
  readonly channel: NotificationChannelKey;
  send(message: NotificationMessage): Promise<DeliveryReceipt>;
}
