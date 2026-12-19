-- The working roles start useful — 19 Dec 2026, owner decision after the new-customer walkthrough
-- (finding C-1, report `2026-12-19-docs-new-customer-walkthrough`).
--
-- ## What was broken
--
-- The seed gave `AUTHOR`, `APPROVER`, `READER` and `LIBRARY_MANAGER` almost nothing tenant-wide,
-- because `08-permission-model.md` §6 marks their cells `S` ("only where granted on a node"). But
-- there was no screen to grant on a library or folder, and `RbacGuard` ignored node grants anyway,
-- so a new organisation's authors and approvers could open no document at all.
--
-- ## What this does
--
-- Same shape as `20261126120000_approver_decision_keys`: the seed change reaches new tenants, this
-- reaches existing ones. Bounded by `key` on system roles, deleted roles skipped, nothing removed,
-- idempotent through `ON CONFLICT`. A tenant that already edited these roles keeps its edits and
-- gains only the keys below. `document:delete` is deliberately not granted (the use case does not
-- limit deletion to the author's own draft).
--
-- Holders are re-evaluated at their next request through `permission_version`, as
-- `RoleAdminService.update` does; the web refreshes the session for them.

WITH wanted (role_key, permission) AS (
  VALUES
    ('LIBRARY_MANAGER', 'document:view'),
    ('LIBRARY_MANAGER', 'document:download'),
    ('LIBRARY_MANAGER', 'document:print'),
    ('LIBRARY_MANAGER', 'document:history:view'),
    ('LIBRARY_MANAGER', 'library:view'),
    ('AUTHOR', 'document:view'),
    ('AUTHOR', 'document:download'),
    ('AUTHOR', 'document:print'),
    ('AUTHOR', 'document:history:view'),
    ('AUTHOR', 'library:view'),
    ('AUTHOR', 'document:create'),
    ('AUTHOR', 'document:edit'),
    ('AUTHOR', 'document:submit'),
    ('AUTHOR', 'document:checkout'),
    ('AUTHOR', 'document:checkin'),
    ('APPROVER', 'document:view'),
    ('APPROVER', 'document:download'),
    ('APPROVER', 'document:print'),
    ('APPROVER', 'document:history:view'),
    ('APPROVER', 'library:view'),
    ('READER', 'document:view'),
    ('READER', 'document:download'),
    ('READER', 'document:print'),
    ('READER', 'document:history:view'),
    ('READER', 'library:view')
),
granted AS (
  INSERT INTO role_permission (tenant_id, role_id, permission)
  SELECT r.tenant_id, r.id, w.permission
  FROM role r
  JOIN wanted w ON w.role_key = r.key
  WHERE r.is_system = true
    AND r.deleted_at IS NULL
  ON CONFLICT (role_id, permission) DO NOTHING
  RETURNING role_id
)
UPDATE "user" u
SET permission_version = permission_version + 1
WHERE u.deleted_at IS NULL
  AND EXISTS (
    SELECT 1
    FROM user_role ur
    JOIN granted g ON g.role_id = ur.role_id
    WHERE ur.user_id = u.id
  );
