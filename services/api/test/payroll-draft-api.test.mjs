import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A run drafted from standing salaries, and a salary line ended for a raise
 * (S4-API-96).
 *
 * The roll is built so every rule has somebody it applies to: paid, unpaid,
 * left before the month, left during it, raised mid-month, on the other
 * campus, and holding a line on a retired component. Totals are read from the
 * database, never added up here.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_paydraft_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  for (const who of ['clerk', 'reader', 'rival']) token[who] = await signIn(`${who}@draft.example`, who === 'rival' ? 'draft-rival' : 'draft-school');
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
const post = (p, w, b) => call('POST', p, w, b);
const patch = (p, w, b) => call('PATCH', p, w, b);

async function buildSchool() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const school = async (slug) => (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).rows[0].id;
  const campus = async (tenant, code) =>
    (await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [tenant, code])).rows[0].id;
  const login = async (tenant, who, level) => {
    const user = (await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenant, who, `${who}@draft.example`],
    )).rows[0].id;
    await auth.setPassword(tenant, user, PASSWORD);
    const role = (await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenant, who])).rows[0].id;
    await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [tenant, role, 'staff_hr_payroll', level]);
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [tenant, user, role]);
  };

  id.tenant = await school('draft-school');
  id.main = await campus(id.tenant, 'MAIN');
  id.south = await campus(id.tenant, 'SOUTH');
  await login(id.tenant, 'clerk', 'W');
  await login(id.tenant, 'reader', 'R');
  id.rivalTenant = await school('draft-rival');
  id.rivalCampus = await campus(id.rivalTenant, 'MAIN');
  await login(id.rivalTenant, 'rival', 'A');

  const component = async (tenant, key, name, kind, statutory = false) =>
    (await owner.query(
      'INSERT INTO salary_component (tenant_id, key, name, kind, statutory) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [tenant, key, name, kind, statutory],
    )).rows[0].id;
  id.basic = await component(id.tenant, 'basic', 'Basic', 'earning');
  id.pf = await component(id.tenant, 'pf', 'Provident fund', 'deduction', true);
  id.conveyance = await component(id.tenant, 'conveyance', 'Conveyance allowance', 'earning');

  const staff = async (no, name, branch, extra = {}) =>
    (await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, status, left_on)
       VALUES ($1, $2, $3, $4, DATE '2020-06-01', $5, $6) RETURNING id`,
      [id.tenant, branch, no, name, extra.status ?? 'active', extra.leftOn ?? null],
    )).rows[0].id;
  const pay = (staffId, componentId, paise, from, to = null) =>
    owner.query(
      `INSERT INTO staff_salary (tenant_id, staff_id, component_id, amount_paise, effective_from, effective_to)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [id.tenant, staffId, componentId, paise, from, to],
    ).then((r) => r.rows[0].id);

  id.asha = await staff('E-1', 'Asha', id.main);
  id.ashaBasic = await pay(id.asha, id.basic, 3_000_000, '2026-01-01');
  await pay(id.asha, id.pf, 360_000, '2026-01-01');
  id.bala = await staff('E-2', 'Bala', id.main); // no salary
  id.chitra = await staff('E-3', 'Chitra', id.main, { status: 'left', leftOn: '2026-09-30' });
  await pay(id.chitra, id.basic, 2_000_000, '2026-01-01');
  id.devi = await staff('E-4', 'Devi', id.main, { status: 'left', leftOn: '2026-10-20' }); // left during October
  await pay(id.devi, id.basic, 2_500_000, '2026-01-01');
  id.elango = await staff('E-5', 'Elango', id.main);
  await pay(id.elango, id.basic, 2_200_000, '2026-10-15'); // starts mid-October
  id.farah = await staff('E-6', 'Farah', id.south);
  await pay(id.farah, id.basic, 2_800_000, '2026-01-01');
  id.gopal = await staff('E-7', 'Gopal', id.main);
  await pay(id.gopal, id.basic, 1_800_000, '2026-01-01');
  await pay(id.gopal, id.conveyance, 160_000, '2026-01-01');
  await owner.query('UPDATE salary_component SET active = false WHERE id = $1', [id.conveyance]);

  id.octMain = (await owner.query("INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, DATE '2026-10-01') RETURNING id", [id.tenant, id.main])).rows[0].id;
  id.rivalRun = (await owner.query("INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, DATE '2026-10-01') RETURNING id", [id.rivalTenant, id.rivalCampus])).rows[0].id;
}

const slipsOf = async (runId) =>
  (await owner.query(
    `SELECT s.full_name, p.gross_paise::bigint AS gross, p.deduction_paise::bigint AS deducted, p.net_paise::bigint AS net
       FROM payslip p JOIN staff s ON s.id = p.staff_id WHERE p.run_id = $1 ORDER BY s.full_name`,
    [runId],
  )).rows.map((r) => [r.full_name, Number(r.gross), Number(r.deducted), Number(r.net)]);

