import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Handing kits out, over HTTP (S4-API-86).
 *
 * Two campuses, Main and East. Main has Grade 3 (sections A and B) and Grade 4 in
 * 2026-27; East has a Grade 3 of its own. The Main storekeeper holds inventory W
 * at Main only, the East storekeeper W at East only, a teacher R at Main. A rival
 * school proves that nothing crosses a tenant.
 *
 * Every tick is an inventory issue as well as a hand-out row, so the tests look
 * at the stock, the issue rows and the ledger as well as at the answers.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_handouts_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['storekeeper', 'eastkeeper', 'teacher'];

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

  for (const who of PEOPLE) token[who] = await signIn('handouts-school', `${who.toLowerCase()}@handouts.example`);
  token.rival = await signIn('handouts-rival', 'rival@rival.example');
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
      'SELECT entity_id, branch_id, summary, before, after FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at',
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
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('handouts-school', 'Handouts') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'handouts.example', PEOPLE));

  const klass = async (branchId, name, ordinal) =>
    (
      await q(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', $3, $4) RETURNING id`,
        [id.tenant, branchId, name, ordinal],
      )
    ).id;
  const section = async (classId, name) =>
    (await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, classId, name]))
      .id;
  id.g3 = await klass(id.main, 'Grade 3', 3);
  id.g4 = await klass(id.main, 'Grade 4', 4);
  id.eastG3 = await klass(id.east, 'Grade 3', 3);
  id.g3a = await section(id.g3, 'A');
  id.g3b = await section(id.g3, 'B');
  id.g4a = await section(id.g4, 'A');
  id.eastG3a = await section(id.eastG3, 'A');

  const kid = async (no, name, branchId, sectionId, status = 'enrolled') =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [id.tenant, branchId, no, name, sectionId, status],
      )
    ).id;
  id.asha = await kid('ADM-1', 'Asha Rao', id.main, id.g3a);
  id.bala = await kid('ADM-2', 'Bala Menon', id.main, id.g3a);
  id.esha = await kid('ADM-3', 'Esha Nair', id.main, id.g3a);
  id.chitra = await kid('ADM-4', 'Chitra Pillai', id.main, id.g3b);
  id.dev = await kid('ADM-5', 'Dev Shah', id.main, id.g4a);
  id.eastKid = await kid('ADM-6', 'Easter Kid', id.east, id.eastG3a);
  id.gone = await kid('ADM-7', 'Gone Away', id.main, id.g3a, 'withdrawn');

  const guardian = async (name, studentId, relationship) => {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, name, `${name.toLowerCase()}@family.example`],
    );
    await q('INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, $4)', [
      id.tenant,
      studentId,
      userId,
      relationship,
    ]);
    return userId;
  };
  id.lakshmi = await guardian('Lakshmi', id.asha, 'Mother');
  id.ganesh = await guardian('Ganesh', id.bala, 'Father');

  id.iyer = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, designation)
       VALUES ($1, $2, 'EMP-9', 'R. Iyer', '2020-06-01', 'Teacher') RETURNING id`,
      [id.tenant, id.main],
    )
  ).id;

  const item = async (branchId, name, kind, onHand) =>
    (
      await q(
        `INSERT INTO inventory_item (tenant_id, branch_id, name, kind, unit, on_hand) VALUES ($1, $2, $3, $4, 'piece', $5) RETURNING id`,
        [id.tenant, branchId, name, kind, onHand],
      )
    ).id;
  id.maths = await item(id.main, 'Maths Textbook 3', 'returnable', 50);
  id.note = await item(id.main, 'Notebook (A4)', 'consumable', 100);
  id.pencil = await item(id.main, 'Pencil box', 'consumable', 100);
  id.atlas = await item(id.main, 'Atlas', 'consumable', 50);
  id.compass = await item(id.main, 'Compass', 'consumable', 1);
  id.ruler = await item(id.main, 'Ruler', 'consumable', 5);
  id.stamp = await item(id.main, 'Stamp', 'consumable', 2);
  id.diary = await item(id.main, 'Staff diary', 'consumable', 20);
  id.eastNote = await item(id.east, 'Notebook (A4)', 'consumable', 10);

  const kit = async (name, forKind, fields, lines, branchId = id.main, active = true) => {
    const { id: kitId } = await q(
      `INSERT INTO inventory_kit (tenant_id, branch_id, name, academic_year, for_kind, class_id, section_id, designation, active)
       VALUES ($1, $2, $3, '2026-27', $4, $5, $6, $7, $8) RETURNING id`,
      [id.tenant, branchId, name, forKind, fields.classId ?? null, fields.sectionId ?? null, fields.designation ?? null, active],
    );
    const lineIds = [];
    for (const [n, [itemId, qty]] of lines.entries()) {
      lineIds.push(
        (
          await q(
            `INSERT INTO inventory_kit_line (tenant_id, branch_id, kit_id, item_id, qty, ordinal) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [id.tenant, branchId, kitId, itemId, qty, n + 1],
          )
        ).id,
      );
    }
    return { id: kitId, lines: lineIds };
  };
  id.kit1 = await kit('Term 1 - books', 'class', { classId: id.g3 }, [[id.maths, 1], [id.note, 6], [id.pencil, 1]]);
  id.kit2 = await kit('Term 2 - notebooks', 'class', { classId: id.g3 }, [[id.note, 4], [id.atlas, 1]]);
  id.kitG4 = await kit('Geometry set', 'class', { classId: id.g4 }, [[id.compass, 2], [id.ruler, 2]]);
  id.kitStamp = await kit('Stamp card', 'class', { classId: id.g3 }, [[id.stamp, 1]]);
  id.kitB = await kit('Section B extras', 'class', { classId: id.g3, sectionId: id.g3b }, [[id.pencil, 1]]);
  id.kitStaff = await kit('Staff joining kit', 'staff', { designation: 'teacher' }, [[id.diary, 1]]);
  id.kitOff = await kit('Switched off', 'class', { classId: id.g3 }, [[id.pencil, 1]], id.main, false);
  id.kitEast = await kit('East kit', 'class', { classId: id.eastG3 }, [[id.eastNote, 2]], id.east);

  const roles = {
    storekeeper: await role(id.tenant, 'storekeeper', { inventory: 'W' }),
    eastkeeper: await role(id.tenant, 'east_storekeeper', { inventory: 'W' }),
    teacher: await role(id.tenant, 'class_teacher', { inventory: 'R' }),
  };
  const grant = (who, roleId, branchId) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, NULL)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
    ]);
  await grant('storekeeper', roles.storekeeper, id.main);
  await grant('eastkeeper', roles.eastkeeper, id.east);
  await grant('teacher', roles.teacher, id.main);
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('handouts-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [id.rival.tenant])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { inventory: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.rival.tenant, users.rival, roleId]);
}

