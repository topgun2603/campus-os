import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A person's own kit items, over HTTP (S4-MOB-29): GET /v1/me/kit-items for a
 * member of staff and GET /v1/me/children/:studentId/kit-items for a guardian.
 *
 * Grade 3 A at Main: Asha (Meena's child) and Bala (Ravi's). The Term 1 kit
 * gives a charged maths book to bring back, six charged notebooks and a free
 * pencil box. R. Iyer is a teacher with a login and no inventory cell; the
 * teacher kit gives a diary and a returnable laptop. Neither the parents nor
 * the teacher hold `inventory`: the link to the person is the authority. A
 * rival school proves nothing crosses a tenant.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_kitself_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['storekeeper', 'meena', 'ravi', 'iyer', 'clerk'];
const MATHS = 35000;
const NOTE = 4050;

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

  for (const who of PEOPLE) token[who] = await signIn('kitself-school', `${who}@kitself.example`);
  token.rival = await signIn('kitself-rival', 'rival@rival.example');

  // The office hands out: Asha takes the whole Term 1 kit, collected by her mother;
  // Bala takes only the notebooks; Iyer takes the diary and the laptop.
  await hand(id.kit1, { studentId: id.asha, collectedBy: 'guardian', guardianId: id.user.meena });
  await hand(id.kit1, { studentId: id.bala, collectedBy: 'self', lines: [{ kitLineId: id.kit1.lines[1] }] });
  await hand(id.kitStaff, { staffId: id.iyer, collectedBy: 'self' });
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

const call = async (method, path, who, { body } = {}) => {
  const response = await fetch(`${base}/v1/${path}`, {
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
  for (const k of keys) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, k, `${k}@${domain}`],
    );
    await auth.setPassword(tenantId, userId, PASSWORD);
    out[k] = userId;
  }
  return out;
}

