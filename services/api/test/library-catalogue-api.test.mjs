import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Library catalogue upkeep, over HTTP (S4-API-127): correcting a title,
 * re-pricing, withdrawing and reinstating a copy, and importing a campus's
 * catalogue from a spreadsheet.
 *
 * Two campuses, Main and East. The principal holds library A everywhere, the
 * Main librarian W at Main only, a teacher R, a parent no library cell. A
 * rival school proves nothing crosses a tenant.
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
  const { id: classId } = await q(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
    [id.tenant, id.main],
  );
  const { id: sectionId } = await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [
    id.tenant,
    classId,
  ]);
  id.ishita = (
    await q(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, 'ADM-1', 'Ishita Sharma', $3) RETURNING id`,
      [id.tenant, id.main, sectionId],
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
  const title = (
    await q(
      `INSERT INTO library_title (tenant_id, branch_id, title, author, isbn, created_by_label)
       VALUES ($1, $2, 'Wings of Fire', 'A. P. J. Abdul Kalam', '9788173711466', 'rival') RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
  id.rival.title = title;
  id.rival.copy = (
    await q(
      `INSERT INTO library_copy (tenant_id, branch_id, title_id, accession_no)
       VALUES ($1, $2, $3, 'RIVAL-1') RETURNING id`,
      [id.rival.tenant, id.rival.branch, title],
    )
  ).id;
}

const copyOf = (title, accessionNo) => title.copies.find((c) => c.accessionNo === accessionNo);

// ------------------------------------------------------------- titles

test('a librarian corrects a title, a field left out is kept, a null clears one, and it is audited', async () => {
  const made = await call('POST', 'library/titles', 'librarian', {
    body: {
      branchId: id.main,
      title: 'Wigns of Fire',
      author: 'Kalam',
      subject: 'Biograpy',
      copies: [
        { accessionNo: 'ACC-001', pricePaise: 35000 },
        { accessionNo: 'ACC-002' },
      ],
    },
  });
  assert.equal(made.status, 201, made.text);
  id.wings = made.body;

  const fixed = await call('PATCH', `library/titles/${id.wings.id}`, 'librarian', {
    body: { title: 'Wings of Fire', isbn: '978-81-7371-146-6', subject: null },
  });
  assert.equal(fixed.status, 200, fixed.text);
  assert.equal(fixed.body.title, 'Wings of Fire');
  assert.equal(fixed.body.author, 'Kalam', 'left out, kept');
  assert.equal(fixed.body.isbn, '978-81-7371-146-6');
  assert.equal(fixed.body.subject, null, 'null clears it');
  assert.equal(fixed.body.copies.length, 2);

  const [event] = await events('library.title_edited');
  assert.equal(event.entity_id, id.wings.id);
  assert.deepEqual(event.before, { title: 'Wigns of Fire', isbn: null, subject: 'Biograpy' });
  assert.deepEqual(event.after, { title: 'Wings of Fire', isbn: '978-81-7371-146-6', subject: null });

  // The search finds it by the corrected name and the new ISBN.
  const found = await call('GET', 'library/titles', 'teacher', { query: { query: '9788173711466' } });
  assert.deepEqual(found.body.items.map((t) => t.id), [id.wings.id]);
});

test('saving a title unchanged writes nothing, and a blank name or a bad ISBN is refused', async () => {
  const before = await allEvents();
  const same = await call('PATCH', `library/titles/${id.wings.id}`, 'librarian', { body: { title: 'Wings of Fire' } });
  assert.equal(same.status, 200, same.text);
  assert.equal(await allEvents(), before, 'no audit event for no change');

  for (const body of [{ title: '   ' }, { title: '' }, { isbn: 'not-an-isbn!' }]) {
    const { status } = await call('PATCH', `library/titles/${id.wings.id}`, 'librarian', { body });
    assert.equal(status, 400, JSON.stringify(body));
  }
  assert.equal((await q('SELECT title FROM library_title WHERE id = $1', [id.wings.id])).title, 'Wings of Fire');
});