// ----------------------------------------------------------- helpers

const key = () => randomUUID().slice(0, 24);
const hand = (who, kit, body, status = 201) =>
  call('POST', `inventory/kits/${kit.id}/handouts`, who, { body: { idempotencyKey: key(), ...body } }).then((r) => {
    assert.equal(r.status, status, r.text);
    return r;
  });
const sheet = async (who, kit, sectionId) => {
  const r = await call('GET', `inventory/kits/${kit.id}/sheet`, who, { query: sectionId ? { sectionId } : {} });
  assert.equal(r.status, 200, r.text);
  return r.body;
};
const cell = (sh, studentId, lineId) =>
  sh.rows.find((r) => r.holder.id === studentId).cells.find((c) => c.kitLineId === lineId);
const onHand = async (itemId) => (await q('SELECT on_hand, issued_out FROM inventory_item WHERE id = $1', [itemId]));
const count = async (table) => Number((await q(`SELECT count(*) AS n FROM ${table}`)).n);
const today = new Date().toISOString().slice(0, 10);
const yearEnd = today > '2027-03-31' ? today : '2027-03-31';

// -------------------------------------------------------------- the sheet

test('the sheet lists a section’s pupils against the kit’s lines, with totals and stock', async () => {
  const sh = await sheet('teacher', id.kit1, id.g3a);
  assert.equal(sh.kitName, 'Term 1 - books');
  assert.equal(sh.className, 'Grade 3');
  assert.equal(sh.sectionName, 'A');
  // The withdrawn pupil is not on it.
  assert.deepEqual(sh.rows.map((r) => r.holder.name), ['Asha Rao', 'Bala Menon', 'Esha Nair']);
  assert.equal(sh.rows[0].holder.label, 'Grade 3 A');
  assert.deepEqual(sh.lines.map((l) => [l.itemName, l.qty, l.pendingTotal, l.handedTotal, l.onHand, l.short]), [
    ['Maths Textbook 3', 1, 3, 0, 50, false],
    ['Notebook (A4)', 6, 18, 0, 100, false],
    ['Pencil box', 1, 3, 0, 100, false],
  ]);
  assert.deepEqual(sh.rows[0].cells.map((c) => [c.entitledQty, c.handedQty, c.pendingQty, c.lastCollectedBy, c.lastHandedOn]), [
    [1, 0, 1, null, null],
    [6, 0, 6, null, null],
    [1, 0, 1, null, null],
  ]);
  assert.equal(sh.peopleCount, 3);
  assert.equal(sh.completeCount, 0);

  const all = await sheet('teacher', id.kit1);
  assert.equal(all.rows.length, 4, 'omitted sectionId: every section of the class');
  const b = await sheet('teacher', id.kit1, id.g3b);
  assert.deepEqual(b.rows.map((r) => r.holder.name), ['Chitra Pillai']);
  // A section kit covers its own section only.
  const only = await sheet('teacher', id.kitB);
  assert.deepEqual(only.rows.map((r) => r.holder.name), ['Chitra Pillai']);
  const staff = await sheet('teacher', id.kitStaff);
  assert.equal(staff.forKind, 'staff');
  assert.deepEqual(staff.rows.map((r) => [r.holder.kind, r.holder.name, r.holder.label]), [['staff', 'R. Iyer', 'EMP-9']]);

  const wrong = await call('GET', `inventory/kits/${id.kit1.id}/sheet`, 'teacher', { query: { sectionId: id.g4a } });
  assert.equal(wrong.status, 400, wrong.text);
  assert.match(wrong.body.message, /not one this kit covers/);
  const sectionKit = await call('GET', `inventory/kits/${id.kitB.id}/sheet`, 'teacher', { query: { sectionId: id.g3a } });
  assert.equal(sectionKit.status, 400);
  assert.equal((await call('GET', `inventory/kits/${randomUUID()}/sheet`, 'teacher')).status, 404);
});

