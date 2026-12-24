# Deployment

**Purpose:** building the images, migrating every tenant, releasing, and going back.
**Audience:** release engineers.

## 1. What a release is

A release is **the images built from one commit, every tenant database migrated, then a rolling
replacement**. The order is not negotiable and the reason is 20 §4's expand → migrate → contract
rule: old and new code coexist during a rolling deploy, so the schema has to be compatible with
both, which means the migration goes first and every migration is additive until the release after
the one that stopped using the old shape.

```bash
# 1. The images. One commit, four targets, one tag. `migrate` is the one-off migration image (DC-01).
export TAG="$(git rev-parse --short HEAD)"
for target in api web worker migrate; do
  docker build --target "$target" \
    --secret id=npmrc,src="$HOME/.npmrc" \
    -t "munaxa-docs-$target:$TAG" .
done

# 2. Every tenant database, using the same runner and the same tenant list the API reads — from the
#    operator catalogue, which adds the owner (migration) URLs the running API never holds (ADR-0021 §3).
#    In the migration image of the same commit (read-only, no capabilities, uid 1000):
docker run --rm --read-only --cap-drop ALL \
  -v /etc/munaxa/operator-catalogue.json:/run/catalogue.json:ro -e TENANT_CATALOGUE_PATH=/run/catalogue.json \
  "munaxa-docs-migrate:$TAG"
#    or, equivalently, from a checkout at the release commit after `pnpm install --frozen-lockfile`:
#    TENANT_CATALOGUE_PATH=/etc/munaxa/operator-catalogue.json node scripts/migrate-tenants.mjs

# 3. The rolling replacement, in this order.
#    Workers first: they drain, and a worker running old code against a migrated schema is the
#    case expand-only migrations exist for. API second. Web last, because it calls the API.
```

`--secret` rather than `--build-arg` for the registry token: a build argument is recorded in the
image's history and readable by anybody who can run `docker history`, which is the ordinary way a
token leaks.