test('correcting a title needs library W at its campus; R, nothing, and the other campus are refused', async () => {
  const body = { author: 'Someone Else' };
  for (const who of ['teacher', 'parent']) {
    assert.equal((await call('PATCH', `library/titles/${id.wings.id}`, who, { body })).status, 403, who);
  }
  const east = await call('POST', 'library/titles', 'principal', {
    body: { branchId: id.east, title: 'East Atlas', copies: [{ accessionNo: 'E-001' }] },
  });
  assert.equal(east.status, 201, east.text);
  id.eastAtlas = east.body;
  assert.equal((await call('PATCH', `library/titles/${id.eastAtlas.id}`, 'librarian', { body })).status, 403);
  assert.equal((await call('PATCH', `library/titles/${randomUUID()}`, 'librarian', { body })).status, 404);
  assert.equal((await q('SELECT author FROM library_title WHERE id = $1', [id.wings.id])).author, 'Kalam');
});

// ------------------------------------------------------------- copies

test('a copy is re-priced, and a price can be cleared; saving the same price writes nothing', async () => {
  const copy = copyOf(id.wings, 'ACC-002');
  const priced = await call('PATCH', `library/copies/${copy.id}`, 'librarian', { body: { pricePaise: 42000 } });
  assert.equal(priced.status, 200, priced.text);
  assert.equal(copyOf(priced.body, 'ACC-002').pricePaise, 42000);
  const [event] = await events('library.copy_repriced');
  assert.deepEqual([event.before, event.after], [{ pricePaise: null }, { pricePaise: 42000 }]);

  const before = await allEvents();
  const again = await call('PATCH', `library/copies/${copy.id}`, 'librarian', { body: { pricePaise: 42000 } });
  assert.equal(again.status, 200);
  assert.equal(await allEvents(), before);

  const cleared = await call('PATCH', `library/copies/${copy.id}`, 'librarian', { body: { pricePaise: null } });
  assert.equal(copyOf(cleared.body, 'ACC-002').pricePaise, null);
  assert.equal((await call('PATCH', `library/copies/${copy.id}`, 'librarian', { body: { pricePaise: -1 } })).status, 400);
});

test('a copy on the shelf is withdrawn with a reason that shows on the catalogue, and cannot then be issued', async () => {
  const copy = copyOf(id.wings, 'ACC-002');
  const noReason = await call('POST', `library/copies/${copy.id}/withdraw`, 'librarian', { body: { reason: ' ' } });
  assert.equal(noReason.status, 400);

  const out = await call('POST', `library/copies/${copy.id}/withdraw`, 'librarian', {
    body: { reason: 'Spine torn, pages missing' },
  });
  assert.equal(out.status, 200, out.text);
  const withdrawn = copyOf(out.body, 'ACC-002');
  assert.equal(withdrawn.status, 'withdrawn');
  assert.equal(withdrawn.statusNote, 'Spine torn, pages missing');
  assert.equal(out.body.copyCount, 1, 'a withdrawn copy is not counted as held');
  const [event] = await events('library.copy_withdrawn');
  assert.equal(event.reason, 'Spine torn, pages missing');

  const twice = await call('POST', `library/copies/${copy.id}/withdraw`, 'librarian', { body: { reason: 'again' } });
  assert.equal(twice.status, 409);
  const issue = await call('POST', 'library/loans', 'librarian', { body: { copyId: copy.id, studentId: id.ishita } });
  assert.equal(issue.status, 409, 'a withdrawn copy is not lent');
});

test('a copy out on loan cannot be withdrawn', async () => {
  const copy = copyOf(id.wings, 'ACC-001');
  const issued = await call('POST', 'library/loans', 'librarian', { body: { copyId: copy.id, studentId: id.ishita } });
  assert.equal(issued.status, 201, issued.text);
  id.loan = issued.body;
  const refused = await call('POST', `library/copies/${copy.id}/withdraw`, 'librarian', { body: { reason: 'Damaged' } });
  assert.equal(refused.status, 409, refused.text);
  assert.equal((await q('SELECT status FROM library_copy WHERE id = $1', [copy.id])).status, 'on_loan');
});