// ------------------------------------------------------ handing out

test('everything pending goes to a pupil, a parent collecting: stock falls, issues are made, the audit says who', async () => {
  const audits = await count('audit_event');
  const r = await hand('storekeeper', id.kit1, { studentId: id.asha, collectedBy: 'guardian', guardianId: id.lakshmi });
  assert.equal(r.body.status, 'done');
  assert.equal(r.body.replayed, false);
  assert.deepEqual(r.body.short, []);
  const got = r.body.handouts.toSorted((a, b) => a.itemName.localeCompare(b.itemName));
  assert.deepEqual(got.map((h) => [h.itemName, h.qty, h.state]), [
    ['Maths Textbook 3', 1, 'handed'],
    ['Notebook (A4)', 6, 'handed'],
    ['Pencil box', 1, 'handed'],
  ]);
  for (const h of got) {
    assert.equal(h.collectedBy, 'guardian');
    assert.equal(h.collectedByName, 'Lakshmi');
    assert.equal(h.collectedRelationship, 'Mother');
    assert.equal(h.guardianId, id.lakshmi);
    assert.equal(h.holder.id, id.asha);
    assert.equal(h.handedOn, today);
  }
  // The returnable is due at the end of the academic year; the others are for keeps.
  assert.equal(got[0].dueOn, yearEnd);
  assert.equal(got[1].dueOn, null);

  assert.deepEqual(await onHand(id.maths), { on_hand: 49, issued_out: 1 });
  assert.deepEqual(await onHand(id.note), { on_hand: 94, issued_out: 0 });
  assert.equal((await onHand(id.pencil)).on_hand, 99);
  const issues = (await owner.query("SELECT item_id, qty, state, to_char(due_on, 'YYYY-MM-DD') AS due FROM inventory_issue WHERE student_id = $1", [id.asha])).rows;
  assert.equal(issues.length, 3);
  assert.equal(issues.find((i) => i.item_id === id.maths).state, 'held');
  assert.equal(issues.find((i) => i.item_id === id.maths).due, yearEnd);
  assert.equal(issues.find((i) => i.item_id === id.note).state, 'closed');
  const linked = await q(
    `SELECT count(*)::int AS n FROM kit_handout h JOIN inventory_issue n ON n.id = h.inventory_issue_id WHERE h.student_id = $1`,
    [id.asha],
  );
  assert.equal(linked.n, 3, 'each hand-out points at the issue that moved the stock');

  const said = await events('inventory.kit_handed_out');
  assert.equal(said.length, 1);
  assert.match(said[0].summary, /Grade 3 Term 1 - books: 8 items to Asha Rao, collected by their mother Lakshmi/);
  assert.equal(said[0].branch_id, id.main);
  assert.equal((await events('inventory.issued')).length, 3, 'the stock side is audited too');
  assert.equal(await count('audit_event'), audits + 4);

  const sh = await sheet('teacher', id.kit1, id.g3a);
  assert.equal(sh.rows[0].complete, true);
  assert.equal(cell(sh, id.asha, id.kit1.lines[1]).lastCollectorName, 'Lakshmi');
  assert.equal(cell(sh, id.asha, id.kit1.lines[1]).lastCollectedBy, 'guardian');
  assert.equal(sh.lines[1].handedTotal, 6);
  assert.equal(sh.lines[1].pendingTotal, 12);
  assert.equal(sh.completeCount, 1);

  const mine = await call('GET', 'inventory/kits/handouts', 'teacher', { query: { studentId: id.asha } });
  assert.equal(mine.status, 200, mine.text);
  assert.equal(mine.body.holder.name, 'Asha Rao');
  assert.equal(mine.body.items.length, 3);
  assert.ok(mine.body.items.every((h) => h.kitName === 'Term 1 - books' && h.collectedByName === 'Lakshmi'));
});

