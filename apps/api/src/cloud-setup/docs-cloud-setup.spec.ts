import { describe, expect, it } from 'vitest';

import { statementsOf, databaseNameOf } from './cloud-setup.adapters';
import {
  ATTEMPTS,
  type Claim,
  type CloudSetupPorts,
  type CloudSetupReport,
  type CloudSetupRequest,
  type DirectoryRow,
  DocsCloudSetup,
  type IdentityAnswer,
  type Migration,
  type Provisioning,
} from './docs-cloud-setup';

const request: CloudSetupRequest = {
  id: '0193f5a0-0000-7000-8000-000000000001',
  tenant: { slug: 'acme', name: 'Acme Ltd' },
  organisation: 'acme',
  administrator: { email: 'ada@acme.test', firstName: 'Ada', lastName: 'Lovelace' },
};

const ok = (body: Record<string, unknown> = {}, status = 200): IdentityAnswer => ({
  status,
  error: typeof body['error'] === 'string' ? body['error'] : undefined,
  body,
});

function harness() {
  const calls: string[] = [];
  const rows = new Map<string, DirectoryRow>();
  const state = {
    organisation: ok({ key: 'acme' }, 201) as IdentityAnswer | null,
    invite: ok({ result: 'invited' }, 201) as IdentityAnswer | null,
    claim: null as Claim | null,
    migration: 'done' as Migration,
    provisioning: 'done' as Provisioning,
    databaseFails: false,
    databaseExists: false,
    reserved: new Set<string>(),
  };
  const reports: { id: string; report: CloudSetupReport }[] = [];
  const ports: CloudSetupPorts = {
    control: {
      pending: () => Promise.resolve([request]),
      report: (id, report) => {
        reports.push({ id, report });
        return Promise.resolve(true);
      },
    },
    identity: {
      createOrganisation: (key, _name, approval) => {
        calls.push(`organisation ${key}${approval ? ' approved' : ''}`);
        return Promise.resolve(state.organisation);
      },
      invite: (organisation, email) => {
        calls.push(`invite ${organisation} ${email}`);
        return Promise.resolve(state.invite);
      },
    },
    directory: {
      claim: (input) => {
        calls.push(`claim ${input.slug}`);
        if (state.claim !== null) return Promise.resolve(state.claim);
        const row = rows.get(input.onboardingId) ?? {
          id: '0193f5a0-0000-7000-8000-0000000000aa',
          slug: input.slug,
          status: 'PROVISIONING' as const,
          databaseClaimed: false,
        };
        rows.set(input.onboardingId, row);
        return Promise.resolve({ ok: true, row });
      },
      claimDatabase: (id) => {
        calls.push(`claim database ${id}`);
        for (const [key, row] of rows) rows.set(key, { ...row, databaseClaimed: true });
        return Promise.resolve();
      },
      activate: (id) => {
        calls.push(`activate ${id}`);
        for (const [key, row] of rows) rows.set(key, { ...row, status: 'ACTIVE' });
        return Promise.resolve();
      },
    },
    databases: {
      exists: () =>
        state.databaseFails
          ? Promise.reject(new Error('down'))
          : Promise.resolve(state.databaseExists),
      create: (tenant) => {
        calls.push(`database ${tenant.slug}`);
        state.databaseExists = true;
        return Promise.resolve();
      },
    },
    migrator: {
      migrate: (tenant) => {
        calls.push(`migrate ${tenant.slug}`);
        return Promise.resolve(state.migration);
      },
    },
    provisioner: {
      provision: (input) => {
        calls.push(`provision ${input.slug} ${input.displayName}`);
        return Promise.resolve(state.provisioning);
      },
    },
    reserved: (slug) => state.reserved.has(slug),
    log: () => {},
  };
  return { calls, state, reports, rows, setup: new DocsCloudSetup(ports) };
}