test('a withdrawn copy, and a lost one that turned up, go back on the shelf; the lost fine stands', async () => {
  const torn = copyOf(id.wings, 'ACC-002');
  const back = await call('POST', `library/copies/${torn.id}/reinstate`, 'librarian', { body: { reason: 'Rebound' } });
  assert.equal(back.status, 200, back.text);
  assert.equal(copyOf(back.body, 'ACC-002').status, 'available');
  assert.equal(copyOf(back.body, 'ACC-002').statusNote, null);

  const lost = await call('POST', `library/loans/${id.loan.id}/return`, 'librarian', { body: { lost: true } });
  assert.equal(lost.status, 201, lost.text);
  assert.equal(lost.body.fineState, 'due');
  const found = copyOf(id.wings, 'ACC-001');
  const shelf = await call('POST', `library/copies/${found.id}/reinstate`, 'librarian', {
    body: { reason: 'Found under a desk in 8A' },
  });
  assert.equal(shelf.status, 200, shelf.text);
  assert.equal(copyOf(shelf.body, 'ACC-001').status, 'available');
  const loan = await q('SELECT fine_state, fine_paise FROM library_loan WHERE id = $1', [id.loan.id]);
  assert.equal(loan.fine_state, 'due', 'finding the book does not forgive the fine: that is a waiver');
  assert.equal(loan.fine_paise, 35000);
  const events_ = await events('library.copy_reinstated');
  assert.equal(events_.length, 2);

  const onShelf = await call('POST', `library/copies/${found.id}/reinstate`, 'librarian', { body: { reason: 'again' } });
  assert.equal(onShelf.status, 409);
});

test('copy upkeep needs library W at the copy’s campus, and another school’s copy is not found', async () => {
  const copy = copyOf(id.wings, 'ACC-001');
  for (const who of ['teacher', 'parent']) {
    assert.equal((await call('PATCH', `library/copies/${copy.id}`, who, { body: { pricePaise: 1 } })).status, 403, who);
    assert.equal(
      (await call('POST', `library/copies/${copy.id}/withdraw`, who, { body: { reason: 'nope' } })).status,
      403,
      who,
    );
  }
  const eastCopy = id.eastAtlas.copies[0];
  assert.equal(
    (await call('POST', `library/copies/${eastCopy.id}/withdraw`, 'librarian', { body: { reason: 'nope' } })).status,
    403,
  );
  assert.equal(
    (await call('POST', `library/copies/${id.rival.copy}/withdraw`, 'principal', { body: { reason: 'nope' } })).status,
    404,
  );
  assert.equal((await q('SELECT status FROM library_copy WHERE id = $1', [id.rival.copy])).status, 'available');
  assert.equal((await call('PATCH', `library/titles/${id.rival.title}`, 'principal', { body: { author: 'x' } })).status, 404);
});

// ------------------------------------------------------------- import

const SHEET = [
  // Joins Wings of Fire by its ISBN, whatever the title cell says.
  { title: 'Wings Of Fire (reprint)', isbn: '9788173711466', accessionNo: 'ACC-003', pricePaise: 30000 },
  // Two rows of one new book with no ISBN: one title, two copies.
  { title: 'Malgudi Days', author: 'R. K. Narayan', subject: 'Fiction', accessionNo: 'ACC-100' },
  { title: 'malgudi  days', author: 'r. k. narayan', accessionNo: 'ACC-101' },
  // A new book with an ISBN.
  { title: 'The Discovery of India', author: 'Jawaharlal Nehru', isbn: '978-0-14-303103-1', accessionNo: 'ACC-200' },
];

test('a dry run says what each row would do and writes nothing', async () => {
  const before = await allEvents();
  const { status, body, text } = await call('POST', 'library/import', 'librarian', {
    body: { branchId: id.main, dryRun: true, rows: SHEET },
  });
  assert.equal(status, 200, text);
  assert.equal(body.dryRun, true);
  assert.equal(body.imported, false);
  assert.deepEqual(body.rows.map((r) => r.action), ['add_copy', 'new_title', 'add_copy', 'new_title']);
  assert.equal(body.rows[0].titleId, id.wings.id);
  assert.equal(body.newTitles, 2);
  assert.equal(body.copiesAdded, 4);
  assert.equal(body.refused, 0);
  assert.equal(await allEvents(), before);
  assert.equal((await q("SELECT count(*)::int AS n FROM library_copy WHERE accession_no = 'ACC-100'")).n, 0);
});

test('a sheet with a bad row writes nothing, and every bad row says why', async () => {
  const rows = [
    ...SHEET,
    { title: '', accessionNo: 'ACC-300' },
    { title: 'Twice', accessionNo: 'acc-100' },
    { title: 'Taken', accessionNo: 'ACC-001' },
    { title: 'Bad number', accessionNo: 'has space' },
    { title: 'Bad isbn', isbn: '12', accessionNo: 'ACC-301' },
    { title: 'Rival number', accessionNo: 'RIVAL-1' },
  ];
  const { status, body, text } = await call('POST', 'library/import', 'librarian', { body: { branchId: id.main, rows } });
  assert.equal(status, 200, text);
  assert.equal(body.imported, false);
  assert.equal(body.refused, 5);
  const why = Object.fromEntries(body.rows.filter((r) => r.action === 'refused').map((r) => [r.row, r.reason]));
  assert.match(why[5], /no title/);
  assert.match(why[6], /earlier row/);
  assert.match(why[7], /already in use/);
  assert.match(why[8], /letters, digits/);
  assert.match(why[9], /ISBN/);
  assert.notEqual(body.rows[9].action, 'refused', 'another school’s accession number is not ours to clash with');
  assert.equal((await q("SELECT count(*)::int AS n FROM library_copy WHERE accession_no LIKE 'ACC-1%'")).n, 0);
  assert.equal((await events('library.catalogue_imported')).length, 0);
});

