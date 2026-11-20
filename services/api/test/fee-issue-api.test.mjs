import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Issuing fee invoices for an instalment (S3-API-59).
 *
 * Std 11 is priced class-wide with Biology dearer as its own structure; the
 * campus charges new admissions an admission fee in the first term; Route 1
 * costs more from the far village. Each pupil is one case: Biology and new
 * with a far seat, Commerce returning, Biology returning with a near seat
 * that ends in October, Std 12 with nothing priced, and one withdrawn.
 * Totals are read from the invoices the database added up.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const YEAR = '2026-27';
const TERMS = ['2026-06-10', '2026-10-10', '2027-01-10'];

const dbName = `campus_os_feeissue_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  for (const who of ['principal', 'accounts']) token[who] = await signIn(`${who}@issue.example`, 'issue-school');
  token.rival = await signIn('rival@issue.example', 'issue-rival');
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

const issue = async (who, body) => {
  const response = await fetch(`${base}/v1/fees/invoices/issue`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token[who]}` },
    body: JSON.stringify({ branchId: id.branch, academicYear: YEAR, ...body }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

async function buildSchool() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;

  const login = async (tenant, who, level) => {
    const user = await one(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenant, who, `${who}@issue.example`],
    );
    await auth.setPassword(tenant, user, PASSWORD);
    const role = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenant, who]);
    for (const module of ['invoicing_payments', 'fee_structure', 'student_records']) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [tenant, role, module, level]);
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [tenant, user, role]);
  };

  id.tenant = await one("INSERT INTO tenant (slug, name) VALUES ('issue-school', 'Issue') RETURNING id");
  id.branch = await one("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant]);
  await owner.query("INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix) VALUES ($1, $2, 'exempt', app_financial_year(now()), 'FEE')", [id.tenant, id.branch]);
  await login(id.tenant, 'principal', 'A');
  await login(id.tenant, 'accounts', 'W');

  const klass = (name, ordinal) =>
    one('INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, $4, $5) RETURNING id', [id.tenant, id.branch, YEAR, name, ordinal]);
  const section = (classId, name) =>
    one('INSERT INTO section (tenant_id, branch_id, class_id, name) VALUES ($1, $2, $3, $4) RETURNING id', [id.tenant, id.branch, classId, name]);
  id.std11 = await klass('Std 11', 11);
  id.std12 = await klass('Std 12', 12);
  id.bio = await section(id.std11, 'Biology');
  id.com = await section(id.std11, 'Commerce');
  id.twelve = await section(id.std12, 'A');

  const head = (key, name) => one('INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, key]).then((h) => {
    id[`head_${key}`] = h;
    return owner.query('UPDATE fee_head SET name = $2 WHERE id = $1', [h, name]).then(() => h);
  });
  id.tuition = await head('tuition', 'Tuition');
  id.admissionHead = await head('admission', 'Admission');
  id.transportHead = await head('transport', 'Transport');

  const structure = async (name, classId, audience, sectionIds, perTerm) => {
    const sid = await one(
      `INSERT INTO fee_structure (tenant_id, branch_id, academic_year, name, class_id, instalments, status, audience)
       VALUES ($1, $2, $3, $4, $5, 3, 'active', $6) RETURNING id`,
      [id.tenant, id.branch, YEAR, name, classId, audience],
    );
    for (const s of sectionIds) await owner.query('INSERT INTO fee_structure_section (tenant_id, structure_id, section_id) VALUES ($1, $2, $3)', [id.tenant, sid, s]);
    for (const [i, [head, paise]] of perTerm.entries()) {
      if (paise > 0) {
        await owner.query(
          'INSERT INTO fee_structure_line (tenant_id, structure_id, fee_head_id, instalment_no, amount_paise, due_on) VALUES ($1, $2, $3, $4, $5, $6)',
          [id.tenant, sid, head, i + 1, paise, TERMS[i]],
        );
      }
    }
    return sid;
  };
  id.class11 = await structure('Std 11', id.std11, 'all', [], [[id.tuition, 1_600_000], [id.tuition, 1_200_000], [id.tuition, 1_200_000]]);
  id.bio11 = await structure('Std 11 Biology', id.std11, 'all', [id.bio], [[id.tuition, 2_000_000], [id.tuition, 1_500_000], [id.tuition, 1_500_000]]);
  id.admission = await structure('Admission', null, 'new_admissions', [], [[id.admissionHead, 500_000], [id.admissionHead, 0], [id.admissionHead, 0]]);

  const route = await one("INSERT INTO transport_route (tenant_id, branch_id, code, name) VALUES ($1, $2, 'R1', 'Route 1') RETURNING id", [id.tenant, id.branch]);
  const stop = (seq, name) =>
    one('INSERT INTO transport_stop (tenant_id, branch_id, route_id, seq, name, lat, lng) VALUES ($1, $2, $3, $4, $5, 10.7, 79.6) RETURNING id', [id.tenant, id.branch, route, seq, name]);
  const near = await stop(1, 'Near');
  const far = await stop(2, 'Far');
  for (const [i, due] of TERMS.entries()) {
    await owner.query(
      'INSERT INTO transport_fare (tenant_id, branch_id, route_id, stop_id, academic_year, instalment_no, fee_head_id, amount_paise, due_on) VALUES ($1, $2, $3, NULL, $4, $5, $6, 400000, $7), ($1, $2, $3, $8, $4, $5, $6, 600000, $7)',
      [id.tenant, id.branch, route, YEAR, i + 1, id.transportHead, due, far],
    );
  }

  const pupil = (no, sectionId, admittedOn, status = 'enrolled') =>
    one(
      'INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, admitted_on, status) VALUES ($1, $2, $3, $3, $4, $5, $6) RETURNING id',
      [id.tenant, id.branch, no, sectionId, admittedOn, status],
    );
  const seat = (student, stopId, from, to = null) =>
    owner.query(
      `INSERT INTO transport_assignment (tenant_id, branch_id, student_id, route_id, stop_id, starts_on, ends_on, assigned_by_label, ended_by_label)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'test', $8)`,
      [id.tenant, id.branch, student, route, stopId, from, to, to ? 'test' : null],
    );
  id.newBio = await pupil('A-NEW-BIO', id.bio, '2026-06-02');
  await seat(id.newBio, far, '2026-06-01');
  id.oldCom = await pupil('B-OLD-COM', id.com, '2023-06-05');
  id.oldBio = await pupil('C-OLD-BIO', id.bio, null);
  await seat(id.oldBio, near, '2026-04-01', '2026-10-31');
  id.twelver = await pupil('D-STD12', id.twelve, '2022-06-01');
  id.gone = await pupil('E-GONE', id.com, null, 'withdrawn');

  id.rivalTenant = await one("INSERT INTO tenant (slug, name) VALUES ('issue-rival', 'Rival') RETURNING id");
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [id.rivalTenant]);
  await login(id.rivalTenant, 'rival', 'A');
}