**Step 2 runs in the migration image (DC-01).** Until November 2026 it could only run from a checkout:
the runner shelled out to `pnpm exec prisma`, and the runtime images carry neither pnpm nor a shell,
so the hosted Docs had no way to migrate at all. The runner now starts the Prisma CLI by its own path
(`scripts/migration-support.mjs`), and the `migrate` target of ./Dockerfile carries exactly what
migrating needs: the same `node_modules` the API was built with (Prisma CLI, the generated client, and
the `linux-musl-openssl-3.0.x` schema engine its Alpine runtime asks for), `prisma/`, `infra/sql/` and the three
migration scripts, on the same no-shell runtime base as the API. A checkout at the release commit
still works and runs the same file. [§2a](#2a-the-migration-image-and-the-hosted-docs-migrate-task)
is the procedure for the shared AWS hosting.

**The worker image starts, prints one line and exits 0.** Every consumer this product has runs in
the API process, gated on `QUEUE_CONSUMERS_ENABLED`, and `apps/worker/src/main.ts` exists as the
seam for the day that changes rather than as a consumer today. So step 3's "workers first, they
drain" is describing a process that currently drains nothing, and an orchestrator that expects a
long-running container will read the clean exit as a crash loop. Until that seam is composed, deploy
the worker image only if you have set `QUEUE_CONSUMERS_ENABLED=false` on the API — and know that in
that configuration nothing consumes the queues at all. The ordinary deployment is API and web.

**The full order for a production release**, with what the RC's final production-readiness gate
added (`docs/reports/release-candidate-final-validation.md`):

1. **Back up** every tenant database and the object store, immediately before the migration
   ([backup-and-restore.md](./backup-and-restore.md)). A rollback is new images, not a reversed
   migration (§6), so this backup is what a failed release falls back to.
2. **Drain client traffic**, when the release requires it. **The release that introduces the
   PostgreSQL idempotency claim (D-20) does.** Before it, `Idempotency-Key` replay records lived in
   Redis. After it they live in each tenant's `idempotency_key` table, and the Redis records are not
   imported. A request that completed before the upgrade and is retried under the same key after it
   is **performed again**. Stop new client writes and let in-flight retries settle before the
   migration. Exposure ends 24 hours after the last pre-upgrade request, the old replay window.
   Releases after that one need no drain for this reason.
3. **Migrate** every tenant database (step 2 above), and read its exit status: `0` migrated and
   verified, `1` a migration failed (stop the release), `2` a configuration error (nothing touched).
4. **Deploy the malware scanner first, then probe it.** `node infra/antivirus/probe.mjs <AV_ICAP_URL>`
   must exit 0 before an API instance that uses it takes traffic (§3.2).
5. **Deploy the API**, then the web (step 3 above). The worker image only as described below.
6. **Verify health.** `/api/health/ready` answers 200 on every instance, and `/api/health` shows
   `antivirus: UP`.
7. **Smoke test** before reopening traffic: sign in, upload and file a document, download it,
   search for it, and confirm the audit chain verifies.
8. **Rollback** is §6: the previous images against the migrated schema. This release's migrations
   are additive or relaxing, and the previous build does not read the new idempotency columns.
   **Rolling back below the D-3 antivirus fix is prohibited:** such a build has no real scanning
   (every upload is recorded `SKIPPED`). Permitted targets and the database rule (never restore over
   the live database) are in the go-live runbook §20.

**No image carries LibreOffice or Tesseract.** `OFFICE_DRIVER=LIBREOFFICE` and
`OCR_DRIVER=TESSERACT` call binaries by a configured path, and the code that calls them runs in the
API process, whose image has neither and refuses at boot if configured for them. The worker's former
`WITH_LIBREOFFICE` and `WITH_TESSERACT` build arguments were removed on 20 Nov 2026 with its Debian
runtime: they installed the binaries into an image that never called them. A deployment that needs
an engine needs a separate image target, built on the same pinned Alpine base and passing the same
verify and HIGH/CRITICAL scan gate, plus the API or worker composition that calls it.

`OCR_DRIVER=TESSERACT_WASM` (since 25 Dec 2026) needs no such image: it runs Tesseract compiled to
WebAssembly from the `tesseract.js` and `@tesseract.js-data/ara`/`eng` npm packages the lockfile
pins, in a child process that inherits none of the API's environment, with a pixel cap (25 million) checked
before the engine starts. The API image ships it; the hosted Docs runs it.

## 2. The order the migration runner enforces, and why it fails loudly

`scripts/migrate-tenants.mjs` applies, per tenant, in this order: the per-database grants, the
Prisma migrations, then the post-migration SQL. It stops on the first tenant that fails and **names
it**, and every step is idempotent, so the re-run continues rather than restarting.

That is deliberate and it is the opposite of the usual instinct. A runner that carried on past a
failure would leave a release in which some customers' databases match the code and some do not,
which is 20 §4's own worst case — "half the customers running against a schema the code no longer
matches is worse than none of them migrated".

The post-migration SQL is where row-level security is applied, and it **discovers** the tables it
protects rather than listing them: every table in `public` with a `tenant_id` column gets `FORCE ROW
LEVEL SECURITY` and the `tenant_isolation` policy, and the script raises rather than finishing if it
finds one without. A phase that adds a tenant-scoped table therefore gets isolation without
remembering to ask for it.

Every tenant ends with `prisma migrate status`, which must agree that nothing is pending or failed
before the runner counts the tenant as migrated. A failed migration stays recorded as failed in
`_prisma_migrations`, and every later run refuses with `P3009` until an operator resolves it — the
runner never resets a database, never runs `db push`, `migrate dev` or `migrate resolve`, and never
rewrites history.

**One run per tenant database at a time — enforced, not just asked for (L-1).** Before it reads or
changes anything in a tenant database, the runner takes that database's **migration lock** and holds
it until the tenant's last step (`migrate status`) has passed:

- The lock is a PostgreSQL session-level advisory lock, `pg_try_advisory_lock(1297436248,
  1145915719)` (the ASCII of `MUNX`, `DMIG`), on a dedicated connection named
  `munaxa-docs-migrate-lock`. Advisory locks are per database, so it is one lock per tenant database.
  It is a different key from the one Prisma takes around `migrate deploy`, which still happens inside
  it. An operator sees it in `pg_locks` (`locktype = 'advisory' AND classid = 1297436248 AND objid =
  1145915719 AND objsubid = 2`).
- **A second run waits, then gives up without touching anything.** It retries for
  `MIGRATION_LOCK_TIMEOUT_SECONDS` (default `120`, `0` to `3600`; anything else is exit `2`), then
  exits **`3`**, naming the backend that holds the lock. Nothing was read or changed in that tenant's
  database; with a catalogue, earlier tenants are migrated. Wait for the other run to finish, then run
  again.
- **It fails closed.** A database that cannot be reached, or credentials it refuses, fail the run
  (exit `1`, `P1001`/`P1000` named) before the first step; the runner never carries on unlocked.
- **Every SQL step proves the lock in its own transaction.** The per-database SQL, the opening and
  closing of the post-migration run record and every post-migration file start with a check that
  the run's own lock session still holds the lock, so a step that starts after the lock was lost
  commits nothing. The check is made once, at the start of the step's transaction: a lock session
  that dies while a step is running does not undo that step, and `prisma migrate deploy` (which
  holds Prisma's own advisory lock) is not checked this way. A heartbeat (every 5 s; a check that
  does not answer within 10 s counts as lost) notices a lost lock session, stops a running SQL
  step, lets a running `migrate deploy` finish rather than leave a half-applied migration, and
  fails the run (exit `1`, "the migration lock was lost").
- **Released on every path.** The runner unlocks after the last step, success or failure. SIGTERM or
  SIGINT stops the running step's process group (the Prisma CLI and its schema engine), waits for it
  to exit, then releases the lock and exits `1`; the lock is also released by PostgreSQL whenever the
  session ends, so a killed task cannot leave it held.
- `scripts/apply-post-migrate.mjs` run on its own (`pnpm db:post-migrate`, the DR rehearsal) takes
  the same lock itself. `MIGRATION_LOCK_BACKEND_PID` is internal to the runner (it tells the nested
  post-migration step which session holds the run's lock); never set it by hand, since a
  post-migration run given another run's backend would take no lock of its own.

Only runners of this release onward take the lock: an image built before it does not, so the
procedure still runs one `docs-migrate` at a time.

**The application role never has write on Prisma's history (L-2).** The gate below trusts
`_prisma_migrations`, so `edms_app` may only read it. No default privilege hands new tables to the
application (infra/sql/database/01-grants.sql withdraws the one earlier releases set, and the write
on an existing history, before every migration); the post-migration SQL grants the application its
tables and takes the write on the history back in the same transaction as each file, so no other
session ever sees it.

Output is streamed as each command produces it (L-6), so a long or stuck `migrate deploy` is visible
in the log while it runs. No connection string or password is ever printed: every line is redacted
before it is written, a very long line is written in pieces cut only where no secret or URL can
straddle the cut, and a run of characters without whitespace too long to hold is withheld rather than
split.

**The API and provisioning refuse an unmigrated database.** `provision.js` checks the tenant's
database first and exits `3` (nothing written) unless every migration this build carries is applied,
none is failed, the post-migration SQL completed after the last migration with no newer run left
unfinished, some completed run applied this build's version of every file (the run record in
`munaxa_meta.post_migrate_run`, infra/sql/README.md), and every
tenant-scoped table has forced row-level security; it exits `4` when the tenant is already provisioned. The API runs the same check before it listens
and exits non-zero on a reachable database that fails it, so it never becomes healthy against an
unmigrated schema. A database *ahead* of the build (the rollback in §6) passes.

## 2a. The migration image and the hosted `docs-migrate` task

The shared AWS hosting (munaxa-platform `infra/aws/stack/docs.tf`) registers three one-off Docs
tasks, run in this order and never as services:

| Order | Task | Image | Database role | Reads |
| --- | --- | --- | --- | --- |
| 1 | `docs-db-admin` | PostgreSQL | RDS master | cluster roles, the tenant database |
| 2 | `docs-migrate` | `munaxa-docs/migrate` | `edms_owner` | `<env>/docs-migrate` → `DATABASE_MIGRATION_URL` |
| 3 | `docs-provision` | `munaxa-docs/api` | `edms_app` | `<env>/docs-api`, `<env>/docs-provision/<slug>` |

Then the `docs-api` service, which refuses to start until step 2 has finished.

**A release, step by step.**

1. Tag `image/<full sha>` on a reviewed `main` commit. `publish-images.yml` builds `api`, `web`,
   `migrate` and the scanner from that one commit, pushes them to ECR by digest, and runs the release
   smoke — which migrates with the published `migrate` digest — on the pulled digests.
2. Record the pair from the run summary: `munaxa-docs/api@sha256:…` and
   `munaxa-docs/migrate@sha256:…`. **They are a pair.** Both carry the same
   `org.opencontainers.image.revision` label and the same `<short>` and `sha-<full>` tags; an operator
   finds the migration image for any API release by that revision
   (`aws ecr describe-images --repository-name munaxa-docs/migrate --image-ids imageTag=sha-<full>`).
   Never pair an API digest with a migration digest of another revision.
3. **First apply: the migration image only.** In one reviewed pull request, pin the new
   `images.docs_migrate` and leave `images.docs_api` at the digest that is serving now, then apply.
   This registers the new `docs-migrate` task definition and nothing else. Do **not** pin the new
   API digest in the same apply: the `docs-api` service follows its task definition, so an apply
   that changes `images.docs_api` starts the API rollout at once, before the migration has run.
4. Back up the tenant database (§1 step 1).
5. Run `docs-migrate` once (`aws ecs run-task`, the task's own security group, public subnet with a
   public IP as the other tasks), and wait for it to stop. Do not start a second copy while one
   runs; if one is started anyway, the migration lock (§2) makes it wait and then exit `3` having
   changed nothing.
6. Read the container's **exit code** (`aws ecs describe-tasks … containers[0].exitCode`), not only
   its log: `0` migrated and verified; anything else stops the release here (`1` failed, cancelled or
   lost its lock; `2` configuration, nothing touched; `3` another run held the lock, nothing touched —
   find and wait for that run, then run again). The log, in `/munaxa/<env>/docs-migrate`, streams
   while the task runs, names the tenant and step and never a credential.
7. For a first deployment: run `docs-provision`; exit `0` provisioned, `4` already provisioned
   (nothing changed), `3` the database is not migrated (go back to step 5).
8. **Second apply: the API.** Only after step 6 returned `0`, pin the paired `images.docs_api` (and
   `images.docs_web`) in a second pull request and apply it; this apply is the API rollout. A task
   that starts against a database the migration has not finished (any Prisma migration or any
   post-migration SQL file of its build not recorded) exits before its first health check, and the
   deployment circuit breaker keeps the previous revision serving.

   For the very first deployment there is no serving API, so both digests may go in one apply as
   long as no `docs-api` task can start before step 7 has passed (`services_enabled = false`, or
   `desired_counts["docs-api"] = 0`); turning the service on is then the rollout.

**A failed migration.** Do not roll the API forward: the new code may need the schema that did not
arrive, and its start-up check will refuse anyway. The previous API's running tasks keep serving
against the partially migrated database only because migrations are expand-only (§6). **No build
starts a new task meanwhile**: a failed migration, or an unfinished post-migration run, makes every
build's start-up check refuse, the previous one included, so a task that is replaced (a crash, a
Fargate retirement, the nonprod nightly scale-to-zero) does not come back until `docs-migrate` has
completed, and with several tenants one tenant's failure stops the whole API from starting. Read the log, fix the
cause, and resolve the failed migration deliberately (`prisma migrate resolve`, run by an operator
against a backup-verified database — never by the task), then run `docs-migrate` again.

