import type { MessageKey } from '@edms/i18n';

/**
 * Turns the engine's record of why somebody was asked (`GROUP:qa-reviewers`, `ROLE:APPROVER@TENANT`,
 * `OWNER`) into words. The record is the engine's, kept for audit; the inbox shows a sentence.
 */
export function askedBecause(
  resolvedBy: string,
  translate: (key: MessageKey, values?: Readonly<Record<string, string | number>>) => string,
): string {
  const [kind = '', ...rest] = resolvedBy.split(':');
  const detail = rest.join(':');
  switch (kind) {
    case 'USER':
      return translate('approvals.reason.USER');
    case 'ROLE':
      return translate('approvals.reason.ROLE', { name: detail.split('@')[0] ?? detail });
    case 'DEPARTMENT':
      return translate(
        detail.endsWith(':managers')
          ? 'approvals.reason.DEPARTMENT_MANAGERS'
          : 'approvals.reason.DEPARTMENT',
      );
    case 'MANAGER_OF':
      return translate('approvals.reason.MANAGER_OF');
    case 'GROUP':
      return translate('approvals.reason.GROUP', { name: detail });
    case 'DOCUMENT_FIELD':
      return translate('approvals.reason.DOCUMENT_FIELD');
    case 'OWNER':
      return translate('approvals.reason.OWNER');
    default:
      return translate('approvals.reason.UNKNOWN');
  }
}
