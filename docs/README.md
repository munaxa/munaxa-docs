# Munaxa Docs — documentation index

**Purpose:** the entry point to every Munaxa Docs document.
**Audience:** everyone building or reviewing Munaxa Docs, human or AI.

This product's documents live here. Repository-wide rules live in
[`PLATFORM_ENGINEERING_STANDARDS.md`](https://github.com/tam2om/munaxa/blob/main/PLATFORM_ENGINEERING_STANDARDS.md); it lives in the
corporate repository and governs all five. This file is Munaxa Docs' own documentation index.
Where they disagree, the rulebook governs.

```text
docs/
├── README.md            THIS INDEX
├── architecture/        the binding Phase 0 blueprint (00–21) + adr/
├── operations/          the runbooks (Phase 18)
├── ui/                  how the web client is verified (Phase 5.2)
└── reports/             release packages and production evidence the runbooks cite
```

**`architecture/` says what a thing *is*; `operations/` says what somebody *does*.** The split
arrived in Phase 18, and it matters in both directions: an architecture document that accumulated
commands becomes a runbook nobody trusts, and a runbook that argues about topology is one nobody
finishes reading at three in the morning. `operations/` is also the one directory here that is
**edited** rather than superseded — a procedure that is out of date is worse than no procedure.

The code the architecture describes exists through Phase 15 — the platform foundation, the whole of
Administration, the per-tenant infrastructure the remaining phases are built on, the document library
that is the first thing to hold a customer's own content, the approval engine that moves a document
through it, the numbering engine that gives an approved document its permanent identifier, the
revision control that publishes what was approved and produces the next controlled version, the
preview pipeline that shows a controlled document without handing its bytes over, and the search
that finds a document by its number, its words and its people without ever disclosing one the
caller may not see, the read half of the audit trail — the timeline, the audit search, the
daily verification with its signed checkpoints, and the evidence bundle — and the deletion half:
one answer to what deleting a document reaches, the recycle bin, the retention schedule, the legal
hold that refuses regardless of permission, and the purge that destroys a record while its trail
survives it, and the delegation that lets one person decide another's approvals without the task
ever moving — a routing overlay whose trail names both people and the arrangement that authorised
them, and the notifications that finally tell people any of it happened: an inbox, an email, a
digest, quiet hours, a suppression when an address stops accepting mail, and one summary where a
sweep would otherwise have sent five hundred, the dashboard that composes all of it without owning
a row of it, and the permission model itself made real at last — ACL entries on the scope tree, the
walk over the materialised paths, deny winning at any level, a folder that can stop inheriting while
the administrators accountable for it still reach through, a list and its total that omit what the
caller may not see rather than hiding it, a screen that says which node decided and why, and a second
factor on the way in, and the reports that finally ask about the whole rather than about one record —
ten of them, each gated on the permission that already governs the surface it summarises and each
scoped by the caller's own reach, exported to CSV, to a real Excel format and to PDF through a
queued job that runs under the requester's reach rather than the consumer's absent one. Its map is
[`apps/api/src/modules/README.md`](../apps/api/src/modules/README.md), and each module carries
its own contract — what it owns, what it depends on, which core port it binds.

## 1. Architecture — the binding blueprint

Every later phase conforms to these or supersedes them with an ADR. Index:
[`architecture/README.md`](./architecture/README.md).

| # | Document | Scope |
| --- | --- | --- |
| 00 | [System Architecture](./architecture/00-system-architecture.md) | C4 context and containers; the system at a glance |
| 01 | [Monorepo & Folder Structure](./architecture/01-monorepo-and-folder-structure.md) | Where every file goes, and why |
| 02 | [Backend Architecture](./architecture/02-backend-architecture.md) | Clean Architecture layers, modules, ports, DI |
| 03 | [Domain Model](./architecture/03-domain-model.md) | Bounded contexts, aggregates, ubiquitous language |
| 04 | [Domain Relationships & ERD](./architecture/04-domain-relationships-and-erd.md) | Every relationship, with cardinality |
| 05 | [Database Design](./architecture/05-database-design.md) | Tables, keys, indexes, constraints, tenancy, soft delete |
| 06 | [Document Lifecycle](./architecture/06-document-lifecycle.md) | States, legal transitions, illegal transitions |
| 07 | [Workflow Architecture](./architecture/07-workflow-architecture.md) | The configurable approval engine |
| 08 | [Permission Model](./architecture/08-permission-model.md) | RBAC, inheritance, overrides, the permission matrix |
| 09 | [Numbering Architecture](./architecture/09-numbering-architecture.md) | Configurable, gapless, never-reused document numbers |
| 10 | [Revision Architecture](./architecture/10-revision-architecture.md) | Identity vs revision vs file; check-out/in, compare, restore |
| 11 | [Storage Architecture](./architecture/11-storage-architecture.md) | Provider-agnostic blob storage, dedupe, lifecycle |
| 12 | [Search Architecture](./architecture/12-search-architecture.md) | Metadata + full text + OCR, permission-filtered |
| 13 | [Audit Architecture](./architecture/13-audit-architecture.md) | Append-only, hash-chained, complete |
| 14 | [Preview Architecture](./architecture/14-preview-architecture.md) | Independent renderer plugins, derivative artefacts |
| 15 | [API Architecture](./architecture/15-api-architecture.md) | REST conventions, versioning, errors, pagination |
| 16 | [Frontend Architecture](./architecture/16-frontend-architecture.md) | App Router structure, feature modules, state, caching |
| 17 | [Security Architecture](./architecture/17-security-architecture.md) | AuthN/Z, uploads, encryption, OWASP posture |
| 18 | [Notification Architecture](./architecture/18-notification-architecture.md) | Email, in-app, digests, future push |
| 19 | [Performance & Scalability](./architecture/19-performance-and-scalability.md) | Millions of documents, thousands of users |
| 20 | [Deployment Architecture](./architecture/20-deployment-architecture.md) | Environments, topology, CI/CD, backup and DR |
| 21 | [SaaS Commercial Architecture](./architecture/21-saas-commercial-architecture.md) | Plans, entitlements, metering, provisioning, operator console |

### Decision records

Immutable. Supersede, never edit. [`architecture/adr/`](./architecture/adr/).

| ADR | Decision |
| --- | --- |
| [0001](./architecture/adr/0001-product-root-placement.md) | The product root is `edms/`, not `docs/` |
| [0002](./architecture/adr/0002-multi-tenant-isolation-model.md) | ~~Shared database, row-level tenant isolation, RLS backstop~~ — superseded by 0015 |
| [0003](./architecture/adr/0003-document-identity-revision-file-separation.md) | Document, revision and file are three separate things |
| [0004](./architecture/adr/0004-numbering-assigned-at-approval.md) | Numbers are reserved at submission, assigned at approval, never reused |
| [0005](./architecture/adr/0005-hierarchical-acl-with-deny-precedence.md) | Inherited ACLs on the scope tree, explicit deny wins |
| [0006](./architecture/adr/0006-declarative-workflow-engine.md) | Workflow definitions are versioned data, not code |
| [0007](./architecture/adr/0007-storage-port-and-content-addressing.md) | One storage port; blobs are content-addressed and deduplicated |
| [0008](./architecture/adr/0008-postgres-first-search.md) | PostgreSQL full-text first, behind a search port |
| [0009](./architecture/adr/0009-append-only-hash-chained-audit.md) | Audit is append-only and hash-chained |
| [0010](./architecture/adr/0010-soft-delete-and-retention.md) | Soft delete everywhere, purge only by retention policy |
| [0011](./architecture/adr/0011-transactional-outbox-for-async-work.md) | Async work is dispatched through a transactional outbox |
| [0012](./architecture/adr/0012-entitlements-as-data-enforced-centrally.md) | Plans and entitlements are data, enforced centrally, separate from permissions |
| [0013](./architecture/adr/0013-operator-console-as-separate-surface.md) | Cross-tenant operations live in a separate, fully audited console |
| [0014](./architecture/adr/0014-materialised-path-as-text.md) | The scope tree's ancestry is a materialised path stored as `text` |
| [0015](./architecture/adr/0015-database-per-tenant.md) | One database, storage location and search index per tenant; where each lives is a placement resolved through a registry |
| [0016](./architecture/adr/0016-inheritance-break-truncates-the-chain.md) | An inheritance break truncates the ACL chain, for both effects; the list predicate is regions |
| [0017](./architecture/adr/0017-electronic-signature-as-witnessed-attestation.md) | A signature is a witnessed 21 CFR Part 11 attestation over a revision's content digest, never a qualified signature |
| [0018](./architecture/adr/0018-machine-identity-as-a-delegated-subject.md) | A machine caller is bound to a person and acts as them, narrowed by scopes — never a principal of its own |
| [0019](./architecture/adr/0019-webhooks-are-not-notifications.md) | A webhook is its own delivery path; `NotificationChannel.WEBHOOK` is a value nothing uses |
| [0020](./architecture/adr/0020-key-management-and-rotation.md) | The deployment's secret store *is* the key management service; what the product owes is one key per purpose and a rotation each sealed value can survive |
| [0021](./architecture/adr/0021-multi-tenant-hosted-launch.md) | The hosted service launches multi-tenant: one deployment serves many customers, each in its own database; KEY-1 and D-1 are launch limitations; single-tenant deployments remain a future model |
| [0022](./architecture/adr/0022-hosted-platform-aws-ecs-fargate.md) | The hosted service runs on AWS, with Amazon ECS on AWS Fargate; Redis flavour, region, accounts and sizing remain open, and production remains NOT READY |
| [0023](./architecture/adr/0023-initial-aws-region-eu-central-1.md) | The initial hosted AWS region is `eu-central-1` (non-production in `1a`/`1b`), after `me-central-1` could not host the validation environment; nothing is provisioned there yet, the DR region stays open, and production remains NOT READY |
| [0024](./architecture/adr/0024-minimum-cost-first-customer-launch.md) | The first paying customers run on the minimum-cost launch architecture (about $102/month, estimated): separate Web, API and Spot scanner tasks with public IPs and no NAT, one ALB routing only `/api/v1/preview/stream*` to the API, Redis on the API task's loopback, Single-AZ `db.t4g.micro`; amends ADR-0022 for the launch; each component upgrades on its own trigger; production remains NOT READY |
| [0025](./architecture/adr/0025-production-email-amazon-ses-smtp.md) | Production email is Amazon SES through SMTP (STARTTLS on 587) in `eu-central-1`, permanently, with no code change: one send-only IAM user is the intentional long-lived-credential exception, only the derived SMTP password is stored, in the application secret; resolves ADR-0024 §2.9 without changing its architecture; production remains NOT READY |
| [0026](./architecture/adr/0026-subscription-enforcement-through-the-shared-licensing-contract.md) | Subscriptions are enforced through the shared `@munaxa/licensing` contract: one global guard (reads `READ`, everything else `WRITE`, `402` on refusal), atomic seat and storage limits under an advisory lock, `NONE` / `LICENSE_FILE` / `CONTROL_PLANE` sources, outages degrade and never widen; blocked on publishing `@munaxa/licensing@0.1.0` |
| [0027](./architecture/adr/0027-cloud-tenant-directory.md) | New cloud customers are made by Docs itself from Munaxa Control: a cloud tenant directory read without a restart (no secrets in it), a separate `docs-cloud-setup` task that creates, migrates and provisions each customer's own database, Munaxa sign-in per organisation (`org` claim checked) and a first administrator with no password |

## Maintaining this index

Adding a document means adding a row here in the same commit, and a row in the repository index
this index if it matters outside a single document. A document not linked
from an index is invisible.
