import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Printable payslips (S4-API-143): one person's, or a whole run's.
 *
 * A run is drafted and decided through the API, then printed. Every figure
 * the page shows is checked against what the database holds, and the reach
 * rules are the run's own: the other campus's clerk, another school and a
 * login without payroll all get nothing.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_payslipdoc_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';
const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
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
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const [who, slug] of [
    ['clerk', 'slip-school'],
    ['southclerk', 'slip-school'],
    ['nopay', 'slip-school'],
    ['rival', 'slip-rival'],
  ]) {
    token[who] = await signIn(`${who}@slip.example`, slug);
  }

  // Through the API, as a school would: draft everybody, then approve.
  assert.equal((await post(`staff/payroll/${id.run}/draft`, 'clerk')).status, 200);
  id.slips = Object.fromEntries(
    (await owner.query(
      'SELECT s.employee_no, p.id FROM payslip p JOIN staff s ON s.id = p.staff_id WHERE p.run_id = $1',
      [id.run],
    )).rows.map((r) => [r.employee_no, r.id]),
  );
  // Half a day's loss of pay for Asha, so the days are seen to add up.
  await owner.query('UPDATE payslip SET lop_days = 1.5 WHERE id = $1', [id.slips['E-1']]);
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email, tenantSlug) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const post = async (path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token[who]}`,
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const read = async (path, who) => {
  const response = await fetch(`${base}/v1/${path}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  return { status: response.status, headers: response.headers, text: await response.text() };
};

