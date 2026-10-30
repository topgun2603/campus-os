import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';

/**
 * The settlement cycle: a workflow that never finishes.
 *
 * Two things are worth testing and neither is the happy path. It has
 * to keep going when the aggregator says nothing useful - a school
 * nobody has onboarded must not fail the cycle forever - and it has to
 * put the same disagreement in front of a person every day rather than
 * once.
 *
 * The cycle half runs against a time-skipping test server, because a
 * daily pass is not otherwise observable. The activity half runs
 * against a real database with the real service and a fake aggregator.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_cycle_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

let owner;
let context;
let activities;
let fake;
const id = {};
const stub = { transfers: [] };

test.before(async () => {
  fake = createServer((request, response) => {
    response.setHeader('content-type', 'application/json');
    const url = request.url ?? '';
    if (url.startsWith('/transfers?')) {
      const query = new URLSearchParams(url.slice('/transfers?'.length));
      const settlement = query.get('recipient_settlement_id');
      const items = Number(query.get('skip') ?? 0) > 0
        ? []
        : stub.transfers.filter((t) => !settlement || t.recipient_settlement_id === settlement);
      response.end(JSON.stringify({ items }));
      return;
    }
    response.statusCode = 404;
    response.end(JSON.stringify({ error: { description: 'no such thing' } }));
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));

  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'a-webhook-secret';
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  await buildSchool();

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../dist/app.module.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const { SettlementsService } = await import('../dist/payments/settlements.service.js');
  const { settlementActivities } = await import('../dist/workflows/settlement.activities.js');

  context = await NestFactory.createApplicationContext(AppModule, { logger: false });
  activities = settlementActivities(context.get(DatabaseService), context.get(SettlementsService));
});

test.after(async () => {
  await context?.close();
  await owner?.end();
  await new Promise((resolve) => fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('cycle-school', 'Cycle School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [id.tenant],
  );
  id.branch = b.rows[0].id;

  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'ADM-1', 'Aarav Sharma', 'enrolled') RETURNING id`,
    [id.tenant, id.branch],
  );
  id.student = s.rows[0].id;

  const head = await owner.query(
    "INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id",
    [id.tenant],
  );
  id.feeHead = head.rows[0].id;
}

let instalment = 0;
async function collected(amountPaise, orderId) {
  instalment += 1;
  const invoice = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', $5, current_date + 7, 'issued') RETURNING id`,
    [id.tenant, id.branch, id.student, `INV-${instalment}`, instalment],
  );
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', $4)`,
    [id.tenant, invoice.rows[0].id, id.feeHead, amountPaise],
  );
  await owner.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
        provider, provider_ref, idempotency_key, paid_at, transfer_account_ref)
     VALUES ($1, $2, $3, $4, 'upi', 'succeeded', 'held', 'razorpay', $5, $6, now(), 'acc_cycle')`,
    [id.tenant, id.branch, invoice.rows[0].id, amountPaise, orderId, `k-${orderId}`],
  );
}

/** A Route transfer to this school, settled in `settlement` or not yet. */
const transfer = (id_, orderId, amount, settlement = null) => ({
  id: id_,
  source: orderId,
  recipient: 'acc_cycle',
  amount,
  recipient_settlement_id: settlement?.id ?? null,
  recipient_settlement: settlement,
});
const settlementOf = (ref, amount, fees = 0) => ({
  id: ref,
  amount,
  fees,
  tax: 0,
  status: 'processed',
  created_at: Math.floor(Date.now() / 1000),
});

// ------------------------------------------------------- the activities

test('a school nobody has onboarded does not fail the cycle', async () => {
  /*
   * Fees can be collected before anybody records a payout account, and
   * a cycle that threw here would retry six times and then die - so
   * the school would never be imported even after somebody fixed it.
   * It is a state of the world, not a fault.
   */
  const pass = await activities.importSettlements({ tenantId: id.tenant });
  assert.deepEqual(pass, { recorded: 0, matched: 0, needsAttention: [] });
});

test('once there is an account, a pass records what arrived', async () => {
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', 'acc_cycle', 'active', 'activated', 'acc_cycle', now())`,
    [id.tenant],
  );
  await collected(250000, 'order_one');

  stub.transfers = [transfer('trf_1', 'order_one', 250000, settlementOf('setl_day1', 249000, 1000))];

  const pass = await activities.importSettlements({ tenantId: id.tenant });
  assert.equal(pass.recorded, 1);
  assert.equal(pass.matched, 1);
  assert.deepEqual(pass.needsAttention, []);

  const { rows } = await owner.query(
    "SELECT escrow_state FROM payment WHERE provider_ref = 'order_one'",
  );
  assert.equal(rows[0].escrow_state, 'settled');
});

test('tomorrow’s pass over the same window records nothing twice', async () => {
  // The window overlaps the last six passes on purpose - that overlap
  // is what matches a payment whose recon line arrived a day late.
  const pass = await activities.importSettlements({ tenantId: id.tenant });
  assert.equal(pass.recorded, 0);
  assert.equal(pass.matched, 0);
});