describe('DocsCloudSetup', () => {
  it('makes the organisation, the row, the database, migrates, provisions, activates, invites', async () => {
    const { setup, calls, reports } = harness();
    expect(await setup.tick()).toBe(1);
    expect(calls).toEqual([
      'organisation acme',
      'claim acme',
      'claim database 0193f5a0-0000-7000-8000-0000000000aa',
      'database acme',
      'migrate acme',
      'provision acme Ada Lovelace',
      'activate 0193f5a0-0000-7000-8000-0000000000aa',
      'invite acme ada@acme.test',
    ]);
    expect(reports).toEqual([
      {
        id: request.id,
        report: {
          outcome: 'done',
          tenantId: '0193f5a0-0000-7000-8000-0000000000aa',
          invitation: 'invited',
        },
      },
    ]);
  });

  it('a retry of a customer already made only invites again and reports the same tenant', async () => {
    const { setup, calls, rows } = harness();
    rows.set(request.id, {
      id: '0193f5a0-0000-7000-8000-0000000000aa',
      slug: 'acme',
      status: 'ACTIVE',
      databaseClaimed: true,
    });
    const report = await setup.carryOut(request);
    expect(report).toMatchObject({
      outcome: 'done',
      tenantId: '0193f5a0-0000-7000-8000-0000000000aa',
    });
    expect(calls).toEqual(['organisation acme', 'claim acme', 'invite acme ada@acme.test']);
  });

  it('a request it must never act on is refused without calling anyone', async () => {
    const { setup, calls } = harness();
    for (const bad of [
      { ...request, organisation: 'munaxa-group' },
      { ...request, tenant: { slug: '9acme', name: 'Acme' } },
      { ...request, tenant: { slug: 'acme', name: ' ' } },
      { ...request, administrator: { email: 'not-an-address', firstName: null, lastName: null } },
    ]) {
      expect(await setup.carryOut(bad)).toEqual({ outcome: 'failed', reason: 'INVALID_REQUEST' });
    }
    expect(calls).toEqual([]);
  });

  it('reports Identity’s refusals as codes, and an outage only after a few passes', async () => {
    const { setup, state } = harness();
    state.organisation = ok({ error: 'organisation_taken' }, 409);
    expect(await setup.carryOut(request)).toEqual({
      outcome: 'failed',
      reason: 'ORGANISATION_TAKEN',
    });
    state.organisation = null;
    for (let pass = 1; pass < ATTEMPTS; pass += 1) {
      expect(await setup.carryOut(request)).toBeNull();
    }
    expect(await setup.carryOut(request)).toEqual({
      outcome: 'failed',
      reason: 'SETUP_UNAVAILABLE',
    });
  });

  it('refuses a short name or an organisation another Docs customer already has', async () => {
    const { setup, state } = harness();
    state.claim = { ok: false, reason: 'SLUG_TAKEN' };
    expect(await setup.carryOut(request)).toEqual({ outcome: 'failed', reason: 'SLUG_TAKEN' });
    state.claim = { ok: false, reason: 'ORGANISATION_HAS_DOCS' };
    expect(await setup.carryOut(request)).toEqual({
      outcome: 'failed',
      reason: 'ORGANISATION_HAS_DOCS',
    });
  });

  it('never activates a customer whose database failed to migrate or provision', async () => {
    const { setup, state, calls } = harness();
    state.migration = 'failed';
    expect(await setup.carryOut(request)).toEqual({
      outcome: 'failed',
      reason: 'MIGRATION_FAILED',
    });
    state.migration = 'done';
    state.provisioning = 'failed';
    expect(await setup.carryOut(request)).toEqual({
      outcome: 'failed',
      reason: 'PROVISIONING_FAILED',
    });
    expect(calls.some((call) => call.startsWith('activate'))).toBe(false);
  });

  it('tries again when another run holds the migration lock or the database is unreachable', async () => {
    const { setup, state } = harness();
    state.migration = 'locked';
    expect(await setup.carryOut(request)).toBeNull();
    state.migration = 'done';
    state.databaseFails = true;
    expect(await setup.carryOut(request)).toBeNull();
    state.databaseFails = false;
    expect(await setup.carryOut(request)).toMatchObject({ outcome: 'done' });
  });

  it('never gives a customer a reserved short name, and asks nobody (review M-1)', async () => {
    const { setup, state, calls } = harness();
    state.reserved.add('acme');
    expect(await setup.carryOut(request)).toEqual({ outcome: 'failed', reason: 'SLUG_TAKEN' });
    expect(calls).toEqual([]);
  });

  it('never reuses a database this customer did not create (review M-1)', async () => {
    const { setup, state, calls } = harness();
    state.databaseExists = true;
    expect(await setup.carryOut(request)).toEqual({ outcome: 'failed', reason: 'DATABASE_EXISTS' });
    expect(calls.some((call) => call.startsWith('migrate'))).toBe(false);
  });

  it('finds its own database again after a crash between creating and migrating', async () => {
    const { setup, state, rows, calls } = harness();
    rows.set(request.id, {
      id: '0193f5a0-0000-7000-8000-0000000000aa',
      slug: 'acme',
      status: 'PROVISIONING',
      databaseClaimed: true,
    });
    state.databaseExists = true;
    expect(await setup.carryOut(request)).toMatchObject({ outcome: 'done' });
    expect(calls).not.toContain('database acme');
  });

  it('treats an earlier pass’s provisioning as done', async () => {
    const { setup, state } = harness();
    state.provisioning = 'already';
    expect(await setup.carryOut(request)).toMatchObject({ outcome: 'done', invitation: 'invited' });
  });

  it('keeps the customer when the invitation cannot be sent, and says so', async () => {
    const { setup, state } = harness();
    state.invite = ok({ error: 'invited_recently' }, 429);
    expect(await setup.carryOut(request)).toMatchObject({ invitation: 'recently' });
    state.invite = ok({ result: 'exists' });
    expect(await setup.carryOut(request)).toMatchObject({ invitation: 'exists' });
    state.invite = null;
    for (let pass = 1; pass < ATTEMPTS; pass += 1) {
      expect(await setup.carryOut(request)).toBeNull();
    }
    expect(await setup.carryOut(request)).toMatchObject({
      outcome: 'done',
      invitation: 'unavailable',
    });
  });

  it('names the administrator by address when Control gives no name', async () => {
    const { setup, calls } = harness();
    await setup.carryOut({
      ...request,
      administrator: { email: 'ada@acme.test', firstName: null, lastName: null },
    });
    expect(calls).toContain('provision acme ada@acme.test');
  });
});

describe('cloud setup adapters', () => {
  it('splits the directory SQL into statements, keeping a DO block whole', () => {
    const statements = statementsOf(
      `-- a comment\nCREATE TABLE t (a int);\n\nREVOKE ALL ON t FROM PUBLIC;\nDO $$\nBEGIN\n  IF true THEN\n    PERFORM 1;\n  END IF;\nEND\n$$;\n`,
    );
    expect(statements).toEqual([
      'CREATE TABLE t (a int);',
      'REVOKE ALL ON t FROM PUBLIC;',
      'DO $$\nBEGIN\n  IF true THEN\n    PERFORM 1;\n  END IF;\nEND\n$$;',
    ]);
  });

  it('creates only a database whose name it can quote safely', () => {
    expect(databaseNameOf('postgresql://u:p@h:5432/docs_acme-ltd?sslmode=require')).toBe(
      'docs_acme-ltd',
    );
    expect(() => databaseNameOf('postgresql://u:p@h:5432/docs%22%3B%20drop')).toThrow();
    expect(() => databaseNameOf('postgresql://u:p@h:5432/')).toThrow();
  });
});