test('a clean sheet imports in one go, joins the titles held, and writes one audit event', async () => {
  const { status, body, text } = await call('POST', 'library/import', 'librarian', {
    body: { branchId: id.main, fileName: 'catalogue.csv', rows: SHEET },
  });
  assert.equal(status, 200, text);
  assert.equal(body.imported, true);
  assert.equal(body.newTitles, 2);
  assert.equal(body.copiesAdded, 4);

  const wings = (await call('GET', 'library/titles', 'teacher', { query: { query: 'wings' } })).body.items[0];
  assert.deepEqual(wings.copies.map((c) => c.accessionNo), ['ACC-001', 'ACC-002', 'ACC-003']);
  assert.equal(wings.title, 'Wings of Fire', 'joining a title does not rename it');
  const malgudi = (await call('GET', 'library/titles', 'teacher', { query: { query: 'malgudi' } })).body;
  assert.equal(malgudi.total, 1);
  assert.equal(malgudi.items[0].copyCount, 2);
  assert.equal(malgudi.items[0].subject, 'Fiction');
  assert.equal(malgudi.items[0].branchId, id.main);

  const [event] = await events('library.catalogue_imported');
  assert.equal(event.branch_id, id.main);
  assert.equal(event.after.fileName, 'catalogue.csv');
  assert.equal(event.after.copiesAdded, 4);

  // Sent twice, the second run is refused row by row: nothing doubles.
  const again = await call('POST', 'library/import', 'librarian', { body: { branchId: id.main, rows: SHEET } });
  assert.equal(again.body.imported, false);
  assert.equal(again.body.refused, 4);
  assert.equal((await q("SELECT count(*)::int AS n FROM library_title WHERE title ILIKE 'malgudi%'")).n, 1);
});

test('an import goes only to a campus the caller writes at, and takes a large sheet', async () => {
  const rows = [{ title: 'East Only', accessionNo: 'X-1' }];
  assert.equal((await call('POST', 'library/import', 'librarian', { body: { branchId: id.east, rows } })).status, 403);
  assert.equal((await call('POST', 'library/import', 'teacher', { body: { branchId: id.main, rows } })).status, 403);
  assert.equal((await call('POST', 'library/import', 'rival', { body: { branchId: id.main, rows } })).status, 403);
  assert.equal((await call('POST', 'library/import', 'librarian', { body: { branchId: id.main, rows: [] } })).status, 400);

  // 3000 copies is well past Express's 100 KB default.
  const big = Array.from({ length: 3000 }, (_, i) => ({
    title: `Workbook ${Math.floor(i / 10)}`,
    author: 'Board of Studies',
    subject: 'Mathematics',
    language: 'English',
    accessionNo: `WB-${String(i).padStart(5, '0')}`,
    pricePaise: 12000,
  }));
  const { status, body, text } = await call('POST', 'library/import', 'principal', { body: { branchId: id.east, rows: big } });
  assert.equal(status, 200, text.slice(0, 300));
  assert.equal(body.imported, true);
  assert.equal(body.newTitles, 300);
  assert.equal(body.copiesAdded, 3000);
  const held = await q("SELECT count(*)::int AS n FROM library_copy WHERE branch_id = $1 AND accession_no LIKE 'WB-%'", [
    id.east,
  ]);
  assert.equal(held.n, 3000);
});

test('the rival school sees none of the imported or corrected catalogue', async () => {
  const theirs = await call('GET', 'library/titles', 'rival', { query: { query: 'malgudi' } });
  assert.equal(theirs.body.total, 0);
  const wings = await call('GET', 'library/titles', 'rival', { query: { query: 'wings' } });
  assert.deepEqual(wings.body.items.map((t) => t.id), [id.rival.title]);
  assert.deepEqual(wings.body.items[0].copies.map((c) => c.accessionNo), ['RIVAL-1']);
});
