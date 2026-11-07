import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Consolidated finance and the group P&L, over HTTP (S4-GRP-02).
 *
 * One trust, three campuses, July to September 2026 (amounts in paise):
 *
 *   North  Fees: 1,00,000 paid in July; nothing in August; 50,000 and 30,000
 *          in September, plus a failed 20,000 that never arrived, and 50,000
 *          paid at 01:30 on 1 October in Kolkata (still 30 September in UTC),
 *          which is October's. Payroll: a draft August run of 99,999 that is
 *          not a cost, and an approved September run of 60,000. One course
 *          sold in September: the school's share 14,970. Donations in
 *          September: 5,00,000 to a campaign and 1,00,000 to the general fund,
 *          restricted funds, never income. Owed at 30 September: 80,000 not
 *          yet due, 50,000 fifteen days late, 40,000 152 days late.
 *   South  Fees 2,00,000 in August against a bill of 2,50,000 due 31 August.
 *          Payroll 70,000 paid for August, 70,000 approved for September.
 *          Nothing else, ever.
 *   Far    Nothing at all.
 *
 * The director's grant has no branch. The pair head holds North and South.
 * The narrowed head holds the cell on a grant narrowed to sections, which a
 * money module never counts. The teacher holds no cell. A rival school has a
 * campus with fees of its own.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_groupfin_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['director', 'pairhead', 'northhead', 'narrowed', 'teacher'];
const Q3 = { from: '2026-07', to: '2026-09' };

let owner;
let base;
let app;
const token = {};
const id = { user: {}, branch: {}, rival: {} };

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
  await buildRival();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('fin-school', `${who}@fin.example`);
  token.rival = await signIn('fin-rival', 'rival@rival.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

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

const call = async (who, path, query = Q3) => {
  const url = new URL(`${base}${path}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: who ? { authorization: `Bearer ${token[who]}` } : {} });
  const text = await response.text();
  const json = response.headers.get('content-type')?.includes('json') && text ? JSON.parse(text) : null;
  return { status: response.status, body: json, text, type: response.headers.get('content-type') ?? '' };
};
const finance = (who, query) => call(who, '/v1/group/finance', query);
const csv = (who, query) => call(who, '/v1/group/finance/csv', query);

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);

async function people(tenantId, domain, keys) {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const out = {};
  for (const key of keys) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, key, `${key}@${domain}`],
    );
    await auth.setPassword(tenantId, userId, PASSWORD);
    out[key] = userId;
  }
  return out;
}

async function role(tenantId, key, cells) {
  const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, key]);
  for (const [module, level] of Object.entries(cells)) {
    await q('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
      tenantId,
      roleId,
      module,
      level,
    ]);
  }
  return roleId;
}

/** A campus with one pupil (bills need a pupil), returned as ids. */
async function campus(tenantId, code, name, head) {
  const branchId = (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [tenantId, code, name])).id;
  const classId = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
      [tenantId, branchId],
    )
  ).id;
  const sectionId = (await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [tenantId, classId])).id;
  const studentId = (
    await q(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $3, $4) RETURNING id`,
      [tenantId, branchId, `${code}-1`, sectionId],
    )
  ).id;
  return { tenantId, branchId, studentId, head, instalment: 0 };
}

/** An issued bill of `net` paise, its total kept by the invoice's own triggers. */
async function bill(c, net, issuedOn, dueOn) {
  c.instalment += 1;
  const { id: invoiceId } = await q(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, instalment_no, issued_on, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', $5, $6, $7, 'issued') RETURNING id`,
    [c.tenantId, c.branchId, c.studentId, `INV-${randomUUID().slice(0, 8)}`, c.instalment, issuedOn, dueOn],
  );
  await q(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', $4)`,
    [c.tenantId, invoiceId, c.head, net],
  );
  return invoiceId;
}

