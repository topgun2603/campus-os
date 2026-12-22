import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Library renewals and holds, over HTTP (S4-API-128).
 *
 * Main and East campuses. The principal holds library A everywhere, the Main
 * librarian W at Main, a teacher R, a parent no library cell. Three pupils at
 * Main queue for one book with two copies; a rival school proves nothing
 * crosses a tenant. Every write is looked for in the audit trail.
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
  const section = async (branchId) => {
    const { id: classId } = await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
      [id.tenant, branchId],
    );
    return (await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [id.tenant, classId])).id;
  };
  const main = await section(id.main);
  const east = await section(id.east);
  const kid = async (no, name, branchId, sectionId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, branchId, no, name, sectionId],
      )
    ).id;
  id.ishita = await kid('ADM-1', 'Ishita Sharma', id.main, main);
  id.rohan = await kid('ADM-2', 'Rohan Verma', id.main, main);
  id.meera = await kid('ADM-3', 'Meera Nair', id.main, main);
  id.eastKid = await kid('ADM-4', 'Easter Kid', id.east, east);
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
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [id.rival.tenant])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { library: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.rival.tenant, users.rival, roleId]);
}

const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plusDays = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const issue = (copyId, borrower, extra = {}) =>
  call('POST', 'library/loans', 'librarian', { body: { copyId, ...borrower, ...extra } });
const hold = (titleId, borrower, who = 'librarian') => call('POST', 'library/holds', who, { body: { titleId, ...borrower } });
const statusOf = async (copyId) => (await q('SELECT status FROM library_copy WHERE id = $1', [copyId])).status;
const titleNow = async (titleId) => {
  const { body } = await call('GET', 'library/titles', 'principal', { query: { query: 'malgudi' } });
  return body.items.find((t) => t.id === titleId);
};

// ---------------------------------------------------------------- policy

test('a campus’s rules carry renewals and hold days, defaulted until set, and setting them is audited', async () => {
  const before = await call('GET', 'library/policy', 'teacher', { query: { branchId: id.main } });
  assert.equal(before.status, 200, before.text);
  assert.equal(before.body.maxRenewals, 1);
  assert.equal(before.body.holdDays, 3);

  const set = await call('PUT', 'library/policy', 'librarian', {
    body: { branchId: id.main, loanDays: 14, finePerDayPaise: 100, maxOpenLoans: 3, maxRenewals: 2, holdDays: 2 },
  });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.body.maxRenewals, 2);
  assert.equal(set.body.holdDays, 2);
  // Left out, kept: an older client that knows only three fields changes only those.
  const older = await call('PUT', 'library/policy', 'librarian', {
    body: { branchId: id.main, loanDays: 14, finePerDayPaise: 150, maxOpenLoans: 3 },
  });
  assert.equal(older.body.maxRenewals, 2);
  assert.equal(older.body.holdDays, 2);
  const [, last] = await events('library.policy_set');
  assert.equal(last.after.finePerDayPaise, 150);
  assert.equal(last.after.maxRenewals, 2);
});

// --------------------------------------------------------------- renewals

test('the catalogue for this file: one book with two copies, one with one', async () => {
  const malgudi = await call('POST', 'library/titles', 'librarian', {
    body: {
      branchId: id.main,
      title: 'Malgudi Days',
      author: 'R. K. Narayan',
      copies: [{ accessionNo: 'MD-1' }, { accessionNo: 'MD-2' }],
    },
  });
  assert.equal(malgudi.status, 201, malgudi.text);
  id.malgudi = malgudi.body;
  id.md1 = malgudi.body.copies[0].id;
  id.md2 = malgudi.body.copies[1].id;
  const atlas = await call('POST', 'library/titles', 'librarian', {
    body: { branchId: id.main, title: 'Malgudi Atlas', copies: [{ accessionNo: 'MA-1' }] },
  });
  id.atlas = atlas.body;
  id.ma1 = atlas.body.copies[0].id;
  assert.equal(atlas.body.waitingHolds, 0);
});