async function role(tenantId, k, cells) {
  const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, k]);
  for (const [module, level] of Object.entries(cells)) {
    await q('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [tenantId, roleId, module, level]);
  }
  return roleId;
}

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('kitself-school', 'Kit Self') RETURNING id")).id;
  id.main = (await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])).id;
  Object.assign(id.user, await people(id.tenant, 'kitself.example', PEOPLE));
  await q(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix, width)
     VALUES ($1, $2, 'exempt', app_financial_year(now()), 'FEE', 5)`,
    [id.tenant, id.main],
  );
  id.g3 = (
    await q(`INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 3', 3) RETURNING id`, [
      id.tenant,
      id.main,
    ])
  ).id;
  id.g3a = (await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [id.tenant, id.g3])).id;
  const kid = async (no, name) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status) VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
        [id.tenant, id.main, no, name, id.g3a],
      )
    ).id;
  id.asha = await kid('ADM-1', 'Asha Rao');
  id.bala = await kid('ADM-2', 'Bala Menon');
  const guardian = (studentId, userId) =>
    q("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')", [
      id.tenant,
      studentId,
      userId,
    ]);
  await guardian(id.asha, id.user.meena);
  await guardian(id.bala, id.user.ravi);
  id.iyer = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, designation, user_id)
       VALUES ($1, $2, 'EMP-9', 'R. Iyer', '2020-06-01', 'Teacher', $3) RETURNING id`,
      [id.tenant, id.main, id.user.iyer],
    )
  ).id;

  const item = async (name, kind) =>
    (await q(`INSERT INTO inventory_item (tenant_id, branch_id, name, kind, unit, on_hand) VALUES ($1, $2, $3, $4, 'piece', 50) RETURNING id`, [
      id.tenant,
      id.main,
      name,
      kind,
    ])).id;
  id.maths = await item('Maths Textbook 3', 'returnable');
  id.note = await item('Notebook (A4)', 'consumable');
  id.pencil = await item('Pencil box', 'consumable');
  id.diary = await item('Staff diary', 'consumable');
  id.laptop = await item('Laptop', 'returnable');

  const kit = async (name, forKind, fields, lines) => {
    const { id: kitId } = await q(
      `INSERT INTO inventory_kit (tenant_id, branch_id, name, academic_year, for_kind, class_id, designation)
       VALUES ($1, $2, $3, '2026-27', $4, $5, $6) RETURNING id`,
      [id.tenant, id.main, name, forKind, fields.classId ?? null, fields.designation ?? null],
    );
    const lineIds = [];
    for (const [n, [itemId, qty, price]] of lines.entries()) {
      lineIds.push(
        (
          await q(
            `INSERT INTO inventory_kit_line (tenant_id, branch_id, kit_id, item_id, qty, ordinal, charged, price_paise)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
            [id.tenant, id.main, kitId, itemId, qty, n + 1, price !== null, price],
          )
        ).id,
      );
    }
    return { id: kitId, lines: lineIds };
  };
  id.kit1 = await kit('Term 1 - books', 'class', { classId: id.g3 }, [
    [id.maths, 1, MATHS],
    [id.note, 6, NOTE],
    [id.pencil, 1, null],
  ]);
  id.kitStaff = await kit('Teacher kit', 'staff', { designation: 'teacher' }, [
    [id.diary, 1, null],
    [id.laptop, 1, null],
  ]);

  const storekeeper = await role(id.tenant, 'storekeeper', { inventory: 'W' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, NULL)', [
    id.tenant,
    id.user.storekeeper,
    storekeeper,
    id.main,
  ]);
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('kitself-rival', 'Rival') RETURNING id")).id;
  const branch = (await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [id.rival.tenant])).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  id.rival.kid = (
    await q(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status) VALUES ($1, $2, 'R-1', 'Rival Kid', 'enrolled') RETURNING id`,
      [id.rival.tenant, branch],
    )
  ).id;
  await q("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Father')", [
    id.rival.tenant,
    id.rival.kid,
    users.rival,
  ]);
}

const hand = async (kit, body) => {
  const r = await call('POST', `inventory/kits/${kit.id}/handouts`, 'storekeeper', {
    body: { idempotencyKey: randomUUID().slice(0, 24), ...body },
  });
  assert.equal(r.status, 201, r.text);
  return r;
};
const line = (view, itemName) => view.kits.flatMap((k) => k.lines).find((l) => l.itemName === itemName);

test('a parent reads their child’s kit: received, pending, due back and charged, with no inventory cell', async () => {
  const r = await call('GET', `me/children/${id.asha}/kit-items`, 'meena');
  assert.equal(r.status, 200, r.text);
  const v = r.body;
  assert.deepEqual([v.holder.kind, v.holder.id, v.holder.name], ['student', id.asha, 'Asha Rao']);
  assert.deepEqual(v.kits.map((k) => k.name), ['Term 1 - books']);
  assert.equal(v.kits[0].pendingQty, 0);
  const maths = line(v, 'Maths Textbook 3');
  assert.deepEqual(
    [maths.entitledQty, maths.receivedQty, maths.pendingQty, maths.charged, maths.pricePaise, maths.lastCollectedBy],
    [1, 1, 0, true, MATHS, 'guardian'],
  );
  assert.ok(maths.lastHandedOn);
  // The returnable is held, due back at the year's end, with the kit it came from.
  const book = v.held.find((h) => h.itemName === 'Maths Textbook 3');
  assert.deepEqual([book.kind, book.outstandingQty, book.overdue, book.kitName], ['returnable', 1, false, 'Term 1 - books']);
  assert.ok(book.dueOn);
  // The two charged lines, on one invoice, adding up.
  assert.equal(v.charges.length, 2);
  assert.equal(new Set(v.charges.map((c) => c.invoiceNumber)).size, 1);
  assert.match(v.charges[0].invoiceNumber, /^FEE\//);
  assert.equal(v.chargedTotalPaise, MATHS + 6 * NOTE);
});

test('pending is what the kit gives less what came', async () => {
  const r = await call('GET', `me/children/${id.bala}/kit-items`, 'ravi');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(
    r.body.kits[0].lines.map((l) => [l.itemName, l.receivedQty, l.pendingQty]),
    [
      ['Maths Textbook 3', 0, 1],
      ['Notebook (A4)', 6, 0],
      ['Pencil box', 0, 1],
    ],
  );
  assert.equal(r.body.kits[0].pendingQty, 2);
  assert.equal(r.body.held.filter((h) => h.kind === 'returnable').length, 0, 'no book to bring back');
  assert.equal(r.body.chargedTotalPaise, 6 * NOTE);
});

test('a returnable past its due day is overdue', async () => {
  // An issue's days are fixed once written; step around the guard to age it.
  await owner.query('ALTER TABLE inventory_issue DISABLE TRIGGER USER');
  try {
    await q(
      `UPDATE inventory_issue SET issued_on = current_date - 10, due_on = current_date - 3
        WHERE tenant_id = $1 AND student_id = $2 AND item_id = $3`,
      [id.tenant, id.asha, id.maths],
    );
  } finally {
    await owner.query('ALTER TABLE inventory_issue ENABLE TRIGGER USER');
  }
  const r = await call('GET', `me/children/${id.asha}/kit-items`, 'meena');
  assert.equal(r.body.held.find((h) => h.itemName === 'Maths Textbook 3').overdue, true);
});

test('another family’s child, another school’s, a made-up id and a pupil who left are all not found', async () => {
  for (const studentId of [id.bala, id.rival.kid, randomUUID()]) {
    const r = await call('GET', `me/children/${studentId}/kit-items`, 'meena');
    assert.equal(r.status, 404, `${studentId}: ${r.text}`);
    assert.doesNotMatch(r.text, /Bala|Rival Kid|Notebook/);
  }
  // The rival's own parent, signed in to their own school, cannot name Asha.
  assert.equal((await call('GET', `me/children/${id.asha}/kit-items`, 'rival')).status, 404);
  // Staff with no guardian link cannot read a pupil through the parent route.
  assert.equal((await call('GET', `me/children/${id.asha}/kit-items`, 'iyer')).status, 404);
  await q("UPDATE student SET status = 'withdrawn' WHERE id = $1", [id.bala]);
  assert.equal((await call('GET', `me/children/${id.bala}/kit-items`, 'ravi')).status, 404);
  await q("UPDATE student SET status = 'enrolled' WHERE id = $1", [id.bala]);
  assert.equal((await call('GET', 'me/children/not-a-uuid/kit-items', 'meena')).status, 400);
  assert.equal((await call('GET', `me/children/${id.asha}/kit-items`)).status, 401);
});

test('a teacher reads their own items with no inventory cell; anyone who is not staff is not found', async () => {
  const r = await call('GET', 'me/kit-items', 'iyer');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.body.holder.kind, r.body.holder.id], ['staff', id.iyer]);
  assert.deepEqual(r.body.kits.map((k) => k.name), ['Teacher kit']);
  assert.deepEqual(
    r.body.kits[0].lines.map((l) => [l.itemName, l.receivedQty, l.pendingQty]),
    [
      ['Staff diary', 1, 0],
      ['Laptop', 1, 0],
    ],
  );
  const laptop = r.body.held.find((h) => h.itemName === 'Laptop');
  assert.deepEqual([laptop.kind, laptop.outstandingQty, laptop.kitName], ['returnable', 1, 'Teacher kit']);
  assert.deepEqual(r.body.charges, [], 'staff are never billed');
  // The teacher has no inventory cell, so the office's route stays shut.
  assert.equal((await call('GET', `inventory/holdings?staffId=${id.iyer}`, 'iyer')).status, 403);

  for (const who of ['meena', 'clerk', 'rival']) {
    assert.equal((await call('GET', 'me/kit-items', who)).status, 404, who);
  }
});

test('reading is read-only: nothing is written and nothing is audited', async () => {
  const before = await q('SELECT count(*)::int AS n FROM audit_event');
  await call('GET', 'me/kit-items', 'iyer');
  await call('GET', `me/children/${id.asha}/kit-items`, 'meena');
  assert.equal((await q('SELECT count(*)::int AS n FROM audit_event')).n, before.n);
});