**Rollback limits.** Rolling back is deploying the previous API digest; the migration is not undone.
That is safe only for expand-only migrations, which every migration in this product is until the
release after the one that stopped needing the old shape. A release with a migration that is not
backward-compatible has no image rollback: its way back is restoring the pre-migration backup into a
new database and repointing the catalogue (go-live runbook §20), with the data written since lost.

A rollback also needs the previous build's post-migration files to be the ones in effect. The gate
accepts a build's version of a post-migration file only from the latest completed run when the
database knows no migration the build lacks, and otherwise from a completed run that already covered
every migration of that build. So:

- Rolling back past a release that added a migration works as it did: the previous release's own run
  covered its migrations.
- Rolling back a release that changed **only** a post-migration file is refused until the previous
  release's `docs-migrate` has run again (pin the previous `images.docs_migrate`, run it, require
  exit `0`, then pin the previous `images.docs_api`). That re-applies the previous files, so the
  database matches the build that serves it.
- A database first migrated by the newer release (a new tenant, a fresh or restored environment) has
  no run of the older files at all: run the older `docs-migrate` the same way, or roll forward.
- Rolling back past a release that added a migration **and** changed a post-migration file is
  accepted with the newer file in effect, as the expand-only rule (§6) requires of every release;
  only a release with no migration leaves nothing to tell the two versions apart by, hence the
  re-run above.