async function pay(c, invoiceId, amount, paidAt, status = 'succeeded') {
  await q(
    `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status, paid_at, idempotency_key)
     VALUES ($1, $2, $3, $4, 'cash', $5, $6, $7)`,
    [c.tenantId, c.branchId, invoiceId, amount, status, paidAt, randomUUID()],
  );
}

async function payroll(c, period, status, gross) {
  await q(
    `INSERT INTO payroll_run (tenant_id, branch_id, period, status, gross_paise, net_paise,
                              approved_by_label, approved_at, paid_at)
     VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8)`,
    [
      c.tenantId,
      c.branchId,
      period,
      status,
      gross,
      status === 'draft' ? null : 'principal',
      status === 'draft' ? null : new Date(),
      status === 'paid' ? new Date() : null,
    ],
  );
}

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('fin-school', 'Sunrise Group') RETURNING id")).id;
  Object.assign(id.user, await people(id.tenant, 'fin.example', PEOPLE));
  const head = (await q("INSERT INTO fee_head (tenant_id, key, name, ordinal) VALUES ($1, 'tuition', 'Tuition', 1) RETURNING id", [id.tenant])).id;

  const north = await campus(id.tenant, 'NORTH', 'North', head);
  const south = await campus(id.tenant, 'SOUTH', 'South', head);
  const far = await campus(id.tenant, 'FAR', 'Far', head);
  Object.assign(id.branch, { north: north.branchId, south: south.branchId, far: far.branchId });

  const director = await role(id.tenant, 'group_director', { group_finance: 'R' });
  const teacher = await role(id.tenant, 'class_teacher', { attendance: 'W', student_records: 'R' });
  const grant = (who, roleId, branchId, scope = null) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('director', director, null);
  await grant('pairhead', director, north.branchId);
  await grant('pairhead', director, south.branchId);
  await grant('northhead', director, north.branchId);
  await grant('narrowed', director, north.branchId, { own_sections: true });
  await grant('teacher', teacher, null);

  // North's bills and what was paid on them.
  const julyBill = await bill(north, 100000, '2026-06-15', '2026-07-01');
  await pay(north, julyBill, 100000, '2026-07-10T10:00:00+05:30');
  const lateBill = await bill(north, 100000, '2026-09-01', '2026-09-15');
  await pay(north, lateBill, 50000, '2026-09-12T10:00:00+05:30');
  // 01:30 on 1 October in Kolkata, 20:00 on 30 September in UTC: October's.
  await pay(north, lateBill, 50000, '2026-09-30T20:00:00Z');
  const paidBill = await bill(north, 30000, '2026-09-01', '2026-09-10');
  await pay(north, paidBill, 30000, '2026-09-05T10:00:00+05:30');
  const notDue = await bill(north, 80000, '2026-09-20', '2026-10-15');
  await pay(north, notDue, 20000, '2026-09-21T10:00:00+05:30', 'failed');
  await bill(north, 40000, '2026-04-01', '2026-05-01');

  await payroll(north, '2026-08-01', 'draft', 99999);
  await payroll(north, '2026-09-01', 'approved', 60000);

  // One course sold at North in September. A taxable sale needs the school's GSTIN.
  await q("UPDATE tenant SET gstin = '33AAATG0001A1ZZ', state_code = '33' WHERE id = $1", [id.tenant]);
  const course = (
    await q(
      `INSERT INTO course (tenant_id, branch_id, title, academic_year, owner_user_id, status, published_at)
       VALUES ($1, $2, 'Quadratics', '2026-27', $3, 'published', now()) RETURNING id`,
      [id.tenant, north.branchId, id.user.director],
    )
  ).id;
  const listing = (
    await q(
      `INSERT INTO course_listing (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
                                   creator_user_id, creator_share_bp, on_sale)
       VALUES ($1, $2, $3, 49900, 1800, '999293', $4, 7000, true) RETURNING id`,
      [id.tenant, north.branchId, course, id.user.director],
    )
  ).id;
  const series = (
    await q(
      `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
       VALUES ($1, $2, 'taxable', '2026-27', 'TX') RETURNING id`,
      [id.tenant, north.branchId],
    )
  ).id;
  await q(
    `INSERT INTO course_order
       (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, seats,
        unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac,
        creator_user_id, creator_share_bp, creator_paise, school_paise, idempotency_key,
        status, series_id, serial, invoice_number, invoiced_on, paid_at, split_state, place_of_supply)
     VALUES ($1, $2, $3, $4, 'self', $5, 1, 49900, 49900, 1800, 8982, 58882, '999293',
             $5, 7000, 34930, 14970, $6, 'paid', $7, 1, 'TX/2026/0001', DATE '2026-09-18',
             '2026-09-18T11:00:00+05:30', 'held', '33')`,
    [id.tenant, north.branchId, course, listing, id.user.director, randomUUID(), series],
  );

  const campaign = (
    await q(
      `INSERT INTO donation_campaign (tenant_id, branch_id, name, starts_on, created_by_label)
       VALUES ($1, $2, 'New library', '2026-08-01', 'principal') RETURNING id`,
      [id.tenant, north.branchId],
    )
  ).id;
  for (const [campaignId, amount] of [
    [campaign, 500000],
    [null, 100000],
  ]) {
    await q(
      `INSERT INTO donation (tenant_id, branch_id, campaign_id, donor_name, amount_paise, mode, instrument_ref,
                             status, received_on, idempotency_key, recorded_by_label)
       VALUES ($1, $2, $3, 'A donor', $4, 'cheque', '000111', 'received', DATE '2026-09-09', $5, 'accounts')`,
      [id.tenant, north.branchId, campaignId, amount, randomUUID()],
    );
  }

  // South.
  const southBill = await bill(south, 250000, '2026-08-01', '2026-08-31');
  await pay(south, southBill, 200000, '2026-08-20T10:00:00+05:30');
  await payroll(south, '2026-08-01', 'paid', 70000);
  await payroll(south, '2026-09-01', 'approved', 70000);
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('fin-rival', 'Rival') RETURNING id")).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  id.rival.user = users.rival;
  const head = (
    await q("INSERT INTO fee_head (tenant_id, key, name, ordinal) VALUES ($1, 'tuition', 'Tuition', 1) RETURNING id", [id.rival.tenant])
  ).id;
  const c = await campus(id.rival.tenant, 'RMAIN', 'Rival Main', head);
  id.rival.branch = c.branchId;
  const roleId = await role(id.rival.tenant, 'group_director', { group_finance: 'R' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.rival.tenant, users.rival, roleId]);
  // 9,999 rupees: a number nobody in the first school may ever see.
  const inv = await bill(c, 999900, '2026-09-01', '2026-09-30');
  await pay(c, inv, 999900, '2026-09-10T10:00:00+05:30');
}

