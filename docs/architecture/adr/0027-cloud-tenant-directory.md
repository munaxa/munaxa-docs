# ADR-0027 — New cloud customers are made by Docs itself, from Munaxa Control

- **Status:** Accepted (owner, 17 Dec 2026: "Build it now", then "always choose the best practice")
- **Date:** 2026-12-17
- **Builds on:** [ADR-0015](./0015-database-per-tenant.md) (one database per tenant),
  [ADR-0021](./0021-multi-tenant-hosted-launch.md) (the hosted launch and its D-1 restart limit),
  [ADR-0026](./0026-subscription-enforcement-through-the-shared-licensing-contract.md) (Control is
  the licensing authority). It lifts ADR-0021's D-1 for customers Control makes; the catalogue and
  its restart stay for everything else.

## Context

Munaxa Control's "New customer" asks each product to make the customer's space. School and Work do
it themselves (they poll Control, make the organisation and the first administrator, report the
tenant id). Docs could not: a tenant needed its own database, a catalogue entry, a migration run, an
API restart and a provisioning run with a password typed by an operator (ADR-0021 §2, five steps).

## Decision

1. **A cloud tenant directory** (`infra/sql/directory/01-directory.sql`): one small database, one
   row per customer Control made: id, short name, name, Identity organisation, Control's request
   id and status (`PROVISIONING`, `ACTIVE`, `CLOSED`). It holds **no connection string and no
   secret**: every placement is derived from the catalogue's own `defaults` templates and the slug,
   through the same `resolveCatalogue`, so the isolation checks are unchanged.
2. **The API reads it without a restart** (`TENANT_DIRECTORY_URL`, as `edms_app`, read only).
   `DirectoryTenantRegistry` serves the catalogue first (a directory row can never take a catalogue
   slug or id), caches 30 s, re-reads an unknown slug at most every 5 s, and keeps the last good
   answer for at most 5 minutes when the directory is down, then serves the catalogue alone. A row
   that cannot be placed beside the others is left out on its own. The API serves only `ACTIVE`
   rows.