/** Each pupil's invoice for an instalment: [admission no, gross, line descriptions]. */
async function billed(instalmentNo) {
  const { rows } = await owner.query(
    `SELECT st.admission_no, i.gross_paise::bigint AS gross, i.status, i.number, i.due_on::text,
            array_agg(l.description || '=' || l.amount_paise ORDER BY l.description) AS lines
       FROM invoice i JOIN student st ON st.id = i.student_id JOIN invoice_line l ON l.invoice_id = i.id
      WHERE i.tenant_id = $1 AND i.instalment_no = $2 AND i.purpose = 'fees'
      GROUP BY st.admission_no, i.id ORDER BY st.admission_no`,
    [id.tenant, instalmentNo],
  );
  return rows;
}

test('a dry run says what the first term would bill, and writes nothing', async () => {
  const { status, body } = await issue('principal', { instalmentNo: 1, dryRun: true });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.dryRun, true);
  assert.equal(body.pupils, 4, 'the withdrawn pupil is not on the roll');
  assert.equal(body.invoices, 3);
  // New Biology: 20,000 + 5,000 admission + 6,000 far fare; Commerce: 16,000; old Biology: 20,000 + 4,000 near fare.
  assert.equal(body.totalPaise, 3_100_000 + 1_600_000 + 2_400_000);
  assert.equal(body.withAdmission, 1);
  assert.equal(body.withTransport, 2);
  assert.equal(body.uncoveredCount, 1);
  assert.deepEqual(body.uncovered.map((p) => p.admissionNo), ['D-STD12']);
  assert.deepEqual(await billed(1), []);
});

