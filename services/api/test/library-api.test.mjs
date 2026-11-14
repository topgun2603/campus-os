import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Library and inventory, over HTTP (S4-API-01).
 *
 * Two campuses, Main and East. The principal holds library A everywhere, the
 * Main librarian holds W at Main only, a teacher holds R, a parent holds no
 * library cell at all. A rival school proves that nothing crosses a tenant.
 *
 * Fines are paise and are recorded, never collected: the tests read the
 * loan's fine and its state, and look for the audit event beside every write.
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
const PEOPLE = ['principal', 'librarian', 'teacher', 'parent'];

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
const allEvents = async () =>
  Number((await q('SELECT count(*) AS n FROM audit_event WHERE tenant_id = $1', [id.tenant])).n);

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

  const klass = async (branchId) =>
    (
      await q(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
        [id.tenant, branchId],
      )
    ).id;
  const section = async (classId) =>
    (await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [id.tenant, classId]))
      .id;
  const mainSection = await section(await klass(id.main));
  const eastSection = await section(await klass(id.east));
  const kid = async (no, name, branchId, sectionId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, branchId, no, name, sectionId],
      )
    ).id;
  id.ishita = await kid('ADM-1', 'Ishita Sharma', id.main, mainSection);
  id.rohan = await kid('ADM-2', 'Rohan Verma', id.main, mainSection);
  id.eastKid = await kid('ADM-3', 'Easter Kid', id.east, eastSection);
  id.iyer = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
       VALUES ($1, $2, 'EMP-9', 'R. Iyer', '2020-06-01') RETURNING id`,
      [id.tenant, id.main],
    )
  ).id;

  id.eastStaff = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
       VALUES ($1, $2, 'EMP-10', 'Easterly Iyer', '2021-06-01') RETURNING id`,
      [id.tenant, id.east],
    )
  ).id;
  // HR detail that must never leave through the borrower search.
  await q("UPDATE staff SET designation = 'Head Clerk', category = 'administration' WHERE id = $1", [id.iyer]);

  const roles = {
    principal: await role(id.tenant, 'principal', { library: 'A' }),
    librarian: await role(id.tenant, 'librarian', { library: 'W' }),
    teacher: await role(id.tenant, 'class_teacher', { library: 'R' }),
    parent: await role(id.tenant, 'parent', { attendance: 'R' }),
  };
  const grant = (who, roleId, branchId, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('principal', roles.principal, null, null);
  await grant('librarian', roles.librarian, id.main, null);
  await grant('teacher', roles.teacher, id.main, null);
  await grant('parent', roles.parent, null, { own_children: true });
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('library-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [
      id.rival.tenant,
    ])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { library: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.rival.tenant,
    users.rival,
    roleId,
  ]);
  const title = (
    await q(
      `INSERT INTO library_title (tenant_id, branch_id, title, author, created_by_label)
       VALUES ($1, $2, 'Rival Secrets', 'Spy', 'rival') RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
  id.rival.copy = (
    await q(
      `INSERT INTO library_copy (tenant_id, branch_id, title_id, accession_no)
       VALUES ($1, $2, $3, 'RIVAL-1') RETURNING id`,
      [id.rival.tenant, id.rival.branch, title],
    )
  ).id;
}

// The school's own calendar day (Asia/Kolkata), which is what the API counts in.
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plusDays = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const daysAgo = (n) => plusDays(-n);

/** A loan already made, n days ago, due d days ago: what the clock would have produced. */
async function pastLoan(copyId, studentId, issuedAgo, dueAgo) {
  const row = await q(
    `INSERT INTO library_loan (tenant_id, branch_id, copy_id, student_id, issued_on, due_on, fine_per_day_paise, issued_by_label)
     SELECT tenant_id, branch_id, id, $2, $3, $4, 100, 'seed' FROM library_copy WHERE id = $1 RETURNING id`,
    [copyId, studentId, daysAgo(issuedAgo), daysAgo(dueAgo)],
  );
  await q("UPDATE library_copy SET status = 'on_loan' WHERE id = $1", [copyId]);
  return row.id;
}

const WINGS = {
  title: 'Wings of Fire',
  author: 'A. P. J. Abdul Kalam',
  isbn: '978-81-7371-146-6',
  subject: 'Biography',
  copies: [
    { accessionNo: 'ACC-001', pricePaise: 35000 },
    { accessionNo: 'ACC-002', pricePaise: 35000 },
  ],
};

// ------------------------------------------------------------- catalogue

test('a librarian adds a title with its copies, and it is audited', async () => {
  const { status, body, text } = await call('POST', 'library/titles', 'librarian', {
    body: { ...WINGS, branchId: id.main },
  });
  assert.equal(status, 201, text);
  assert.equal(body.copyCount, 2);
  assert.equal(body.availableCount, 2);
  assert.deepEqual(body.copies.map((c) => c.accessionNo), ['ACC-001', 'ACC-002']);
  id.wings = body;

  const [event] = await events('library.title_added');
  assert.equal(event.entity_id, body.id);
  assert.equal(event.branch_id, id.main);
  assert.deepEqual(event.after.accessionNos, ['ACC-001', 'ACC-002']);

  const second = await call('POST', 'library/titles', 'librarian', {
    body: {
      branchId: id.main,
      title: 'Concise Physics II',
      author: 'Selina',
      copies: [{ accessionNo: 'ACC-010' }],
    },
  });
  assert.equal(second.status, 201, second.text);
  id.physics = second.body;
});

test('an accession number is unique across the school, and a repeat inside one request is refused', async () => {
  const clash = await call('POST', 'library/titles', 'principal', {
    body: { branchId: id.east, title: 'Clash', copies: [{ accessionNo: 'ACC-001' }] },
  });
  assert.equal(clash.status, 409, clash.text);
  const twice = await call('POST', 'library/titles', 'principal', {
    body: { branchId: id.east, title: 'Twice', copies: [{ accessionNo: 'E-1' }, { accessionNo: 'e-1' }] },
  });
  assert.equal(twice.status, 400, twice.text);
  const none = await q("SELECT count(*)::int AS n FROM library_title WHERE title IN ('Clash', 'Twice')");
  assert.equal(none.n, 0, 'a refused add leaves no half-made title');
});

test('search finds a title by name, author, ISBN without hyphens, or the number on a copy', async () => {
  for (const query of ['wings', 'KALAM', '9788173711466', 'ACC-002']) {
    const { status, body } = await call('GET', 'library/titles', 'teacher', { query: { query } });
    assert.equal(status, 200);
    assert.equal(body.total, 1, query);
    assert.equal(body.items[0].title, 'Wings of Fire');
  }
  const miss = await call('GET', 'library/titles', 'teacher', { query: { query: 'zzzz' } });
  assert.equal(miss.body.total, 0);
  const wildcard = await call('GET', 'library/titles', 'teacher', { query: { query: '%' } });
  assert.equal(wildcard.body.total, 0, 'a percent sign is a character, not a wildcard');
});

// ----------------------------------------------------------- issue/return

test('issuing a copy marks it on loan, due after the campus’s loan days, and is audited', async () => {
  const copy = id.wings.copies[0];
  const { status, body, text } = await call('POST', 'library/loans', 'librarian', {
    body: { copyId: copy.id, studentId: id.ishita },
  });
  assert.equal(status, 201, text);
  assert.equal(body.borrower.name, 'Ishita Sharma');
  assert.equal(body.borrower.label, 'Grade 8 A');
  assert.equal(body.issuedOn, today());
  assert.equal(body.dueOn, plusDays(14));
  assert.equal(body.finePaise, 0);
  id.loanA = body.id;

  assert.equal((await q('SELECT status FROM library_copy WHERE id = $1', [copy.id])).status, 'on_loan');
  const [event] = await events('library.loan_issued');
  assert.equal(event.entity_id, body.id);
  assert.equal(event.after.copyStatus, 'on_loan');
});

test('issuing a copy that is already out is refused and changes nothing', async () => {
  const before = await allEvents();
  const again = await call('POST', 'library/loans', 'librarian', {
    body: { accessionNo: 'ACC-001', studentId: id.rohan },
  });
  assert.equal(again.status, 409, again.text);
  assert.match(again.body.message, /already out/);
  assert.equal(await allEvents(), before, 'a refused issue writes no audit event');
  const open = await q("SELECT count(*)::int AS n FROM library_loan WHERE copy_id = $1 AND returned_on IS NULL", [
    id.wings.copies[0].id,
  ]);
  assert.equal(open.n, 1);
});

test('two counters issuing the last copy at once: exactly one wins', async () => {
  const copy = id.wings.copies[1];
  const [a, b] = await Promise.all([
    call('POST', 'library/loans', 'librarian', { body: { copyId: copy.id, studentId: id.ishita } }),
    call('POST', 'library/loans', 'principal', { body: { copyId: copy.id, studentId: id.rohan } }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  // Put it back for the later tests.
  const won = a.status === 201 ? a.body : b.body;
  const back = await call('POST', `library/loans/${won.id}/return`, 'librarian', { body: {} });
  assert.equal(back.status, 201, back.text);
});

test('a bad request names the copy and the borrower exactly once', async () => {
  const cases = [
    { studentId: id.ishita },
    { copyId: id.wings.copies[1].id, accessionNo: 'ACC-002', studentId: id.ishita },
    { copyId: id.wings.copies[1].id },
    { copyId: id.wings.copies[1].id, studentId: id.ishita, staffId: id.iyer },
    { copyId: id.wings.copies[1].id, studentId: id.ishita, dueOn: daysAgo(1) },
    { copyId: id.wings.copies[1].id, studentId: id.ishita, dueOn: '2026-02-30' },
  ];
  for (const body of cases) {
    const { status } = await call('POST', 'library/loans', 'librarian', { body });
    assert.equal(status, 400, JSON.stringify(body));
  }
});

test('a borrower at another campus, or nobody at all, is not found', async () => {
  const east = await call('POST', 'library/loans', 'librarian', {
    body: { copyId: id.wings.copies[1].id, studentId: id.eastKid },
  });
  assert.equal(east.status, 404, east.text);
  const nobody = await call('POST', 'library/loans', 'librarian', {
    body: { copyId: id.wings.copies[1].id, staffId: randomUUID() },
  });
  assert.equal(nobody.status, 404);
  const noCopy = await call('POST', 'library/loans', 'librarian', {
    body: { accessionNo: 'NOPE', studentId: id.ishita },
  });
  assert.equal(noCopy.status, 404);
});

test('a member of staff borrows too, and the limit of books at once holds', async () => {
  await call('PUT', 'library/policy', 'librarian', {
    body: { branchId: id.main, loanDays: 7, finePerDayPaise: 200, maxOpenLoans: 1 },
  });
  const staffLoan = await call('POST', 'library/loans', 'librarian', {
    body: { copyId: id.wings.copies[1].id, staffId: id.iyer },
  });
  assert.equal(staffLoan.status, 201, staffLoan.text);
  assert.equal(staffLoan.body.borrower.kind, 'staff');
  assert.equal(staffLoan.body.borrower.label, 'EMP-9');
  assert.equal(staffLoan.body.dueOn, plusDays(7));
  id.staffLoan = staffLoan.body.id;

  const over = await call('POST', 'library/loans', 'librarian', {
    body: { accessionNo: 'ACC-010', staffId: id.iyer },
  });
  assert.equal(over.status, 409, over.text);
  assert.match(over.body.message, /already holds 1/);

  // Restore the defaults so later amounts are the plain ones.
  await call('PUT', 'library/policy', 'librarian', {
    body: { branchId: id.main, loanDays: 14, finePerDayPaise: 100, maxOpenLoans: 3 },
  });
});

test('returning on time owes nothing; returning twice is refused', async () => {
  const back = await call('POST', `library/loans/${id.staffLoan}/return`, 'librarian', { body: {} });
  assert.equal(back.status, 201, back.text);
  assert.equal(back.body.outcome, 'returned');
  assert.equal(back.body.returnedOn, today());
  assert.equal(back.body.finePaise, 0);
  assert.equal(back.body.fineState, 'none');
  assert.equal((await q('SELECT status FROM library_copy WHERE id = $1', [id.wings.copies[1].id])).status, 'available');

  const before = await allEvents();
  const twice = await call('POST', `library/loans/${id.staffLoan}/return`, 'librarian', { body: {} });
  assert.equal(twice.status, 409, twice.text);
  assert.match(twice.body.message, /already returned/);
  assert.equal(await allEvents(), before);
});

test('a late return records the fine in whole paise as a due, frozen at the return', async () => {
  const copy = id.physics.copies[0];
  const loan = await pastLoan(copy.id, id.rohan, 20, 6); // due six days ago, 100 paise a day

  const listed = await call('GET', 'library/loans', 'teacher', { query: { status: 'overdue' } });
  const row = listed.body.items.find((l) => l.id === loan);
  assert.equal(row.daysOverdue, 6);
  assert.equal(row.finePaise, 600, 'the fine so far is computed, not stored');
  assert.equal(row.fineState, 'none');

  const back = await call('POST', `library/loans/${loan}/return`, 'librarian', { body: {} });
  assert.equal(back.status, 201, back.text);
  assert.equal(back.body.finePaise, 600);
  assert.equal(back.body.fineState, 'due');
  assert.ok(Number.isInteger(back.body.finePaise));
  const stored = await q('SELECT fine_paise, fine_state FROM library_loan WHERE id = $1', [loan]);
  assert.equal(stored.fine_paise, 600);
  assert.equal(stored.fine_state, 'due');

  const [event] = (await events('library.loan_returned')).slice(-1);
  assert.equal(event.after.finePaise, 600);
  assert.equal(event.after.daysOverdue, 6);
  id.lateLoan = loan;

  // No payment, no ledger line: the platform collects nothing.
  const lines = await q('SELECT count(*)::int AS n FROM payment WHERE tenant_id = $1', [id.tenant]);
  assert.equal(lines.n, 0);
});

test('the overdue fine never exceeds what the book is worth', async () => {
  const copy = id.physics.copies[0];
  // 400 days late at a rupee a day is more than a 350-rupee book.
  const loan = await pastLoan(copy.id, id.ishita, 420, 400);
  await q('UPDATE library_copy SET price_paise = 35000 WHERE id = $1', [copy.id]);
  const back = await call('POST', `library/loans/${loan}/return`, 'librarian', { body: {} });
  assert.equal(back.body.finePaise, 35000);
});

test('a lost book costs its replacement price on top of the lateness, and leaves circulation', async () => {
  const copy = id.wings.copies[1];
  const loan = await pastLoan(copy.id, id.ishita, 12, 2); // two days late: 200 paise
  const lost = await call('POST', `library/loans/${loan}/return`, 'librarian', { body: { lost: true } });
  assert.equal(lost.status, 201, lost.text);
  assert.equal(lost.body.outcome, 'lost');
  assert.equal(lost.body.finePaise, 200 + 35000);
  assert.equal(lost.body.fineState, 'due');
  assert.equal((await q('SELECT status FROM library_copy WHERE id = $1', [copy.id])).status, 'lost');
  assert.equal((await events('library.loan_lost')).length, 1);

  const issue = await call('POST', 'library/loans', 'librarian', { body: { copyId: copy.id, studentId: id.rohan } });
  assert.equal(issue.status, 409, 'a lost copy cannot be issued');
  assert.match(issue.body.message, /lost/);
});

test('a lost copy with no price recorded is charged the lateness alone', async () => {
  const copy = id.physics.copies[0];
  await q('UPDATE library_copy SET price_paise = NULL WHERE id = $1', [copy.id]);
  await q("UPDATE library_copy SET status = 'available' WHERE id = $1", [copy.id]);
  const loan = await pastLoan(copy.id, id.rohan, 10, 3);
  const lost = await call('POST', `library/loans/${loan}/return`, 'librarian', { body: { lost: true } });
  assert.equal(lost.body.finePaise, 300);
  await q("UPDATE library_copy SET status = 'available' WHERE id = $1", [copy.id]);
});

// ------------------------------------------------------------------ fines

test('a librarian settles a fine; settling again is refused and nothing else changes', async () => {
  const settled = await call('POST', `library/loans/${id.lateLoan}/fine/settle`, 'librarian');
  assert.equal(settled.status, 201, settled.text);
  assert.equal(settled.body.fineState, 'settled');
  assert.equal(settled.body.finePaise, 600);
  assert.equal((await events('library.fine_settled')).length, 1);

  const before = await allEvents();
  const again = await call('POST', `library/loans/${id.lateLoan}/fine/settle`, 'librarian');
  assert.equal(again.status, 409, again.text);
  assert.equal(await allEvents(), before);
});

test('waiving a fine needs library A and a reason; a librarian with W is refused', async () => {
  const owed = await call('GET', 'library/loans', 'teacher', { query: { status: 'owed' } });
  assert.ok(owed.body.total >= 1);
  const loan = owed.body.items[0];

  const refused = await call('POST', `library/loans/${loan.id}/fine/waive`, 'librarian', {
    body: { reason: 'Forgiven' },
  });
  assert.equal(refused.status, 403);
  const noReason = await call('POST', `library/loans/${loan.id}/fine/waive`, 'principal', { body: { reason: ' ' } });
  assert.equal(noReason.status, 400);
  assert.equal((await q('SELECT fine_state FROM library_loan WHERE id = $1', [loan.id])).fine_state, 'due');

  const waived = await call('POST', `library/loans/${loan.id}/fine/waive`, 'principal', {
    body: { reason: 'Family bereavement' },
  });
  assert.equal(waived.status, 201, waived.text);
  assert.equal(waived.body.fineState, 'waived');
  assert.equal(waived.body.fineNote, 'Family bereavement');
  const [event] = await events('library.fine_waived');
  assert.equal(event.reason, 'Family bereavement');
  assert.equal(event.after.fineState, 'waived');
});

test('a loan with no fine has nothing to settle, and a closed loan cannot be repriced in the database', async () => {
  const none = await call('POST', `library/loans/${id.staffLoan}/fine/settle`, 'librarian');
  assert.equal(none.status, 409);
  await assert.rejects(
    owner.query('UPDATE library_loan SET fine_paise = 1 WHERE id = $1', [id.lateLoan]),
    /cannot be reopened or re-priced/,
  );
  await assert.rejects(
    owner.query('UPDATE library_loan SET returned_on = NULL, outcome = NULL, fine_paise = NULL, returned_by_label = NULL WHERE id = $1', [id.lateLoan]),
    /cannot be reopened or re-priced/,
  );
});

// -------------------------------------------------------------- overview

test('the overview counts titles, copies, loans out, overdue and the fines', async () => {
  const copy = id.physics.copies[0];
  await pastLoan(copy.id, id.rohan, 30, 5); // 500 accruing
  const { status, body } = await call('GET', 'library/overview', 'teacher', { query: { branchId: id.main } });
  assert.equal(status, 200);
  assert.equal(body.titles, 2);
  assert.equal(body.onLoan >= 2, true); // Ishita's ACC-001 and the overdue physics
  assert.ok(body.overdue >= 1);
  assert.ok(body.accruingFinesPaise >= 500);
  assert.ok(Number.isInteger(body.accruingFinesPaise) && Number.isInteger(body.owedFinesPaise));
});

// ------------------------------------------------------------ inventory

test('the equipment routes moved to /inventory with the stock, and are gone from the library (S4-WEB-36)', async () => {
  for (const [method, path, body] of [
    ['GET', 'library/assets'],
    ['POST', 'library/assets', { branchId: id.main, name: 'Chairs', totalQty: 1, workingQty: 1 }],
    ['PATCH', 'library/assets/00000000-0000-4000-8000-000000000000', { workingQty: 1 }],
  ]) {
    const { status } = await call(method, path, 'librarian', { body });
    assert.equal(status, 404, `${method} ${path}`);
  }
  assert.equal((await q("SELECT to_regclass('inventory_asset') AS t")).t, null, 'the table went with 0282');
});

// ------------------------------------------------------ permission & reach

test('nobody without a library cell reads or writes anything', async () => {
  for (const [method, path, body] of [
    ['GET', 'library/overview'],
    ['GET', 'library/titles'],
    ['GET', 'library/loans'],
    ['POST', 'library/loans', { accessionNo: 'ACC-010', studentId: id.rohan }],
    ['POST', 'library/titles', { branchId: id.main, title: 'No', copies: [{ accessionNo: 'NO-1' }] }],
  ]) {
    const { status } = await call(method, path, 'parent', { body });
    assert.equal(status, 403, `${method} ${path}`);
  }
  const unsigned = await call('GET', 'library/titles', null);
  assert.equal(unsigned.status, 401);
  assert.equal((await q("SELECT count(*)::int AS n FROM library_title WHERE title = 'No'")).n, 0);
});

test('a reader holding only R cannot issue, return or add a title', async () => {
  const writes = [
    ['POST', 'library/loans', { accessionNo: 'ACC-010', studentId: id.rohan }],
    ['POST', `library/loans/${id.loanA}/return`, {}],
    ['POST', `library/loans/${id.loanA}/fine/settle`, undefined],
    ['POST', 'library/titles', { branchId: id.main, title: 'No', copies: [{ accessionNo: 'NO-2' }] }],
    ['PUT', 'library/policy', { branchId: id.main, loanDays: 1, finePerDayPaise: 0, maxOpenLoans: 1 }],
  ];
  for (const [method, path, body] of writes) {
    const { status } = await call(method, path, 'teacher', { body });
    assert.equal(status, 403, `${method} ${path}`);
  }
  assert.equal((await q('SELECT returned_on FROM library_loan WHERE id = $1', [id.loanA])).returned_on, null);
});

test('the Main librarian works Main and not East, and reads only Main', async () => {
  const east = await call('POST', 'library/titles', 'librarian', {
    body: { branchId: id.east, title: 'East Only', copies: [{ accessionNo: 'EAST-1' }] },
  });
  assert.equal(east.status, 403);

  const eastTitle = await call('POST', 'library/titles', 'principal', {
    body: { branchId: id.east, title: 'East Only', copies: [{ accessionNo: 'EAST-1', pricePaise: 10000 }] },
  });
  assert.equal(eastTitle.status, 201, eastTitle.text);

  const seen = await call('GET', 'library/titles', 'librarian', { query: { query: 'East' } });
  assert.equal(seen.body.total, 0, 'East’s catalogue is not Main’s to read');
  const all = await call('GET', 'library/titles', 'principal', { query: { query: 'East' } });
  assert.equal(all.body.total, 1);

  const issueEast = await call('POST', 'library/loans', 'librarian', {
    body: { accessionNo: 'EAST-1', studentId: id.eastKid },
  });
  assert.equal(issueEast.status, 403, issueEast.text);
  const ok = await call('POST', 'library/loans', 'principal', {
    body: { accessionNo: 'EAST-1', studentId: id.eastKid },
  });
  assert.equal(ok.status, 201, ok.text);
  const returnEast = await call('POST', `library/loans/${ok.body.id}/return`, 'librarian', { body: {} });
  assert.equal(returnEast.status, 403);
  const policyEast = await call('GET', 'library/policy', 'librarian', { query: { branchId: id.east } });
  assert.equal(policyEast.status, 403);
});

// ---------------------------------------------------------- cross-tenant

test('another school sees none of this school’s library, and this school none of theirs', async () => {
  for (const path of ['library/titles', 'library/loans']) {
    const { status, body } = await call('GET', path, 'rival', { query: path === 'library/loans' ? { status: 'all' } : {} });
    assert.equal(status, 200, path);
    const rows = body.items.map((r) => JSON.stringify(r)).join('');
    assert.doesNotMatch(rows, /Wings of Fire|Ishita|ACC-0/, path);
  }
  const overview = await call('GET', 'library/overview', 'rival');
  assert.equal(overview.body.titles, 1, 'only their own title');
  assert.equal(overview.body.onLoan, 0);

  const mine = await call('GET', 'library/titles', 'principal', { query: { query: 'Rival' } });
  assert.equal(mine.body.total, 0);

  // Their copy, named by id or number, is not found here - and not issuable.
  const byId = await call('POST', 'library/loans', 'principal', { body: { copyId: id.rival.copy, studentId: id.rohan } });
  const byNo = await call('POST', 'library/loans', 'principal', { body: { accessionNo: 'RIVAL-1', studentId: id.rohan } });
  assert.deepEqual([byId.status, byNo.status], [404, 404]);

  // Their principal cannot return or settle one of ours, nor add a title to our campus.
  const ret = await call('POST', `library/loans/${id.loanA}/return`, 'rival', { body: {} });
  assert.equal(ret.status, 404);
  const into = await call('POST', 'library/titles', 'rival', {
    body: { branchId: id.main, title: 'Intruder', copies: [{ accessionNo: 'X-1' }] },
  });
  assert.equal(into.status, 403);
  assert.equal((await q("SELECT count(*)::int AS n FROM library_title WHERE title = 'Intruder'")).n, 0);
});

test('row level security, not the service, keeps the tables apart', async () => {
  const pool = new pg.Client({ connectionString: appUrl.toString() });
  await pool.connect();
  try {
    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    for (const table of ['library_title', 'library_copy', 'library_loan', 'library_policy']) {
      const { rows } = await pool.query(`SELECT tenant_id FROM ${table}`);
      assert.ok(
        rows.every((r) => r.tenant_id === id.rival.tenant),
        `${table} leaked another school’s rows`,
      );
    }
    // And with no tenant set at all, nothing is visible.
    await pool.query("SELECT set_config('app.tenant_id', '', true)");
    for (const table of ['library_title', 'library_copy', 'library_loan', 'library_policy']) {
      const { rows } = await pool.query(`SELECT 1 FROM ${table}`);
      assert.equal(rows.length, 0, `${table} shows rows with no tenant`);
    }
    await pool.query('ROLLBACK');
  } finally {
    await pool.end();
  }
});

// ------------------------------------------------- one pupil's loans (S4-API-99)

test('studentId lists that pupil’s loans only, open and returned, and refuses a pupil out of reach', async () => {
  const shelf = (
    await q(
      `INSERT INTO library_title (tenant_id, branch_id, title, author, created_by_label)
       VALUES ($1, $2, 'Malgudi Days', 'R. K. Narayan', 'seed') RETURNING id`,
      [id.tenant, id.main],
    )
  ).id;
  const copy = async (no, branchId = id.main, titleId = shelf) =>
    (
      await q(
        `INSERT INTO library_copy (tenant_id, branch_id, title_id, accession_no)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [id.tenant, branchId, titleId, no],
      )
    ).id;
  const eastShelf = (
    await q(
      `INSERT INTO library_title (tenant_id, branch_id, title, author, created_by_label)
       VALUES ($1, $2, 'Swami and Friends', 'R. K. Narayan', 'seed') RETURNING id`,
      [id.tenant, id.east],
    )
  ).id;
  const out = await pastLoan(await copy('PUPIL-1'), id.ishita, 3, -11);
  const back = await pastLoan(await copy('PUPIL-2'), id.ishita, 30, 16);
  await q("UPDATE library_loan SET returned_on = $2, outcome = 'returned', fine_paise = 0, returned_by_label = 'seed' WHERE id = $1", [back, daysAgo(17)]);
  await q("UPDATE library_copy SET status = 'available' WHERE accession_no = 'PUPIL-2'");
  const rohans = await pastLoan(await copy('PUPIL-3'), id.rohan, 2, -12);
  await pastLoan(await copy('PUPIL-4', id.east, eastShelf), id.eastKid, 2, -12);

  // Every loan of hers this school holds, by the database's count.
  const hers = (
    await owner.query('SELECT id FROM library_loan WHERE tenant_id = $1 AND student_id = $2', [id.tenant, id.ishita])
  ).rows.map((r) => r.id);
  assert.ok(hers.includes(out) && hers.includes(back));

  const all = await call('GET', 'library/loans', 'principal', { query: { studentId: id.ishita, status: 'all', pageSize: 100 } });
  assert.equal(all.status, 200, all.text);
  assert.deepEqual(all.body.items.map((l) => l.id).sort(), [...hers].sort());
  assert.ok(all.body.items.every((l) => l.borrower.kind === 'student' && l.borrower.id === id.ishita));
  assert.equal(all.body.total, hers.length);
  assert.ok(!all.body.items.some((l) => l.id === rohans));

  // The other filters still narrow inside one pupil.
  const returned = await call('GET', 'library/loans', 'principal', { query: { studentId: id.ishita, status: 'returned' } });
  assert.ok(returned.body.items.some((l) => l.id === back));
  assert.ok(returned.body.items.every((l) => l.returnedOn !== null));
  const titled = await call('GET', 'library/loans', 'principal', {
    query: { studentId: id.ishita, status: 'all', query: 'Malgudi' },
  });
  assert.deepEqual(titled.body.items.map((l) => l.id).sort(), [out, back].sort());

  // A Main reader reaches Main's pupils, not East's; no library cell reaches nobody.
  assert.equal((await call('GET', 'library/loans', 'teacher', { query: { studentId: id.ishita } })).status, 200);
  for (const who of ['librarian', 'teacher']) {
    const east = await call('GET', 'library/loans', who, { query: { studentId: id.eastKid, status: 'all' } });
    assert.equal(east.status, 403, `${who}: ${east.text}`);
  }
  assert.equal((await call('GET', 'library/loans', 'parent', { query: { studentId: id.ishita } })).status, 403);
  assert.equal((await call('GET', 'library/loans', 'principal', { query: { studentId: randomUUID() } })).status, 403);
  assert.equal((await call('GET', 'library/loans', 'principal', { query: { studentId: 'not-a-uuid' } })).status, 400);
});