test('a renewal moves the due day to the loan days from today, never earlier, counts, and is audited', async () => {
  const loan = await issue(id.ma1, { studentId: id.ishita }, { dueOn: plusDays(2) });
  assert.equal(loan.status, 201, loan.text);
  assert.equal(loan.body.renewals, 0);
  id.atlasLoan = loan.body;

  const renewed = await call('POST', `library/loans/${loan.body.id}/renew`, 'librarian');
  assert.equal(renewed.status, 200, renewed.text);
  assert.equal(renewed.body.dueOn, plusDays(14));
  assert.equal(renewed.body.renewals, 1);
  const [event] = await events('library.loan_renewed');
  assert.deepEqual(event.before, { dueOn: plusDays(2), renewals: 0 });
  assert.deepEqual(event.after, { dueOn: plusDays(14), renewals: 1 });

  // Due further out than the loan days would put it: renewing does not pull it in.
  await q('UPDATE library_loan SET due_on = $2 WHERE id = $1', [loan.body.id, plusDays(30)]);
  const again = await call('POST', `library/loans/${loan.body.id}/renew`, 'librarian');
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.dueOn, plusDays(30));
  assert.equal(again.body.renewals, 2);

  const limit = await call('POST', `library/loans/${loan.body.id}/renew`, 'librarian');
  assert.equal(limit.status, 409);
  assert.match(limit.body.message, /renewed 2 times, the most/);
});

test('an overdue loan is not renewed, nor a returned one, and a campus that renews nothing says so', async () => {
  // A loan the clock made late: issued twenty days ago, due three days ago.
  const book = await call('POST', 'library/titles', 'librarian', {
    body: { branchId: id.main, title: 'Late Book', copies: [{ accessionNo: 'LB-1' }] },
  });
  const { id: lateId } = await q(
    `INSERT INTO library_loan (tenant_id, branch_id, copy_id, student_id, issued_on, due_on, fine_per_day_paise, issued_by_label)
     VALUES ($1, $2, $3, $4, $5, $6, 100, 'seed') RETURNING id`,
    [id.tenant, id.main, book.body.copies[0].id, id.meera, plusDays(-20), plusDays(-3)],
  );
  await q("UPDATE library_copy SET status = 'on_loan' WHERE id = $1", [book.body.copies[0].id]);
  const refused = await call('POST', `library/loans/${lateId}/renew`, 'librarian');
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.body.message, /3 days overdue/);
  assert.equal((await q('SELECT renewals FROM library_loan WHERE id = $1', [lateId])).renewals, 0);
  const closedLoan = await call('POST', `library/loans/${lateId}/return`, 'librarian', { body: {} });
  assert.equal(closedLoan.status, 201, closedLoan.text);
  const returned = await call('POST', `library/loans/${lateId}/renew`, 'librarian');
  assert.equal(returned.status, 409);
  assert.match(returned.body.message, /already returned/);

  const late = await issue(id.md1, { studentId: id.rohan });
  assert.equal(late.status, 201, late.text);
  id.rohanLoan = late.body;

  await q('UPDATE library_policy SET max_renewals = 0 WHERE branch_id = $1', [id.main]);
  const none = await call('POST', `library/loans/${late.body.id}/renew`, 'librarian');
  assert.equal(none.status, 409);
  assert.match(none.body.message, /does not renew/);
  await q('UPDATE library_policy SET max_renewals = 2 WHERE branch_id = $1', [id.main]);
});

test('renewing needs library W at the loan’s campus', async () => {
  for (const who of ['teacher', 'parent']) {
    assert.equal((await call('POST', `library/loans/${id.rohanLoan.id}/renew`, who)).status, 403, who);
  }
  assert.equal((await call('POST', `library/loans/${randomUUID()}/renew`, 'librarian')).status, 404);
  assert.equal((await call('POST', `library/loans/${id.rohanLoan.id}/renew`, 'rival')).status, 404);
});

// ------------------------------------------------------------------ holds