test('what does not fit is refused with a sentence, and nothing moves', async () => {
  const before = { audits: await count('audit_event'), handouts: await count('kit_handout'), issues: await count('inventory_issue') };
  const refused = async (kit, body, status, pattern) => {
    const r = await hand('storekeeper', kit, body, status);
    assert.match(r.body.message, pattern);
  };
  await refused(id.kit1, { studentId: id.bala, collectedBy: 'other' }, 400, /Say who collected them/);
  await refused(id.kit1, { studentId: id.bala, collectedBy: 'other', collectedByName: '   ' }, 400, /Say who collected them/);
  // Someone else's guardian is not this pupil's.
  await refused(id.kit1, { studentId: id.bala, collectedBy: 'guardian', guardianId: id.lakshmi }, 400, /not one of Bala Menon's guardians/);
  await refused(id.kit1, { studentId: id.bala, collectedBy: 'guardian' }, 400, /Name the guardian/);
  await refused(id.kit1, { studentId: id.bala, collectedBy: 'self', guardianId: id.ganesh }, 400, /only goes with/);
  // A line of another kit, a pupil of another class, a withdrawn pupil, staff for a pupils' kit.
  await refused(id.kit1, { studentId: id.bala, collectedBy: 'self', lines: [{ kitLineId: id.kit2.lines[0] }] }, 400, /not on this kit/);
  await refused(id.kit1, { studentId: id.dev, collectedBy: 'self' }, 400, /Dev Shah is not in Grade 3/);
  await refused(id.kit1, { studentId: id.gone, collectedBy: 'self' }, 400, /not enrolled/);
  await refused(id.kit1, { staffId: id.iyer, collectedBy: 'self' }, 400, /is for pupils/);
  await refused(id.kitStaff, { studentId: id.asha, collectedBy: 'self' }, 400, /is for staff/);
  await refused(id.kitB, { studentId: id.bala, collectedBy: 'self' }, 400, /not in Grade 3 B/);
  await refused(id.kit1, { studentId: id.bala, staffId: id.iyer, collectedBy: 'self' }, 400, /one person/);
  await refused(id.kit1, { studentId: id.bala, collectedBy: 'self', handedOn: '2999-01-01' }, 400, /has not come/);
  await refused(id.kitOff, { studentId: id.bala, collectedBy: 'self' }, 409, /switched off/);
  // Asha has all of it already.
  await refused(id.kit1, { studentId: id.asha, collectedBy: 'self' }, 409, /already has everything/);
  await refused(id.kit1, { studentId: id.asha, collectedBy: 'self', lines: [{ kitLineId: id.kit1.lines[1] }] }, 409, /already has all 6 Notebook/);

  assert.deepEqual(
    { audits: await count('audit_event'), handouts: await count('kit_handout'), issues: await count('inventory_issue') },
    before,
  );
});

test('a kit is handed in two goes, and the rest later, until nothing is pending', async () => {
  const first = await hand('storekeeper', id.kit1, {
    studentId: id.bala,
    collectedBy: 'self',
    lines: [{ kitLineId: id.kit1.lines[1], qty: 2 }],
  });
  assert.equal(first.body.handouts.length, 1);
  assert.equal(first.body.handouts[0].qty, 2);
  assert.equal(first.body.handouts[0].collectedBy, 'self');
  assert.equal(first.body.handouts[0].collectedByName, null);
  assert.equal(cell(await sheet('teacher', id.kit1, id.g3a), id.bala, id.kit1.lines[1]).pendingQty, 4);

  // Never more than pending.
  const over = await hand('storekeeper', id.kit1, { studentId: id.bala, collectedBy: 'self', lines: [{ kitLineId: id.kit1.lines[1], qty: 5 }] }, 409);
  assert.match(over.body.message, /Only 4 Notebook \(A4\) are still owed to Bala Menon/);

  // Later in the year: the rest, taken by a neighbour.
  const rest = await hand('storekeeper', id.kit1, {
    studentId: id.bala,
    collectedBy: 'other',
    collectedByName: 'Ravi, the neighbour',
    note: 'Collected at the PTM',
  });
  assert.deepEqual(
    rest.body.handouts.map((h) => [h.itemName, h.qty]).toSorted(),
    [['Maths Textbook 3', 1], ['Notebook (A4)', 4], ['Pencil box', 1]],
  );
  assert.ok(rest.body.handouts.every((h) => h.collectedByName === 'Ravi, the neighbour' && h.note === 'Collected at the PTM'));
  const sh = await sheet('teacher', id.kit1, id.g3a);
  assert.ok(sh.rows.find((r) => r.holder.id === id.bala).complete);
  assert.equal(cell(sh, id.bala, id.kit1.lines[1]).handedQty, 6);
  assert.equal(cell(sh, id.bala, id.kit1.lines[1]).lastCollectorName, 'Ravi, the neighbour');
  await hand('storekeeper', id.kit1, { studentId: id.bala, collectedBy: 'self' }, 409);

  // The pending list is who is still owed: Esha only.
  const pending = await call('GET', `inventory/kits/${id.kit1.id}/pending`, 'teacher', { query: { sectionId: id.g3a } });
  assert.equal(pending.status, 200, pending.text);
  assert.deepEqual(pending.body.items.map((p) => p.holder.name), ['Esha Nair']);
  assert.deepEqual(pending.body.items[0].lines.map((l) => [l.itemName, l.pendingQty]), [
    ['Maths Textbook 3', 1],
    ['Notebook (A4)', 6],
    ['Pencil box', 1],
  ]);

  // Term 2: a second kit for the same class is owed separately, though Asha holds term 1's.
  const term2 = await hand('storekeeper', id.kit2, { studentId: id.asha, collectedBy: 'guardian', guardianId: id.lakshmi });
  assert.equal(term2.body.handouts.length, 2);
  const mine = await call('GET', 'inventory/kits/handouts', 'teacher', { query: { studentId: id.asha } });
  assert.equal(mine.body.items.length, 5);
  assert.deepEqual([...new Set(mine.body.items.map((h) => h.kitName))].toSorted(), ['Term 1 - books', 'Term 2 - notebooks']);
});

test('short stock refuses the whole request naming the item; partial hands over what it can', async () => {
  const ruler = await onHand(id.ruler);
  const before = { audits: await count('audit_event'), handouts: await count('kit_handout'), issues: await count('inventory_issue') };
  const refused = await hand('storekeeper', id.kitG4, { studentId: id.dev, collectedBy: 'self' }, 409);
  assert.match(refused.body.message, /Only 1 Compass left on this campus \(2 needed\)\. Nothing was handed to Dev Shah\./);
  assert.deepEqual(await onHand(id.ruler), ruler, 'the ruler was not handed over without the compass');
  assert.equal((await onHand(id.compass)).on_hand, 1);
  assert.deepEqual(
    { audits: await count('audit_event'), handouts: await count('kit_handout'), issues: await count('inventory_issue') },
    before,
  );

  const partial = await hand('storekeeper', id.kitG4, { studentId: id.dev, collectedBy: 'self', partial: true });
  assert.equal(partial.body.status, 'done');
  assert.deepEqual(partial.body.handouts.map((h) => [h.itemName, h.qty]).toSorted(), [['Compass', 1], ['Ruler', 2]]);
  assert.deepEqual(partial.body.short.map((s) => [s.itemName, s.wanted, s.available, s.handed]), [['Compass', 2, 1, 1]]);
  assert.equal((await onHand(id.compass)).on_hand, 0);
  assert.equal((await onHand(id.ruler)).on_hand, 3);
  const sh = await sheet('teacher', id.kitG4, id.g4a);
  assert.equal(cell(sh, id.dev, id.kitG4.lines[0]).pendingQty, 1);
  assert.equal(sh.lines[0].onHand, 0);
  assert.equal(sh.lines[0].short, true, 'the sheet warns that what is owed is more than is on the shelf');

  // Nothing left to give at all: a sentence, and still nothing recorded.
  const none = await hand('storekeeper', id.kitG4, { studentId: id.dev, collectedBy: 'self', partial: true }, 409);
  assert.match(none.body.message, /No Compass left on this campus/);
});

test('a retried key moves stock once and answers with the original', async () => {
  const k = key();
  const body = { studentId: id.chitra, collectedBy: 'self', idempotencyKey: k };
  const one = await hand('storekeeper', id.kit1, body);
  const stock = await onHand(id.note);
  const issues = await count('inventory_issue');
  const again = await hand('storekeeper', id.kit1, body, 200);
  assert.equal(again.body.replayed, true);
  assert.deepEqual(again.body.handouts.map((h) => h.id).toSorted(), one.body.handouts.map((h) => h.id).toSorted());
  assert.deepEqual(await onHand(id.note), stock);
  assert.equal(await count('inventory_issue'), issues);
  assert.equal((await q('SELECT count(*)::int AS n FROM kit_handout WHERE student_id = $1', [id.chitra])).n, 3);

  // The same key for someone else is a different request.
  const other = await hand('storekeeper', id.kit1, { ...body, studentId: id.esha }, 409);
  assert.match(other.body.message, /idempotency key was already used/);

  // Two taps at once take turns: one wins, the other sees it.
  const kk = key();
  const taps = await Promise.all(
    [0, 1].map(() => call('POST', `inventory/kits/${id.kitStamp.id}/handouts`, 'storekeeper', { body: { studentId: id.chitra, collectedBy: 'self', idempotencyKey: kk } })),
  );
  assert.deepEqual(taps.map((t) => t.status).toSorted(), [200, 201], taps.map((t) => t.text).join('\n'));
  assert.equal((await q('SELECT count(*)::int AS n FROM kit_handout WHERE student_id = $1 AND kit_id = $2', [id.chitra, id.kitStamp.id])).n, 1);
  // Put the stamp back for the bulk run below.
  await owner.query('UPDATE inventory_item SET on_hand = 2 WHERE id = $1', [id.stamp]);
});

test('a whole section at once: each pupil its own result, a replay moves nothing twice', async () => {
  await hand('storekeeper', id.kitStamp, { studentId: id.asha, collectedBy: 'self' });
  assert.equal((await onHand(id.stamp)).on_hand, 1);

  const k = key();
  const run = (extra = {}) =>
    call('POST', `inventory/kits/${id.kitStamp.id}/handouts/bulk`, 'storekeeper', {
      body: { sectionId: id.g3a, collectedBy: 'other', collectedByName: 'Mrs Iyer, class teacher', idempotencyKey: k, ...extra },
    });
  const r = await run();
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.results.map((x) => [x.holder.name, x.status]), [
    ['Asha Rao', 'already_had'],
    ['Bala Menon', 'done'],
    ['Esha Nair', 'short'],
  ]);
  assert.match(r.body.results[2].short[0].itemName, /Stamp/);
  assert.deepEqual([r.body.doneCount, r.body.shortCount, r.body.alreadyHadCount], [1, 1, 1]);
  assert.equal((await onHand(id.stamp)).on_hand, 0);
  assert.equal((await q('SELECT count(*)::int AS n FROM kit_handout WHERE student_id = $1 AND kit_id = $2', [id.esha, id.kitStamp.id])).n, 0);
  const bala = r.body.results[1].handouts[0];
  assert.equal(bala.collectedBy, 'other');
  assert.equal(bala.collectedByName, 'Mrs Iyer, class teacher');

  // Audit: Bala's hand-out and the run, and nothing for the pupil who got nothing.
  const said = (await events('inventory.kit_handed_out')).filter((e) => /Stamp card/.test(e.summary));
  assert.deepEqual(said.map((e) => e.summary.includes('Bala Menon')), [false, false, true], 'Chitra’s and Asha’s own ticks, then Bala’s');
  const runs = await events('inventory.kit_handout_run');
  assert.equal(runs.length, 1);
  assert.match(runs[0].summary, /handed out to 1 of 3 \(1 short of stock, 1 already had it\)/);

  // Replay: no stock moves, Bala is answered from the record.
  const again = await run();
  assert.equal(again.status, 200);
  assert.deepEqual(again.body.results.map((x) => [x.status, x.replayed]), [['already_had', false], ['done', true], ['short', false]]);
  assert.equal((await onHand(id.stamp)).on_hand, 0);
  assert.equal((await q('SELECT count(*)::int AS n FROM kit_handout WHERE kit_id = $1', [id.kitStamp.id])).n, 3, 'Chitra, Asha and Bala');

  // New stock, a new run: only Esha is left to receive.
  await owner.query('UPDATE inventory_item SET on_hand = 5 WHERE id = $1', [id.stamp]);
  const next = await run({ idempotencyKey: key() });
  assert.deepEqual(next.body.results.map((x) => x.status), ['already_had', 'already_had', 'done']);

  // What a bulk run refuses.
  const bad = (body, status, pattern) =>
    call('POST', `inventory/kits/${id.kitStamp.id}/handouts/bulk`, 'storekeeper', { body: { idempotencyKey: key(), ...body } }).then((x) => {
      assert.equal(x.status, status, x.text);
      assert.match(x.body.message, pattern);
    });
  await bad({ sectionId: id.g3a, collectedBy: 'other' }, 400, /Say who collected them/);
  await bad({ sectionId: id.g4a }, 400, /not one this kit covers/);
  await bad({ sectionId: id.g3a, studentIds: [id.chitra] }, 400, /not enrolled in that section/);
  const staff = await call('POST', `inventory/kits/${id.kitStaff.id}/handouts/bulk`, 'storekeeper', { body: { sectionId: id.g3a, idempotencyKey: key() } });
  assert.equal(staff.status, 400);
  assert.match(staff.body.message, /one member of staff at a time/);
});