**Between the two applies.** In a release that changes only post-migration files, the previous
API's tasks keep serving after step 6, but a replaced task (a crash, a Fargate retirement, the
nonprod nightly scale-to-zero) is refused until step 8 has rolled the new API, because the new
files are then in effect. Keep steps 6 to 8 together. With several tenants, a tenant database that
cannot be reached at start-up is logged and skipped (one customer's outage does not stop the others)
and is not checked again until the next start; the hosted Docs serves one tenant, where an
unreachable database refuses the start.

## 3. Configuration

Every value is an environment variable validated at boot by a typed schema, and **an invalid or
missing production value fails startup**. `.env.example` documents every variable with a
placeholder. The ones a production deployment cannot omit:

| Variable | Why production refuses without it |
| --- | --- |
| `DATABASE_URL` | The restricted, `NOBYPASSRLS` application role |
| `DATABASE_MIGRATION_URL` | The owner role. Pipeline only — never in a running process's environment |
| `REDIS_URL` | Queues, cache and locks. Not optional since Phase 4 |
| `JWT_ACCESS_SECRET` | 32 characters minimum |
| `AUDIT_CHECKPOINT_SECRET` | Without it the daily pass verifies and records nothing an auditor can hold against a later reading |
| `SIGNATURE_WITNESS_SECRET` | A signature nothing witnessed is a row that looks identical to one that was |
| `MFA_TOTP_SEALING_KEY` | Phase 18. Its own key, so rotating the token secret does not make every enrolled authenticator unreadable — [ADR-0020](../architecture/adr/0020-key-management-and-rotation.md) |
| `STORAGE_DRIVER`, `MAIL_DRIVER`, `AV_DRIVER` | None may be `NONE`. An unconfigured driver in production is a silent outage waiting for its first upload |
| `AV_ICAP_URL` | Required by `AV_DRIVER=ICAP`, the only antivirus driver with an adapter (§3.2). `HOSTED` is refused in every environment |
| `OUTBOUND_HTTP_ALLOWLIST` | Not required, and **empty means nothing is reachable** — webhooks, federation and audit push are all inert until an operator names a host |
| `TRUST_PROXY` | Not required, and **empty means no hop is believed** — including the web server, so every browser signs in from its address and shares one allowance. Name the web servers and any load balancer (§3.1) |

Two variables are refused outright: `SENTRY_DSN` and `OTEL_EXPORTER_OTLP_ENDPOINT`. Neither has an
exporter in this build, and a variable that is accepted and ignored is worse than one that is
refused — an operator who sets it believes errors are being exported and finds out otherwise during
the incident it was set for. Metrics are served at `/api/metrics` under `METRICS_DRIVER=PROMETHEUS`;
errors are on the structured log stream.

### 3.1 Who may say who the client is — `TRUST_PROXY` and `WEB_TRUST_PROXY`

The sign-in rate limit is ten attempts per five minutes **per client address** (and, separately, per
identity). A process only sees the address of whatever connected to it, so every hop in front of it —
a load balancer, a reverse proxy, and **the web server itself**, because sign-in is a server action —
must be *named* before the address it reports is believed. Until it is, all of its clients share one
address and one allowance: the eleventh person to sign in within five minutes, in any tenant, is
refused. That was the release candidate's D-2.

Both variables take the same values and default to trusting nothing:

| Value | Meaning |
| --- | --- |
| *(empty)*, `false`, `0` | Trust no hop. The client is the connection; `X-Forwarded-For` is ignored |
| `10.0.4.0/24,10.0.9.7` | Trust hops whose own address is in these ranges. `loopback`, `linklocal` and `uniquelocal` name the usual private ranges |
| `1`, `2`, … | Trust exactly that many hops. **Only** if every request reaches the process through exactly that many — a client that can connect directly would have its own header believed |
| `true`, `*` | Refused at boot. Trusting everyone lets any client write its own address, which is a rate-limit bypass |

`TRUST_PROXY` is the API's; an invalid value fails startup. `WEB_TRUST_PROXY` is read by
`apps/web/server.mjs`, the web image's entry point, which resolves the browser's address from its own
socket and forwards it on the sign-in call; an invalid value stops the web server from starting. The
address is read from `X-Forwarded-For` from its right-hand end, and the walk stops at the first hop
that is not trusted — so an address a browser wrote for itself is never reached.

Configure it for the topology you run:

- **One server, no proxy (on-premise).** `TRUST_PROXY=loopback` (the web server calls the API over
  loopback). `WEB_TRUST_PROXY` empty.
- **Load balancer → web and API.** `TRUST_PROXY` = the web servers' range and the load balancer's
  range; `WEB_TRUST_PROXY` = the load balancer's range. Prefer ranges to hop counts here: browsers
  reach the API directly through the balancer and the web server reaches it with one more hop, so no
  single count is right for both paths.
- **API-only integrations, no web tier.** `TRUST_PROXY` = the balancer's range, or empty if clients
  connect directly.

Run the web image's own entry point (`node server.mjs`), not `next start`: under `next start` nothing
resolves the browser's address, so the sign-in action forwards none and every browser is the web
server again — safe, but back to one allowance for everybody.

### 3.2 The malware scanner — `AV_DRIVER=ICAP`

Every uploaded file is scanned before anything can use it, and only a scanner's own clean verdict
makes it usable. The API speaks ICAP (RFC 3507) `RESPMOD` to one scanning service. What CI and the
release candidate validate against is c-icap's `virus_scan` service in front of ClamAV's `clamd`,
with ClamAV's official signatures; any ICAP antivirus service that meets the requirements below will
do. Until RC D-3 the port was bound to the unconfigured adapter whatever `AV_DRIVER` said, so a
deployment could boot on `ICAP` and scan nothing.

| Variable | Default | Meaning |
| --- | --- | --- |
| `AV_DRIVER` | `NONE` | `ICAP` in production. `NONE` is refused in production, and `HOSTED` everywhere — it has no adapter |
| `AV_ICAP_URL` | — | `icap://host[:port]/service`, e.g. `icap://scanner.internal:1344/avscan`. Required by `ICAP`, and refused when `AV_DRIVER` is not `ICAP`. Plain ICAP only: `icaps://` is refused rather than silently spoken unencrypted, so put the scanner on the private network beside the API |
| `AV_ICAP_MAX_BYTES` | 128 MiB | The largest file sent to the scanner. The API reads the whole object into memory to send it, so this is a memory bound too. Under `ICAP` the upload policy refuses anything larger **before it is stored**, so it is also the effective upload limit |
| `AV_SCAN_TIMEOUT_MS` | 120000 | How long one scan may take |

**What each outcome means.**

| Scanner answer | File status | Usable? |
| --- | --- | --- |
| `204` after receiving the whole file | `CLEAN` | Yes |
| `200` naming a threat (`X-Infection-Found`, `X-Violations-Found`, `X-Virus-ID`) | `INFECTED` — quarantined, `storage.file-quarantined` raised, audited with the threat | Never |
| Unreachable, timed out, an ICAP error, `204` before it had the file, or `200` naming no threat | `FAILED` | No |
| No scanner configured (`AV_DRIVER=NONE`, development only) | `SKIPPED` | No |

The client is told only the status. The threat name is in the audit record and the quarantine
event, and the scanner's name and signature tag (ICAP `ISTag`) are on the file row.

**The scanner must be configured to fail closed.** An ICAP server decides what it scans, and the
common defaults wave some files through as clean without scanning them — an answer the API cannot
tell apart from a real `204`. Whatever you run must hold these four properties. The c-icap and
ClamAV configurations in `infra/antivirus/` hold them, marked `REQUIRED`:

1. **Every file type is scanned.** c-icap passes type groups missing from `virus_scan.ScanFileTypes`
   as clean.
2. **Files up to `AV_ICAP_MAX_BYTES` are scanned whole.** c-icap's shipped `MaxObjectSize` is 5 MB and
   it passes larger objects as clean. ClamAV needs `AlertExceedsMax yes`, or a file past its own
   limits is reported clean unread.
3. **The verdict comes after the whole file.** c-icap's default for large objects streams them back
   with `200` before the scan finishes. The API records that as `FAILED`, which is safe but makes
   every large upload unusable; `mode=simple` on the service alias avoids it.
4. **An engine error is an error.** `virus_scan.PassOnError off`: with clamd down, c-icap must answer
   `500`, never `204`.

Check a scanner before pointing production at it. `node infra/antivirus/probe.mjs
icap://scanner.internal:1344/avscan` exits 0 only when a harmless payload comes back `204` **and** the
EICAR test file comes back blocked. A scanner that passes everything fails the second check.

**Keep the signatures fresh.** ClamAV's `freshclam` belongs on the scanner host, on its own schedule.
The `ISTag` recorded on each file changes when the signature set does.

**Readiness.** `/api/health` lists an `antivirus` dependency when `AV_DRIVER=ICAP`. The check is a
real scan of a few harmless bytes, not an ICAP `OPTIONS`, because c-icap answers `OPTIONS` perfectly
well with clamd dead. A failing scanner reports **`DEGRADED`, not `DOWN`**. Every instance shares
the scanner, so pulling instances out of rotation would fix nothing and would stop reads that do not
need it. Alert on it: while it lasts, every upload is recorded `FAILED` and cannot be used.

**Recovering from an outage.** Nothing is lost and nothing needs replaying. A file recorded `FAILED`
— or `SKIPPED` from before a scanner was configured — is scanned again the next time anybody uploads
the same bytes. Re-uploading is what a person does when a file is refused, and the new verdict
replaces the old one only if the file still has none. A file that already has a verdict is never
rescanned into a different one. Unused files are reclaimed by the usual blob grace period.

## 4. Secrets

They come from the platform's secret store — a KMS, a sealed secret, a mounted file, a vault agent,
or on a single on-premise server an environment file with `0600` on it. They are never committed and
never logged; `logger.ts` redacts at the logger rather than at each call site precisely so that a
future call site cannot forget.

Rotation is per key and the keys have deliberately different clocks
([ADR-0020](../architecture/adr/0020-key-management-and-rotation.md)):

| Key | Rotating it costs | Procedure |
| --- | --- | --- |
| `JWT_ACCESS_SECRET` | Every live session ends | Roll it, accept the sign-ins |
| `MFA_TOTP_SEALING_KEY` | Nothing visible | Set the new key; enrolments re-seal as people next prove a code. Keep the old value out of the environment only once every active enrolment has been used — a row sealed under a key you have removed is one nothing can read, and the error names the variable |
| `AUDIT_CHECKPOINT_SECRET` | Old checkpoints stop verifying under the new key | Roll it after a verification pass has caught up, and keep the old key with the archived checkpoints |
| `SIGNATURE_WITNESS_SECRET` | **The expensive one.** A signature must go on verifying for the record's retention period — seven years, often more | Do not roll it casually. The key identifier is derived from the key, so signatures made under the old one keep naming it; a deployment that rolls it must keep every prior key for as long as it keeps the records |

## 5. Health, and what each probe is for

| Probe | Answers | Touches |
| --- | --- | --- |
| `GET /api/health/live` | Is the process running? | Nothing. Deliberately — a liveness probe that failed during a database incident would restart every pod and turn a degradation into an outage |
| `GET /api/health/ready` | May this instance receive traffic? | Every tenant database it holds a placement for (sampled past `DATABASE_MAX_TENANT_CLIENTS`), and Redis |
| `GET /api/health` | Which dependency is unhappy | The same, with detail, plus the malware scanner under `AV_DRIVER=ICAP` (§3.2) — `DEGRADED` when it cannot scan. Carries no tenant data and no connection string |
| `GET /api/metrics` | The scrape body | Nothing. Requires `METRICS_SCRAPE_TOKEN` as a bearer token |

## 6. Going back

**A rollback is a deployment of the previous images, not a reversal of the migration.** Every
migration in this product is expand-only until the release after the one that stopped needing the
old shape, which is precisely what makes the previous images safe to run against the new schema. A
migration that cannot be written that way documents why in its own SQL, and a release containing one
is a release with a maintenance window rather than a rollback.

**Never roll back below the D-3 antivirus fix, and never restore a backup over the live database.**
A database that must be abandoned is restored into a new database and the catalogue repointed (go-live
runbook §20, backup-and-restore.md §2).

What a rollback does **not** undo: rows written by the new code. That is not a defect to be
engineered away — it is why data backfills are jobs rather than migrations (20 §4), so a partial
backfill is a resumable job rather than a schema somebody has to reverse.

## 7. The release checklist

Everything below is a gate. A failing gate is never skipped to go green.

For the first production deployment of the validated RC, the step-by-step procedure with its
Go/No-Go checklist is [`go-live-runbook.md`](./go-live-runbook.md).

- [ ] CI green on the commit: `format:check`, `lint`, `typecheck`, `test`, `test:integration` against **two** real tenant databases, `build`, and the product-isolation job
- [ ] The images built from that commit, tagged with it — `api` and `migrate` from the same run
- [ ] `scripts/migrate-tenants.mjs` run against staging's catalogue; the post-migration gate passed
- [ ] A backup of every tenant database and the object store, taken immediately before the
      production migration
- [ ] Client traffic drained across the migration when the release requires it — the release that
      introduces the PostgreSQL idempotency claim (D-20) does (§1)
- [ ] `node infra/antivirus/probe.mjs <AV_ICAP_URL>` exits 0 against the production scanner — clean
      passed *and* EICAR blocked (§3.2) — and `/api/health` lists `antivirus` as `UP`
- [ ] Staging smoke: sign in, open a document, run a search, and confirm the audit chain verifies
- [ ] `infra/loadtest/run.mjs` against staging with many test identities (`--tokens-file`), and the
      table it prints attached to the release — see the caveat in `scenarios.mjs`: no phase has yet
      recorded a baseline, so the first run *is* the baseline rather than a comparison. A run with
      more than 1% failures or 429s is not a baseline
- [ ] The backup restore test is within its quarter ([backup-and-restore.md](./backup-and-restore.md))
- [ ] Production migration with the `migrate` image of the release commit (exit code 0), then API,
      then web — see §1 on
      why the worker image is not part of an ordinary deployment
- [ ] `/api/health/ready` answering **200** on every instance before the load balancer is opened.
      It answers 503 while any dependency is DOWN, so the status code is the gate and the body names
      which dependency; before Phase 9.2 it answered 200 whatever it found