test('a hold is refused while a copy is on the shelf, and for a borrower who has the title out', async () => {
  const shelf = await hold(id.malgudi.id, { studentId: id.meera });
  assert.equal(shelf.status, 409, shelf.text);
  assert.match(shelf.body.message, /on the shelf/);

  const both = await issue(id.md2, { studentId: id.ishita });
  assert.equal(both.status, 201, both.text);
  id.ishitaLoan = both.body;
  const out = await hold(id.malgudi.id, { studentId: id.rohan });
  assert.equal(out.status, 409);
  assert.match(out.body.message, /already has/);
});

test('with every copy out, borrowers queue in the order they asked, and asking twice is not two places', async () => {
  const first = await hold(id.malgudi.id, { studentId: id.meera });
  assert.equal(first.status, 201, first.text);
  assert.equal(first.body.state, 'waiting');
  assert.equal(first.body.position, 1);
  id.meeraHold = first.body;

  const second = await hold(id.malgudi.id, { staffId: id.iyer });
  assert.equal(second.status, 201, second.text);
  assert.equal(second.body.position, 2);
  assert.equal(second.body.borrower.kind, 'staff');
  id.iyerHold = second.body;

  const twice = await hold(id.malgudi.id, { studentId: id.meera });
  assert.equal(twice.status, 409);
  assert.match(twice.body.message, /already waiting/);

  const title = await titleNow(id.malgudi.id);
  assert.equal(title.waitingHolds, 2);
  const [placed] = await events('library.hold_placed');
  assert.equal(placed.entity_id, id.meeraHold.id);
});

test('a waiting queue stops a renewal of the title', async () => {
  const refused = await call('POST', `library/loans/${id.ishitaLoan.id}/renew`, 'librarian');
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /2 borrowers are waiting/);
});

test('a hold needs W, a borrower at the title’s campus, a title with a copy, and one borrower', async () => {
  assert.equal((await hold(id.malgudi.id, { studentId: id.eastKid })).status, 404, 'another campus’s pupil');
  assert.equal((await hold(id.malgudi.id, { studentId: id.rohan, staffId: id.iyer })).status, 400);
  assert.equal((await hold(id.malgudi.id, {})).status, 400);
  for (const who of ['teacher', 'parent']) assert.equal((await hold(id.malgudi.id, { studentId: id.rohan }, who)).status, 403, who);
  assert.equal((await hold(randomUUID(), { studentId: id.rohan })).status, 404);
  assert.equal((await hold(id.malgudi.id, { studentId: id.rohan }, 'rival')).status, 404);

  const gone = await call('POST', 'library/titles', 'librarian', {
    body: { branchId: id.main, title: 'Malgudi Gone', copies: [{ accessionNo: 'MG-1' }] },
  });
  await call('POST', `library/copies/${gone.body.copies[0].id}/withdraw`, 'librarian', { body: { reason: 'Pulped' } });
  const nothing = await hold(gone.body.id, { studentId: id.rohan });
  assert.equal(nothing.status, 409);
  assert.match(nothing.body.message, /no copy/);
});

test('a copy coming back is set aside for the first in line, and the queue moves up', async () => {
  const back = await call('POST', `library/loans/${id.ishitaLoan.id}/return`, 'librarian', { body: {} });
  assert.equal(back.status, 201, back.text);
  assert.equal(await statusOf(id.md2), 'on_hold');

  const { body } = await call('GET', 'library/holds', 'teacher', { query: { titleId: id.malgudi.id } });
  assert.deepEqual(body.items.map((h) => [h.borrower.name, h.state, h.position]), [
    ['Meera Nair', 'ready', null],
    ['R. Iyer', 'waiting', 1],
  ]);
  const ready = body.items[0];
  assert.equal(ready.accessionNo, 'MD-2');
  assert.equal(ready.readyOn, today());
  assert.equal(ready.readyUntil, plusDays(2), 'the campus’s two hold days');
  assert.equal(ready.expired, false);

  const title = await titleNow(id.malgudi.id);
  assert.equal(title.availableCount, 0, 'a copy set aside is not on the shelf for anyone');
  assert.equal(title.copyCount, 2);
  const [event] = await events('library.hold_ready');
  assert.equal(event.entity_id, id.meeraHold.id);
  assert.equal(event.after.copyStatus, 'on_hold');

  const overview = await call('GET', 'library/overview', 'teacher');
  assert.equal(overview.body.holdsReady, 1);
  assert.equal(overview.body.holdsWaiting, 1);
});

