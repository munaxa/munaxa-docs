-- The cloud tenant directory (ADR-0027, 17 Dec 2026).
--
-- One small database beside the tenant databases, holding one row per customer that Munaxa
-- Control's "New customer" asked this deployment to make. The API reads it (as `edms_app`) to learn
-- tenants without a restart; `docs-cloud-setup` writes it (as `edms_owner`). It holds no connection
-- string and no secret: every placement is derived from the catalogue's templates and the slug.
--
-- Idempotent: applied by `docs-cloud-setup` at start-up, before it reads or writes a row.

CREATE TABLE IF NOT EXISTS docs_cloud_tenant (
  id             uuid         PRIMARY KEY,
  slug           varchar(48)  NOT NULL UNIQUE,
  name           varchar(200) NOT NULL,
  -- The customer's Munaxa Identity organisation key: who may sign in (the id token's `org`).
  organisation   varchar(64)  NOT NULL UNIQUE,
  -- Control's request id: a retry of the same request finds its own row.
  onboarding_id  uuid         NOT NULL UNIQUE,
  -- PROVISIONING until the database is migrated and the tenant provisioned; only ACTIVE is served.
  status         varchar(16)  NOT NULL DEFAULT 'PROVISIONING',
  -- Set before this row's database is created: a database that exists without it was not made for
  -- this customer, and is never reused (review M-1).
  database_claimed boolean    NOT NULL DEFAULT false,
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_at     timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT docs_cloud_tenant_status CHECK (status IN ('PROVISIONING', 'ACTIVE', 'CLOSED')),
  CONSTRAINT docs_cloud_tenant_slug CHECK (slug ~ '^[a-z][a-z0-9-]{1,47}$'),
  CONSTRAINT docs_cloud_tenant_organisation CHECK (organisation ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$')
);

-- A directory made before the claim column existed gets it here (re-review I-A).
ALTER TABLE docs_cloud_tenant ADD COLUMN IF NOT EXISTS database_claimed boolean NOT NULL DEFAULT false;

REVOKE ALL ON docs_cloud_tenant FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'edms_app') THEN
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO edms_app', current_database());
    GRANT USAGE ON SCHEMA public TO edms_app;
    -- Read only: the API learns tenants here and can change none.
    GRANT SELECT ON docs_cloud_tenant TO edms_app;
  END IF;
END
$$;
