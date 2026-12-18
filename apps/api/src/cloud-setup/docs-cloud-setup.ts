/**
 * Carries out Munaxa Control's "New customer" for Docs in the cloud (ADR-0027, 17 Dec 2026), the
 * way School and Work carry out theirs.
 *
 * For each customer Control asks this deployment to make:
 *
 *   1. Identity makes (or, on a retry, confirms) the customer's own organisation, through Docs'
 *      cloud client, which serves every organisation (`*`);
 *   2. the customer is written to the cloud tenant directory as PROVISIONING: its id, its short
 *      name and its organisation, nothing secret;
 *   3. its own database is created on the cluster (ADR-0015: one database per customer);
 *   4. the database is migrated by the same runner as every other release (`migrate-tenants.mjs`);
 *   5. it is provisioned with the same service as `provision.js`, the first administrator with no
 *      password at all: they sign in with Munaxa, and are recognised by the address Identity checked;
 *   6. the directory row turns ACTIVE, and from then on the API serves it without a restart;
 *   7. Identity invites the administrator to the organisation (they choose their own password);
 *   8. Control is told the tenant id, which links it to the customer and starts the plan.
 *
 * Every step is safe to repeat: a crash halfway is carried out again on the next pass, and finds
 * the row, the database and the provisioning it already made. Anything refused is reported to
 * Control as a short code for the operator; nothing else is sent. No address or secret is logged.
 */

export interface CloudSetupRequest {
  readonly id: string;
  readonly tenant: { readonly slug: string; readonly name: string };
  readonly organisation: string;
  /** Control's signed approval to serve the customer's existing organisation (ADR-0011). */
  readonly approval?: string;
  readonly administrator: {
    readonly email: string | null;
    readonly firstName: string | null;
    readonly lastName: string | null;
  };
}

/** What Identity's invitation came to, in the words Control's report takes. */
export type Invitation =
  'invited' | 'reinvited' | 'exists' | 'company-sign-in' | 'disabled' | 'recently' | 'unavailable';

export type CloudSetupReport =
  | { readonly outcome: 'done'; readonly tenantId: string; readonly invitation: Invitation }
  | { readonly outcome: 'failed'; readonly reason: string };

export interface IdentityAnswer {
  readonly status: number;
  readonly error: string | undefined;
  readonly body: Record<string, unknown>;
}

export interface ControlPort {
  pending(): Promise<readonly CloudSetupRequest[]>;
  report(id: string, report: CloudSetupReport): Promise<boolean>;
}

/** Identity, through Docs' cloud client. `null`: it could not be reached. */
export interface IdentityPort {
  createOrganisation(
    key: string,
    name: string,
    approval: string | undefined,
  ): Promise<IdentityAnswer | null>;
  invite(organisation: string, email: string): Promise<IdentityAnswer | null>;
}

export interface DirectoryRow {
  readonly id: string;
  readonly slug: string;
  readonly status: 'PROVISIONING' | 'ACTIVE' | 'CLOSED';
  /** This row claimed its database name before creating it (review M-1). */
  readonly databaseClaimed: boolean;
}

export type Claim =
  | { readonly ok: true; readonly row: DirectoryRow }
  | { readonly ok: false; readonly reason: 'SLUG_TAKEN' | 'ORGANISATION_HAS_DOCS' };

/** The cloud tenant directory, as the setup task writes it. */
export interface DirectoryWriter {
  /** The row this request made before, or a new PROVISIONING one. */
  claim(input: {
    readonly onboardingId: string;
    readonly slug: string;
    readonly name: string;
    readonly organisation: string;
  }): Promise<Claim>;
  /** Records that this row owns its database name; set before the database is created. */
  claimDatabase(id: string): Promise<void>;
  activate(id: string): Promise<void>;
}

/** The customer's own database on the cluster. */
export interface DatabasePort {
  exists(tenant: { readonly id: string; readonly slug: string }): Promise<boolean>;
  create(tenant: { readonly id: string; readonly slug: string }): Promise<void>;
}

export type Migration = 'done' | 'locked' | 'failed';
export interface MigratorPort {
  migrate(tenant: { readonly id: string; readonly slug: string }): Promise<Migration>;
}

export type Provisioning = 'done' | 'already' | 'not-ready' | 'failed';
export interface ProvisionerPort {
  provision(input: {
    readonly slug: string;
    readonly name: string;
    readonly email: string;
    readonly displayName: string;
  }): Promise<Provisioning>;
}

