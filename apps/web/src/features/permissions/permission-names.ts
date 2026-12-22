import type { MessageKey } from '@edms/i18n';

/** The catalogue key for a permission's plain name: `document:history:view` → `document_history_view`. */
export function permissionNameKey(permission: string): MessageKey {
  return `permissions.names.${permission.replace(/[:-]/g, '_')}` as MessageKey;
}

/** The catalogue key for an area's plain name: `legal-hold` → `permissions.areas.legal_hold`. */
export function permissionAreaKey(resource: string): MessageKey {
  return `permissions.areas.${resource.replace(/[:-]/g, '_')}` as MessageKey;
}