test('a payment whose transfer settles late is matched by a later pass', async () => {
  /*
   * The reason this is a cycle rather than one call. The transfer is made
   * at capture and settles from the school's linked account on the
   * aggregator's cycle, so on the first day the money is on its way and
   * has not arrived.
   */
  await collected(100000, 'order_late');
  stub.transfers = [transfer('trf_2', 'order_late', 100000)];

  const first = await activities.importSettlements({ tenantId: id.tenant });
  assert.equal(first.recorded, 0);
  assert.equal(first.matched, 0, 'the transfer is made; it has not settled');
  assert.deepEqual(first.needsAttention, [], 'money in transit is not a discrepancy');

  const held = await owner.query(
    "SELECT escrow_state FROM payment WHERE provider_ref = 'order_late'",
  );
  assert.equal(held.rows[0].escrow_state, 'held');

  // The next day it has gone out.
  stub.transfers = [transfer('trf_2', 'order_late', 100000, settlementOf('setl_day2', 100000))];
  const second = await activities.importSettlements({ tenantId: id.tenant });
  assert.equal(second.recorded, 1);
  assert.equal(second.matched, 1);

  const settled = await owner.query(
    "SELECT escrow_state FROM payment WHERE provider_ref = 'order_late'",
  );
  assert.equal(settled.rows[0].escrow_state, 'settled');
});

test('a disagreement is written down every time it is seen', async () => {
  /*
   * Deliberately repeated rather than reported once. A one-off alert
   * is read on a busy Tuesday and forgotten, and what it is about is
   * money that is either missing or was never ours.
   */
  await activities.reportUnreconciled(id.tenant, ['00000000-0000-7000-8000-000000000001']);
  await activities.reportUnreconciled(id.tenant, ['00000000-0000-7000-8000-000000000001']);

  const { rows } = await owner.query(
    `SELECT count(*)::int AS n, min(actor_label) AS who FROM audit_event
      WHERE action = 'settlement.unreconciled'`,
  );
  assert.equal(rows[0].n, 2);
  assert.equal(rows[0].who, 'Settlement cycle');
});

test('reporting nothing writes nothing', async () => {
  // mutate() refuses a transaction that records no audit event, so an
  // empty list must not open one at all.
  await activities.reportUnreconciled(id.tenant, []);
  const { rows } = await owner.query(
    `SELECT count(*)::int AS n FROM audit_event WHERE action = 'settlement.unreconciled'`,
  );
  assert.equal(rows[0].n, 2);
});

test('money in the wrong place is written down every day, on the payment’s own trail', async () => {
  /*
   * S2-PAY-07: a transfer to the wrong account, a transfer that failed, a
   * refund that left the school holding the fee. Each is reported every
   * pass, like a payout that does not reconcile, and nothing is moved.
   */
  const one = '00000000-0000-7000-8000-0000000000a1';
  const two = '00000000-0000-7000-8000-0000000000a2';
  const three = '00000000-0000-7000-8000-0000000000a3';
  const trouble = { misdirected: [one], transferFailed: [two], refundLeftTransfer: [three] };
  await activities.reportTransferTrouble(id.tenant, trouble);
  await activities.reportTransferTrouble(id.tenant, trouble);

  const { rows } = await owner.query(
    `SELECT action, count(*)::int AS n, min(actor_label) AS who, min(entity_id::text) AS entity
       FROM audit_event
      WHERE action LIKE 'payment.%_unresolved'
      GROUP BY action ORDER BY action`,
  );
  assert.deepEqual(
    rows.map((r) => ({ ...r })),
    [
      { action: 'payment.refund_left_transfer_unresolved', n: 2, who: 'Settlement cycle', entity: three },
      { action: 'payment.transfer_failed_unresolved', n: 2, who: 'Settlement cycle', entity: two },
      { action: 'payment.transfer_misdirected_unresolved', n: 2, who: 'Settlement cycle', entity: one },
    ],
  );

  // Nothing to report opens no transaction at all.
  await activities.reportTransferTrouble(id.tenant, {
    misdirected: [],
    transferFailed: [],
    refundLeftTransfer: [],
  });
  const after = await owner.query(
    `SELECT count(*)::int AS n FROM audit_event WHERE action LIKE 'payment.%_unresolved'`,
  );
  assert.equal(after.rows[0].n, 6);
});

// ------------------------------------------------------------ the cycle

test('the cycle keeps asking, day after day', async () => {
  /*
   * A daily pass is not otherwise observable: this asserts thirty days
   * of it in about a second, which is the only reason the deadline and
   * the interval can be tested at all.
   */
  const env = await TestWorkflowEnvironment.createTimeSkipping();
  let passes = 0;
  let reported = 0;
  const troubled = [];

  try {
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: 'settlement-test',
      workflowsPath: join(HERE, '..', 'dist', 'workflows', 'settlement.workflow.js'),
      activities: {
        importSettlements: async () => {
          passes += 1;
          // Every third pass finds a payout that does not add up.
          return passes % 3 === 0
            ? { recorded: 1, matched: 2, needsAttention: ['a-payout'] }
            : passes % 3 === 1
              ? { recorded: 1, matched: 2, needsAttention: [], transferFailed: ['a-payment'] }
              : { recorded: 1, matched: 2, needsAttention: [] };
        },
        reportUnreconciled: async () => {
          reported += 1;
        },
        reportTransferTrouble: async (_tenant, trouble) => {
          troubled.push(trouble);
        },
      },
    });

    const handle = await env.client.workflow.start('settlementCycle', {
      taskQueue: 'settlement-test',
      workflowId: `settlement-test-${randomUUID()}`,
      args: [{ tenantId: id.tenant }],
    });

    await worker.runUntil(async () => {
      // Five days of skipped time, then look.
      await env.sleep('5 days');
    });

    assert.ok(passes >= 5, `expected a pass a day, got ${passes}`);
    assert.ok(reported >= 1, 'a disagreement should have been reported');
    // A failed transfer is reported the day it is seen, and only then.
    assert.ok(troubled.length >= 1, 'a failed transfer should have been reported');
    for (const trouble of troubled) {
      assert.deepEqual(trouble, {
        misdirected: [],
        transferFailed: ['a-payment'],
        refundLeftTransfer: [],
      });
    }

    await handle.terminate('test finished');
  } finally {
    await env.teardown();
  }
});
