import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';

/**
 * The monthly payroll workflow, in two halves.
 *
 * The workflow itself is tested against a time-skipping test server,
 * with the activities stubbed. That is the only way to assert the part
 * that matters - it waits days for a human, and gives up after a month -
 * without a test that takes a month.
 *
 * The activities are tested against a real database with the real
 * services, because they are where the money is: drafting from a
 * standing salary, refusing to draft a payslip for somebody who has
 * none, and being safe to retry after a half-finished run.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_payroll_wf_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

let owner;
let context;
let activities;
const id = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  await buildSchool();

  // The real application, booted without an HTTP listener - exactly
  // what the worker does.
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../dist/app.module.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const { StaffService } = await import('../dist/staff/staff.service.js');
  const { payrollActivities } = await import('../dist/workflows/payroll.activities.js');

  context = await NestFactory.createApplicationContext(AppModule, { logger: false });
  activities = payrollActivities(context.get(DatabaseService), context.get(StaffService));
});

test.after(async () => {
  await context?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('wf-school', 'Workflow School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [id.tenant],
  );
  id.branch = b.rows[0].id;

  const staff = async (name, employeeNo, over = {}) => {
    const { rows } = await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, left_on, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        id.tenant,
        id.branch,
        employeeNo,
        name,
        over.joinedOn ?? '2020-06-01',
        over.leftOn ?? null,
        over.status ?? 'active',
      ],
    );
    return rows[0].id;
  };
  id.meera = await staff('Meera Iyer', 'EMP-1');
  id.ravi = await staff('Ravi Kumar', 'EMP-2');
  // On the roll, and nobody has said what he is paid.
  id.unpaid = await staff('Arun Nair', 'EMP-3');
  // Left in February; March's run is not his.
  id.gone = await staff('Priya Das', 'EMP-4', { leftOn: '2026-02-28', status: 'left' });

  const component = async (key, name, kind) => {
    const { rows } = await owner.query(
      `INSERT INTO salary_component (tenant_id, key, name, kind)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [id.tenant, key, name, kind],
    );
    return rows[0].id;
  };
  id.basic = await component('basic', 'Basic', 'earning');
  id.pf = await component('pf', 'Provident Fund', 'deduction');

  const salary = (staffId, componentId, amountPaise, from, to = null) =>
    owner.query(
      `INSERT INTO staff_salary
         (tenant_id, staff_id, component_id, amount_paise, effective_from, effective_to)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id.tenant, staffId, componentId, amountPaise, from, to],
    );

  await salary(id.meera, id.basic, 4000000, '2026-01-01');
  await salary(id.meera, id.pf, 480000, '2026-01-01');
  // A raise from May, so April must still be drafted at the old figure.
  await salary(id.ravi, id.basic, 3000000, '2026-01-01', '2026-04-30');
  await salary(id.ravi, id.basic, 3600000, '2026-05-01');
  await salary(id.gone, id.basic, 2000000, '2026-01-01');
}

const runRow = async (runId) => {
  const { rows } = await owner.query(
    'SELECT status, gross_paise, net_paise FROM payroll_run WHERE id = $1',
    [runId],
  );
  return rows[0];
};

// ------------------------------------------------------- the activities

test('a run is drafted from what people are actually paid', async () => {
  const drafted = await activities.draftRun({
    tenantId: id.tenant,
    branchId: id.branch,
    period: '2026-04-01',
  });

  assert.equal(drafted.drafted, 2, 'Meera and Ravi, not the two who cannot be drafted');
  // Named rather than drafted at zero. A payslip for nothing looks like
  // a decision somebody made.
  assert.deepEqual(drafted.skipped, [id.unpaid]);

  const { rows } = await owner.query(
    `SELECT s.full_name, p.gross_paise, p.deduction_paise, p.net_paise
       FROM payslip p JOIN staff s ON s.id = p.staff_id
      WHERE p.run_id = $1 ORDER BY s.full_name`,
    [drafted.runId],
  );
  assert.deepEqual(
    rows.map((r) => [r.full_name, Number(r.net_paise)]),
    [
      ['Meera Iyer', 3520000],
      // April, so the old figure - the May raise must not reach back.
      ['Ravi Kumar', 3000000],
    ],
  );
  assert.equal(Number(rows[0].deduction_paise), 480000);

  id.run = drafted.runId;
});

test('somebody who left before the month is not on it', async () => {
  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM payslip WHERE run_id = $1 AND staff_id = $2',
    [id.run, id.gone],
  );
  assert.equal(rows[0].n, 0);
});

test('drafting twice adds nobody twice', async () => {
  /*
   * The activity is retried on failure and is not atomic: a database
   * that goes away halfway through leaves some payslips written. A
   * doubled payslip is somebody paid twice, and nobody finds it until
   * the bank statement.
   */
  const again = await activities.draftRun({
    tenantId: id.tenant,
    branchId: id.branch,
    period: '2026-04-15',
  });
  assert.equal(again.runId, id.run, 'the same month is the same run');

  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM payslip WHERE run_id = $1',
    [id.run],
  );
  assert.equal(rows[0].n, 2);
});

test('the run says a workflow drafted it, not a person', async () => {
  const { rows } = await owner.query(
    `SELECT actor_label, actor_kind FROM audit_event
      WHERE action = 'payroll.run_opened' ORDER BY occurred_at DESC LIMIT 1`,
  );
  assert.equal(rows[0].actor_label, 'Payroll workflow');
  // No user, so the trail says system rather than naming somebody who
  // was not there.
  assert.equal(rows[0].actor_kind, 'system');
});