const byName = (body) => Object.fromEntries(body.branches.map((b) => [b.name, b]));
const month = (statement, m) => statement.months.find((x) => x.month === m);
const line = (m, key) => m.lines.find((l) => l.key === key);
const paise = (m, key) => line(m, key).paise;

test('the director reads every campus, month by month, from what the school recorded', async () => {
  const { status, body, text } = await finance('director');
  assert.equal(status, 200, text);
  assert.deepEqual(body.months, ['2026-07', '2026-08', '2026-09']);
  assert.equal(body.periodStart, '2026-07-01');
  assert.equal(body.periodEnd, '2026-09-30');
  assert.deepEqual(body.branches.map((b) => b.name), ['Far', 'North', 'South']);

  const north = byName(body).North;
  const sept = month(north, '2026-09');
  // 50,000 and 30,000; not the failed 20,000, not 1 October's 50,000.
  assert.equal(paise(sept, 'fees_collected'), 80000);
  assert.equal(paise(sept, 'course_sales'), 14970, 'the school’s share, before GST and after the creator’s');
  assert.equal(paise(sept, 'payroll'), 60000);
  assert.equal(paise(sept, 'platform_commission'), 0);
  assert.equal(sept.incomePaise, 94970);
  assert.equal(sept.expensesPaise, 60000);
  assert.equal(sept.netPaise, 34970);
  assert.equal(paise(month(north, '2026-07'), 'fees_collected'), 100000);

  const south = byName(body).South;
  assert.equal(paise(month(south, '2026-08'), 'fees_collected'), 200000);
  assert.equal(paise(month(south, '2026-08'), 'payroll'), 70000);
  assert.equal(month(south, '2026-09').netPaise, -70000, 'a month with costs and no fees is a loss, not hidden');

  // Every amount is an integer number of paise.
  for (const b of body.branches) {
    for (const m of [...b.months, b.total]) {
      for (const l of m.lines) assert.ok(l.paise === null || Number.isSafeInteger(l.paise), `${b.name} ${l.key}`);
    }
  }
});