export interface CloudSetupPorts {
  readonly control: ControlPort;
  readonly identity: IdentityPort;
  readonly directory: DirectoryWriter;
  readonly databases: DatabasePort;
  readonly migrator: MigratorPort;
  readonly provisioner: ProvisionerPort;
  /**
   * A short name this deployment must never give a new customer: a catalogue tenant's, or one whose
   * database would be the directory's, the cluster's own or another tenant's (review M-1).
   */
  readonly reserved: (slug: string) => boolean;
  readonly log: (level: 'info' | 'warn', message: string) => void;
}

/** A step that kept failing for a passing reason this many passes is reported instead. */
export const ATTEMPTS = 5;

const ORGANISATION = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const SLUG = /^[a-z][a-z0-9-]{1,47}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Identity's refusals of a new organisation, as the codes Control shows; null: try again. */
const ORGANISATION_REFUSALS: Readonly<Record<string, string | null>> = {
  organisation_taken: 'ORGANISATION_TAKEN',
  organisation_reserved: 'ORGANISATION_RESERVED',
  approval_refused: 'APPROVAL_REFUSED',
  too_many_organisations: null,
};

const INVITATIONS: ReadonlySet<string> = new Set([
  'invited',
  'reinvited',
  'exists',
  'company-sign-in',
  'disabled',
]);

type Step<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string | null };

const retry = { ok: false, reason: null } as const;
const fail = (reason: string): Step<never> => ({ ok: false, reason });

interface Checked {
  readonly slug: string;
  readonly name: string;
  readonly organisation: string;
  readonly email: string;
  readonly displayName: string;
}

/** The request's values, checked, or `undefined` for one this deployment must never act on. */
export function checkedRequest(request: CloudSetupRequest): Checked | undefined {
  const slug = request.tenant.slug.trim().toLowerCase();
  const name = request.tenant.name.trim();
  const organisation = request.organisation;
  const email = request.administrator.email?.trim() ?? '';
  const ok =
    SLUG.test(slug) &&
    name.length > 0 &&
    name.length <= 200 &&
    ORGANISATION.test(organisation) &&
    !organisation.startsWith('munaxa') &&
    EMAIL.test(email) &&
    email.length <= 254;
  if (!ok) return undefined;
  const fullName = [request.administrator.firstName, request.administrator.lastName]
    .map((part) => part?.trim() ?? '')
    .filter((part) => part.length > 0)
    .join(' ');
  const displayName = fullName.length > 0 && fullName.length <= 200 ? fullName : email;
  return { slug, name, organisation, email, displayName };
}

export function isRequest(value: unknown): value is CloudSetupRequest {
  const v = value as Partial<CloudSetupRequest> | null;
  return (
    typeof v?.id === 'string' &&
    UUID.test(v.id) &&
    typeof v.tenant?.slug === 'string' &&
    typeof v.tenant.name === 'string' &&
    typeof v.organisation === 'string' &&
    typeof v.administrator === 'object' &&
    v.administrator !== null
  );
}

export class DocsCloudSetup {
  private running = false;
  private readonly tries = new Map<string, number>();

  constructor(private readonly ports: CloudSetupPorts) {}

  /** One pass over Control's list. Never throws; the number of reports Control accepted. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      let done = 0;
      for (const request of await this.ports.control.pending()) {
        const report = await this.carryOut(request);
        if (report === null) continue;
        if (await this.ports.control.report(request.id, report)) {
          done += 1;
          this.ports.log(
            'info',
            `New Docs customer ${report.outcome}${report.outcome === 'failed' ? ` ${report.reason}` : ''}`,
          );
        }
      }
      return done;
    } catch (error) {
      this.ports.log('warn', `New Docs customer pass failed: ${(error as Error).name}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  /** What to report for one request; `null` to try it again on the next pass. */
  async carryOut(request: CloudSetupRequest): Promise<CloudSetupReport | null> {
    const checked = checkedRequest(request);
    if (checked === undefined) return { outcome: 'failed', reason: 'INVALID_REQUEST' };
    if (this.ports.reserved(checked.slug)) return { outcome: 'failed', reason: 'SLUG_TAKEN' };

    const organisation = await this.safely(() => this.organisation(checked, request.approval));
    if (!organisation.ok) return this.again(request.id, organisation.reason);
    const claimed = await this.safely(() => this.claim(request.id, checked));
    if (!claimed.ok) return this.again(request.id, claimed.reason);
    const tenant = claimed.value;

    if (tenant.status !== 'ACTIVE') {
      const made = await this.safely(() => this.make(tenant, checked));
      if (!made.ok) return this.again(request.id, made.reason);
    }

    const invitation = await this.invite(request.id, checked);
    if (invitation === null) return null;
    this.tries.delete(request.id);
    return { outcome: 'done', tenantId: tenant.id, invitation };
  }

