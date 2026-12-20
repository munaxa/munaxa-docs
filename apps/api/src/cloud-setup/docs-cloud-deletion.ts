/**
 * Deletes a cloud customer's Docs data once Munaxa Control says its time is up (20 Dec 2026).
 *
 * The rule the customer agreed to (`/terms`, "Your organization's data when a subscription ends"):
 * after they cancel, their space is export-only for 90 days; Control emails them 30 and 7 days
 * before the date, and once it passes it hands the deletion to this deployment. Control decides
 * when and whose; this file only carries it out, for a tenant this deployment made itself:
 *
 *   1. the directory row turns CLOSED, so the API and the workers stop serving the tenant and
 *      release its database connections (`TenantDatabase` reaps clients of closed tenants);
 *   2. every object under the tenant's storage prefix is erased, every version of it included, so
 *      no copy is kept by the bucket's version history;
 *   3. the tenant's own database is dropped (its search index lives in it, ADR-0015); a database
 *      still in use is tried again on the next pass, never forced;
 *   4. Identity removes the customer's sign-in organisation, through the client that made it
 *      (`POST /api/auth/oidc/organisations/close`): erased when Docs made it, only let go of when
 *      the customer's organisation is shared with other products;
 *   5. the directory row is removed: no name, short name or organisation of theirs is kept;
 *   6. Control is told it is done.
 *
 * Every step is safe to repeat, and a tenant whose row is already gone counts as deleted. A tenant
 * the catalogue names (an operator's own, not made by Control) is never touched. Backups of the
 * database expire on their own schedule (35 days), which the terms say.
 */

export interface DeletionRequest {
  readonly id: string;
  readonly tenantId: string;
  /**
   * Control's signed word that this deletion is due, for Identity (review M-1): without it,
   * Identity removes no organisation. Absent for a customer Control did not set up.
   */
  readonly approval?: string | undefined;
}

/** What Identity did with the customer's sign-in organisation, as Control records it. */
export type OrganisationResult = 'erased' | 'closed' | 'left' | 'gone' | 'none' | 'not-ours';

export type DeletionReport =
  | { readonly outcome: 'done'; readonly organisation?: OrganisationResult }
  | { readonly outcome: 'failed'; readonly reason: string };

export interface DeletionControlPort {
  pendingDeletions(): Promise<readonly DeletionRequest[]>;
  reportDeletion(id: string, report: DeletionReport): Promise<boolean>;
}

export interface DeletionTenant {
  readonly id: string;
  readonly slug: string;
  readonly status: 'PROVISIONING' | 'ACTIVE' | 'CLOSED';
  /** This row created its database (review M-1); one it did not create is never dropped. */
  readonly databaseClaimed: boolean;
  /** The customer's Identity organisation key. */
  readonly organisation: string;
}

export interface DeletionIdentityAnswer {
  readonly status: number;
  readonly error: string | undefined;
  readonly body?: Readonly<Record<string, unknown>>;
}

export interface DeletionIdentityPort {
  /** `null`: Identity could not be reached. */
  closeOrganisation(
    organisation: string,
    deletion: string,
    approval: string,
  ): Promise<DeletionIdentityAnswer | null>;
}