test('donations are restricted funds, kept apart and out of income and net', async () => {
  const { body } = await finance('director');
  const sept = month(byName(body).North, '2026-09');
  assert.equal(line(sept, 'donations_campaign').section, 'restricted_funds');
  assert.equal(paise(sept, 'donations_campaign'), 500000);
  assert.equal(paise(sept, 'donations_general'), 100000);
  assert.equal(sept.incomePaise, 94970, 'six lakh paise of donations are not income');
  // South never recorded a donation: not recorded, not zero.
  assert.equal(paise(month(byName(body).South, '2026-09'), 'donations_campaign'), null);
});

test('a category with no source is "not recorded", never zero', async () => {
  const { body } = await finance('director');
  for (const statement of [...body.branches, body.consolidated]) {
    for (const m of [...statement.months, statement.total]) {
      assert.equal(paise(m, 'other_income'), null);
      assert.equal(paise(m, 'other_expenses'), null);
      assert.equal(line(m, 'other_income').branchesRecorded, 0);
    }
  }
  // Far recorded nothing, ever: every line is null and its net is zero of nothing.
  const far = byName(body).Far;
  for (const m of far.months) for (const l of m.lines) assert.equal(l.paise, null, `Far ${m.month} ${l.key}`);
  assert.equal(far.receivables, null, 'no bill issued: receivables not recorded, not nothing owed');
  // North ran no payroll here before September: July and August are not recorded, not a month of free staff.
  const north = byName(body).North;
  assert.equal(paise(month(north, '2026-07'), 'payroll'), null);
  assert.equal(paise(month(north, '2026-08'), 'payroll'), null, 'a draft run is not a cost');
  assert.equal(paise(month(north, '2026-07'), 'course_sales'), null);
});

test('an empty month after a campus began recording is a true zero', async () => {
  const { body } = await finance('director');
  const aug = month(byName(body).North, '2026-08');
  assert.equal(paise(aug, 'fees_collected'), 0);
  assert.equal(aug.incomePaise, 0);
  assert.equal(aug.netPaise, 0);
  // A period before anything was recorded anywhere: every line null.
  const early = await finance('director', { from: '2026-01', to: '2026-02' });
  assert.equal(early.status, 200, early.text);
  for (const statement of [...early.body.branches, early.body.consolidated]) {
    for (const m of statement.months) for (const l of m.lines) assert.equal(l.paise, null);
  }
  assert.equal(early.body.consolidated.total.netPaise, 0);
});

test('receivables are aged at the period’s end, from what was paid by then', async () => {
  const { body } = await finance('director');
  assert.deepEqual(byName(body).North.receivables, {
    asOf: '2026-09-30',
    notDuePaise: 80000,
    days1To30Paise: 50000, // 1 October's payment came after the day
    days31To60Paise: 0,
    days61To90Paise: 0,
    over90Paise: 40000,
    totalPaise: 170000,
  });
  assert.equal(byName(body).South.receivables.days1To30Paise, 50000);
  assert.equal(body.consolidated.receivables.totalPaise, 220000);
});