3. **A separate task makes the customer** (`node apps/api/dist/cloud-setup.js`, the API image, one
   long-running copy, `DOCS_CLOUD_SETUP=enabled`). Every 30 s it asks Control, then: Identity
   organisation, directory row `PROVISIONING` (never a catalogue tenant's short name, nor one whose
   database would be the directory's, the cluster's own or a catalogue tenant's), `CREATE DATABASE`
   (only after the row has claimed the name; a database that exists without that claim is refused
   as `DATABASE_EXISTS`) (as `edms_owner` with `CREATEDB`,
   `infra/sql/cloud-setup/01-createdb.sql`), `migrate-tenants.mjs` for that one database, the real
   `ProvisioningService`, row `ACTIVE`, Identity invitation, report to Control. Each step finds what
   an earlier pass made, so a crash is resumed. It holds what ADR-0021 §3 keeps out of the API: the
   owner credential and the directory's owner; the API holds neither.
4. **Sign-in is Munaxa only, per organisation.** The directory tenants share Docs' cloud client
   (`MUNAXA_SIGN_IN_CLOUD_CLIENT`, Identity organisation `*`). Docs names the tenant's organisation
   on the way out (`organization=`), keeps it with the flow, and refuses an ID token whose `org` is
   not that organisation, or a flow whose tenant's organisation changed meanwhile
   (`ORGANISATION_MISMATCH`, audited). A cloud-client flow without an organisation is refused. Without this check a person of another customer whose
   address matched an account here could sign in.
5. **The first administrator has no password.** `ProvisioningService` accepts `adminPassword: null`;
   the account is bound to the person's Munaxa account at their first sign-in, by the address
   Identity has checked (`email_verified`). Identity's invitation lets them choose their own
   password there. No password is ever typed, stored or logged by Docs.

## Consequences

- Control can show Docs as "made for the customer" (`CLOUD_SETUP_READY`), like School and Work.
- New settings, all off by default: `TENANT_DIRECTORY_URL`, `TENANT_DIRECTORY_SERVES` (task only),
  `MUNAXA_SIGN_IN_CLOUD_CLIENT`; for the task `DOCS_CLOUD_SETUP`, `DOCS_CLOUD_SETUP_DIRECTORY_URL`,
  `DOCS_CLOUD_SETUP_ADMIN_URL`, `DOCS_CLOUD_SETUP_MIGRATION_URL_TEMPLATE`.
- Hosted deployments keep no second copy of a database password (18 Dec 2026): the API may give the
  directory as `TENANT_DIRECTORY_DATABASE` (reached with `DATABASE_URL`'s own role) and the
  customers' databases as `TENANT_CLOUD_DATABASE_TEMPLATE` (for example `edms_cloud_{slug}`), which
  fills the catalogue's missing `defaults` from the deployment's own roles and bucket; the task
  then makes its three URLs from the owner's `DATABASE_MIGRATION_URL`. The cloud client's secret
  may come in its own setting, `MUNAXA_SIGN_IN_CLIENT_SECRETS_CLOUD`. A database the task creates
  is closed to `PUBLIC` (no `CONNECT`, no `TEMPORARY`) and opened to `edms_app` and, where it
  exists, `edms_backup` only.
- Identity must list the Docs cloud client in `IDENTITY_OIDC_ORGANISATION_CLIENTS` and
  `IDENTITY_OIDC_INVITE_CLIENTS`.
- Codes reported to Control: `INVALID_REQUEST`, `ORGANISATION_TAKEN`, `ORGANISATION_RESERVED`,
  `APPROVAL_REFUSED`, `IDENTITY_REFUSED`, `SLUG_TAKEN`, `ORGANISATION_HAS_DOCS`, `TENANT_CLOSED`,
  `DATABASE_EXISTS`, `MIGRATION_FAILED`, `PROVISIONING_FAILED`, `SETUP_UNAVAILABLE`.
- ADR-0021 §4 (one database down fails readiness for all) and §5 (connections per tenant) apply to
  directory tenants too and grow with them; both remain open as that ADR says.
- The task holds the owner credential with CREATEDB: its network should reach only PostgreSQL,
  Identity and Control (security review L-6; set in the platform's security groups).
- Closing a customer is still an operator act: set the row `CLOSED` (it stops being served within
  30 seconds, and within 5 minutes if the directory cannot be read);
  dropping the database is a separate, deliberate step.

## Addendum, 20 December 2026: deleting a cancelled customer's data

Munaxa's terms keep a cancelled customer's data export-only for 90 days, then delete it. Munaxa
Control keeps the clock and sends the reminder emails; when the date passes it lists the deletion
for this deployment (`GET /api/v1/products/docs/deletions`), and `docs-cloud-setup` carries it out
(`apps/api/src/cloud-setup/docs-cloud-deletion.ts`) for a tenant it made itself:

1. the directory row turns `CLOSED`: the registry stops serving the tenant, and every API and
   worker process lets go of its database pools within a minute (`TenantDatabase.reap`, every
   30 seconds);
2. every object under the tenant's storage prefix is erased, **every version** included, since the
   document bucket is versioned and keeps the newest noncurrent versions without an end date
   (`PrefixEraser`, only reachable from this task, never from a request);
3. after three minutes the tenant's database is dropped, without `FORCE`: a database still in use
   is tried again on the next pass (and reported to Control as `DATABASE_IN_USE` once, after ten);
   the search index is in that database;
4. storage is erased once more, the directory row is deleted (no name, short name or organisation
   is kept), and Control is told `done`.

A tenant the catalogue names, a short name whose database is reserved, or an `ACTIVE` row that never
claimed its database is refused and never touched. Database backups expire on their own schedule
(35 days in production), as the terms say. The task's role needs `s3:ListBucketVersions` and
`s3:DeleteObjectVersion` on the document bucket besides its existing rights.
