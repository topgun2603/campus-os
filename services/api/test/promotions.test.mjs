import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Promoting a whole class (S4-WEB-46), over HTTP against a real database.
 *
 * The move is the point, so most of this is what must not happen: another
 * school's class read or filled, a child moved nobody previewed, seats
 * oversold, half a class moved, a move with no trail.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_promote_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const NEXT = '2027-28';

let owner;
let app;
let base;
let plan;
const token = {};
const a = {};
const b = {};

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

  await build(a, 'greenfield', ['principal', 'registrar', 'teacher', 'sectionhead']);
  await build(b, 'bluebell', ['principal']);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  plan = (await import('../dist/promotions/promotions.service.js')).planPromotion;

  for (const who of ['principal', 'registrar', 'teacher', 'sectionhead']) {
    token[who] = await signIn('greenfield', who);
  }
  token.bPrincipal = await signIn('bluebell', 'principal');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(slug, who) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email: `${who}@${slug}.example`, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function build(into, slug, people) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const tenantId = t.rows[0].id;
  into.tenantId = tenantId;
  const branch = async (code) =>
    (await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, code])).rows[0].id;
  into.main = await branch('MAIN');
  into.east = await branch('EAST');

  const klass = async (name, ordinal, year, at = into.main) =>
    (
      await owner.query(
        'INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [tenantId, at, year, name, ordinal],
      )
    ).rows[0].id;
  into.klass = klass;
  const section = async (classId, name, capacity = null, teacher = null) =>
    (
      await owner.query(
        'INSERT INTO section (tenant_id, class_id, name, capacity, class_teacher_id) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [tenantId, classId, name, capacity, teacher],
      )
    ).rows[0].id;
  into.section = section;

  let n = 0;
  const student = async (name, sectionId, status = 'enrolled', at = into.main) => {
    n += 1;
    return (
      await owner.query(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, at, `${slug}-${n}`, name, sectionId, status],
      )
    ).rows[0].id;
  };
  into.student = student;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  into.people = {};
  for (const who of people) {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, who, `${who}@${slug}.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    into.people[who] = rows[0].id;
  }
  const role = async (key, cells, userId, scope = null) => {
    const { rows } = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, key]);
    for (const [module, level] of cells) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
        [tenantId, rows[0].id, module, level],
      );
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, $4)', [
      tenantId,
      userId,
      rows[0].id,
      scope,
    ]);
  };
  into.role = role;
  await role('head', [['student_records', 'W'], ['invoicing_payments', 'R']], into.people.principal);
  if (into.people.registrar) await role('registrar', [['student_records', 'W']], into.people.registrar);
  if (into.people.teacher) await role('reader', [['student_records', 'R']], into.people.teacher, { own_sections: true });
}

const call = async (who, method, path, body) => {
  const response = await fetch(`${base}/v1${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const sectionOf = async (id) => (await owner.query('SELECT section_id FROM student WHERE id = $1', [id])).rows[0].section_id;
const trail = async (action, tenantId = a.tenantId) =>
  (await owner.query('SELECT * FROM audit_event WHERE tenant_id = $1 AND action = $2', [tenantId, action])).rows;

/** A fresh class and its next year, so that each test moves its own children. */
let grade = 10;
async function freshClass(into = a, size = 2) {
  grade += 1;
  const now = await into.klass(`Grade ${grade}`, grade, YEAR);
  const later = await into.klass(`Grade ${grade + 1}`, grade + 1, NEXT);
  const fromA = await into.section(now, 'A');
  const fromB = await into.section(now, 'B');
  const toA = await into.section(later, 'A');
  const toB = await into.section(later, 'B');
  const kids = [];
  for (let i = 0; i < size; i += 1) kids.push(await into.student(`Child ${grade}-${i}`, fromA));
  const other = await into.student(`Other ${grade}`, fromB);
  return { now, later, fromA, fromB, toA, toB, kids, other };
}

const body = (c, over = {}) => ({
  classId: c.now,
  mappings: [
    { fromSectionId: c.fromA, toSectionId: c.toA },
    { fromSectionId: c.fromB, toSectionId: c.toB },
  ],
  holdBack: [],
  ...over,
});

test('the plan: held children stay, unmapped sections stay, the rest go', () => {
  const out = plan({
    children: [
      { id: '1', section_id: 'A' },
      { id: '2', section_id: 'A' },
      { id: '3', section_id: 'B' },
    ],
    mappings: [{ fromSectionId: 'A', toSectionId: 'X' }],
    holdBack: [{ studentId: '2', reason: 'detained' }],
  });
  assert.deepEqual(out.moving, [{ id: '1', from: 'A', to: 'X' }]);
  assert.deepEqual(out.held, [{ id: '2', from: 'A', reason: 'detained' }]);
  assert.deepEqual(out.staying, [{ id: '3', from: 'B' }]);

  const same = plan({
    children: [{ id: '1', section_id: 'A' }],
    mappings: [{ fromSectionId: 'A', toSectionId: 'X' }],
    holdBack: [],
  });
  assert.equal(
    same.fingerprint,
    plan({ children: [{ id: '1', section_id: 'A' }], mappings: [{ fromSectionId: 'A', toSectionId: 'X' }], holdBack: [] }).fingerprint,
  );
  assert.equal(same.fingerprint, out.fingerprint, 'the same children going to the same place');
  const another = plan({
    children: [{ id: '1', section_id: 'A' }, { id: '9', section_id: 'A' }],
    mappings: [{ fromSectionId: 'A', toSectionId: 'X' }],
    holdBack: [],
  });
  assert.notEqual(another.fingerprint, out.fingerprint, 'a different set of children is a different fingerprint');
  const elsewhere = plan({
    children: [{ id: '1', section_id: 'A' }],
    mappings: [{ fromSectionId: 'A', toSectionId: 'Y' }],
    holdBack: [],
  });
  assert.notEqual(elsewhere.fingerprint, out.fingerprint, 'the same child going elsewhere too');
});

test('board: this year and next, counts, and fees only for someone who may read them', async () => {
  const c = await freshClass();
  await owner.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, $4, $5, '2026-08-01', 'issued')`,
    [a.tenantId, a.main, c.kids[0], `INV-${c.now}`, YEAR],
  );
  const { status, body: board } = await call('principal', 'GET', `/promotions?year=${YEAR}`);
  assert.equal(status, 200);
  assert.equal(board.nextYear, NEXT);
  const klass = board.classes.find((k) => k.id === c.now);
  assert.equal(klass.children, 3);
  assert.equal(klass.owing, 1);
  assert.ok(board.nextClasses.some((k) => k.id === c.later));

  const registrar = await call('registrar', 'GET', `/promotions?year=${YEAR}`);
  assert.equal(registrar.status, 200);
  assert.equal(registrar.body.owing, null, 'student_records W does not carry fee information');
  assert.equal(registrar.body.classes.find((k) => k.id === c.now).owing, null);

  const children = await call('registrar', 'GET', `/promotions/classes/${c.now}/children`);
  assert.deepEqual(children.body.owingIds, []);
  assert.ok(children.body.items.every((i) => i.owingPaise === null));
  const owingAsked = await call('registrar', 'GET', `/promotions/classes/${c.now}/children?owing=true`);
  assert.equal(owingAsked.body.total, 0, 'asking who owes without the grant does not answer it');

  const mine = await call('principal', 'GET', `/promotions/classes/${c.now}/children?owing=true`);
  assert.equal(mine.body.total, 1);
  assert.deepEqual(mine.body.owingIds, [c.kids[0]]);
});

test('children page and search', async () => {
  const c = await freshClass(a, 5);
  const first = await call('principal', 'GET', `/promotions/classes/${c.now}/children?page=1&pageSize=2`);
  assert.equal(first.body.total, 6);
  assert.equal(first.body.items.length, 2);
  const third = await call('principal', 'GET', `/promotions/classes/${c.now}/children?page=3&pageSize=2`);
  assert.equal(third.body.items.length, 2);
  const search = await call('principal', 'GET', `/promotions/classes/${c.now}/children?q=${encodeURIComponent('other')}`);
  assert.equal(search.body.total, 1);
  const section = await call('principal', 'GET', `/promotions/classes/${c.now}/children?sectionId=${c.fromB}`);
  assert.equal(section.body.total, 1);
  assert.equal(section.body.items[0].id, c.other);
});

test('reader and stranger are refused every route', async () => {
  const c = await freshClass();
  for (const [method, path, payload] of [
    ['GET', '/promotions'],
    ['GET', `/promotions/classes/${c.now}/children`],
    ['POST', '/promotions/preview', body(c)],
    ['POST', '/promotions', { ...body(c), fingerprint: 'x' }],
  ]) {
    assert.equal((await call('teacher', method, path, payload)).status, 403, `${method} ${path}`);
    assert.equal((await call(null, method, path, payload)).status, 401, `${method} ${path} signed out`);
  }
  assert.equal(await sectionOf(c.kids[0]), c.fromA);
});

test('another school: its class reads as nothing, and nothing crosses', async () => {
  const theirs = await freshClass(b);
  const mine = await freshClass(a);

  const board = await call('principal', 'GET', `/promotions?year=${YEAR}`);
  const ids = [...board.body.classes, ...board.body.nextClasses].map((k) => k.id);
  assert.ok(!ids.includes(theirs.now), 'their class is not on my board');
  assert.ok(!ids.includes(theirs.later));

  const theirBoard = await call('bPrincipal', 'GET', `/promotions?year=${YEAR}`);
  assert.deepEqual(theirBoard.body.classes.map((k) => k.id), [theirs.now], 'and mine is not on theirs');

  assert.equal((await call('principal', 'GET', `/promotions/classes/${theirs.now}/children`)).status, 404);
  assert.equal((await call('principal', 'POST', '/promotions/preview', body(theirs))).status, 404);
  assert.equal((await call('principal', 'POST', '/promotions', { ...body(theirs), fingerprint: 'x' })).status, 404);

  // My class, their section as the target: refused as a section naming nothing is.
  const crossing = body(mine, { mappings: [{ fromSectionId: mine.fromA, toSectionId: theirs.toA }] });
  assert.equal((await call('principal', 'POST', '/promotions/preview', crossing)).status, 403);
  assert.equal((await call('principal', 'POST', '/promotions', { ...crossing, fingerprint: 'x' })).status, 403);
  // Their child, held back in my class: not in this class, and it says no more than that.
  const holding = body(mine, { holdBack: [{ studentId: theirs.kids[0], reason: 'detained' }] });
  assert.equal((await call('principal', 'POST', '/promotions/preview', holding)).status, 422);

  assert.equal(await sectionOf(theirs.kids[0]), theirs.fromA);
  assert.equal(await sectionOf(mine.kids[0]), mine.fromA);
  assert.equal((await trail('class.promoted', b.tenantId)).length, 0);
});

test('the whole thing: preview writes nothing, the move moves, holds and audits together', async () => {
  const c = await freshClass(a, 3);
  const [goes, held, alsoGoes] = c.kids;
  const suspended = await a.student(`Suspended ${grade}`, c.fromA, 'suspended');
  const payload = body(c, {
    mappings: [{ fromSectionId: c.fromA, toSectionId: c.toA }],
    holdBack: [{ studentId: held, reason: 'fees_owing' }],
  });
  const before = (await owner.query('SELECT count(*) AS n FROM audit_event WHERE tenant_id = $1', [a.tenantId])).rows[0].n;

  const preview = await call('principal', 'POST', '/promotions/preview', payload);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  const p = preview.body;
  assert.equal(p.moving, 2);
  assert.equal(p.held, 1);
  assert.equal(p.staying, 1, 'section B was not mapped');
  assert.equal(p.suspended, 1);
  assert.deepEqual(p.rows.map((r) => [r.moving, r.held]), [[2, 1]]);
  assert.equal(p.targets[0].arriving, 2);
  assert.equal(p.children.find((k) => k.id === held).reason, 'fees_owing');
  assert.equal(p.children.find((k) => k.id === goes).outcome, 'moves');
  assert.equal(p.children.find((k) => k.id === c.other).outcome, 'stays');
  assert.equal(await sectionOf(goes), c.fromA, 'a preview moves nobody');
  assert.equal(
    (await owner.query('SELECT count(*) AS n FROM audit_event WHERE tenant_id = $1', [a.tenantId])).rows[0].n,
    before,
    'a preview records nothing',
  );

  const moved = await call('principal', 'POST', '/promotions', { ...payload, fingerprint: p.fingerprint });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(moved.body.moved, 2);
  assert.equal(moved.body.held, 1);
  assert.equal(await sectionOf(goes), c.toA);
  assert.equal(await sectionOf(alsoGoes), c.toA);
  assert.equal(await sectionOf(held), c.fromA, 'held back');
  assert.equal(await sectionOf(c.other), c.fromB, 'unmapped');
  assert.equal(await sectionOf(suspended), c.fromA, 'not enrolled');

  const promoted = (await trail('student.promoted')).filter((e) => e.entity_id === goes);
  assert.equal(promoted.length, 1);
  assert.equal(promoted[0].before.sectionId, c.fromA);
  assert.equal(promoted[0].after.sectionId, c.toA);
  assert.equal(promoted[0].after.academicYear, NEXT);
  assert.ok(promoted[0].actor_user_id ?? promoted[0].actor_label, 'somebody did it');
  const heldEvent = (await trail('student.held_back')).filter((e) => e.entity_id === held);
  assert.equal(heldEvent.length, 1);
  assert.match(heldEvent[0].reason, /fees owing/);
  assert.equal((await trail('class.promoted')).filter((e) => e.entity_id === c.now).length, 1);

  // What the platform's rollover board reads: the child is next year's now.
  const year = await owner.query(
    `SELECT c.academic_year FROM student s JOIN section sec ON sec.id = s.section_id JOIN class c ON c.id = sec.class_id WHERE s.id = $1`,
    [goes],
  );
  assert.equal(year.rows[0].academic_year, NEXT);

  // A replay moves nobody twice.
  const replay = await call('principal', 'POST', '/promotions', { ...payload, fingerprint: p.fingerprint });
  assert.equal(replay.status, 409);
  assert.equal((await trail('class.promoted')).filter((e) => e.entity_id === c.now).length, 1);
});

test('a child admitted after the preview refuses the move rather than moving them unseen', async () => {
  const c = await freshClass();
  const { body: p } = await call('principal', 'POST', '/promotions/preview', body(c));
  const late = await a.student(`Late ${grade}`, c.fromA);
  const out = await call('principal', 'POST', '/promotions', { ...body(c), fingerprint: p.fingerprint });
  assert.equal(out.status, 409);
  assert.match(out.body.message, /nothing was moved/i);
  assert.equal(await sectionOf(c.kids[0]), c.fromA);
  assert.equal(await sectionOf(late), c.fromA);
  assert.equal((await trail('class.promoted')).filter((e) => e.entity_id === c.now).length, 0);
});

test('targets: wrong year, another campus, retired and the source year are refused', async () => {
  const c = await freshClass();
  const wrongYear = await a.section(await a.klass(`Far ${grade}`, 90, '2028-29'), 'A');
  const sameYear = await a.section(await a.klass(`Same ${grade}`, 91, YEAR), 'A');
  const east = await a.section(await a.klass(`East ${grade}`, 92, NEXT, a.east), 'A');
  const retired = await a.section(c.later, 'Z');
  await owner.query('UPDATE section SET active = false WHERE id = $1', [retired]);
  for (const toSectionId of [wrongYear, sameYear, east, retired]) {
    const r = await call('principal', 'POST', '/promotions/preview', body(c, { mappings: [{ fromSectionId: c.fromA, toSectionId }] }));
    assert.equal(r.status, 422, JSON.stringify(r.body));
  }
  // A section of a different class as the source.
  const elsewhere = await freshClass();
  const notMine = await call('principal', 'POST', '/promotions/preview', body(c, { mappings: [{ fromSectionId: elsewhere.fromA, toSectionId: c.toA }] }));
  assert.equal(notMine.status, 403);
  // Mapped twice, held twice, nothing mapped.
  assert.equal(
    (await call('principal', 'POST', '/promotions/preview', body(c, { mappings: [{ fromSectionId: c.fromA, toSectionId: c.toA }, { fromSectionId: c.fromA, toSectionId: c.toB }] }))).status,
    422,
  );
  assert.equal(
    (await call('principal', 'POST', '/promotions/preview', body(c, { holdBack: [{ studentId: c.kids[0], reason: 'other' }, { studentId: c.kids[0], reason: 'detained' }] }))).status,
    422,
  );
  assert.equal((await call('principal', 'POST', '/promotions/preview', body(c, { mappings: [] }))).status, 400);
  assert.equal((await call('principal', 'POST', '/promotions/preview', body(c, { holdBack: [{ studentId: c.kids[0], reason: 'because' }] }))).status, 400);
});

test('too few seats: the preview says so and the move refuses, with nobody moved', async () => {
  const c = await freshClass(a, 3);
  await owner.query('UPDATE section SET capacity = 2 WHERE id = $1', [c.toA]);
  const { body: p } = await call('principal', 'POST', '/promotions/preview', body(c));
  const seat = p.targets.find((t) => t.sectionId === c.toA);
  assert.equal(seat.over, true);
  const out = await call('principal', 'POST', '/promotions', { ...body(c), fingerprint: p.fingerprint });
  assert.equal(out.status, 422);
  assert.match(out.body.message, /3 with 2 seats/);
  for (const kid of c.kids) assert.equal(await sectionOf(kid), c.fromA);
  assert.equal(await sectionOf(c.other), c.fromB, 'the other section did not go either');

  // Holding one back makes it fit, which is the way out the screen offers.
  const fits = body(c, { holdBack: [{ studentId: c.kids[0], reason: 'detained' }] });
  const again = await call('principal', 'POST', '/promotions/preview', fits);
  assert.equal(again.body.targets.find((t) => t.sectionId === c.toA).over, false);
  assert.equal((await call('principal', 'POST', '/promotions', { ...fits, fingerprint: again.body.fingerprint })).status, 200);
});

test('nobody to move is refused', async () => {
  const c = await freshClass(a, 1);
  const payload = body(c, {
    mappings: [{ fromSectionId: c.fromA, toSectionId: c.toA }],
    holdBack: [{ studentId: c.kids[0], reason: 'detained' }],
  });
  const { body: p } = await call('principal', 'POST', '/promotions/preview', payload);
  assert.equal(p.moving, 0);
  assert.equal((await call('principal', 'POST', '/promotions', { ...payload, fingerprint: p.fingerprint })).status, 422);
  assert.equal((await trail('student.held_back')).filter((e) => e.entity_id === c.kids[0]).length, 0);
});

test('reach: a head of one section moves their own and cannot touch the room next door', async () => {
  const c = await freshClass();
  // Own sections through class_teacher_id; W on student_records from their role.
  await owner.query('UPDATE section SET class_teacher_id = $1 WHERE id = ANY($2::uuid[])', [
    a.people.sectionhead,
    [c.fromA, c.toA],
  ]);
  await a.role(`section_head_${grade}`, [['student_records', 'W']], a.people.sectionhead, { own_sections: true });

  const board = await call('sectionhead', 'GET', `/promotions?year=${YEAR}`);
  const klass = board.body.classes.find((k) => k.id === c.now);
  assert.deepEqual(klass.sections.map((s) => s.id), [c.fromA], 'only their section');

  const children = await call('sectionhead', 'GET', `/promotions/classes/${c.now}/children`);
  assert.ok(!children.body.items.some((k) => k.id === c.other), 'the room next door is not listed');

  // Their section into a room that is not theirs.
  const out = { ...body(c, { mappings: [{ fromSectionId: c.fromA, toSectionId: c.toB }] }) };
  assert.equal((await call('sectionhead', 'POST', '/promotions/preview', out)).status, 403);
  // Another room into theirs.
  const inward = body(c, { mappings: [{ fromSectionId: c.fromB, toSectionId: c.toA }] });
  assert.equal((await call('sectionhead', 'POST', '/promotions/preview', inward)).status, 403);
  // Another room's child held back.
  const held = body(c, { mappings: [{ fromSectionId: c.fromA, toSectionId: c.toA }], holdBack: [{ studentId: c.other, reason: 'detained' }] });
  assert.equal((await call('sectionhead', 'POST', '/promotions/preview', held)).status, 422);

  const own = body(c, { mappings: [{ fromSectionId: c.fromA, toSectionId: c.toA }] });
  const { body: p } = await call('sectionhead', 'POST', '/promotions/preview', own);
  assert.equal((await call('sectionhead', 'POST', '/promotions', { ...own, fingerprint: p.fingerprint })).status, 200);
  assert.equal(await sectionOf(c.kids[0]), c.toA);
  assert.equal(await sectionOf(c.other), c.fromB);
});

test('two people pressing at once: one wins, nothing happens twice', async () => {
  const c = await freshClass(a, 4);
  const { body: p } = await call('principal', 'POST', '/promotions/preview', body(c));
  const both = await Promise.all([
    call('principal', 'POST', '/promotions', { ...body(c), fingerprint: p.fingerprint }),
    call('registrar', 'POST', '/promotions', { ...body(c), fingerprint: p.fingerprint }),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await trail('class.promoted')).filter((e) => e.entity_id === c.now).length, 1);
  assert.equal((await trail('student.promoted')).filter((e) => e.entity_id === c.kids[0]).length, 1);
});

test('the trail cannot be written: the move rolls back whole', async () => {
  const c = await freshClass(a, 3);
  const { body: p } = await call('principal', 'POST', '/promotions/preview', body(c));
  await owner.query(`
    CREATE FUNCTION refuse_promotion_audit() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
      IF NEW.action = 'class.promoted' THEN RAISE EXCEPTION 'audit is down'; END IF;
      RETURN NEW;
    END $f$;
    CREATE TRIGGER refuse_promotion_audit BEFORE INSERT ON audit_event
      FOR EACH ROW EXECUTE FUNCTION refuse_promotion_audit();
  `);
  try {
    const out = await call('principal', 'POST', '/promotions', { ...body(c), fingerprint: p.fingerprint });
    assert.ok(out.status >= 500, `got ${out.status}`);
    for (const kid of c.kids) assert.equal(await sectionOf(kid), c.fromA);
    assert.equal(await sectionOf(c.other), c.fromB);
    assert.equal((await trail('student.promoted')).filter((e) => e.entity_id === c.kids[0]).length, 0);
  } finally {
    await owner.query(`
      DROP TRIGGER refuse_promotion_audit ON audit_event;
      DROP FUNCTION refuse_promotion_audit();
    `);
  }
  assert.equal((await call('principal', 'POST', '/promotions', { ...body(c), fingerprint: p.fingerprint })).status, 200);
});

test('a year that is not one is refused', async () => {
  assert.equal((await call('principal', 'GET', '/promotions?year=2026')).status, 400);
  assert.equal((await call('principal', 'GET', '/promotions?year=2026-29')).status, 400);
});
