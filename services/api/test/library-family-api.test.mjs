import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A family's own library, over HTTP and through the outbox (S4-API-129).
 *
 * Ishita's parent and Ishita herself (a pupil with a login) hold library R
 * through the parent and pupil presets; another parent's child, Rohan, borrows
 * too. A family reads its own child's loans and holds and nothing else - no
 * catalogue, no other child, no write. The library's reminders reach the
 * borrower and a pupil's guardians, once each, with ids and no text. A rival
 * school proves nothing crosses a tenant.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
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
const PEOPLE = ['principal', 'librarian', 'parent', 'pupil', 'otherParent', 'iyer'];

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
  id.main = (await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])).id;
  Object.assign(id.user, await people(id.tenant, 'library.example', PEOPLE));
  const { id: classId } = await q(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
    [id.tenant, id.main],
  );
  const section = (await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [id.tenant, classId])).id;
  const kid = async (no, name, userId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [id.tenant, id.main, no, name, section, userId],
      )
    ).id;
  id.ishita = await kid('ADM-1', 'Ishita Sharma', id.user.pupil);
  id.rohan = await kid('ADM-2', 'Rohan Verma', null);
  const guardian = (studentId, userId) =>
    q("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')", [
      id.tenant,
      studentId,
      userId,
    ]);
  await guardian(id.ishita, id.user.parent);
  await guardian(id.rohan, id.user.otherParent);
  id.iyer = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, user_id)
       VALUES ($1, $2, 'EMP-9', 'R. Iyer', '2020-06-01', $3) RETURNING id`,
      [id.tenant, id.main, id.user.iyer],
    )
  ).id;

  // The presets' cells, read from the matrix the sync writes them from.
  const presets = JSON.parse(readFileSync(MATRIX, 'utf8')).roles;
  const roles = {
    principal: await role(id.tenant, 'principal', { library: 'A' }),
    librarian: await role(id.tenant, 'librarian', { library: 'W' }),
    parent: await role(id.tenant, 'parent', { library: presets.parent.library }),
    pupil: await role(id.tenant, 'pupil', { library: presets.pupil.library }),
    staff: await role(id.tenant, 'staff', { attendance: 'R' }),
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
  await grant('parent', roles.parent, null, { own_children: true });
  await grant('otherParent', roles.parent, null, { own_children: true });
  await grant('pupil', roles.pupil, null, { own_record: true });
  await grant('iyer', roles.staff, id.main, null);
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

const notices = async (where = '', params = []) =>
  (
    await owner.query(
      `SELECT user_id, payload, idempotency_key FROM notification
        WHERE tenant_id = $1 AND event_kind = 'library' ${where} ORDER BY user_id`,
      [id.tenant, ...params],
    )
  ).rows;
const notifications = async () => app.get((await import('../dist/notifications/notifications.service.js')).NotificationsService);
const until = async (check, what) => {
  for (let i = 0; i < 50; i += 1) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  assert.fail(what);
};

// ---------------------------------------------------------------- setup

test('the presets: a parent and a pupil hold library R, and neither holds W', () => {
  const presets = JSON.parse(readFileSync(MATRIX, 'utf8')).roles;
  assert.equal(presets.parent.library, 'R');
  assert.equal(presets.pupil.library, 'R');
});

test('the desk lends to Ishita and to Rohan, and Rohan queues for a title that is out', async () => {
  await call('PUT', 'library/policy', 'librarian', {
    body: { branchId: id.main, loanDays: 1, finePerDayPaise: 100, maxOpenLoans: 3, maxRenewals: 1, holdDays: 2 },
  });
  const title = await call('POST', 'library/titles', 'librarian', {
    body: { branchId: id.main, title: 'Malgudi Days', copies: [{ accessionNo: 'MD-1' }] },
  });
  assert.equal(title.status, 201, title.text);
  id.malgudi = title.body;
  const atlas = await call('POST', 'library/titles', 'librarian', {
    body: { branchId: id.main, title: 'Atlas of India', copies: [{ accessionNo: 'AT-1' }] },
  });
  id.atlas = atlas.body;

  const lend = (copyId, studentId) => call('POST', 'library/loans', 'librarian', { body: { copyId, studentId } });
  const ishita = await lend(id.malgudi.copies[0].id, id.ishita);
  assert.equal(ishita.status, 201, ishita.text);
  assert.equal(ishita.body.dueOn, plusDays(1), 'one loan day: due tomorrow');
  id.ishitaLoan = ishita.body;
  const rohan = await lend(id.atlas.copies[0].id, id.rohan);
  assert.equal(rohan.status, 201, rohan.text);
  id.rohanLoan = rohan.body;

  const queued = await call('POST', 'library/holds', 'librarian', { body: { titleId: id.malgudi.id, studentId: id.rohan } });
  assert.equal(queued.status, 201, queued.text);
  id.rohanHold = queued.body;
  const ishitaHold = await call('POST', 'library/holds', 'librarian', { body: { titleId: id.atlas.id, studentId: id.ishita } });
  assert.equal(ishitaHold.status, 201, ishitaHold.text);
  id.ishitaHold = ishitaHold.body;
});

// ------------------------------------------------------------- reading

test('a parent reads their own child’s loans and holds and nobody else’s', async () => {
  const loans = await call('GET', 'library/loans', 'parent');
  assert.equal(loans.status, 200, loans.text);
  assert.deepEqual(loans.body.items.map((l) => l.id), [id.ishitaLoan.id]);
  assert.equal(loans.body.total, 1);
  const named = await call('GET', 'library/loans', 'parent', { query: { studentId: id.ishita, status: 'all' } });
  assert.deepEqual(named.body.items.map((l) => l.id), [id.ishitaLoan.id]);

  const holds = await call('GET', 'library/holds', 'parent');
  assert.equal(holds.status, 200, holds.text);
  assert.deepEqual(holds.body.items.map((h) => h.id), [id.ishitaHold.id]);

  const other = await call('GET', 'library/loans', 'otherParent');
  assert.deepEqual(other.body.items.map((l) => l.id), [id.rohanLoan.id]);
});

test('asking for another child is refused, not answered empty', async () => {
  for (const path of ['library/loans', 'library/holds']) {
    const res = await call('GET', path, 'parent', { query: { studentId: id.rohan } });
    assert.equal(res.status, 403, `${path}: ${res.text}`);
    const pupil = await call('GET', path, 'pupil', { query: { studentId: id.rohan } });
    assert.equal(pupil.status, 403, `${path}: ${pupil.text}`);
  }
});

test('a pupil reads their own loans and holds, and a classmate’s are not among them', async () => {
  const loans = await call('GET', 'library/loans', 'pupil', { query: { status: 'all' } });
  assert.equal(loans.status, 200, loans.text);
  assert.deepEqual(loans.body.items.map((l) => l.id), [id.ishitaLoan.id]);
  const holds = await call('GET', 'library/holds', 'pupil', { query: { status: 'all' } });
  assert.deepEqual(holds.body.items.map((h) => h.id), [id.ishitaHold.id]);
  const own = await call('GET', 'library/loans', 'pupil', { query: { studentId: id.ishita } });
  assert.equal(own.status, 200, own.text);
});

test('a family sees no catalogue, no stock and no counts: the reach is the borrower, not the campus', async () => {
  for (const who of ['parent', 'pupil']) {
    const titles = await call('GET', 'library/titles', who);
    assert.equal(titles.status, 200, titles.text);
    assert.equal(titles.body.total, 0, who);
    const overview = await call('GET', 'library/overview', who);
    assert.equal(overview.status, 200, overview.text);
    assert.equal(overview.body.copies, 0, who);
    assert.equal(overview.body.onLoan, 0, who);
  }
});

test('a family writes nothing: no renewal, no hold, no cancel, no issue, no return', async () => {
  for (const who of ['parent', 'pupil']) {
    const tries = [
      ['POST', `library/loans/${id.ishitaLoan.id}/renew`, {}],
      ['POST', 'library/holds', { titleId: id.atlas.id, studentId: id.ishita }],
      ['POST', `library/holds/${id.ishitaHold.id}/cancel`, { reason: 'No longer needed' }],
      ['POST', 'library/loans', { copyId: id.atlas.copies[0].id, studentId: id.ishita }],
      ['POST', `library/loans/${id.ishitaLoan.id}/return`, {}],
    ];
    for (const [method, path, body] of tries) {
      const res = await call(method, path, who, { body });
      assert.equal(res.status, 403, `${who} ${path}: ${res.text}`);
    }
  }
  assert.equal((await q('SELECT renewals FROM library_loan WHERE id = $1', [id.ishitaLoan.id])).renewals, 0);
});

// --------------------------------------------------------- the outbox

test('the day before a book is due, the pupil and their guardians are told once, with ids only', async () => {
  const service = await notifications();
  await service.libraryDue(id.tenant);
  const told = await notices("AND payload->'ref'->>'loanId' = $2", [id.ishitaLoan.id]);
  assert.deepEqual([...new Set(told.map((n) => n.user_id))].sort(), [id.user.parent, id.user.pupil].sort());
  for (const n of told) {
    assert.deepEqual(n.payload.ref, { loanId: id.ishitaLoan.id, studentId: id.ishita }, 'no title, no fine');
    assert.match(n.idempotency_key, new RegExp(`^library:due:${id.ishitaLoan.id}:${plusDays(1)}:`));
  }
  const theirs = await notices('AND user_id = $2', [id.user.otherParent]);
  assert.ok(theirs.length > 0, 'Rohan’s book is due tomorrow too');
  assert.ok(theirs.every((n) => n.payload.ref.loanId === id.rohanLoan.id), 'and his parent hears of his book alone');

  const before = (await notices()).length;
  await service.libraryDue(id.tenant);
  assert.equal((await notices()).length, before, 'a second sweep sends nothing new');
});

test('a book gone overdue is told the next sweep, once; a renewal starts the round over', async () => {
  await owner.query("ALTER TABLE library_loan DISABLE TRIGGER USER");
  await owner.query('UPDATE library_loan SET due_on = $2, issued_on = $3 WHERE id = $1', [id.rohanLoan.id, plusDays(-2), plusDays(-20)]);
  await owner.query("ALTER TABLE library_loan ENABLE TRIGGER USER");
  const service = await notifications();
  await service.libraryDue(id.tenant);
  const told = await notices("AND idempotency_key LIKE 'library:overdue:' || $2 || ':%'", [id.rohanLoan.id]);
  assert.deepEqual([...new Set(told.map((n) => n.user_id))], [id.user.otherParent], 'Rohan has no login: his guardian');
  await service.libraryDue(id.tenant);
  assert.equal((await notices("AND idempotency_key LIKE 'library:overdue:' || $2 || ':%'", [id.rohanLoan.id])).length, told.length);
});

test('a copy set aside for a hold tells its borrower straight away, not at the next sweep', async () => {
  const back = await call('POST', `library/loans/${id.ishitaLoan.id}/return`, 'librarian', { body: {} });
  assert.equal(back.status, 201, back.text);
  await until(
    async () => (await notices("AND payload->'ref'->>'holdId' = $2", [id.rohanHold.id])).length > 0,
    'the hold-ready notice was not queued',
  );
  const told = await notices("AND payload->'ref'->>'holdId' = $2", [id.rohanHold.id]);
  assert.deepEqual([...new Set(told.map((n) => n.user_id))], [id.user.otherParent]);
  assert.deepEqual(told[0].payload.ref, { holdId: id.rohanHold.id, studentId: id.rohan });

  const service = await notifications();
  await service.libraryDue(id.tenant);
  assert.equal((await notices("AND payload->'ref'->>'holdId' = $2", [id.rohanHold.id])).length, told.length, 'not again');
});

test('a member of staff who borrows hears about their own hold by their own login', async () => {
  const title = await call('POST', 'library/titles', 'librarian', {
    body: { branchId: id.main, title: 'Wings of Fire', copies: [{ accessionNo: 'WF-1' }] },
  });
  const loan = await call('POST', 'library/loans', 'librarian', { body: { copyId: title.body.copies[0].id, studentId: id.rohan } });
  assert.equal(loan.status, 201, loan.text);
  const held = await call('POST', 'library/holds', 'librarian', { body: { titleId: title.body.id, staffId: id.iyer } });
  assert.equal(held.status, 201, held.text);
  await call('POST', `library/loans/${loan.body.id}/return`, 'librarian', { body: {} });
  await until(
    async () => (await notices("AND payload->'ref'->>'holdId' = $2", [held.body.id])).length > 0,
    'the staff hold was not told',
  );
  const told = await notices("AND payload->'ref'->>'holdId' = $2", [held.body.id]);
  assert.deepEqual([...new Set(told.map((n) => n.user_id))], [id.user.iyer]);
  assert.deepEqual(told[0].payload.ref, { holdId: held.body.id });
});

test('another school sees none of this family’s books, and its sweep queues nothing of ours', async () => {
  const loans = await call('GET', 'library/loans', 'rival', { query: { status: 'all' } });
  assert.equal(loans.status, 200, loans.text);
  assert.equal(loans.body.total, 0);
  const holds = await call('GET', 'library/holds', 'rival', { query: { status: 'all' } });
  assert.equal(holds.body.total, 0);
  const service = await notifications();
  await service.libraryDue(id.rival.tenant);
  const { rows } = await owner.query("SELECT count(*)::int AS n FROM notification WHERE tenant_id = $1 AND event_kind = 'library'", [id.rival.tenant]);
  assert.equal(rows[0].n, 0);
});

test('the migration gives existing preset pupil and parent roles library R and leaves a school’s own cell alone', async () => {
  const sql = readFileSync(join(MIGRATIONS, '0313_library_for_families.sql'), 'utf8');
  const insert = sql.slice(sql.indexOf('INSERT INTO role_permission'), sql.indexOf('ALTER TABLE role            FORCE'));
  const school = (await q("INSERT INTO tenant (slug, name) VALUES ('library-later', 'Later') RETURNING id")).id;
  const pupil = await role(school, 'pupil', {});
  const parent = await role(school, 'parent', { library: 'W' });
  const other = await role(school, 'helper', {});
  await owner.query(insert);
  const cells = (
    await owner.query('SELECT role_id, level FROM role_permission WHERE tenant_id = $1 AND module = $2', [school, 'library'])
  ).rows;
  const by = Object.fromEntries(cells.map((c) => [c.role_id, c.level]));
  assert.equal(by[pupil], 'R');
  assert.equal(by[parent], 'W', 'a cell the school wrote stays');
  assert.equal(by[other], undefined);
});
