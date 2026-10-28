import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Fee-default risk and the nudge a model recommends (S4-AI-06), over HTTP.
 *
 * The claims:
 *
 * **The model reads the ledger and nothing about who a family is.** The API
 * sends the AI service exactly the pinned feature list - days late, part
 * payments, reminders, channel facts - and no name, amount, gender, religion,
 * caste or concession. A child with no earlier bills is sent no history; a
 * family paying in parts is sent its part payments.
 *
 * **Asking sends nothing.** A run files proposals (through a fake AI service
 * that writes as ai_school_ai, the way the real one does) and the outbox stays
 * empty.
 *
 * **Only the office sees a score.** invoicing_payments W: a parent (R on the
 * module) and a teacher get 403, another school sees none of this school's.
 *
 * **A person confirms, and the reminder goes through the outbox** in the
 * confirm's transaction, on the recommended channel only, with the decision's
 * audit. Retried by the confirmer it writes nothing twice; by anyone else it
 * is a 409. A guardian who opted out of every channel is not reached - the
 * confirm is a 422 and nothing is queued. An expired proposal is a 410, a bill
 * paid since is a 409, and no permission is a 403.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const MIGRATIONS = join(ROOT, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_fee_risk_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const SERVICE_TOKEN = 'fake-ai-service-token-for-tests-only';
const PEOPLE = ['bursar', 'bursar2', 'parent', 'optout', 'teacher', 'guardian3', 'guardian4'];

let owner;
let aiDb;
let appDb;
let app;
let base;
let fake;
const asked = [];
const token = {};
const id = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  aiDb = new pg.Client({ connectionString: ownerUrl.toString() });
  await aiDb.connect();
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  fake = await fakeAiService();
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.AI_SERVICE_URL = fake.url;
  process.env.AI_SERVICE_TOKEN = SERVICE_TOKEN;

  id.school = await buildSchool('fee-risk-a', 'a.example');
  id.rival = await buildSchool('fee-risk-b', 'b.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('fee-risk-a', `${who}@a.example`);
  token.rival = await signIn('fee-risk-b', 'bursar@b.example');
});