  /** Database, migration, provisioning, then ACTIVE: each finds what an earlier pass made. */
  private async make(row: DirectoryRow, checked: Checked): Promise<Step<true>> {
    const tenant = { id: row.id, slug: row.slug };
    if (await this.ports.databases.exists(tenant)) {
      // Never another customer's, the directory's or anybody's database: only the one this row
      // claimed, found again after a crash.
      if (!row.databaseClaimed) return fail('DATABASE_EXISTS');
    } else {
      await this.ports.directory.claimDatabase(row.id);
      await this.ports.databases.create(tenant);
    }
    const migrated = await this.ports.migrator.migrate(tenant);
    if (migrated === 'locked') return retry;
    if (migrated === 'failed') return fail('MIGRATION_FAILED');
    const provisioned = await this.ports.provisioner.provision({
      slug: row.slug,
      name: checked.name,
      email: checked.email,
      displayName: checked.displayName,
    });
    if (provisioned === 'not-ready') return retry;
    if (provisioned === 'failed') return fail('PROVISIONING_FAILED');
    await this.ports.directory.activate(row.id);
    this.ports.log('info', `New Docs customer ${row.id} ready`);
    return { ok: true, value: true };
  }

  private async organisation(checked: Checked, approval: string | undefined): Promise<Step<true>> {
    const usable = typeof approval === 'string' && approval.length <= 4_096 ? approval : undefined;
    const answer = await this.ports.identity.createOrganisation(
      checked.organisation,
      checked.name,
      usable,
    );
    if (answer !== null && (answer.status === 200 || answer.status === 201)) {
      return { ok: true, value: true };
    }
    if (answer === null || answer.status >= 500 || answer.status === 429) return retry;
    const code = answer.error === undefined ? undefined : ORGANISATION_REFUSALS[answer.error];
    return code === undefined ? fail('IDENTITY_REFUSED') : { ok: false, reason: code };
  }

  private async claim(onboardingId: string, checked: Checked): Promise<Step<DirectoryRow>> {
    const claimed = await this.ports.directory.claim({
      onboardingId,
      slug: checked.slug,
      name: checked.name,
      organisation: checked.organisation,
    });
    if (!claimed.ok) return fail(claimed.reason);
    if (claimed.row.status === 'CLOSED') return fail('TENANT_CLOSED');
    return { ok: true, value: claimed.row };
  }

  /**
   * The administrator's invitation. The customer's space exists by now, so an invitation Identity
   * could not send does not undo it: after a few passes it is reported as `unavailable`, and the
   * operator sends it again from Control.
   */
  private async invite(onboardingId: string, checked: Checked): Promise<Invitation | null> {
    let answer: IdentityAnswer | null = null;
    try {
      answer = await this.ports.identity.invite(checked.organisation, checked.email);
    } catch {
      answer = null;
    }
    const result = answer?.body['result'];
    if (answer !== null && answer.status < 300 && typeof result === 'string') {
      if (INVITATIONS.has(result)) return result as Invitation;
    }
    if (answer?.status === 429 && answer.error === 'invited_recently') return 'recently';
    if (answer === null || answer.status >= 500 || answer.status === 429) {
      const tries = (this.tries.get(onboardingId) ?? 0) + 1;
      this.tries.set(onboardingId, tries);
      if (tries < ATTEMPTS) return null;
    }
    return 'unavailable';
  }

  /** A step's failure that was not a refusal (a database or network error) is tried again. */
  private async safely<T>(step: () => Promise<Step<T>>): Promise<Step<T>> {
    try {
      return await step();
    } catch (error) {
      this.ports.log('warn', `New Docs customer step failed: ${(error as Error).name}`);
      return retry;
    }
  }

  /** A refusal is reported; a passing failure (`null`) is tried again, a few passes at most. */
  private again(id: string, reason: string | null): CloudSetupReport | null {
    if (reason !== null) {
      this.tries.delete(id);
      return { outcome: 'failed', reason };
    }
    const tries = (this.tries.get(id) ?? 0) + 1;
    this.tries.set(id, tries);
    if (tries < ATTEMPTS) return null;
    this.tries.delete(id);
    return { outcome: 'failed', reason: 'SETUP_UNAVAILABLE' };
  }
}