export interface DeletionDirectoryPort {
  byId(id: string): Promise<DeletionTenant | null>;
  closeTenant(id: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export type Drop = 'dropped' | 'absent' | 'in-use';
export interface DeletionDatabasePort {
  drop(tenant: { readonly id: string; readonly slug: string }): Promise<Drop>;
}

export interface DeletionStoragePort {
  /** Erases every object, and every version of one, under the tenant's own prefix. */
  eraseTenant(tenant: { readonly id: string; readonly slug: string }): Promise<number>;
}

export interface CloudDeletionPorts {
  readonly control: DeletionControlPort;
  readonly directory: DeletionDirectoryPort;
  readonly databases: DeletionDatabasePort;
  readonly storage: DeletionStoragePort;
  readonly identity: DeletionIdentityPort;
  /** A tenant id the catalogue names: never this task's to delete. */
  readonly catalogued: (tenantId: string) => boolean;
  /** A short name whose database is the cluster's, the directory's or a catalogue tenant's. */
  readonly reserved: (slug: string) => boolean;
  /** How long a closed tenant is left for every process to let go of it, before its database. */
  readonly releaseAfterMs: number;
  readonly now: () => number;
  readonly log: (level: 'info' | 'warn', message: string) => void;
}

/** A passing failure is reported to Control after this many passes, once, then tried silently. */
export const DELETION_ATTEMPTS = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isDeletionRequest(value: unknown): value is DeletionRequest {
  const v = value as Partial<DeletionRequest> | null;
  return (
    typeof v?.id === 'string' &&
    UUID.test(v.id) &&
    typeof v.tenantId === 'string' &&
    UUID.test(v.tenantId) &&
    (v.approval === undefined || (typeof v.approval === 'string' && v.approval.length <= 4_096))
  );
}

type Outcome = DeletionReport | 'later';

const identityResult = (value: unknown): OrganisationResult =>
  value === 'erased' || value === 'closed' || value === 'left' || value === 'gone' ? value : 'gone';

export class DocsCloudDeletion {
  private running = false;
  private readonly tries = new Map<string, number>();
  private readonly reported = new Set<string>();
  /** When this process first saw a tenant closed: its database waits `releaseAfterMs` from then. */
  private readonly closedAt = new Map<string, number>();

  constructor(private readonly ports: CloudDeletionPorts) {}

  /** One pass over Control's list. Never throws; the number of reports Control accepted. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      let reports = 0;
      for (const request of await this.ports.control.pendingDeletions()) {
        const outcome = await this.carryOut(request);
        if (outcome === 'later') continue;
        if (await this.ports.control.reportDeletion(request.id, outcome)) {
          reports += 1;
          this.ports.log(
            outcome.outcome === 'done' ? 'info' : 'warn',
            `Docs customer data deletion ${outcome.outcome}${outcome.outcome === 'failed' ? ` ${outcome.reason}` : ''}`,
          );
        }
      }
      return reports;
    } catch (error) {
      this.ports.log('warn', `Docs data deletion pass failed: ${(error as Error).name}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  async carryOut(request: DeletionRequest): Promise<Outcome> {
    if (this.ports.catalogued(request.tenantId)) {
      return this.refuse(request.id, 'NOT_A_CLOUD_TENANT');
    }
    try {
      const row = await this.ports.directory.byId(request.tenantId);
      if (row === null) return this.finished(request.id);
      if (!row.databaseClaimed && row.status === 'ACTIVE') {
        // An ACTIVE row this task made claimed its database first; one that did not was made some
        // other way, and an operator deletes it by hand.
        return this.refuse(request.id, 'DATABASE_NOT_CLAIMED');
      }
      if (this.ports.reserved(row.slug)) return this.refuse(request.id, 'RESERVED_TENANT');
      const tenant = { id: row.id, slug: row.slug };

      if (row.status !== 'CLOSED') {
        await this.ports.directory.closeTenant(row.id);
        this.ports.log('info', `Docs customer ${row.id} closed for deletion`);
      }
      const closedAt = this.closedAt.get(row.id) ?? this.ports.now();
      this.closedAt.set(row.id, closedAt);

      const erased = await this.ports.storage.eraseTenant(tenant);
      if (erased > 0) {
        this.ports.log('info', `Docs customer ${row.id}: ${String(erased)} stored objects erased`);
      }

      // Every API and worker process re-reads the directory every few seconds and lets go of a
      // closed tenant's connections; the database waits for them rather than forcing them off.
      if (this.ports.now() - closedAt < this.ports.releaseAfterMs) return 'later';
      if (row.databaseClaimed) {
        const dropped = await this.ports.databases.drop(tenant);
        if (dropped === 'in-use') return this.again(request.id, 'DATABASE_IN_USE');
      }
      // Anything written while the database was being let go of is erased again.
      await this.ports.storage.eraseTenant(tenant);
      // The row is the only record of the customer's organisation: it goes after Identity answered.
      const signIn = await this.closeOrganisation(request, row);
      if (signIn === 'later' || typeof signIn !== 'string') return signIn;
      await this.ports.directory.remove(row.id);
      return this.finished(request.id, signIn);
    } catch (error) {
      this.ports.log('warn', `Docs data deletion step failed: ${(error as Error).name}`);
      return this.again(request.id, 'DELETION_UNAVAILABLE');
    }
  }

  /**
   * What Identity did once it removed the organisation, let go of it, or answered that another
   * client serves it (`not-ours`: the customer's data still goes). Without Control's signed
   * deletion nothing is asked of Identity (`none`), and Control shows the operator.
   */
  private async closeOrganisation(
    request: DeletionRequest,
    row: DeletionTenant,
  ): Promise<Outcome | OrganisationResult> {
    if (request.approval === undefined) {
      this.ports.log('warn', `Docs customer ${row.id}: no signed deletion, organisation left`);
      return 'none';
    }
    const answer = await this.ports.identity.closeOrganisation(
      row.organisation,
      request.id,
      request.approval,
    );
    if (answer?.status === 200) return identityResult(answer.body?.['result']);
    if (answer?.status === 403 && answer.error === 'organisation_not_served') {
      this.ports.log('warn', `Docs customer ${row.id}: its organisation is not Docs' to remove`);
      return 'not-ours';
    }
    // An approval refused (one that ran out between passes) is fetched afresh on the next pass.
    if (answer?.status === 403 && answer.error === 'approval_refused') {
      return this.again(request.id, 'IDENTITY_APPROVAL_REFUSED');
    }
    if (answer?.status === 400 || answer?.status === 403) {
      return this.refuse(request.id, 'IDENTITY_REFUSED');
    }
    return this.again(request.id, 'IDENTITY_UNAVAILABLE');
  }

  private finished(id: string, organisation?: OrganisationResult): DeletionReport {
    this.forget(id);
    return organisation === undefined ? { outcome: 'done' } : { outcome: 'done', organisation };
  }

  private refuse(id: string, reason: string): Outcome {
    // Control hands a deletion out again until it is done: a refusal is reported once.
    if (this.reported.has(id)) return 'later';
    this.reported.add(id);
    return { outcome: 'failed', reason };
  }

  /** A passing failure: tried again every pass, and reported to Control once it keeps failing. */
  private again(id: string, reason: string): Outcome {
    const tries = (this.tries.get(id) ?? 0) + 1;
    this.tries.set(id, tries);
    if (tries < DELETION_ATTEMPTS || this.reported.has(id)) return 'later';
    this.reported.add(id);
    return { outcome: 'failed', reason };
  }

  private forget(id: string): void {
    this.tries.delete(id);
    this.reported.delete(id);
  }
}