test('another school naming one of this school’s pupils is refused, and reads zero of her loans', async () => {
  const theirs = await call('GET', 'library/loans', 'rival', { query: { studentId: id.ishita, status: 'all' } });
  assert.equal(theirs.status, 403, theirs.text);

  const pool = new pg.Client({ connectionString: appUrl.toString() });
  await pool.connect();
  try {
    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    const { rows } = await pool.query('SELECT id FROM library_loan WHERE student_id = $1', [id.ishita]);
    assert.equal(rows.length, 0);
    await pool.query('ROLLBACK');
  } finally {
    await pool.end();
  }
  assert.ok(
    (await q('SELECT count(*)::int AS n FROM library_loan WHERE student_id = $1', [id.ishita])).n > 0,
    'she does have loans, at her own school',
  );
});

// ------------------------------------------------- staff borrower search (S4-API-02)

test('a librarian holding library W and no HR access finds staff, and only the four issuing fields come back', async () => {
  const { status, body } = await call('GET', 'library/borrowers/staff', 'librarian', { query: { query: 'iyer' } });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.items.length, 1);
  assert.deepEqual(Object.keys(body).sort(), ['items']);
  assert.deepEqual(Object.keys(body.items[0]).sort(), ['branchId', 'branchName', 'displayName', 'id', 'staffCode']);
  assert.equal(body.items[0].id, id.iyer);
  assert.equal(body.items[0].staffCode, 'EMP-9');
  assert.equal(body.items[0].branchId, id.main);
  const text = JSON.stringify(body).toLowerCase();
  for (const leaked of ['salary', 'paise', 'clerk', 'administration', 'phone', 'designation', 'joined']) {
    assert.ok(!text.includes(leaked), leaked);
  }
  // The register itself stays closed to the same person.
  assert.equal((await call('GET', 'staff', 'librarian')).status, 403);
  // By employee number too.
  const byCode = await call('GET', 'library/borrowers/staff', 'librarian', { query: { query: 'emp-9' } });
  assert.deepEqual(byCode.body.items.map((m) => m.id), [id.iyer]);
});

