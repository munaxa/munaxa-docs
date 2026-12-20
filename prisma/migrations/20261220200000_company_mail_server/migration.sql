-- A company's own outgoing mail server for Docs notifications — 20 Dec 2026, owner decision
-- (report `2026-12-20-docs-company-smtp`).
--
-- One row per tenant at most. No row, or `enabled = false`, keeps today's behaviour: mail goes out
-- from Munaxa's sender. The secret column holds only AES-256-GCM sealed values; the plaintext never
-- reaches the database. Row-level security is added by `infra/sql/post-migrate/01-tenant-isolation.sql`,
-- which covers every table with a `tenant_id` column.

-- CreateTable
CREATE TABLE "company_mail_server" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "method" TEXT NOT NULL,
    "host" TEXT,
    "port" INTEGER,
    "security" TEXT,
    "username" TEXT,
    "secret_sealed" TEXT,
    "secret_set_at" TIMESTAMPTZ(6),
    "connected_account" TEXT,
    "from_name" TEXT NOT NULL,
    "from_address" TEXT,
    "reply_to" TEXT,
    "fallback_to_munaxa" BOOLEAN NOT NULL DEFAULT true,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "paused_until" TIMESTAMPTZ(6),
    "last_success_at" TIMESTAMPTZ(6),
    "last_failure_at" TIMESTAMPTZ(6),
    "last_failure_reason" TEXT,
    "last_fallback_at" TIMESTAMPTZ(6),
    "oauth_method" TEXT,
    "oauth_state_hash" TEXT,
    "oauth_verifier_sealed" TEXT,
    "oauth_started_by" UUID,
    "oauth_expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "company_mail_server_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ck_company_mail_server_method" CHECK ("method" IN ('SMTP', 'MICROSOFT', 'GOOGLE')),
    CONSTRAINT "ck_company_mail_server_security" CHECK ("security" IS NULL OR "security" IN ('STARTTLS', 'TLS')),
    CONSTRAINT "ck_company_mail_server_port" CHECK ("port" IS NULL OR "port" IN (465, 587))
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_company_mail_server_tenant" ON "company_mail_server"("tenant_id");

-- AddForeignKey
ALTER TABLE "company_mail_server" ADD CONSTRAINT "company_mail_server_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