test.after(async () => {
  await app?.close();
  await new Promise((resolve) => (fake ? fake.server.close(resolve) : resolve()));
  await appDb?.end();
  await aiDb?.end();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

/**
 * Stands in for services/ai: checks the bearer token, records what it was
 * sent, and files a nudge as ai_school_ai - the only role that can. Its
 * "model" is trivial on purpose (the real scoring is tested in
 * services/ai/tests/test_fee_default.py): the score is the days overdue,
 * and each guardian gets the first channel they allow and can be reached on.
 */
async function fakeAiService() {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const reply = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${SERVICE_TOKEN}` || req.url !== '/v1/proposals') {
      return reply(401, { error: 'unauthorised', message: 'No.' });
    }
    const body = JSON.parse(Buffer.concat(chunks).toString());
    asked.push(body);
    const { inputs } = body;
    const recipients = inputs.guardians.map((g) => {
      const channel = ['push', 'whatsapp', 'sms'].find((c) => g[c].allowed && g[c].reachable) ?? null;
      return { userId: g.userId, channel, why: channel ? `${channel} is allowed.` : 'Every channel is off.' };
    });
    const score = Math.min(100, inputs.bill.daysOverdue);
    try {
      await aiDb.query('BEGIN');
      await aiDb.query('SET LOCAL ROLE ai_school_ai');
      await aiDb.query("SELECT set_config('app.tenant_id', $1, true)", [body.tenantId]);
      const inserted = await aiDb.query(
        `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence,
                                  confidence, model, requested_by, idempotency_key, supersedes_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0.5, 'fake/fee-default', $8, $9, $10)
         ON CONFLICT (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
         RETURNING id`,
        [
          body.tenantId,
          body.branchId,
          body.kind,
          body.entityType,
          body.entityId,
          JSON.stringify({
            invoiceId: body.entityId,
            risk: { score, band: score >= 65 ? 'high' : score >= 35 ? 'medium' : 'low' },
            nudge: { sendAfter: null, recipients, reachable: recipients.filter((r) => r.channel).length },
          }),
          JSON.stringify([{ signal: 'days_overdue', detail: `${inputs.bill.daysOverdue} days late.`, weight: score }]),
          body.requestedBy,
          body.idempotencyKey,
          body.supersedes ?? null,
        ],
      );
      let row = inserted.rows[0];
      let created = true;
      if (!row) {
        created = false;
        row = (await aiDb.query('SELECT id FROM ai_proposal WHERE idempotency_key = $1', [body.idempotencyKey])).rows[0];
      }
      await aiDb.query('COMMIT');
      return reply(created ? 201 : 200, { proposal: { id: row.id }, confirmRequired: true });
    } catch (error) {
      await aiDb.query('ROLLBACK');
      return reply(422, { error: 'refused', message: error.message });
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const confirm = (proposalId, who, body = {}) => call('PATCH', `ai/proposals/${proposalId}/confirm`, who, body);

/** Reads as the owner, inside a school (the owner is held to row level security since 0072). */
async function inSchool(s, sql, params = []) {
  await owner.query('BEGIN');
  try {
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenant]);
    const { rows } = await owner.query(sql, params);
    await owner.query('COMMIT');
    return rows;
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}

/**
 * One school:
 *
 *   bursar, bursar2  invoicing_payments W, the school
 *   teacher          exams_grading W only
 *   parent           invoicing_payments R, own_children: guardian of Asha, with a phone app
 *   optout           guardian of Ben, every fee reminder channel turned off
 *   guardian3        guardian of Chen (no earlier bills), with a phone app
 *   guardian4        guardian of Dev (pays in parts), with a phone app
 *
 *   Asha  an overdue bill, and two earlier bills: one paid late, one on time
 *   Ben   an overdue bill
 *   Chen  an overdue bill and no history at all
 *   Dev   an overdue bill part paid twice, and an earlier bill paid in two parts
 */
async function buildSchool(slug, domain) {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const s = { people: {}, students: {}, bills: {} };
  s.tenant = (await q('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).id;
  s.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [s.tenant])
  ).id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  let phone = slug.endsWith('a') ? 919800000000 : 919810000000;
  for (const key of PEOPLE) {
    phone += 1;
    const user = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, phone, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id",
      [s.tenant, `${key} person`, `${key}@${domain}`, `+${phone}`],
    );
    await auth.setPassword(s.tenant, user.id, PASSWORD);
    s.people[key] = user.id;
  }

  const role = async (key, cells) => {
    const r = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [s.tenant, key]);
    for (const [module, level] of Object.entries(cells)) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
        s.tenant,
        r.id,
        module,
        level,
      ]);
    }
    return r.id;
  };
  const roles = {
    accounts: await role('accounts', { invoicing_payments: 'W', student_records: 'R' }),
    teacher: await role('class_teacher', { exams_grading: 'W' }),
    parent: await role('parent', { invoicing_payments: 'R', fee_payments: 'W' }),
  };
  const grant = (who, roleId, scope) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, $4)', [
      s.tenant,
      s.people[who],
      roleId,
      scope,
    ]);
  await grant('bursar', roles.accounts, null);
  await grant('bursar2', roles.accounts, null);
  await grant('teacher', roles.teacher, null);
  for (const who of ['parent', 'optout', 'guardian3', 'guardian4']) {
    await grant(who, roles.parent, { own_children: true });
  }

  const head = await q("INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id", [
    s.tenant,
  ]);
  let n = 0;
  const bill = async (studentId, dueDaysAgo, amount) => {
    n += 1;
    const row = await q(
      `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
       VALUES ($1, $2, $3, $4, '2026-27', $5, current_date - $6::int, 'issued') RETURNING id`,
      [s.tenant, s.branch, studentId, `INV-${slug}-${n}`, n, dueDaysAgo],
    );
    await owner.query(
      `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
       VALUES ($1, $2, $3, 'Tuition', $4)`,
      [s.tenant, row.id, head.id, amount],
    );
    return row.id;
  };
  s.pay = async (invoiceId, amount, paidAt = 'now()') =>
    owner.query(
      `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
                            provider, provider_ref, paid_at, settled_at, idempotency_key)
       VALUES ($1, $2, $3, $4, 'upi', 'succeeded', 'settled', 'acme-pay', $5, ${paidAt}, ${paidAt}, $6)`,
      [s.tenant, s.branch, invoiceId, amount, randomUUID(), randomUUID()],
    );

  for (const [key, no, name, guardian] of [
    ['asha', 'ADM-1', 'Asha Menon', 'parent'],
    ['ben', 'ADM-2', 'Ben Thomas', 'optout'],
    ['chen', 'ADM-3', 'Chen Li', 'guardian3'],
    ['dev', 'ADM-4', 'Dev Rao', 'guardian4'],
  ]) {
    s.students[key] = (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
         VALUES ($1, $2, $3, $4, 'enrolled') RETURNING id`,
        [s.tenant, s.branch, no, name],
      )
    ).id;
    await owner.query(
      "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
      [s.tenant, s.students[key], s.people[guardian]],
    );
  }
  for (const who of ['parent', 'guardian3', 'guardian4']) {
    await owner.query(
      `INSERT INTO device_token (tenant_id, user_id, installation_id, token, platform)
       VALUES ($1, $2, $3, $4, 'android')`,
      [s.tenant, s.people[who], `install-${slug}-${who}`, `fcm-${slug}-${who}`],
    );
  }
  await owner.query(
    `INSERT INTO notification_preference (tenant_id, user_id, event_kind, push, whatsapp, sms)
     VALUES ($1, $2, 'fee_due', false, false, false)`,
    [s.tenant, s.people.optout],
  );

  // Asha: two earlier bills, one paid 20 days late, one on time; and an overdue one.
  const late = await bill(s.students.asha, 120, 500000);
  await s.pay(late, 500000, "now() - interval '100 days'");
  const onTime = await bill(s.students.asha, 60, 500000);
  await s.pay(onTime, 500000, "now() - interval '61 days'");
  s.bills.asha = await bill(s.students.asha, 30, 500000);
  // Ben: an overdue bill.
  s.bills.ben = await bill(s.students.ben, 20, 300000);
  // Chen: an overdue bill and nothing before it.
  s.bills.chen = await bill(s.students.chen, 10, 300000);
  // Dev: an earlier bill paid in two parts; an overdue one part paid twice.
  const earlier = await bill(s.students.dev, 90, 400000);
  await s.pay(earlier, 200000, "now() - interval '95 days'");
  await s.pay(earlier, 200000, "now() - interval '88 days'");
  s.bills.dev = await bill(s.students.dev, 15, 400000);
  await s.pay(s.bills.dev, 100000, "now() - interval '14 days'");
  await s.pay(s.bills.dev, 100000, "now() - interval '5 days'");
  return s;
}