test('the staff borrower search is refused without library W: R only, another module, or nothing', async () => {
  for (const who of ['teacher', 'parent']) {
    const { status } = await call('GET', 'library/borrowers/staff', who);
    assert.equal(status, 403, who);
  }
  assert.equal((await call('GET', 'library/borrowers/staff', null)).status, 401);
});

test('the staff borrower search stops at the campuses the librarian reaches', async () => {
  const main = await call('GET', 'library/borrowers/staff', 'librarian', { query: { query: 'iyer' } });
  assert.deepEqual(main.body.items.map((m) => m.id), [id.iyer]);
  const east = await call('GET', 'library/borrowers/staff', 'librarian', { query: { branchId: id.east } });
  assert.equal(east.status, 200);
  assert.deepEqual(east.body.items, []);
  const all = await call('GET', 'library/borrowers/staff', 'principal', { query: { query: 'iyer' } });
  assert.deepEqual(all.body.items.map((m) => m.id).sort(), [id.iyer, id.eastStaff].sort());
});

test('another school finds none of this school’s staff, and this school none of theirs', async () => {
  await q(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
     VALUES ($1, $2, 'EMP-9', 'Rival Iyer', '2020-06-01')`,
    [id.rival.tenant, id.rival.branch],
  );
  const rival = await call('GET', 'library/borrowers/staff', 'rival', { query: { query: 'iyer' } });
  assert.equal(rival.status, 200);
  assert.deepEqual(rival.body.items.map((m) => m.displayName), ['Rival Iyer']);
  const ours = await call('GET', 'library/borrowers/staff', 'principal', { query: { query: 'rival' } });
  assert.deepEqual(ours.body.items, []);
});

// -------------------------------------------------------------- the audit

test('every mutation above wrote its audit event, and a rolled-back one wrote none', async () => {
  const actions = (
    await owner.query("SELECT DISTINCT action FROM audit_event WHERE tenant_id = $1 AND (action LIKE 'library.%' OR action LIKE 'inventory.%')", [
      id.tenant,
    ])
  ).rows.map((r) => r.action);
  for (const action of [
    'library.title_added',
    'library.loan_issued',
    'library.loan_returned',
    'library.loan_lost',
    'library.fine_settled',
    'library.fine_waived',
    'library.policy_set',
  ]) {
    assert.ok(actions.includes(action), action);
  }
  // The refused duplicate title left neither a title nor an event.
  const orphan = await q("SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND summary LIKE '%Clash%'", [
    id.tenant,
  ]);
  assert.equal(orphan.n, 0);
});