test('the totals reconcile: the campuses added up, less eliminations, are the group', async () => {
  const { body } = await finance('director');
  assert.equal(body.eliminations.recorded, false);
  assert.deepEqual(body.eliminations.entries, []);
  assert.match(body.eliminations.method, /inter-campus/);
  const eliminated = (m, key) =>
    body.eliminations.entries.filter((e) => e.month === m && e.key === key).reduce((n, e) => n + e.paise, 0);

  for (const [i, m] of body.months.entries()) {
    const group = body.consolidated.months[i];
    assert.equal(group.month, m);
    for (const [j, l] of group.lines.entries()) {
      const each = body.branches.map((b) => b.months[i].lines[j]);
      const recorded = each.filter((x) => x.paise !== null);
      const expected = recorded.length ? recorded.reduce((n, x) => n + x.paise, 0) - eliminated(m, l.key) : null;
      assert.equal(l.paise, expected, `${m} ${l.key}`);
      assert.equal(l.branchesRecorded, recorded.length, `${m} ${l.key} campuses`);
    }
    for (const total of ['incomePaise', 'expensesPaise', 'netPaise']) {
      assert.equal(group[total], body.branches.reduce((n, b) => n + b.months[i][total], 0), `${m} ${total}`);
    }
  }
  // The period totals are the months added up, for every campus and the group.
  for (const statement of [...body.branches, body.consolidated]) {
    for (const total of ['incomePaise', 'expensesPaise', 'netPaise']) {
      assert.equal(statement.total[total], statement.months.reduce((n, m) => n + m[total], 0));
    }
  }

  // And against the books themselves: every fee payment that succeeded in
  // September at this school, in Kolkata's calendar.
  const { fees } = await q(
    `SELECT sum(amount_paise)::int AS fees FROM payment
      WHERE tenant_id = $1 AND status = 'succeeded' AND course_order_id IS NULL AND donation_id IS NULL
        AND to_char(paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') = '2026-09'`,
    [id.tenant],
  );
  assert.equal(paise(body.consolidated.months[2], 'fees_collected'), fees);
  const { gross } = await q(
    `SELECT sum(gross_paise)::int AS gross FROM payroll_run
      WHERE tenant_id = $1 AND status IN ('approved', 'paid') AND period = DATE '2026-09-01'`,
    [id.tenant],
  );
  assert.equal(paise(body.consolidated.months[2], 'payroll'), gross);
});

test('a campus outside the grant is invisible, and not in the group figure', async () => {
  const { status, body, text } = await finance('pairhead');
  assert.equal(status, 200, text);
  assert.deepEqual(body.branches.map((b) => b.name), ['North', 'South']);
  assert.ok(!text.includes(id.branch.far) && !text.includes('"Far"'));

  const north = await finance('northhead');
  assert.deepEqual(north.body.branches.map((b) => b.branchId), [id.branch.north]);
  assert.ok(!north.text.includes(id.branch.south));
  // The group is North alone: South's 70,000 of September payroll is not in it.
  assert.equal(paise(north.body.consolidated.months[2], 'payroll'), 60000);
  assert.equal(north.body.consolidated.receivables.totalPaise, 170000);
});

test('without the cell, or with it only through a narrowed grant, 403', async () => {
  assert.equal((await finance('teacher')).status, 403);
  assert.equal((await finance('narrowed')).status, 403, 'a money module counts only a grant with no scope');
  assert.equal((await csv('teacher')).status, 403);
  assert.equal((await finance(null)).status, 401);
});

test('another school: its director sees only its own campus, and nobody here sees it', async () => {
  const rival = await finance('rival');
  assert.equal(rival.status, 200, rival.text);
  assert.deepEqual(rival.body.branches.map((b) => b.branchId), [id.rival.branch]);
  assert.equal(paise(rival.body.consolidated.months[2], 'fees_collected'), 999900);
  for (const ours of Object.values(id.branch)) assert.ok(!rival.text.includes(ours));

  const ours = await finance('director');
  assert.ok(!ours.text.includes(id.rival.branch));
  assert.ok(!ours.text.includes('Rival Main'));
  assert.ok(!ours.text.includes('999900'));
});