const askedAbout = (invoiceId) => asked.filter((a) => a.entityId === invoiceId).at(-1);
const nudgeFor = async (s, invoiceId) =>
  (
    await inSchool(
      s,
      "SELECT id, status FROM ai_proposal WHERE kind = 'nudge' AND entity_id = $1 ORDER BY created_at DESC LIMIT 1",
      [invoiceId],
    )
  )[0];
const outbox = (s, invoiceId) =>
  inSchool(
    s,
    `SELECT user_id, channel, status, skip_reason, event_kind, idempotency_key, payload
       FROM notification WHERE payload -> 'ref' ->> 'invoiceId' = $1 ORDER BY idempotency_key`,
    [invoiceId],
  );

// ------------------------------------------------------------------ asking

test('a run asks about every overdue bill and sends nothing', async () => {
  const s = id.school;
  const run = await call('POST', 'finance/fee-risk/run', 'bursar', {});
  assert.equal(run.status, 200, JSON.stringify(run.body));
  assert.deepEqual(run.body, { asked: 4, proposed: 4, replayed: 0, limit: 50 });
  for (const key of ['asha', 'ben', 'chen', 'dev']) {
    assert.equal((await nudgeFor(s, s.bills[key])).status, 'proposed');
    assert.equal((await outbox(s, s.bills[key])).length, 0, 'asking queues no reminder');
  }
  // The proposals name who asked, in the AI service's own audit event.
  const [audit] = await inSchool(s, "SELECT actor_kind FROM audit_event WHERE action = 'ai_proposal.proposed' LIMIT 1");
  assert.equal(audit.actor_kind, 'ai');

  // The same day again keeps what is on file.
  const again = await call('POST', 'finance/fee-risk/run', 'bursar', {});
  assert.deepEqual(again.body, { asked: 4, proposed: 0, replayed: 4, limit: 50 });
});