async function buildSchool() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const school = async (slug, name) =>
    (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, name])).rows[0].id;
  const campus = async (tenant, code, name, address = null) =>
    (await owner.query('INSERT INTO branch (tenant_id, code, name, address) VALUES ($1, $2, $3, $4) RETURNING id', [tenant, code, name, address])).rows[0].id;
  const login = async (tenant, who, module, level, branch = null) => {
    const user = (await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenant, who, `${who}@slip.example`],
    )).rows[0].id;
    await auth.setPassword(tenant, user, PASSWORD);
    const role = (await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenant, who])).rows[0].id;
    await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [tenant, role, module, level]);
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, NULL)', [tenant, user, role, branch]);
  };

  id.tenant = await school('slip-school', 'Hill View School');
  id.main = await campus(id.tenant, 'MAIN', 'Ooty Campus', '12 Lake Road, Ooty 643001');
  id.south = await campus(id.tenant, 'SOUTH', 'Coonoor Campus');
  await login(id.tenant, 'clerk', 'staff_hr_payroll', 'W');
  await login(id.tenant, 'southclerk', 'staff_hr_payroll', 'W', id.south);
  await login(id.tenant, 'nopay', 'student_records', 'W');
  id.rivalTenant = await school('slip-rival', 'Rival School');
  id.rivalCampus = await campus(id.rivalTenant, 'MAIN', 'Rival Campus');
  await login(id.rivalTenant, 'rival', 'staff_hr_payroll', 'A');

  const component = async (key, name, kind, statutory, ordinal) =>
    (await owner.query(
      'INSERT INTO salary_component (tenant_id, key, name, kind, statutory, ordinal) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [id.tenant, key, name, kind, statutory, ordinal],
    )).rows[0].id;
  const basic = await component('basic', 'Basic', 'earning', false, 1);
  const hra = await component('hra', 'House rent allowance', 'earning', false, 2);
  const pf = await component('pf', 'Provident fund', 'deduction', true, 3);
  const pt = await component('pt', 'Professional tax', 'deduction', true, 4);

  const staff = async (no, name, branch, extra = {}) =>
    (await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, status, designation, department, category, pan, uan, aadhaar_last4)
       VALUES ($1, $2, $3, $4, DATE '2020-06-01', 'active', $5, $6, $7, $8, $9, $10) RETURNING id`,
      [id.tenant, branch, no, name, extra.designation ?? null, extra.department ?? null, extra.category ?? null, extra.pan ?? null, extra.uan ?? null, extra.aadhaar ?? null],
    )).rows[0].id;
  const pay = (staffId, componentId, paise) =>
    owner.query(
      `INSERT INTO staff_salary (tenant_id, staff_id, component_id, amount_paise, effective_from)
       VALUES ($1, $2, $3, $4, DATE '2026-01-01')`,
      [id.tenant, staffId, componentId, paise],
    );

  const asha = await staff('E-1', 'Asha <Rao>', id.main, {
    designation: 'PGT Physics',
    department: 'Science',
    category: 'Teaching',
    pan: 'ABCDE1234F',
    uan: '100200300400',
    aadhaar: '4321',
  });
  await pay(asha, basic, 3_000_000);
  await pay(asha, hra, 1_200_000);
  await pay(asha, pf, 360_000);
  await pay(asha, pt, 20_000);
  const bala = await staff('E-2', 'Bala', id.main);
  await pay(bala, basic, 1_800_000);
  const farah = await staff('E-6', 'Farah', id.south);
  await pay(farah, basic, 2_800_000);

  id.run = (await owner.query("INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, DATE '2026-11-01') RETURNING id", [id.tenant, id.main])).rows[0].id;
  id.empty = (await owner.query("INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, DATE '2026-12-01') RETURNING id", [id.tenant, id.main])).rows[0].id;
  id.rivalRun = (await owner.query("INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, DATE '2026-11-01') RETURNING id", [id.rivalTenant, id.rivalCampus])).rows[0].id;
}

const slip = (no, query = '') => `staff/payroll/${id.run}/payslips/${id.slips[no]}/document${query}`;

test('one payslip: the person, the month, every line, the totals from the database and the net in words', async () => {
  const { status, headers, text } = await read(slip('E-1'), 'clerk');
  assert.equal(status, 200, text);
  assert.match(headers.get('content-type'), /^text\/html/);
  assert.equal(headers.get('cache-control'), 'private, no-store');
  assert.match(headers.get('content-disposition'), /payslip-2026-11-E-1\.html/);

  const held = (await owner.query('SELECT gross_paise, deduction_paise, net_paise FROM payslip WHERE id = $1', [id.slips['E-1']])).rows[0];
  assert.equal(Number(held.gross_paise), 4_200_000);
  assert.equal(Number(held.deduction_paise), 380_000);
  assert.equal(Number(held.net_paise), 3_820_000);

  assert.match(text, /Hill View School/);
  assert.match(text, /Ooty Campus · 12 Lake Road, Ooty 643001/);
  assert.match(text, /Payslip for November 2026/);
  assert.match(text, /Asha &lt;Rao&gt;/, 'names are escaped');
  assert.ok(!text.includes('Asha <Rao>'));
  for (const said of ['E-1', 'PGT Physics', 'Science', 'Teaching', 'ABCDE1234F', '100200300400', 'XXXX XXXX 4321']) {
    assert.ok(text.includes(said), said);
  }
  assert.match(text, /Basic<\/td><td class="n">&#8377; 30,000\.00/);
  assert.match(text, /House rent allowance<\/td><td class="n">&#8377; 12,000\.00/);
  assert.match(text, /Provident fund <span class="tag">statutory<\/span>/);
  assert.match(text, /Gross earnings<\/th><td class="n">&#8377; 42,000\.00/);
  assert.match(text, /Total deductions<\/th><td class="n">&#8377; 3,800\.00/);
  assert.match(text, /Net pay<\/span><strong>&#8377; 38,200\.00/);
  assert.match(text, /Rupees Thirty-Eight Thousand Two Hundred Only/);
  // November has 30 days; 1.5 lost leaves 28.5 paid.
  assert.match(text, /Days in the month<\/dt><dd>30</);
  assert.match(text, /Loss of pay days<\/dt><dd>1\.5</);
  assert.match(text, /Paid days<\/dt><dd>28\.5</);
  assert.match(text, /class="stamp">DRAFT/, 'a draft says it is one');
  assert.equal((text.match(/<section class="sheet payslip"/g) ?? []).length, 1);
});

test('somebody with nothing to deduct is told so, not shown an empty table', async () => {
  const { status, text } = await read(slip('E-2'), 'clerk');
  assert.equal(status, 200);
  assert.match(text, /No deductions/);
  assert.match(text, /Net pay<\/span><strong>&#8377; 18,000\.00/);
  assert.ok(!text.includes('PAN'), 'a fact nobody recorded is left off, not printed blank');
});

test('the whole run: one page per person, in name order, under the run’s title', async () => {
  const { status, headers, text } = await read(`staff/payroll/${id.run}/document`, 'clerk');
  assert.equal(status, 200, text);
  assert.match(headers.get('content-disposition'), /payslips-2026-11\.html/);
  assert.match(text, /<title>Payslips for November 2026 · Ooty Campus<\/title>/);
  const order = [...text.matchAll(/data-payslip="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, [id.slips['E-1'], id.slips['E-2']], 'Coonoor’s Farah is not on Ooty’s run');
});

test('copies: both prints the employee’s and the office’s, each on its own page', async () => {
  const { text } = await read(slip('E-1', '?copies=both'), 'clerk');
  assert.equal((text.match(/<section class="sheet payslip"/g) ?? []).length, 2);
  assert.match(text, /<div class="copy">Employee copy<\/div>[\s\S]*<div class="copy">Office copy<\/div>/);
  const run = await read(`staff/payroll/${id.run}/document?copies=office`, 'clerk');
  assert.equal((run.text.match(/Office copy/g) ?? []).length, 2);
});

test('Tamil and Hindi labels, with the month in that language', async () => {
  const ta = await read(slip('E-1', '?lang=ta'), 'clerk');
  assert.equal(ta.status, 200);
  assert.match(ta.text, /<html lang="ta">/);
  assert.match(ta.text, /நிகர ஊதியம்/);
  assert.match(ta.text, /நவம்பர் 2026/);
  assert.ok(!/[\u0900-\u097F]/.test(ta.text), 'no Devanagari in the Tamil page');
  const hi = await read(slip('E-1', '?lang=hi'), 'clerk');
  assert.match(hi.text, /शुद्ध वेतन/);
  assert.match(hi.text, /नवंबर 2026/);
});

test('an approved run loses the draft stamp; a paid one says when it was paid', async () => {
  assert.equal((await post(`staff/payroll/${id.run}/status`, 'clerk', { status: 'approved' })).status, 201);
  const approved = await read(slip('E-1'), 'clerk');
  assert.ok(!approved.text.includes('class="stamp"'));
  assert.match(approved.text, /Status<\/dt><dd>Approved</);

  assert.equal((await post(`staff/payroll/${id.run}/status`, 'clerk', { status: 'paid' })).status, 201);
  const paidOn = (await owner.query("SELECT to_char((paid_at AT TIME ZONE 'Asia/Kolkata')::date, 'DD/MM/YYYY') AS d FROM payroll_run WHERE id = $1", [id.run])).rows[0].d;
  const paid = await read(slip('E-1'), 'clerk');
  assert.match(paid.text, /Status<\/dt><dd>Paid on /);
  assert.ok(paid.text.includes(`Paid on ${paidOn}`), `paid on ${paidOn}`);
});

test('a run with nobody on it, and a payslip from another run, are not found', async () => {
  const empty = await read(`staff/payroll/${id.empty}/document`, 'clerk');
  assert.equal(empty.status, 404);
  assert.match(empty.text, /Nobody is on this run yet/);
  const elsewhere = await read(`staff/payroll/${id.empty}/payslips/${id.slips['E-1']}/document`, 'clerk');
  assert.equal(elsewhere.status, 404);
});

test('the other campus, another school, no payroll access and no sign-in all get nothing', async () => {
  for (const who of ['southclerk', 'rival', 'nopay']) {
    assert.equal((await read(slip('E-1'), who)).status, 403, who);
    assert.equal((await read(`staff/payroll/${id.run}/document`, who)).status, 403, who);
  }
  assert.equal((await read(slip('E-1'), null)).status, 401);
  // The rival's own run is in reach for them, and holds none of this school's people.
  const theirs = await read(`staff/payroll/${id.rivalRun}/document`, 'rival');
  assert.equal(theirs.status, 404);
});

test('a language or a format that does not exist is refused, and PDF says why it is not here', async () => {
  assert.equal((await read(slip('E-1', '?lang=fr'), 'clerk')).status, 400);
  assert.equal((await read(slip('E-1', '?copies=three'), 'clerk')).status, 400);
  const pdf = await read(slip('E-1', '?format=pdf'), 'clerk');
  assert.equal(pdf.status, 501);
  assert.match(pdf.text, /payslips as HTML/);
});
