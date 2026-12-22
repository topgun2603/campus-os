import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Library reports and the stock check, over HTTP (S4-API-130).
 *
 * Main and East campuses. The principal holds library A everywhere, the Main
 * librarian W at Main, a teacher R at Main, the East librarian W at East. Main
 * lends, a loan comes back late with a fine, one is lost, one is still out and
 * overdue; then the shelves are walked. A rival school proves nothing crosses a
 * tenant. Every write is looked for in the audit trail.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_library_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'librarian', 'teacher', 'eastLibrarian'];

let owner;
let app;
let base;
const token = {};
const id = { user: {}, rival: {} };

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

  for (const who of PEOPLE) token[who] = await signIn('library-school', `${who.toLowerCase()}@library.example`);
  token.rival = await signIn('library-rival', 'rival@rival.example');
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

const call = async (method, path, who, { body, query } = {}) => {
  const url = new URL(`${base}/v1/${path}`);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
const events = async (action) =>
  (
    await owner.query(
      'SELECT entity_id, branch_id, summary, reason, before, after FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at',
      [id.tenant, action],
    )
  ).rows;

async function people(tenantId, domain, keys) {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const out = {};
  for (const key of keys) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, userId, PASSWORD);
    out[key] = userId;
  }
  return out;
}

async function role(tenantId, key, cells) {
  const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
    tenantId,
    key,
  ]);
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

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('library-school', 'Library') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'library.example', PEOPLE));
  const section = async (branchId, className, ordinal) => {
    const { id: classId } = await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', $3, $4) RETURNING id`,
      [id.tenant, branchId, className, ordinal],
    );
    id[`class${ordinal}`] = classId;
    return (await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [id.tenant, classId])).id;
  };
  const eight = await section(id.main, 'Grade 8', 8);
  const nine = await section(id.main, 'Grade 9', 9);
  const kid = async (no, name, sectionId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, id.main, no, name, sectionId],
      )
    ).id;
  id.ishita = await kid('ADM-1', 'Ishita Sharma', eight);
  id.rohan = await kid('ADM-2', 'Rohan Verma', eight);
  id.meera = await kid('ADM-3', '=Meera Nair', nine);
  id.iyer = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
       VALUES ($1, $2, 'EMP-9', 'R. Iyer', '2020-06-01') RETURNING id`,
      [id.tenant, id.main],
    )
  ).id;

  const roles = {
    principal: await role(id.tenant, 'principal', { library: 'A' }),
    librarian: await role(id.tenant, 'librarian', { library: 'W' }),
    teacher: await role(id.tenant, 'class_teacher', { library: 'R' }),
  };
  const grant = (who, roleId, branchId) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
    ]);
  await grant('principal', roles.principal, null);
  await grant('librarian', roles.librarian, id.main);
  await grant('teacher', roles.teacher, id.main);
  await grant('eastLibrarian', roles.librarian, id.east);
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('library-rival', 'Rival') RETURNING id")).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { library: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.rival.tenant, users.rival, roleId]);
}

const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plusDays = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const statusOf = async (copyId) => (await q('SELECT status, status_note FROM library_copy WHERE id = $1', [copyId]));
const lend = (copyId, borrower) => call('POST', 'library/loans', 'librarian', { body: { copyId, ...borrower } });

/** Moves a loan's days, past the trigger that keeps them, as only a test may. */
async function backdate(loanId, issuedOn, dueOn) {
  await owner.query('ALTER TABLE library_loan DISABLE TRIGGER USER');
  await owner.query('UPDATE library_loan SET issued_on = $2, due_on = $3 WHERE id = $1', [loanId, issuedOn, dueOn]);
  await owner.query('ALTER TABLE library_loan ENABLE TRIGGER USER');
}

// ---------------------------------------------------------------- setup

test('Main lends: a book twice, one late with a fine, one lost, one still out and overdue', async () => {
  await call('PUT', 'library/policy', 'librarian', {
    body: { branchId: id.main, loanDays: 14, finePerDayPaise: 100, maxOpenLoans: 5, maxRenewals: 1, holdDays: 2 },
  });
  const title = async (name, accessions, branchId = id.main, who = 'librarian') => {
    const res = await call('POST', 'library/titles', who, {
      body: { branchId, title: name, copies: accessions.map((accessionNo) => ({ accessionNo, pricePaise: 25000 })) },
    });
    assert.equal(res.status, 201, res.text);
    return res.body;
  };
  id.malgudi = await title('Malgudi Days', ['MD-1', 'MD-2', 'MD-3']);
  id.atlas = await title('=Atlas of India', ['AT-1']);
  id.wings = await title('Wings of Fire', ['WF-1', 'WF-2']);
  id.eastBook = await title('East Book', ['EB-1'], id.east, 'eastLibrarian');
  const copy = (t, i) => t.copies[i].id;

  // Ishita: Malgudi, returned late with ₹3 owed, settled.
  const a = await lend(copy(id.malgudi, 0), { studentId: id.ishita });
  await backdate(a.body.id, plusDays(-20), plusDays(-3));
  const back = await call('POST', `library/loans/${a.body.id}/return`, 'librarian', { body: {} });
  assert.equal(back.status, 201, back.text);
  assert.equal(back.body.finePaise, 300);
  assert.equal((await call('POST', `library/loans/${a.body.id}/fine/settle`, 'librarian', { body: {} })).status, 201);

  // Rohan: Malgudi again, returned on time.
  const b = await lend(copy(id.malgudi, 0), { studentId: id.rohan });
  assert.equal((await call('POST', `library/loans/${b.body.id}/return`, 'librarian', { body: {} })).status, 201);

  // Meera (class 9): the atlas, lost - its price is the fine, waived by the principal.
  const c = await lend(copy(id.atlas, 0), { studentId: id.meera });
  const lost = await call('POST', `library/loans/${c.body.id}/return`, 'librarian', { body: { lost: true } });
  assert.equal(lost.status, 201, lost.text);
  assert.equal(lost.body.finePaise, 25000);
  const waived = await call('POST', `library/loans/${c.body.id}/fine/waive`, 'principal', { body: { reason: 'Flood at home' } });
  assert.equal(waived.status, 201, waived.text);

  // R. Iyer: Wings, still out and five days overdue.
  const d = await lend(copy(id.wings, 0), { staffId: id.iyer });
  await backdate(d.body.id, plusDays(-19), plusDays(-5));
  id.iyerLoan = d.body;
  // Rohan: Malgudi MD-2, out and not yet due.
  id.rohanLoan = (await lend(copy(id.malgudi, 1), { studentId: id.rohan })).body;
});

// ------------------------------------------------------------- reports

test('the report counts what was issued, returned, late and lost, and the fines closed in the range', async () => {
  const res = await call('GET', 'library/reports', 'teacher', { query: { from: plusDays(-30), to: today() } });
  assert.equal(res.status, 200, res.text);
  const r = res.body;
  assert.equal(r.issued, 5);
  assert.equal(r.returned, 2);
  assert.equal(r.returnedLate, 1);
  assert.equal(r.lost, 1);
  assert.equal(r.staffLoans, 1);
  assert.equal(r.overdueNow, 1);
  assert.deepEqual(r.fines, { chargedPaise: 25300, settledPaise: 300, waivedPaise: 25000, owedPaise: 0 });
  assert.deepEqual(r.mostBorrowed.map((t) => [t.title, t.loans]), [
    ['Malgudi Days', 3],
    ['=Atlas of India', 1],
    ['Wings of Fire', 1],
  ]);
  assert.deepEqual(r.byClass.map((k) => [k.className, k.loans, k.borrowers]), [
    ['Grade 8', 3, 2],
    ['Grade 9', 1, 1],
  ]);
});

test('a range outside the loans counts nothing but what is overdue now', async () => {
  const res = await call('GET', 'library/reports', 'teacher', { query: { from: '2025-01-01', to: '2025-01-31' } });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.issued, 0);
  assert.deepEqual(res.body.mostBorrowed, []);
  assert.equal(res.body.overdueNow, 1);
});

test('a backwards range, a range over a year and a malformed day are refused', async () => {
  for (const query of [
    { from: today(), to: plusDays(-1) },
    { from: '2025-01-01', to: '2026-06-01' },
    { from: '2026-13-01', to: '2026-12-01' },
    { to: today() },
  ]) {
    const res = await call('GET', 'library/reports', 'teacher', { query });
    assert.equal(res.status, 400, `${JSON.stringify(query)}: ${res.text}`);
  }
});

test('the reports follow the campus reach: East sees none of Main’s loans', async () => {
  const east = await call('GET', 'library/reports', 'eastLibrarian', { query: { from: plusDays(-30), to: today() } });
  assert.equal(east.status, 200, east.text);
  assert.equal(east.body.issued, 0);
  const narrowed = await call('GET', 'library/reports', 'teacher', { query: { from: plusDays(-30), to: today(), branchId: id.east } });
  assert.equal(narrowed.body.issued, 0, 'a campus outside the grant narrows to nothing');
});

test('the overdue list downloads as a spreadsheet, formula-safe, and the download is audited', async () => {
  const response = await fetch(`${base}/v1/library/reports/overdue.csv`, { headers: { authorization: `Bearer ${token.teacher}` } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/csv/);
  assert.match(response.headers.get('content-disposition'), /attachment; filename="library-overdue-\d{4}-\d{2}-\d{2}\.csv"/);
  const text = await response.text();
  const lines = text.replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.equal(lines[0], 'Accession no,Title,Borrower,Pupil or staff,Class or employee no,Campus,Issued,Due,Days overdue,Fine so far (₹)');
  assert.equal(lines.length, 2);
  assert.equal(lines[1], `WF-1,Wings of Fire,R. Iyer,Staff,EMP-9,Main,${plusDays(-19)},${plusDays(-5)},5,5.00`);
  const [event] = await events('library.overdue_exported');
  assert.equal(event.after.rows, 1);
});

test('a borrower’s name that looks like a formula is written as text', async () => {
  const meeraLate = await lend(id.malgudi.copies[2].id, { studentId: id.meera });
  await backdate(meeraLate.body.id, plusDays(-16), plusDays(-2));
  const response = await fetch(`${base}/v1/library/reports/overdue.csv`, { headers: { authorization: `Bearer ${token.teacher}` } });
  const text = await response.text();
  assert.match(text, /'=Meera Nair/);
  assert.doesNotMatch(text, /,=Meera/);
  await call('POST', `library/loans/${meeraLate.body.id}/return`, 'librarian', { body: {} });
});

test('another school downloads an empty list and an empty report', async () => {
  const response = await fetch(`${base}/v1/library/reports/overdue.csv`, { headers: { authorization: `Bearer ${token.rival}` } });
  assert.equal(response.status, 200);
  assert.equal((await response.text()).replace(/^\uFEFF/, '').trim().split('\r\n').length, 1, 'only the header');
  const report = await call('GET', 'library/reports', 'rival', { query: { from: plusDays(-30), to: today() } });
  assert.equal(report.body.issued, 0);
});

// --------------------------------------------------------- stock check

test('a stock check starts with what the records put on the shelf; one open per campus', async () => {
  const refused = await call('POST', 'library/stock-checks', 'teacher', { body: { branchId: id.main } });
  assert.equal(refused.status, 403, 'R does not run a check');
  const elsewhere = await call('POST', 'library/stock-checks', 'eastLibrarian', { body: { branchId: id.main } });
  assert.equal(elsewhere.status, 403, 'not at a campus the grant does not reach');

  const res = await call('POST', 'library/stock-checks', 'librarian', { body: { branchId: id.main } });
  assert.equal(res.status, 201, res.text);
  id.check = res.body;
  assert.equal(res.body.state, 'open');
  // On the shelf: MD-1, MD-3, WF-2. Out: MD-2, WF-1. Lost: AT-1.
  assert.equal(res.body.expected, 3);
  assert.equal(res.body.onLoan, 2);
  assert.equal(res.body.seen, 0);
  assert.equal(res.body.missing, 3);
  assert.deepEqual(res.body.missingCopies.map((c) => c.accessionNo), ['MD-1', 'MD-3', 'WF-2']);

  const again = await call('POST', 'library/stock-checks', 'librarian', { body: { branchId: id.main } });
  assert.equal(again.status, 409, again.text);
  const east = await call('POST', 'library/stock-checks', 'eastLibrarian', { body: { branchId: id.east } });
  assert.equal(east.status, 201, 'another campus has its own');
  id.eastCheck = east.body;
  const [event] = await events('library.stock_check_started');
  assert.equal(event.entity_id, id.check.id);
});

test('a scan counts a copy once, says when the records disagree, and counts nothing for a stranger', async () => {
  const scan = (accessionNo, who = 'librarian') =>
    call('POST', `library/stock-checks/${id.check.id}/scan`, who, { body: { accessionNo } });

  const first = await scan('  md-1 ');
  assert.equal(first.status, 200, first.text);
  assert.equal(first.body.result, 'seen');
  assert.equal(first.body.copy.accessionNo, 'MD-1');
  assert.equal(first.body.check.seen, 1);
  assert.equal(first.body.check.missing, 2);

  const twice = await scan('MD-1');
  assert.equal(twice.body.result, 'again');
  assert.equal(twice.body.check.seen, 1);

  const out = await scan('WF-1');
  assert.equal(out.body.result, 'on_loan', 'on the shelf, though the records say it is out');
  const lost = await scan('AT-1');
  assert.equal(lost.body.result, 'lost');
  assert.equal(lost.body.check.seen, 3);

  const stranger = await scan('ZZ-404');
  assert.equal(stranger.body.result, 'unknown');
  assert.equal(stranger.body.copy, null);
  const otherCampus = await scan('EB-1');
  assert.equal(otherCampus.body.result, 'unknown', 'East’s copy is no copy of Main');

  const reader = await scan('MD-3', 'teacher');
  assert.equal(reader.status, 403);
  const blank = await scan('   ');
  assert.equal(blank.status, 400);

  assert.equal((await events('library.stock_copy_seen')).length, 3, 'one audit line per copy counted');
  assert.equal(
    (await q('SELECT count(*)::int AS n FROM library_stock_seen WHERE check_id = $1', [id.check.id])).n,
    3,
  );
});

test('the check lists what is still missing, to anyone who reads the library at that campus', async () => {
  const res = await call('GET', `library/stock-checks/${id.check.id}`, 'teacher');
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.body.missingCopies.map((c) => [c.accessionNo, c.title, c.status]), [
    ['MD-3', 'Malgudi Days', 'available'],
    ['WF-2', 'Wings of Fire', 'available'],
  ]);
  const east = await call('GET', `library/stock-checks/${id.check.id}`, 'eastLibrarian');
  assert.equal(east.status, 403);
  const list = await call('GET', 'library/stock-checks', 'teacher');
  assert.deepEqual(list.body.items.map((c) => c.id), [id.check.id], 'the teacher reaches Main alone');
  const all = await call('GET', 'library/stock-checks', 'principal');
  assert.equal(all.body.items.length, 2);
});

test('a copy set aside for a hold is missing if unseen, and closing leaves it for the desk', async () => {
  // Rohan's MD-2 comes back with Ishita waiting: set aside, on the shelf by the records.
  for (const [copyId, studentId] of [[id.malgudi.copies[2].id, id.ishita], [id.malgudi.copies[0].id, id.meera]]) {
    const out = await lend(copyId, { studentId });
    assert.equal(out.status, 201, out.text);
  }
  const held = await call('POST', 'library/holds', 'librarian', { body: { titleId: id.malgudi.id, staffId: id.iyer } });
  assert.equal(held.status, 201, held.text);
  await call('POST', `library/loans/${id.rohanLoan.id}/return`, 'librarian', { body: {} });
  assert.equal((await statusOf(id.malgudi.copies[1].id)).status, 'on_hold');

  const view = await call('GET', `library/stock-checks/${id.check.id}`, 'librarian');
  assert.deepEqual(view.body.missingCopies.map((c) => [c.accessionNo, c.status]), [
    ['MD-2', 'on_hold'],
    ['WF-2', 'available'],
  ]);

  const closed = await call('POST', `library/stock-checks/${id.check.id}/close`, 'librarian', {
    body: { markMissingLost: true, note: '  Annual check  ' },
  });
  assert.equal(closed.status, 200, closed.text);
  assert.equal(closed.body.state, 'closed');
  assert.equal(closed.body.missing, 2);
  assert.equal(closed.body.markedLost, 1);
  assert.equal(closed.body.note, 'Annual check');
  assert.deepEqual(closed.body.missingCopies, []);

  const wf2 = await statusOf(id.wings.copies[1].id);
  assert.equal(wf2.status, 'lost');
  assert.match(wf2.status_note, /Not found at the stock check of/);
  assert.equal((await statusOf(id.malgudi.copies[1].id)).status, 'on_hold', 'the hold keeps its copy');

  const lostEvents = await events('library.copy_lost_at_stock_check');
  assert.deepEqual(lostEvents.map((e) => e.entity_id), [id.wings.copies[1].id]);
  const [closeEvent] = await events('library.stock_check_closed');
  assert.equal(closeEvent.reason, 'Annual check');
  assert.equal(closeEvent.after.markedLost, 1);

  const later = await call('GET', `library/stock-checks/${id.check.id}`, 'teacher');
  assert.equal(later.body.missing, 2, 'a closed check keeps what it found');
});

test('a closed check takes no scan and no second close, and a new one may start', async () => {
  const scan = await call('POST', `library/stock-checks/${id.check.id}/scan`, 'librarian', { body: { accessionNo: 'MD-3' } });
  assert.equal(scan.status, 409, scan.text);
  const close = await call('POST', `library/stock-checks/${id.check.id}/close`, 'librarian', { body: { markMissingLost: false } });
  assert.equal(close.status, 409, close.text);
  const next = await call('POST', 'library/stock-checks', 'librarian', { body: { branchId: id.main } });
  assert.equal(next.status, 201, next.text);
  const plain = await call('POST', `library/stock-checks/${next.body.id}/close`, 'librarian', { body: { markMissingLost: false } });
  assert.equal(plain.status, 200, plain.text);
  assert.equal(plain.body.markedLost, 0);
  assert.equal(plain.body.missing, 1, 'the copy set aside, still unseen');
  assert.equal((await statusOf(id.malgudi.copies[1].id)).status, 'on_hold', 'closing without marking writes nothing off');
});

test('the database keeps a closed check fixed and takes no sighting into it', async () => {
  await assert.rejects(
    owner.query("UPDATE library_stock_check SET note = 'changed' WHERE id = $1", [id.check.id]),
    /A closed stock check is not changed/,
  );
  await assert.rejects(
    owner.query(
      `INSERT INTO library_stock_seen (tenant_id, branch_id, check_id, copy_id, seen_by_label)
       VALUES ($1, $2, $3, $4, 'x')`,
      [id.tenant, id.main, id.check.id, id.malgudi.copies[2].id],
    ),
    /A copy is seen only in an open stock check/,
  );
  await assert.rejects(
    owner.query("INSERT INTO library_stock_check (tenant_id, branch_id, started_by_label) VALUES ($1, $2, 'x')", [
      id.tenant,
      id.east,
    ]),
    /library_stock_check_one_open/,
  );
});

test('another school sees none of these checks, through the API or the database', async () => {
  const list = await call('GET', 'library/stock-checks', 'rival');
  assert.equal(list.status, 200, list.text);
  assert.deepEqual(list.body.items, []);
  const one = await call('GET', `library/stock-checks/${id.check.id}`, 'rival');
  assert.equal(one.status, 404);
  const scan = await call('POST', `library/stock-checks/${id.eastCheck.id}/scan`, 'rival', { body: { accessionNo: 'EB-1' } });
  assert.equal(scan.status, 404);

  const appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();
  try {
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    const { rows } = await appDb.query('SELECT count(*)::int AS n FROM library_stock_check');
    const seen = await appDb.query('SELECT count(*)::int AS n FROM library_stock_seen');
    assert.equal(rows[0].n, 0);
    assert.equal(seen.rows[0].n, 0);
    await appDb.query('ROLLBACK');
  } finally {
    await appDb.end();
  }
});