test('the model is sent exactly the pinned features, and nothing about who the family is', async () => {
  const s = id.school;
  const { BILL_FEATURES, HISTORY_FEATURES, CHANNEL_FACTS, TOP_LEVEL } = await import('../dist/fee-risk/fee-risk.features.js');
  assert.deepEqual(TOP_LEVEL, ['asOf', 'bill', 'history', 'usualPaymentHour', 'guardians']);
  assert.deepEqual(BILL_FEATURES, ['daysOverdue', 'shareUnpaid', 'paymentsOnThisBill', 'remindersSentThisBill']);
  assert.deepEqual(HISTORY_FEATURES, ['pastBills', 'pastBillsPaidLate', 'averageDaysLate', 'pastBillsPaidInParts']);
  assert.deepEqual(CHANNEL_FACTS, ['allowed', 'reachable', 'sent', 'followedByPayment']);

  const PROTECTED = /caste|religion|gender|sex|community|category|concession|disab|ethnic|name|address|pincode|income|amount|paise|class|section|phone/i;
  for (const key of ['asha', 'ben', 'chen', 'dev']) {
    const { inputs } = askedAbout(s.bills[key]);
    assert.deepEqual(Object.keys(inputs).sort(), [...TOP_LEVEL].sort());
    assert.deepEqual(Object.keys(inputs.bill).sort(), [...BILL_FEATURES].sort());
    assert.deepEqual(Object.keys(inputs.history).sort(), [...HISTORY_FEATURES].sort());
    for (const g of inputs.guardians) {
      assert.deepEqual(Object.keys(g).sort(), ['push', 'sms', 'userId', 'whatsapp']);
      for (const c of ['push', 'whatsapp', 'sms']) assert.deepEqual(Object.keys(g[c]).sort(), [...CHANNEL_FACTS].sort());
    }
    const keys = JSON.stringify(inputs).match(/"[A-Za-z]+":/g) ?? [];
    for (const k of keys) assert.doesNotMatch(k, PROTECTED, `${k} is not a feature`);
    // No value carries a name either.
    assert.doesNotMatch(JSON.stringify(inputs), /Menon|Thomas|person/);
  }

  const asha = askedAbout(s.bills.asha).inputs;
  assert.equal(asha.bill.daysOverdue, 30);
  assert.equal(asha.bill.shareUnpaid, 1);
  assert.equal(asha.history.pastBills, 2);
  assert.equal(asha.history.pastBillsPaidLate, 1);
  assert.equal(asha.guardians[0].push.allowed, true);
  assert.equal(asha.guardians[0].push.reachable, true);
});

test('no history: a child with no earlier bills is sent none', async () => {
  const { inputs } = askedAbout(id.school.bills.chen);
  assert.deepEqual(inputs.history, { pastBills: 0, pastBillsPaidLate: 0, averageDaysLate: 0, pastBillsPaidInParts: 0 });
  assert.equal(inputs.bill.paymentsOnThisBill, 0);
});

test('only part payments: they are counted as part payments, and lower the unpaid share', async () => {
  const { inputs } = askedAbout(id.school.bills.dev);
  assert.equal(inputs.bill.paymentsOnThisBill, 2);
  assert.equal(inputs.bill.shareUnpaid, 0.5);
  assert.equal(inputs.history.pastBills, 1);
  assert.equal(inputs.history.pastBillsPaidInParts, 1);
});

test('a guardian who opted out of every channel is sent as allowing none', async () => {
  const { inputs } = askedAbout(id.school.bills.ben);
  const [g] = inputs.guardians;
  assert.equal(g.userId, id.school.people.optout);
  for (const c of ['push', 'whatsapp', 'sms']) assert.equal(g[c].allowed, false);
});

test('the AI service unconfigured is a 503, not a crash', async () => {
  const saved = process.env.AI_SERVICE_TOKEN;
  delete process.env.AI_SERVICE_TOKEN;
  try {
    const run = await call('POST', 'finance/fee-risk/run', 'bursar', {});
    assert.equal(run.status, 503, JSON.stringify(run.body));
  } finally {
    process.env.AI_SERVICE_TOKEN = saved;
  }
});

// ----------------------------------------------------------------- reading

