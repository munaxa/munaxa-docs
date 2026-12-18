-- Only where `docs-cloud-setup` runs (ADR-0027): the schema owner may create a customer's database.
-- Applied once per cluster, as the cluster administrator, after cluster/01-roles.sql. Not in cluster/, so local Docker Compose does not apply it.
--
-- CREATEDB and nothing more: not SUPERUSER, not CREATEROLE, not BYPASSRLS. A database edms_owner
-- creates is owned by edms_owner, which is what the migration runner expects. On-premise
-- installations and catalogue-only deployments do not apply this file.
ALTER ROLE edms_owner CREATEDB;