test('a copy set aside is lent only to the borrower it waits for, and lending it fulfils the hold', async () => {
  const other = await issue(id.md2, { studentId: id.rohan });
  assert.equal(other.status, 409, other.text);
  assert.match(other.body.message, /set aside/);
  assert.equal(await statusOf(id.md2), 'on_hold');

  const hers = await issue(id.md2, { studentId: id.meera });
  assert.equal(hers.status, 201, hers.text);
  id.meeraLoan = hers.body;
  const row = await q('SELECT state, loan_id FROM library_hold WHERE id = $1', [id.meeraHold.id]);
  assert.deepEqual(row, { state: 'fulfilled', loan_id: hers.body.id });
  assert.equal((await events('library.hold_fulfilled')).length, 1);
});

test('a ready hold cancelled passes its copy to the next in line; a waiting one simply leaves', async () => {
  // Rohan brings MD-1 back: R. Iyer is next.
  const back = await call('POST', `library/loans/${id.rohanLoan.id}/return`, 'librarian', { body: {} });
  assert.equal(back.status, 201, back.text);
  const iyer = await q('SELECT state, copy_id FROM library_hold WHERE id = $1', [id.iyerHold.id]);
  assert.deepEqual(iyer, { state: 'ready', copy_id: id.md1 });

  // Rohan queues behind nobody... there is no copy on the shelf, so he waits.
  const rohan = await hold(id.malgudi.id, { studentId: id.rohan });
  assert.equal(rohan.status, 201, rohan.text);
  assert.equal(rohan.body.position, 1);

  const noReason = await call('POST', `library/holds/${id.iyerHold.id}/cancel`, 'librarian', { body: { reason: ' ' } });
  assert.equal(noReason.status, 400);
  const cancelled = await call('POST', `library/holds/${id.iyerHold.id}/cancel`, 'librarian', {
    body: { reason: 'Not collected in time' },
  });
  assert.equal(cancelled.status, 200, cancelled.text);
  assert.equal(cancelled.body.state, 'cancelled');
  assert.equal(cancelled.body.closeReason, 'Not collected in time');
  const passed = await q('SELECT state, copy_id FROM library_hold WHERE id = $1', [rohan.body.id]);
  assert.deepEqual(passed, { state: 'ready', copy_id: id.md1 }, 'the copy went to the next in line');
  assert.equal(await statusOf(id.md1), 'on_hold');

  const twice = await call('POST', `library/holds/${id.iyerHold.id}/cancel`, 'librarian', { body: { reason: 'again' } });
  assert.equal(twice.status, 409);

  // With nobody left waiting, letting go of a ready hold puts the copy on the shelf.
  const last = await call('POST', `library/holds/${rohan.body.id}/cancel`, 'librarian', { body: { reason: 'Changed his mind' } });
  assert.equal(last.status, 200, last.text);
  assert.equal(await statusOf(id.md1), 'available');
  const [event] = await events('library.hold_cancelled');
  assert.equal(event.reason, 'Not collected in time');
});

test('a ready hold past its last day reads as expired, for the counter to let go', async () => {
  // MD-1 is on the shelf; lend it so the title is all out again, then queue Ishita.
  const lent = await issue(id.md1, { staffId: id.iyer });
  assert.equal(lent.status, 201, lent.text);
  const ishita = await hold(id.malgudi.id, { studentId: id.ishita });
  assert.equal(ishita.status, 201, ishita.text);
  await call('POST', `library/loans/${lent.body.id}/return`, 'librarian', { body: {} });
  await q("UPDATE library_hold SET ready_on = ready_on - 5, ready_until = ready_until - 5 WHERE id = $1", [ishita.body.id]);
  const { body } = await call('GET', 'library/holds', 'librarian', { query: { status: 'ready' } });
  const mine = body.items.find((h) => h.id === ishita.body.id);
  assert.equal(mine.expired, true);
  id.ishitaHold = ishita.body;
});