test('only the office reads a score: a parent and a teacher are refused, and nothing reaches them', async () => {
  const s = id.school;
  const list = await call('GET', 'finance/fee-risk', 'bursar');
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.equal(list.body.items.length, 4);
  assert.deepEqual(
    list.body.items.map((i) => i.studentName),
    ['Asha Menon', 'Ben Thomas', 'Dev Rao', 'Chen Li'],
    'highest score first',
  );
  const asha = list.body.items[0];
  assert.equal(asha.score, 30);
  assert.equal(asha.band, 'low');
  assert.equal(asha.reasons[0].signal, 'days_overdue');
  assert.equal(asha.recipients[0].name, 'parent person');
  assert.equal(asha.recipients[0].channel, 'push');

  for (const who of ['parent', 'teacher', 'optout']) {
    assert.equal((await call('GET', 'finance/fee-risk', who)).status, 403, who);
    assert.equal((await call('POST', 'finance/fee-risk/run', who, {})).status, 403, who);
  }
  assert.equal((await call('GET', 'finance/fee-risk', null)).status, 401);
  // The parent's own bills read as before, with no score anywhere in them.
  const bills = await call('GET', `finance/invoices?studentId=${s.students.asha}`, 'parent');
  assert.equal(bills.status, 200);
  assert.doesNotMatch(JSON.stringify(bills.body), /"(score|band|nudge|reasons|recipients)"/i);
});

test('another school reads zero of these rows, through the route and the database', async () => {
  const rival = await call('GET', 'finance/fee-risk', 'rival');
  assert.equal(rival.status, 200);
  assert.equal(rival.body.items.length, 0, 'the rival has asked nothing yet, and sees nothing of school A');

  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    const { rows } = await appDb.query("SELECT id FROM ai_proposal WHERE kind = 'nudge'");
    assert.equal(rows.length, 0);
    const { rows: byId } = await appDb.query('SELECT id FROM ai_proposal WHERE entity_id = $1', [id.school.bills.asha]);
    assert.equal(byId.length, 0);
  } finally {
    await appDb.query('ROLLBACK');
  }

  // A rival run files the rival's own, and still none of school A's.
  const run = await call('POST', 'finance/fee-risk/run', 'rival', {});
  assert.equal(run.body.asked, 4);
  const after = await call('GET', 'finance/fee-risk', 'rival');
  assert.ok(after.body.items.every((i) => Object.values(id.rival.bills).includes(i.invoiceId)));
  const p = await nudgeFor(id.school, id.school.bills.asha);
  assert.equal((await confirm(p.id, 'rival')).status, 404);
});

// -------------------------------------------------------------- confirming

test('no permission: a parent and a teacher cannot confirm a nudge', async () => {
  const s = id.school;
  const p = await nudgeFor(s, s.bills.asha);
  assert.equal((await confirm(p.id, 'parent')).status, 403);
  assert.equal((await confirm(p.id, 'teacher')).status, 403);
  assert.equal((await confirm(p.id, null)).status, 401);
  assert.equal((await nudgeFor(s, s.bills.asha)).status, 'proposed');
  assert.equal((await outbox(s, s.bills.asha)).length, 0);
});

test('a person confirms, and the reminder is queued through the outbox on the recommended channel', async () => {
  const s = id.school;
  const p = await nudgeFor(s, s.bills.asha);
  const done = await confirm(p.id, 'bursar', { note: 'Gentle reminder.' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'accepted');
  assert.equal(done.body.applied.entityType, 'invoice');
  assert.equal(done.body.applied.entityId, s.bills.asha);
  assert.deepEqual(done.body.applied.detail.channels, ['push']);
  assert.equal(done.body.applied.detail.queued, 1);

  const rows = await outbox(s, s.bills.asha);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, s.people.parent);
  assert.equal(rows[0].channel, 'push');
  assert.equal(rows[0].event_kind, 'fee_due');
  assert.equal(rows[0].status, 'queued');
  assert.match(rows[0].idempotency_key, new RegExp(`^fee_nudge:${p.id}:`));
  // The ordinary reminder: ids only, never a score or an amount.
  assert.doesNotMatch(JSON.stringify(rows[0].payload), /score|risk|paise|amount/i);

  // The decision and the queueing, audited in one transaction by the person.
  const audits = await inSchool(
    s,
    `SELECT action, actor_label FROM audit_event
      WHERE (action = 'ai_proposal.accepted' AND entity_id = $1)
         OR (action = 'notification.queued' AND after ->> 'dedupe' = $2)`,
    [p.id, `fee_nudge:${p.id}`],
  );
  assert.deepEqual(audits.map((a) => a.action).sort(), ['ai_proposal.accepted', 'notification.queued']);
  assert.ok(audits.every((a) => a.actor_label === 'bursar person'));
});