test('the workflow marks a run paid only through the same door a person uses', async () => {
  // Approved the way a person approves it: the table requires an
  // approver and a time, which is the constraint that stops a run
  // becoming approved by nobody.
  await owner.query(
    `UPDATE payroll_run
        SET status = 'approved', approved_at = now(), approved_by_label = 'A Bursar'
      WHERE id = $1`,
    [id.run],
  );
  await activities.markPaid(id.tenant, id.run);

  const row = await runRow(id.run);
  assert.equal(row.status, 'paid');
  // Totals are the database's, from the payslips.
  assert.equal(Number(row.net_paise), 6520000);
});

test('giving up is recorded and changes nothing', async () => {
  /*
   * The run is deliberately not cancelled. A month of salaries deleted
   * by a timer, with no trace of why, is the worst thing this workflow
   * could do.
   */
  const before = await runRow(id.run);
  await activities.recordAbandoned(id.tenant, id.run);

  const { rows } = await owner.query(
    `SELECT summary FROM audit_event
      WHERE action = 'payroll.approval_abandoned' ORDER BY occurred_at DESC LIMIT 1`,
  );
  assert.match(rows[0].summary, /untouched/);
  assert.deepEqual(await runRow(id.run), before);
});

// --------------------------------------------------------- the workflow

/**
 * The waiting, without waiting.
 *
 * A time-skipping test server runs the workflow's timers instantly, so
 * "sleeps an hour, 720 times, then gives up" is a test that finishes in
 * a second. The activities are stubs here on purpose: what is under
 * test is the decision to wait, to stop, and what it does at each end.
 */
async function runWorkflow(stubs) {
  const env = await TestWorkflowEnvironment.createTimeSkipping();
  try {
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: 'payroll-test',
      workflowsPath: join(HERE, '..', 'dist', 'workflows', 'payroll.workflow.js'),
      activities: stubs,
    });

    return await worker.runUntil(
      env.client.workflow.execute('payrollRun', {
        taskQueue: 'payroll-test',
        workflowId: `test-${randomUUID()}`,
        args: [{ tenantId: id.tenant, branchId: id.branch, period: '2026-04-01' }],
      }),
    );
  } finally {
    await env.teardown();
  }
}

const drafted = { runId: 'run-1', drafted: 2, skipped: [] };

test('it waits for an approval and then pays', async () => {
  let asked = 0;
  let paid = false;
  const result = await runWorkflow({
    draftRun: async () => drafted,
    // Nobody for the first few hours, then somebody approves it.
    runStatus: async () => (++asked < 5 ? 'draft' : 'approved'),
    markPaid: async () => {
      paid = true;
    },
    recordAbandoned: async () => {
      throw new Error('should not give up on a run that was approved');
    },
  });

  assert.equal(result.outcome, 'paid');
  assert.equal(paid, true);
  assert.ok(asked >= 5, 'it kept asking rather than deciding for itself');
});

test('it never approves anything itself', async () => {
  // The non-negotiable: a human commits. Thirty days of nobody deciding
  // ends in a record, not in a payment.
  let paid = false;
  let abandoned = false;
  const result = await runWorkflow({
    draftRun: async () => drafted,
    runStatus: async () => 'draft',
    markPaid: async () => {
      paid = true;
    },
    recordAbandoned: async () => {
      abandoned = true;
    },
  });

  assert.equal(result.outcome, 'abandoned');
  assert.equal(paid, false);
  assert.equal(abandoned, true);
});

test('a cancelled run ends the workflow rather than failing it', async () => {
  const result = await runWorkflow({
    draftRun: async () => drafted,
    runStatus: async () => 'cancelled',
    markPaid: async () => {
      throw new Error('a cancelled run must not be paid');
    },
    recordAbandoned: async () => {
      throw new Error('cancelled is a decision, not an abandonment');
    },
  });
  assert.equal(result.outcome, 'cancelled');
});

test('one school cannot read another school’s workflow', async () => {
  /*
   * Temporal is a second store with no row level security in it, so
   * this is the one place in the API where tenant isolation is a line
   * of TypeScript rather than a database policy. A bare handle lookup
   * would hand one school another's payroll state for the cost of
   * guessing an id - which is why the tenant is the first field of the
   * id, and why this test exists at all.
   */
  const { WorkflowsController } = await import('../dist/workflows/workflows.controller.js');
  const { runInTenantContext } = await import('../dist/database/tenant-context.js');

  const controller = new WorkflowsController({
    payrollRunStatus: () => {
      throw new Error('it should not have got as far as asking the cluster');
    },
  });

  await runInTenantContext({ tenantId: id.tenant, actorLabel: 'A Bursar' }, async () => {
    // An arrow, because the check rejects the id before it ever
    // reaches the cluster - so it throws rather than returning a
    // rejected promise.
    // Refused by the guard's reach check now (S2-API-17): another school's
    // workflow is answered exactly like an id that names nothing.
    await assert.rejects(
      async () => controller.state(`payroll:${randomUUID()}:${randomUUID()}:2026-04`),
      /Not permitted for this payroll run/,
    );
  });
});

test('a run somebody paid by hand is left alone', async () => {
  // Marking it paid again would put the workflow's name on a payment a
  // person made.
  const result = await runWorkflow({
    draftRun: async () => drafted,
    runStatus: async () => 'paid',
    markPaid: async () => {
      throw new Error('it was already paid');
    },
    recordAbandoned: async () => {
      throw new Error('it was already paid');
    },
  });
  assert.equal(result.outcome, 'paid');
});