test('new or reinstated copies of a title serve its queue first', async () => {
  // Every Malgudi copy is out or set aside; Rohan waits.
  const rohan = await hold(id.malgudi.id, { studentId: id.rohan });
  assert.equal(rohan.status, 201, rohan.text);
  const added = await call('POST', `library/titles/${id.malgudi.id}/copies`, 'librarian', {
    body: { copies: [{ accessionNo: 'MD-3' }] },
  });
  assert.equal(added.status, 201, added.text);
  const md3 = added.body.copies.find((c) => c.accessionNo === 'MD-3');
  assert.equal(md3.status, 'on_hold');
  assert.equal((await q('SELECT copy_id FROM library_hold WHERE id = $1', [rohan.body.id])).copy_id, md3.id);
});

test('the hold list filters, and a pupil outside the caller’s reach is refused', async () => {
  const closed = await call('GET', 'library/holds', 'teacher', { query: { status: 'closed' } });
  assert.equal(closed.status, 200, closed.text);
  assert.ok(closed.body.items.every((h) => h.state === 'fulfilled' || h.state === 'cancelled'));
  assert.equal(closed.body.total, 3, 'Meera fulfilled; R. Iyer and Rohan cancelled');
  const mine = await call('GET', 'library/holds', 'teacher', { query: { studentId: id.meera, status: 'all' } });
  assert.deepEqual(mine.body.items.map((h) => h.state), ['fulfilled']);
  assert.equal((await call('GET', 'library/holds', 'teacher', { query: { studentId: id.eastKid } })).status, 403);
  assert.equal((await call('GET', 'library/holds', 'parent')).status, 403);
  const east = await call('GET', 'library/holds', 'librarian', { query: { branchId: id.east } });
  assert.equal(east.body.total, 0);
});

// ------------------------------------------------------- what the database keeps

test('the database keeps one active hold per borrower and title, and a closed hold or loan fixed', async () => {
  await assert.rejects(
    q(
      `INSERT INTO library_hold (tenant_id, branch_id, title_id, student_id, placed_by_label)
       VALUES ($1, $2, $3, $4, 'x')`,
      [id.tenant, id.main, id.malgudi.id, id.ishita],
    ),
    /library_hold_one_active_student/,
  );
  await assert.rejects(
    q("UPDATE library_hold SET close_reason = 'rewritten' WHERE id = $1", [id.meeraHold.id]),
    /final/,
  );
  await assert.rejects(
    q('UPDATE library_loan SET due_on = due_on + 7 WHERE id = $1', [id.rohanLoan.id]),
    /cannot be reopened or re-priced, nor renewed/,
  );
  await assert.rejects(q('UPDATE library_loan SET renewals = 0 WHERE id = $1', [id.atlasLoan.id]), /only go up/);
  await assert.rejects(
    q("UPDATE library_hold SET state = 'ready' WHERE id = $1", [id.iyerHold.id]),
    /final/,
  );
});

test('another school sees none of these holds, through the API or the database', async () => {
  const theirs = await call('GET', 'library/holds', 'rival', { query: { status: 'all' } });
  assert.equal(theirs.status, 200);
  assert.equal(theirs.body.total, 0);
  assert.equal((await call('POST', `library/holds/${id.ishitaHold.id}/cancel`, 'rival', { body: { reason: 'nope' } })).status, 404);

  const pool = new pg.Client({ connectionString: appUrl.toString() });
  await pool.connect();
  try {
    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    const { rows } = await pool.query('SELECT id FROM library_hold');
    assert.equal(rows.length, 0);
    await pool.query('ROLLBACK');
  } finally {
    await pool.end();
  }
});

test('every renewal and hold write left its audit event', async () => {
  for (const action of [
    'library.loan_renewed',
    'library.hold_placed',
    'library.hold_ready',
    'library.hold_fulfilled',
    'library.hold_cancelled',
  ]) {
    assert.ok((await events(action)).length > 0, action);
  }
});