test('a failed audit write leaves the run exactly as it was', async () => {
  await owner.query(`CREATE FUNCTION refuse_draft_audit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.action = 'payroll.run_drafted' THEN RAISE EXCEPTION 'audit refused'; END IF; RETURN NEW; END $$`);
  await owner.query('CREATE TRIGGER refuse_draft_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_draft_audit()');
  try {
    assert.equal((await post(`staff/payroll/${id.octMain}/draft`, 'clerk')).status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_draft_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_draft_audit()');
  }
  assert.deepEqual(await slipsOf(id.octMain), []);
});

test('a draft puts everyone on the campus roll on the run, from the salary standing on the first', async () => {
  const r = await post(`staff/payroll/${id.octMain}/draft`, 'clerk');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Asha paid with PF taken; Devi left during October and is owed it; Gopal
  // without the retired conveyance line. Chitra left before October, Elango's
  // pay starts on the 15th, Farah is on the other campus.
  assert.deepEqual(await slipsOf(id.octMain), [
    ['Asha', 3_000_000, 360_000, 2_640_000],
    ['Devi', 2_500_000, 0, 2_500_000],
    ['Gopal', 1_800_000, 0, 1_800_000],
  ]);
  assert.equal(r.body.added, 3);
  assert.equal(r.body.alreadyOn, 0);
  assert.deepEqual(r.body.skipped.map((s) => s.fullName).sort(), ['Bala', 'Elango']);
  assert.deepEqual(r.body.omitted, [{ staffId: id.gopal, fullName: 'Gopal', component: 'Conveyance allowance' }]);
  assert.equal(r.body.run.netPaise, 2_640_000 + 2_500_000 + 1_800_000);

  const { rows } = await owner.query("SELECT count(*)::int AS n FROM audit_event WHERE action = 'payroll.payslip_added' AND after->>'via' = 'salary'");
  assert.equal(rows[0].n, 3);
});

test('drafting again adds only who is missing, and never doubles a payslip', async () => {
  await owner.query('INSERT INTO staff_salary (tenant_id, staff_id, component_id, amount_paise, effective_from) VALUES ($1, $2, $3, 1500000, $4)', [
    id.tenant,
    id.bala,
    id.basic,
    '2026-10-01',
  ]);
  const r = await post(`staff/payroll/${id.octMain}/draft`, 'clerk');
  assert.equal(r.status, 200);
  assert.equal(r.body.added, 1);
  assert.equal(r.body.alreadyOn, 3);
  assert.deepEqual(r.body.skipped.map((s) => s.fullName), ['Elango']);
  assert.equal((await slipsOf(id.octMain)).length, 4);
});

test('only a draft run is drafted into, and only by Write on payroll', async () => {
  assert.equal((await post(`staff/payroll/${id.octMain}/draft`, 'reader')).status, 403);
  assert.equal((await post(`staff/payroll/${id.octMain}/draft`, null)).status, 401);
  assert.equal((await post(`staff/payroll/${id.octMain}/status`, 'clerk', { status: 'approved' })).status < 300, true);
  const late = await post(`staff/payroll/${id.octMain}/draft`, 'clerk');
  assert.equal(late.status, 409);
  assert.match(late.body.message, /approved/);
});

test("another school's run is never drafted, and its rows are untouched", async () => {
  const r = await post(`staff/payroll/${id.rivalRun}/draft`, 'clerk');
  assert.ok([403, 404].includes(r.status), String(r.status));
  const back = await post(`staff/payroll/${id.octMain}/draft`, 'rival');
  assert.ok([403, 404].includes(back.status), String(back.status));
  assert.deepEqual(await slipsOf(id.rivalRun), []);
});

test('a raise ends the old figure and starts a new one; each month drafts what stood on its first', async () => {
  const bad = await patch(`staff/${id.asha}/salary/${id.ashaBasic}`, 'clerk', { effectiveTo: '2025-12-31' });
  assert.equal(bad.status, 422);
  assert.equal((await patch(`staff/${id.asha}/salary/${id.ashaBasic}`, 'reader', { effectiveTo: '2026-10-31' })).status, 403);

  const ended = await patch(`staff/${id.asha}/salary/${id.ashaBasic}`, 'clerk', { effectiveTo: '2026-10-31' });
  assert.equal(ended.status, 200, JSON.stringify(ended.body));
  assert.equal(ended.body.find((l) => l.id === id.ashaBasic).effectiveTo, '2026-10-31');
  const raised = await post(`staff/${id.asha}/salary`, 'clerk', { componentId: id.basic, amountPaise: 3_300_000, effectiveFrom: '2026-11-01' });
  assert.ok([200, 201].includes(raised.status), JSON.stringify(raised.body));
  // Ending it later than the new one starts would put two figures on one day.
  assert.equal((await patch(`staff/${id.asha}/salary/${id.ashaBasic}`, 'clerk', { effectiveTo: '2026-11-15' })).status, 409);

  const nov = await post('staff/payroll', 'clerk', { branchId: id.main, period: '2026-11-01' });
  assert.equal(nov.status, 201);
  assert.equal((await post(`staff/payroll/${nov.body.id}/draft`, 'clerk')).status, 200);
  const asha = (await slipsOf(nov.body.id)).find(([name]) => name === 'Asha');
  assert.deepEqual(asha, ['Asha', 3_300_000, 360_000, 2_940_000]);
  // October, approved earlier, still reads the old figure.
  assert.deepEqual((await slipsOf(id.octMain)).find(([name]) => name === 'Asha'), ['Asha', 3_000_000, 360_000, 2_640_000]);

  const { rows } = await owner.query("SELECT count(*)::int AS n FROM audit_event WHERE action = 'staff.salary_ended' AND entity_id = $1", [id.ashaBasic]);
  assert.equal(rows[0].n, 1);
});