test('double confirm: the confirmer is answered with what was committed, anyone else gets a 409', async () => {
  const s = id.school;
  const p = await nudgeFor(s, s.bills.asha);
  const again = await confirm(p.id, 'bursar');
  assert.equal(again.status, 200);
  assert.equal(again.body.replayed, true);
  assert.equal((await confirm(p.id, 'bursar2')).status, 409);
  assert.equal((await outbox(s, s.bills.asha)).length, 1, 'nothing queued twice');

  // Two at once on a fresh nudge still queue one reminder.
  const q = await nudgeFor(s, s.bills.dev);
  const both = await Promise.all([confirm(q.id, 'bursar'), confirm(q.id, 'bursar')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 200]);
  assert.equal((await outbox(s, s.bills.dev)).length, 1);
});

test('a guardian who opted out of every channel is not reached: 422, nothing queued', async () => {
  const s = id.school;
  const p = await nudgeFor(s, s.bills.ben);
  const refused = await confirm(p.id, 'bursar');
  assert.equal(refused.status, 422, JSON.stringify(refused.body));
  assert.match(refused.body.message, /telephone/);
  assert.equal((await nudgeFor(s, s.bills.ben)).status, 'proposed');
  assert.equal((await outbox(s, s.bills.ben)).length, 0);
  // It can still be rejected, with a reason.
  const rejected = await call('PATCH', `ai/proposals/${p.id}/reject`, 'bursar', { reason: 'Telephoned instead.' });
  assert.equal(rejected.status, 200);
});

test('a bill paid since the model looked is stale: 409, nothing queued', async () => {
  const s = id.school;
  const p = await nudgeFor(s, s.bills.chen);
  await s.pay(s.bills.chen, 100000);
  const stale = await confirm(p.id, 'bursar');
  assert.equal(stale.status, 409, JSON.stringify(stale.body));
  assert.match(stale.body.message, /Money arrived/);
  assert.equal((await outbox(s, s.bills.chen)).length, 0);
});

test('an expired proposal: 410, nothing queued', async () => {
  const s = id.school;
  await aiDb.query('BEGIN');
  let p;
  try {
    await aiDb.query('SET LOCAL ROLE ai_school_ai');
    await aiDb.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenant]);
    const { rows } = await aiDb.query(
      `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence, model, created_at)
       VALUES ($1, $2, 'nudge', 'invoice', $3, $4, $5, 'fake/fee-default', now() - interval '8 days')
       RETURNING id`,
      [
        s.tenant,
        s.branch,
        s.bills.chen,
        JSON.stringify({
          risk: { score: 50, band: 'medium' },
          nudge: { sendAfter: null, recipients: [{ userId: s.people.guardian3, channel: 'push', why: 'x' }] },
        }),
        JSON.stringify([{ signal: 'days_overdue', detail: 'Late.', weight: 50 }]),
      ],
    );
    p = rows[0].id;
    await aiDb.query('COMMIT');
  } catch (error) {
    await aiDb.query('ROLLBACK');
    throw error;
  }
  const gone = await confirm(p, 'bursar');
  assert.equal(gone.status, 410, JSON.stringify(gone.body));
  assert.equal((await outbox(s, s.bills.chen)).length, 0);
  // And it is not on the office's list.
  const list = await call('GET', 'finance/fee-risk', 'bursar');
  assert.ok(!list.body.items.some((i) => i.proposalId === p));
});

test('a confirmed nudge is no longer on the list; a decided one stays out', async () => {
  const list = await call('GET', 'finance/fee-risk', 'bursar');
  const ids = list.body.items.map((i) => i.invoiceId);
  assert.ok(!ids.includes(id.school.bills.asha));
  assert.ok(!ids.includes(id.school.bills.ben));
});