test('issuing writes one invoice per pupil from all three, numbered, audited, due on the term', async () => {
  const { status, body } = await issue('principal', { instalmentNo: 1, issuedOn: '2026-06-01' });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.invoices, 3);
  const rows = await billed(1);
  assert.deepEqual(
    rows.map((r) => [r.admission_no, Number(r.gross), r.lines]),
    [
      ['A-NEW-BIO', 3_100_000, ['Admission=500000', 'Transport - Route 1, Far=600000', 'Tuition=2000000']],
      ['B-OLD-COM', 1_600_000, ['Tuition=1600000']],
      ['C-OLD-BIO', 2_400_000, ['Transport - Route 1, Near=400000', 'Tuition=2000000']],
    ],
  );
  assert.ok(rows.every((r) => r.status === 'issued' && /^FEE/.test(r.number) && r.due_on === TERMS[0]));
  assert.equal(new Set(rows.map((r) => r.number)).size, 3);
  const { rows: trail } = await owner.query("SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'invoice.issued'", [id.tenant]);
  assert.equal(trail[0].n, 3);
});

test('issuing again bills nobody twice', async () => {
  const again = await issue('principal', { instalmentNo: 1 });
  assert.equal(again.status, 422);
  assert.match(again.body.message, /3 already billed/);
  assert.equal((await billed(1)).length, 3);
});

test('the January term: no admission fee, and no fare for the pupil who left the bus in October', async () => {
  const { status } = await issue('principal', { instalmentNo: 3, issuedOn: '2027-01-02' });
  assert.equal(status, 200);
  assert.deepEqual(
    (await billed(3)).map((r) => [r.admission_no, Number(r.gross)]),
    [['A-NEW-BIO', 1_500_000 + 600_000], ['B-OLD-COM', 1_200_000], ['C-OLD-BIO', 1_500_000]],
  );
});

test('one class at a time, and only Admin on invoicing may issue', async () => {
  assert.equal((await issue('accounts', { instalmentNo: 2, dryRun: true })).status, 403);
  const one = await issue('principal', { instalmentNo: 2, classId: id.std12, dryRun: true });
  assert.equal(one.body.pupils, 1);
  assert.equal(one.body.invoices, 0);
});

test('a taxable head on the run stops it, and nothing is written', async () => {
  await owner.query("UPDATE fee_head SET taxable = true, gst_rate_bp = 1800, hsn_sac = '9992' WHERE id = $1", [id.transportHead]).catch(async () => {
    await owner.query('UPDATE fee_head SET taxable = true WHERE id = $1', [id.transportHead]);
  });
  try {
    const r = await issue('principal', { instalmentNo: 2 });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.match(r.body.message, /"Transport" fee head is marked taxable/);
    assert.deepEqual(await billed(2), []);
  } finally {
    await owner.query('UPDATE fee_head SET taxable = false, gst_rate_bp = 0, hsn_sac = NULL WHERE id = $1', [id.transportHead]);
  }
});

test("another school's campus is refused, and its rows are untouched", async () => {
  const r = await issue('rival', { instalmentNo: 2 });
  assert.ok([403, 404].includes(r.status), String(r.status));
  assert.deepEqual(await billed(2), []);
});

test('a run whose audit write fails issues nothing', async () => {
  await owner.query(`CREATE FUNCTION refuse_issue_audit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.action = 'fee.instalment_issued' THEN RAISE EXCEPTION 'audit refused'; END IF; RETURN NEW; END $$`);
  await owner.query('CREATE TRIGGER refuse_issue_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_issue_audit()');
  try {
    assert.equal((await issue('principal', { instalmentNo: 2 })).status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_issue_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_issue_audit()');
  }
  assert.deepEqual(await billed(2), []);
  const { rows } = await owner.query("SELECT next_serial FROM invoice_series WHERE tenant_id = $1", [id.tenant]).catch(() => ({ rows: [] }));
  void rows;
});

test('a run backdated to another financial year is numbered in that year, carried forward from the newest series', async () => {
  // S4-API-123: issuing a 2025 term in 2026 numbered its bills in 2026-27.
  const { status, body } = await issue('principal', { instalmentNo: 2, issuedOn: '2025-08-01' });
  assert.equal(status, 200, JSON.stringify(body));
  const rows = await billed(2);
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => /^FEE\/2526\//.test(r.number)), rows.map((r) => r.number).join(', '));
  const { rows: series } = await owner.query(
    "SELECT prefix FROM invoice_series WHERE tenant_id = $1 AND supply = 'exempt' AND financial_year = '2025-26'",
    [id.tenant],
  );
  assert.deepEqual(series.map((s) => s.prefix), ['FEE'], 'the year gets its own series, with the same prefix');
});