test('cross-tenant: the service asked for one school as a user of another returns zero campuses', async () => {
  const { DatabaseService } = await import('../dist/database/index.js');
  const { ScopeService } = await import('../dist/authz/scope.service.js');
  const { GroupFinanceService } = await import('../dist/group/group-finance.service.js');
  const db = new DatabaseService();
  const service = new GroupFinanceService(db, new ScopeService(db));
  const result = await service.finance(id.rival.tenant, id.user.director, Q3);
  assert.deepEqual(result.branches, []);
  assert.equal(result.consolidated.receivables, null);

  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    const ids = Object.values(id.branch);
    for (const sql of [
      'SELECT count(*)::int AS n FROM branch WHERE id = ANY ($1::uuid[])',
      'SELECT count(*)::int AS n FROM payment WHERE branch_id = ANY ($1::uuid[])',
      'SELECT count(*)::int AS n FROM invoice WHERE branch_id = ANY ($1::uuid[])',
      'SELECT count(*)::int AS n FROM payroll_run WHERE branch_id = ANY ($1::uuid[])',
      'SELECT count(*)::int AS n FROM course_order WHERE branch_id = ANY ($1::uuid[])',
      'SELECT count(*)::int AS n FROM donation WHERE branch_id = ANY ($1::uuid[])',
    ]) {
      const { rows } = await client.query(sql, [ids]);
      assert.equal(rows[0].n, 0, sql);
    }
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});

test('the CSV carries the same figures, in paise and in rupees with Indian grouping', async () => {
  const { status, text, type } = await csv('director');
  assert.equal(status, 200, text);
  assert.match(type, /text\/csv/);
  const rows = text.trim().split('\r\n');
  assert.equal(rows[0], 'scope,campus_code,campus_name,month,section,line,amount_paise,amount_inr');
  assert.ok(rows.includes('campus,NORTH,North,2026-09,income,fees_collected,80000,"800.00"'));
  assert.ok(rows.includes('campus,NORTH,North,2026-09,income,other_income,not recorded,not recorded'));
  assert.ok(rows.includes('campus,SOUTH,South,2026-09,total,net,-70000,"-700.00"'));
  assert.ok(rows.includes('campus,NORTH,North,2026-09,restricted_funds,donations_campaign,500000,"5,000.00"'));
  assert.ok(rows.includes('campus,NORTH,North,as of 2026-09-30,receivables,total,170000,"1,700.00"'));
  assert.ok(rows.includes('group,,Consolidated,2026-09,expense,payroll,130000,"1,300.00"'));
  assert.ok(rows.includes('group,,Consolidated,,eliminations,inter_campus_transfers,none recorded,none recorded'));

  const pair = await csv('pairhead');
  assert.ok(!pair.text.includes('FAR'));
});

test('rupees are grouped the Indian way', async () => {
  const { rupees } = await import('../dist/group/group-finance.service.js');
  assert.equal(rupees(0), '0.00');
  assert.equal(rupees(5), '0.05');
  assert.equal(rupees(99999), '999.99');
  assert.equal(rupees(100000), '1,000.00');
  assert.equal(rupees(1234567890), '1,23,45,678.90');
  assert.equal(rupees(-12345678), '-1,23,456.78');
});

test('the period: whole months, in order, at most twelve, begun', async () => {
  assert.equal((await finance('director', { from: '2026-09-01', to: '2026-09' })).status, 400);
  assert.equal((await finance('director', { from: '2026-10', to: '2026-09' })).status, 400);
  assert.equal((await finance('director', { from: '2025-08', to: '2026-09' })).status, 400);
  assert.equal((await finance('director', { from: '2099-01', to: '2099-01' })).status, 400);
  const def = await finance('director', {});
  assert.equal(def.status, 200, def.text);
  assert.equal(def.body.months.length, 3);
});