test('a member of staff is handed their kit the same way', async () => {
  const r = await hand('storekeeper', id.kitStaff, { staffId: id.iyer, collectedBy: 'self' });
  assert.equal(r.body.holder.kind, 'staff');
  assert.equal(r.body.handouts[0].itemName, 'Staff diary');
  const sh = await sheet('teacher', id.kitStaff);
  assert.equal(sh.rows[0].complete, true);
  const mine = await call('GET', 'inventory/kits/handouts', 'teacher', { query: { staffId: id.iyer } });
  assert.equal(mine.body.items.length, 1);
  assert.equal((await call('GET', 'inventory/kits/handouts', 'teacher', { query: { staffId: id.iyer, studentId: id.asha } })).status, 400);
});

// ------------------------------------------------------------------ undo

test('a hand-out made by mistake is undone: stock returns, the line is pending again, and it is audited', async () => {
  const mathsRow = await q('SELECT id, inventory_issue_id FROM kit_handout WHERE student_id = $1 AND kit_line_id = $2', [id.asha, id.kit1.lines[0]]);
  const before = await onHand(id.maths);
  const blank = await call('POST', `inventory/kits/handouts/${mathsRow.id}/undo`, 'storekeeper', { body: { reason: '   ' } });
  assert.equal(blank.status, 400);
  assert.equal((await call('POST', `inventory/kits/handouts/${mathsRow.id}/undo`, 'teacher', { body: { reason: 'x' } })).status, 403);

  const r = await call('POST', `inventory/kits/handouts/${mathsRow.id}/undo`, 'storekeeper', { body: { reason: 'Handed to the wrong child' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.state, 'undone');
  assert.equal(r.body.undoReason, 'Handed to the wrong child');
  assert.equal(r.body.undoneBy.length > 0, true);
  assert.deepEqual(await onHand(id.maths), { on_hand: before.on_hand + 1, issued_out: before.issued_out - 1 });
  const issue = await q('SELECT state, returned_qty FROM inventory_issue WHERE id = $1', [mathsRow.inventory_issue_id]);
  assert.deepEqual(issue, { state: 'closed', returned_qty: 1 });
  const move = await q("SELECT kind, qty, reason FROM inventory_movement WHERE issue_id = $1 AND kind = 'returned'", [mathsRow.inventory_issue_id]);
  assert.equal(move.qty, 1);
  assert.match(move.reason, /Kit hand-out undone: Handed to the wrong child/);
  const said = await events('inventory.kit_handout_undone');
  assert.equal(said.length, 1);
  assert.match(said[0].summary, /Term 1 - books: 1 Maths Textbook 3 to Asha Rao taken back/);
  assert.equal(said[0].before.state, 'handed');
  assert.equal(said[0].after.state, 'undone');

  assert.equal((await call('POST', `inventory/kits/handouts/${mathsRow.id}/undo`, 'storekeeper', { body: { reason: 'again' } })).status, 409);
  const sh = await sheet('teacher', id.kit1, id.g3a);
  assert.equal(cell(sh, id.asha, id.kit1.lines[0]).pendingQty, 1);
  assert.equal(sh.rows[0].complete, false);

  // Handed over again, properly this time: pending is back to nothing.
  const again = await hand('storekeeper', id.kit1, { studentId: id.asha, collectedBy: 'self', lines: [{ kitLineId: id.kit1.lines[0] }] });
  assert.equal(again.body.handouts.length, 1);
  assert.equal((await sheet('teacher', id.kit1, id.g3a)).rows[0].complete, true);
  const history = await call('GET', 'inventory/kits/handouts', 'teacher', { query: { studentId: id.asha } });
  assert.equal(history.body.items.filter((h) => h.state === 'undone').length, 1, 'the undone row stays on the record');

  // A consumable cannot be reopened; its units come back as a correction with the reason.
  const penRow = await q('SELECT id, inventory_issue_id FROM kit_handout WHERE student_id = $1 AND kit_line_id = $2', [id.asha, id.kit1.lines[2]]);
  const pens = await onHand(id.pencil);
  const c = await call('POST', `inventory/kits/handouts/${penRow.id}/undo`, 'storekeeper', { body: { reason: 'Box was damaged in the bag' } });
  assert.equal(c.status, 200, c.text);
  assert.equal((await onHand(id.pencil)).on_hand, pens.on_hand + 1);
  const fix = await q("SELECT kind, qty, reason FROM inventory_movement WHERE kind = 'corrected' AND item_id = $1", [id.pencil]);
  assert.equal(fix.qty, 1);
  assert.match(fix.reason, /Kit hand-out undone: Box was damaged/);

  // What the pupil holds no longer lists what was taken back.
  const holds = await call('GET', 'inventory/holdings', 'teacher', { query: { studentId: id.asha } });
  assert.equal(holds.status, 200, holds.text);
  const heldIds = JSON.stringify(holds.body);
  assert.ok(!heldIds.includes(penRow.inventory_issue_id), 'the undone pencil box is not held');
  assert.ok(!heldIds.includes(mathsRow.inventory_issue_id), 'the undone textbook is not held');
});

test('a returnable that has already come back is no longer a mistake to undo', async () => {
  const row = await q('SELECT id, inventory_issue_id FROM kit_handout WHERE student_id = $1 AND kit_line_id = $2', [id.bala, id.kit1.lines[0]]);
  const back = await call('POST', `inventory/issues/${row.inventory_issue_id}/return`, 'storekeeper', { body: { returned: 1 } });
  assert.equal(back.status, 201, back.text);
  const r = await call('POST', `inventory/kits/handouts/${row.id}/undo`, 'storekeeper', { body: { reason: 'second thoughts' } });
  assert.equal(r.status, 409);
  assert.match(r.body.message, /already come back/);
  assert.equal((await q('SELECT state FROM kit_handout WHERE id = $1', [row.id])).state, 'handed');
});

// ----------------------------------------------- who may, and where

test('reading needs R, handing out and undoing need W, and a campus is the caller’s own', async () => {
  const body = { studentId: id.esha, collectedBy: 'self' };
  for (const r of [
    await call('POST', `inventory/kits/${id.kit1.id}/handouts`, 'teacher', { body: { ...body, idempotencyKey: key() } }),
    await call('POST', `inventory/kits/${id.kit1.id}/handouts/bulk`, 'teacher', { body: { sectionId: id.g3a, idempotencyKey: key() } }),
  ]) {
    assert.equal(r.status, 403, r.text);
  }
  assert.equal((await call('GET', `inventory/kits/${id.kit1.id}/sheet`, undefined)).status, 401);
  assert.equal((await q('SELECT count(*)::int AS n FROM kit_handout WHERE student_id = $1 AND kit_id = $2', [id.esha, id.kit1.id])).n, 0);

  // Another campus: the East storekeeper does not reach Main's kit, pupils or hand-outs, nor Main's storekeeper East's.
  const mainRow = await q('SELECT id FROM kit_handout WHERE student_id = $1 LIMIT 1', [id.asha]);
  for (const r of [
    await call('GET', `inventory/kits/${id.kit1.id}/sheet`, 'eastkeeper'),
    await call('GET', `inventory/kits/${id.kit1.id}/pending`, 'eastkeeper'),
    await call('POST', `inventory/kits/${id.kit1.id}/handouts`, 'eastkeeper', { body: { ...body, idempotencyKey: key() } }),
    await call('POST', `inventory/kits/handouts/${mainRow.id}/undo`, 'eastkeeper', { body: { reason: 'nope' } }),
    await call('GET', 'inventory/kits/handouts', 'eastkeeper', { query: { studentId: id.asha } }),
    await call('GET', `inventory/kits/${id.kitEast.id}/sheet`, 'storekeeper'),
    await call('POST', `inventory/kits/${id.kitEast.id}/handouts`, 'storekeeper', { body: { studentId: id.eastKid, collectedBy: 'self', idempotencyKey: key() } }),
    await call('GET', 'inventory/kits/handouts', 'storekeeper', { query: { studentId: id.eastKid } }),
  ]) {
    assert.ok([403, 404].includes(r.status), `${r.status} ${r.text}`);
  }
  const east = await hand('eastkeeper', id.kitEast, { studentId: id.eastKid, collectedBy: 'self' });
  assert.equal(east.body.handouts[0].qty, 2);
  assert.equal((await onHand(id.eastNote)).on_hand, 8);
  // And a pupil of the East campus is not handed Main's kit.
  const wrong = await hand('storekeeper', id.kit1, { studentId: id.eastKid, collectedBy: 'self' }, 404);
  assert.match(wrong.body.message, /No such pupil at this campus/);
});

// ----------------------------------------------------- cross-tenant

test('another school sees and changes none of this school’s hand-outs', async () => {
  const mine = await q('SELECT id FROM kit_handout WHERE student_id = $1 LIMIT 1', [id.asha]);
  const calls = [
    call('GET', `inventory/kits/${id.kit1.id}/sheet`, 'rival'),
    call('GET', `inventory/kits/${id.kit1.id}/pending`, 'rival'),
    call('GET', 'inventory/kits/handouts', 'rival', { query: { studentId: id.asha } }),
    call('GET', 'inventory/kits/handouts', 'rival', { query: { staffId: id.iyer } }),
    call('POST', `inventory/kits/${id.kit1.id}/handouts`, 'rival', { body: { studentId: id.asha, collectedBy: 'self', idempotencyKey: key() } }),
    call('POST', `inventory/kits/${id.kit1.id}/handouts/bulk`, 'rival', { body: { sectionId: id.g3a, idempotencyKey: key() } }),
    call('POST', `inventory/kits/handouts/${mine.id}/undo`, 'rival', { body: { reason: 'sabotage' } }),
  ];
  for (const r of await Promise.all(calls)) assert.equal(r.status, 404, r.text);
  assert.equal((await q('SELECT state FROM kit_handout WHERE id = $1', [mine.id])).state, 'handed');
});

test('row level security, not the service, keeps hand-outs apart; and the table only grows', async () => {
  const pool = new pg.Client({ connectionString: appUrl.toString() });
  await pool.connect();
  try {
    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    assert.equal((await pool.query('SELECT 1 FROM kit_handout')).rows.length, 0, 'the rival sees none of ours');
    await pool.query('ROLLBACK');

    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', '', true)");
    assert.equal((await pool.query('SELECT 1 FROM kit_handout')).rows.length, 0, 'no tenant, no rows');
    await pool.query('ROLLBACK');

    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', $1, true)", [id.tenant]);
    assert.ok((await pool.query('SELECT 1 FROM kit_handout')).rows.length > 0, 'our own tenant sees its rows');
    await pool.query('ROLLBACK');
  } finally {
    await pool.end();
  }
  await assert.rejects(owner.query('DELETE FROM kit_handout'), /history/);
  await assert.rejects(owner.query("UPDATE kit_handout SET note = 'edited' WHERE state = 'handed'"), /can only be undone/);
  await assert.rejects(owner.query("UPDATE kit_handout SET state = 'handed' WHERE state = 'undone'"), /cannot be changed/);
  // The database itself keeps the collector honest: someone else must be named.
  await assert.rejects(
    owner.query(
      `INSERT INTO kit_handout (tenant_id, branch_id, kit_id, kit_line_id, student_id, qty, inventory_issue_id, collected_by, handed_on, handed_by, handed_by_label, idempotency_key)
       SELECT tenant_id, branch_id, kit_id, kit_line_id, student_id, qty, inventory_issue_id, 'other', handed_on, handed_by, 'x', 'no-name' FROM kit_handout LIMIT 1`,
    ),
    /kit_handout_collector_shape/,
  );
});

test('the ledger agrees with the sheet: every hand-out has its issue and its audit', async () => {
  const orphans = await q(
    `SELECT count(*)::int AS n FROM kit_handout h
      WHERE NOT EXISTS (SELECT 1 FROM inventory_issue n WHERE n.id = h.inventory_issue_id AND n.qty = h.qty)
         OR NOT EXISTS (SELECT 1 FROM inventory_movement m WHERE m.issue_id = h.inventory_issue_id AND m.kind = 'issued')`,
  );
  assert.equal(orphans.n, 0);
  const handed = Number((await q('SELECT count(*) AS n FROM kit_handout')).n);
  const issuedEvents = (await events('inventory.issued')).length;
  assert.equal(issuedEvents, handed, 'one inventory.issued audit per hand-out, none for a pupil rolled back');
  for (const action of ['inventory.kit_handed_out', 'inventory.kit_handout_undone', 'inventory.kit_handout_run']) {
    assert.ok((await events(action)).length > 0, action);
  }
});
