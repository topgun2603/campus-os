import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A charged kit line becomes a fee due on the pupil's invoice, over HTTP (S4-API-87).
 *
 * Main has an exempt fee series (FEE); East has none, to prove a charged item
 * that cannot be billed is not handed over either. Grade 3 at Main: Asha, Bala
 * and Esha in A, Chitra in B. The Term 1 kit charges ₹350 for the maths book and
 * ₹40.50 a notebook, and gives a pencil box free. A rival school proves nothing
 * crosses a tenant.
 *
 * The money is checked in the fee tables themselves - invoice, invoice_line,
 * payment - because that is what every fee screen and the parent's app read.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_kitcharge_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['storekeeper', 'eastkeeper'];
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

  for (const who of PEOPLE) token[who] = await signIn('kitcharge-school', `${who}@kitcharge.example`);
  token.rival = await signIn('kitcharge-rival', 'rival@rival.example');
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
  for (const [k, value] of Object.entries(query ?? {})) url.searchParams.set(k, value);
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
const all = (sql, params) => owner.query(sql, params).then((r) => r.rows);
const count = async (table, where = 'true', params = []) =>
  Number((await q(`SELECT count(*) AS n FROM ${table} WHERE ${where}`, params)).n);
const events = (action) =>
  all('SELECT entity_id, branch_id, summary, reason, before, after FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at', [
    id.tenant,
    action,
  ]);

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
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('kitcharge-school', 'Kit Charge') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'kitcharge.example', PEOPLE));
  await q(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix, width)
     VALUES ($1, $2, 'exempt', app_financial_year(now()), 'FEE', 5)`,
    [id.tenant, id.main],
  );

  const klass = async (branchId, name) =>
    (await q(`INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', $3, 3) RETURNING id`, [
      id.tenant,
      branchId,
      name,
    ])).id;
  const section = async (classId, name) =>
    (await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, classId, name])).id;
  id.g3 = await klass(id.main, 'Grade 3');
  id.eastG3 = await klass(id.east, 'Grade 3');
  id.g3a = await section(id.g3, 'A');
  id.g3b = await section(id.g3, 'B');
  id.eastG3a = await section(id.eastG3, 'A');

  const kid = async (no, name, branchId, sectionId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status) VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
        [id.tenant, branchId, no, name, sectionId],
      )
    ).id;
  id.asha = await kid('ADM-1', 'Asha Rao', id.main, id.g3a);
  id.bala = await kid('ADM-2', 'Bala Menon', id.main, id.g3a);
  id.esha = await kid('ADM-3', 'Esha Nair', id.main, id.g3a);
  id.chitra = await kid('ADM-4', 'Chitra Pillai', id.main, id.g3b);
  id.eastKid = await kid('ADM-5', 'Easter Kid', id.east, id.eastG3a);
  id.iyer = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, designation)
       VALUES ($1, $2, 'EMP-9', 'R. Iyer', '2020-06-01', 'Teacher') RETURNING id`,
      [id.tenant, id.main],
    )
  ).id;

  const item = async (branchId, name, kind, onHand) =>
    (await q(`INSERT INTO inventory_item (tenant_id, branch_id, name, kind, unit, on_hand) VALUES ($1, $2, $3, $4, 'piece', $5) RETURNING id`, [
      id.tenant,
      branchId,
      name,
      kind,
      onHand,
    ])).id;
  id.maths = await item(id.main, 'Maths Textbook 3', 'returnable', 50);
  id.note = await item(id.main, 'Notebook (A4)', 'consumable', 200);
  id.pencil = await item(id.main, 'Pencil box', 'consumable', 100);
  id.atlas = await item(id.main, 'Atlas', 'consumable', 1);
  id.diary = await item(id.main, 'Staff diary', 'consumable', 20);
  id.eastNote = await item(id.east, 'Notebook (A4)', 'consumable', 10);

  const kit = async (name, forKind, fields, lines, branchId = id.main) => {
    const { id: kitId } = await q(
      `INSERT INTO inventory_kit (tenant_id, branch_id, name, academic_year, for_kind, class_id, designation)
       VALUES ($1, $2, $3, '2026-27', $4, $5, $6) RETURNING id`,
      [id.tenant, branchId, name, forKind, fields.classId ?? null, fields.designation ?? null],
    );
    const lineIds = [];
    for (const [n, [itemId, qty, price]] of lines.entries()) {
      lineIds.push(
        (
          await q(
            `INSERT INTO inventory_kit_line (tenant_id, branch_id, kit_id, item_id, qty, ordinal, charged, price_paise)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
            [id.tenant, branchId, kitId, itemId, qty, n + 1, price !== null, price],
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
  id.kitFree = await kit('Free pencils', 'class', { classId: id.g3 }, [[id.pencil, 2, null]]);
  id.kitAtlas = await kit('Atlas', 'class', { classId: id.g3 }, [[id.atlas, 2, 20000], [id.note, 1, NOTE]]);
  id.kit2 = await kit('Term 2 - notebooks', 'class', { classId: id.g3 }, [[id.note, 2, NOTE]]);
  id.kitStaff = await kit('Staff joining kit', 'staff', { designation: 'teacher' }, [[id.diary, 1, 5000]]);
  id.kitEast = await kit('East kit', 'class', { classId: id.eastG3 }, [[id.eastNote, 2, 1000]], id.east);

  const roles = {
    storekeeper: await role(id.tenant, 'storekeeper', { inventory: 'W' }),
    eastkeeper: await role(id.tenant, 'east_storekeeper', { inventory: 'W' }),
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
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('kitcharge-rival', 'Rival') RETURNING id")).id;
  await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main')", [id.rival.tenant]);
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
const undo = (who, handoutId, reason = 'Handed to the wrong child') =>
  call('POST', `inventory/kits/handouts/${handoutId}/undo`, who, { body: { reason } });
const invoiceOf = (invoiceId) =>
  q(
    `SELECT number, status, purpose, student_id, structure_id, academic_year, gross_paise::int AS gross, net_paise::int AS net,
            paid_paise::int AS paid, to_char(issued_on, 'YYYY-MM-DD') AS issued_on, to_char(due_on, 'YYYY-MM-DD') AS due_on, void_reason
       FROM invoice WHERE id = $1`,
    [invoiceId],
  );
const linesOf = (invoiceId) =>
  all('SELECT description, amount_paise::int AS amount, kit_handout_id FROM invoice_line WHERE invoice_id = $1 ORDER BY amount_paise DESC', [
    invoiceId,
  ]);
const kitInvoices = (studentId) => count('invoice', "student_id = $1 AND purpose = 'kit'", [studentId]);
const byItem = (handouts, name) => handouts.find((h) => h.itemName === name);
const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const plusDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// ------------------------------------------------------------- billing

test('a pupil’s charged lines raise one invoice, one line each, qty x price; the free line raises nothing', async () => {
  const audits = await count('audit_event');
  const r = await hand('storekeeper', id.kit1, { studentId: id.asha, collectedBy: 'self' });
  const maths = byItem(r.body.handouts, 'Maths Textbook 3');
  const note = byItem(r.body.handouts, 'Notebook (A4)');
  const pencil = byItem(r.body.handouts, 'Pencil box');

  assert.equal(pencil.charge, null, 'a free line is not billed');
  assert.deepEqual(
    { qty: maths.charge.qty, unit: maths.charge.unitPricePaise, amount: maths.charge.amountPaise, state: maths.charge.state },
    { qty: 1, unit: MATHS, amount: MATHS, state: 'billed' },
  );
  assert.deepEqual([note.charge.qty, note.charge.amountPaise], [6, 6 * NOTE]);
  assert.equal(maths.charge.invoiceId, note.charge.invoiceId, 'one invoice per hand-out request');
  assert.match(maths.charge.invoiceNumber, /^FEE\/\d{4}\/00001$/, 'numbered by the campus’s exempt series');

  const inv = await invoiceOf(maths.charge.invoiceId);
  assert.equal(inv.number, maths.charge.invoiceNumber);
  assert.equal(inv.purpose, 'kit');
  assert.equal(inv.student_id, id.asha);
  assert.equal(inv.structure_id, null);
  assert.equal(inv.academic_year, '2026-27');
  assert.equal(inv.status, 'issued');
  assert.equal(inv.gross, MATHS + 6 * NOTE);
  assert.equal(inv.net, 59300, '₹350 + 6 x ₹40.50 = ₹593');
  assert.equal(inv.paid, 0);
  assert.equal(inv.issued_on, today);
  assert.equal(inv.due_on, plusDays(today, 15));

  const lines = await linesOf(inv.id ?? maths.charge.invoiceId);
  assert.deepEqual(
    lines.map((l) => [l.description, l.amount]),
    [
      ['Books and kit: Maths Textbook 3 x 1 at ₹350', MATHS],
      ['Books and kit: Notebook (A4) x 6 at ₹40.50', 6 * NOTE],
    ],
  );
  assert.deepEqual(lines.map((l) => l.kit_handout_id).sort(), [maths.id, note.id].sort());
  const head = await q("SELECT name, taxable, gst_rate_bp FROM fee_head WHERE tenant_id = $1 AND key = 'books_and_kit'", [id.tenant]);
  assert.deepEqual(head, { name: 'Books and kit', taxable: false, gst_rate_bp: 0 });
  assert.equal(await count('payment', 'invoice_id = $1', [maths.charge.invoiceId]), 0, 'a due, never a payment');

  // Audited in the same transaction: head, invoice, the hand-out and its three issues.
  const issued = await events('fees.kit_invoice_issued');
  assert.equal(issued.length, 1);
  assert.equal(issued[0].entity_id, maths.charge.invoiceId);
  assert.equal(issued[0].branch_id, id.main);
  assert.match(issued[0].summary, /Invoice FEE\/\d{4}\/00001 issued to Asha Rao for ₹593 of Grade 3 Term 1 - books/);
  assert.equal(issued[0].after.netPaise, 59300);
  assert.equal((await events('fees.head_created')).length, 1);
  assert.equal(await count('audit_event'), audits + 6);

  // The sheet and the pupil's list say what was billed.
  const sh = await call('GET', `inventory/kits/${id.kit1.id}/sheet`, 'storekeeper', { query: { sectionId: id.g3a } });
  const row = sh.body.rows.find((x) => x.holder.id === id.asha);
  assert.deepEqual(row.cells.map((c) => [c.billedPaise, c.invoiceNumber]), [
    [MATHS, maths.charge.invoiceNumber],
    [6 * NOTE, maths.charge.invoiceNumber],
    [0, null],
  ]);
  const mine = await call('GET', 'inventory/kits/handouts', 'storekeeper', { query: { studentId: id.asha } });
  assert.equal(byItem(mine.body.items, 'Maths Textbook 3').charge.invoiceNumber, maths.charge.invoiceNumber);

  // A second kit bill for the same pupil and year is its own invoice: not an instalment.
  const again = await hand('storekeeper', id.kit2, { studentId: id.asha, collectedBy: 'self' });
  assert.notEqual(again.body.handouts[0].charge.invoiceId, maths.charge.invoiceId);
  assert.match(again.body.handouts[0].charge.invoiceNumber, /\/00002$/);
  assert.equal(await kitInvoices(id.asha), 2);
});

test('a kit of free lines bills nothing, and a staff member is never billed', async () => {
  const before = await count('invoice');
  const free = await hand('storekeeper', id.kitFree, { studentId: id.bala, collectedBy: 'self' });
  assert.equal(free.body.handouts[0].charge, null);
  const staff = await hand('storekeeper', id.kitStaff, { staffId: id.iyer, collectedBy: 'self' });
  assert.equal(staff.body.handouts[0].charge, null, 'the diary is charged on the kit, but never to staff');
  assert.equal(await count('invoice'), before);
  assert.equal(await count('kit_handout_charge', 'kit_handout_id = $1', [staff.body.handouts[0].id]), 0);
});

test('a replay with the same key bills once and answers with the original invoice', async () => {
  const body = { studentId: id.bala, collectedBy: 'self', idempotencyKey: key(), lines: [{ kitLineId: id.kit1.lines[0] }] };
  const first = await call('POST', `inventory/kits/${id.kit1.id}/handouts`, 'storekeeper', { body });
  assert.equal(first.status, 201, first.text);
  const invoices = await count('invoice');
  const audits = await count('audit_event');
  const [second, third] = await Promise.all([
    call('POST', `inventory/kits/${id.kit1.id}/handouts`, 'storekeeper', { body }),
    call('POST', `inventory/kits/${id.kit1.id}/handouts`, 'storekeeper', { body }),
  ]);
  for (const r of [second, third]) {
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.replayed, true);
    assert.deepEqual(r.body.handouts[0].charge, first.body.handouts[0].charge);
  }
  assert.equal(await count('invoice'), invoices);
  assert.equal(await count('audit_event'), audits, 'a replay writes nothing');
  assert.equal(await kitInvoices(id.bala), 1);
});

test('short stock refuses the hand-out and bills nothing; a partial hand-out bills only what went', async () => {
  const before = { invoices: await count('invoice'), charges: await count('kit_handout_charge'), audits: await count('audit_event') };
  const refused = await hand('storekeeper', id.kitAtlas, { studentId: id.esha, collectedBy: 'self' }, 409);
  assert.match(refused.body.message, /Only 1 Atlas left on this campus/);
  assert.equal(await count('invoice'), before.invoices);
  assert.equal(await count('kit_handout_charge'), before.charges);
  assert.equal(await count('audit_event'), before.audits);
  const { last } = await q('SELECT next_number - 1 AS last FROM invoice_series WHERE branch_id = $1', [id.main]);

  // partial: the notebook goes and is billed; the atlas is short and is not.
  const r = await hand('storekeeper', id.kitAtlas, { studentId: id.esha, collectedBy: 'self', partial: true });
  assert.deepEqual(r.body.handouts.map((h) => [h.itemName, h.qty, h.charge?.amountPaise]), [['Atlas', 1, 20000], ['Notebook (A4)', 1, NOTE]]);
  const inv = await invoiceOf(r.body.handouts[0].charge.invoiceId);
  assert.equal(inv.net, 20000 + NOTE, 'one atlas of the two owed, and the notebook');
  assert.equal(inv.number.endsWith(String(Number(last) + 1).padStart(5, '0')), true, 'the refusal left no gap in the series');
});

test('a campus with no fee series refuses a charged hand-out with a sentence, and nothing moves', async () => {
  const stock = (await q('SELECT on_hand FROM inventory_item WHERE id = $1', [id.eastNote])).on_hand;
  const r = await hand('eastkeeper', id.kitEast, { studentId: id.eastKid, collectedBy: 'self' }, 409);
  assert.match(r.body.message, /no invoice series for fees/);
  assert.equal((await q('SELECT on_hand FROM inventory_item WHERE id = $1', [id.eastNote])).on_hand, stock);
  assert.equal(await count('kit_handout', 'student_id = $1', [id.eastKid]), 0);
  assert.equal(await count('invoice', 'branch_id = $1', [id.east]), 0);
});

test('a head the school made taxable refuses billing rather than issue a tax invoice with no tax', async () => {
  await q("UPDATE fee_head SET taxable = true, gst_rate_bp = 1200 WHERE tenant_id = $1 AND key = 'books_and_kit'", [id.tenant]);
  try {
    const r = await hand('storekeeper', id.kit2, { studentId: id.chitra, collectedBy: 'self' }, 409);
    assert.match(r.body.message, /marked taxable/);
    assert.equal(await count('kit_handout', 'student_id = $1', [id.chitra]), 0);
  } finally {
    await q("UPDATE fee_head SET taxable = false, gst_rate_bp = 0 WHERE tenant_id = $1 AND key = 'books_and_kit'", [id.tenant]);
  }
});

test('a bulk run bills each pupil on their own invoice, inside their own savepoint', async () => {
  // Rename the head: the school's name is what new lines carry.
  await q("UPDATE fee_head SET name = 'Books & stationery' WHERE tenant_id = $1 AND key = 'books_and_kit'", [id.tenant]);
  const before = await count('invoice');
  const r = await call('POST', `inventory/kits/${id.kit2.id}/handouts/bulk`, 'storekeeper', {
    body: { sectionId: id.g3a, idempotencyKey: key() },
  });
  assert.equal(r.status, 200, r.text);
  // Asha already had Term 2; Bala and Esha get it.
  assert.equal(r.body.doneCount, 2);
  assert.equal(r.body.alreadyHadCount, 1);
  const done = r.body.results.filter((x) => x.status === 'done');
  const numbers = new Set(done.map((x) => x.handouts[0].charge.invoiceNumber));
  assert.equal(numbers.size, 2, 'one invoice per pupil');
  for (const res of done) {
    const inv = await invoiceOf(res.handouts[0].charge.invoiceId);
    assert.equal(inv.student_id, res.holder.id);
    assert.equal(inv.net, 2 * NOTE);
    const [line] = await linesOf(res.handouts[0].charge.invoiceId);
    assert.equal(line.description, 'Books & stationery: Notebook (A4) x 2 at ₹40.50');
  }
  assert.equal(await count('invoice'), before + 2);
});

// ------------------------------------------------------------------ undo

test('undo before payment takes the line off and the totals recompute; the last line voids the invoice', async () => {
  const r = await hand('storekeeper', id.kit1, { studentId: id.chitra, collectedBy: 'self' });
  const maths = byItem(r.body.handouts, 'Maths Textbook 3');
  const note = byItem(r.body.handouts, 'Notebook (A4)');
  const invoiceId = maths.charge.invoiceId;
  assert.equal((await invoiceOf(invoiceId)).net, 59300);

  const audits = await count('audit_event');
  const first = await undo('storekeeper', note.id);
  assert.equal(first.status, 200, first.text);
  assert.equal(first.body.charge.state, 'cancelled');
  let inv = await invoiceOf(invoiceId);
  assert.deepEqual([inv.status, inv.gross, inv.net], ['issued', MATHS, MATHS]);
  assert.deepEqual((await linesOf(invoiceId)).map((l) => l.amount), [MATHS]);
  const charge = await q('SELECT state, invoice_line_id, cancelled_by_label, amount_paise::int AS amount FROM kit_handout_charge WHERE kit_handout_id = $1', [note.id]);
  assert.deepEqual(charge, { state: 'cancelled', invoice_line_id: null, cancelled_by_label: 'storekeeper', amount: 6 * NOTE });
  const said = await events('fees.kit_charge_cancelled');
  assert.match(said.at(-1).summary, /₹243 taken off invoice/);
  assert.equal(said.at(-1).reason, 'Handed to the wrong child');
  assert.deepEqual([said.at(-1).before.netPaise, said.at(-1).after.netPaise], [59300, MATHS]);
  assert.equal(await count('audit_event'), audits + 2, 'the fee side and the stock side, together');

  const last = await undo('storekeeper', maths.id, 'Wrong kit');
  assert.equal(last.status, 200, last.text);
  inv = await invoiceOf(invoiceId);
  assert.equal(inv.status, 'void');
  assert.equal(inv.void_reason, 'Kit hand-out undone: Wrong kit');
  assert.equal((await linesOf(invoiceId)).length, 1, 'a voided bill still says what it was for');
  assert.match((await events('fees.kit_charge_cancelled')).at(-1).summary, /voided/);

  // The sheet no longer counts what was taken back.
  const sh = await call('GET', `inventory/kits/${id.kit1.id}/sheet`, 'storekeeper', { query: { sectionId: id.g3b } });
  assert.deepEqual(sh.body.rows[0].cells.slice(0, 2).map((c) => [c.billedPaise, c.invoiceNumber]), [[0, null], [0, null]]);
});

test('undo after a payment is refused, and nothing changes; the payment settles the invoice through the fee flow', async () => {
  const r = await hand('storekeeper', id.kit1, { studentId: id.bala, collectedBy: 'self', lines: [{ kitLineId: id.kit1.lines[1] }] });
  const note = r.body.handouts[0];
  const invoiceId = note.charge.invoiceId;

  // An online payment still in progress holds the undo off.
  await q(
    `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status, provider, idempotency_key)
     VALUES ($1, $2, $3, $4, 'upi', 'pending', 'razorpay', $5)`,
    [id.tenant, id.main, invoiceId, 6 * NOTE, `pending-${invoiceId}`],
  );
  const pending = await undo('storekeeper', note.id);
  assert.equal(pending.status, 409, pending.text);
  assert.match(pending.body.message, /in progress/);
  await q("UPDATE payment SET status = 'failed' WHERE invoice_id = $1", [invoiceId]);

  // The parent pays at the counter: the fee flow's own trigger settles it.
  await q(
    `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status, paid_at, idempotency_key, receipt_no)
     VALUES ($1, $2, $3, $4, 'cash', 'succeeded', now(), $5, 'RCT-KIT-1')`,
    [id.tenant, id.main, invoiceId, 6 * NOTE, `cash-${invoiceId}`],
  );
  const paid = await invoiceOf(invoiceId);
  assert.deepEqual([paid.status, paid.paid, paid.net], ['paid', 6 * NOTE, 6 * NOTE]);

  const stock = (await q('SELECT on_hand FROM inventory_item WHERE id = $1', [id.note])).on_hand;
  const audits = await count('audit_event');
  const refused = await undo('storekeeper', note.id);
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.body.message, /^Paid already: refund it through fees first\./);
  assert.equal((await q('SELECT state FROM kit_handout WHERE id = $1', [note.id])).state, 'handed');
  assert.equal((await q('SELECT state FROM kit_handout_charge WHERE kit_handout_id = $1', [note.id])).state, 'billed');
  assert.equal((await q('SELECT on_hand FROM inventory_item WHERE id = $1', [id.note])).on_hand, stock);
  assert.deepEqual(await invoiceOf(invoiceId), paid);
  assert.equal(await count('audit_event'), audits);
});

// ------------------------------------------------------------- tenancy

test('another school sees none of it: service and row level security', async () => {
  const mine = await call('GET', 'inventory/kits/handouts', 'storekeeper', { query: { studentId: id.asha } });
  const billed = mine.body.items.find((h) => h.charge?.state === 'billed');
  assert.ok(billed);
  for (const r of [
    await call('GET', 'inventory/kits/handouts', 'rival', { query: { studentId: id.asha } }),
    await call('POST', `inventory/kits/handouts/${billed.id}/undo`, 'rival', { body: { reason: 'sabotage' } }),
    await call('GET', `inventory/kits/${id.kit1.id}/sheet`, 'rival'),
  ]) {
    assert.equal(r.status, 404, r.text);
  }
  assert.equal((await q('SELECT state FROM kit_handout_charge WHERE kit_handout_id = $1', [billed.id])).state, 'billed');

  const pool = new pg.Client({ connectionString: appUrl.toString() });
  await pool.connect();
  try {
    for (const [tenant, expectRows] of [[id.rival.tenant, false], ['', false], [id.tenant, true]]) {
      await pool.query('BEGIN');
      await pool.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
      const charges = (await pool.query('SELECT 1 FROM kit_handout_charge')).rows.length;
      const kitBills = (await pool.query("SELECT 1 FROM invoice WHERE purpose = 'kit'")).rows.length;
      assert.equal(charges > 0, expectRows, `charges for tenant '${tenant}'`);
      assert.equal(kitBills > 0, expectRows, `kit invoices for tenant '${tenant}'`);
      await pool.query('ROLLBACK');
    }
    // The app role cannot delete a charge: it is cancelled, never removed.
    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', $1, true)", [id.tenant]);
    await assert.rejects(pool.query('DELETE FROM kit_handout_charge'), /permission denied/);
    await pool.query('ROLLBACK');
  } finally {
    await pool.end();
  }
});

test('the books agree: every billed charge is a line of its amount on a kit invoice', async () => {
  const wrong = await q(
    `SELECT count(*)::int AS n FROM kit_handout_charge c
       LEFT JOIN invoice_line l ON l.id = c.invoice_line_id
       JOIN invoice i ON i.id = c.invoice_id
      WHERE c.state = 'billed' AND (l.id IS NULL OR l.amount_paise <> c.amount_paise OR l.kit_handout_id <> c.kit_handout_id
            OR i.purpose <> 'kit' OR c.amount_paise <> c.qty * c.unit_price_paise)`,
  );
  assert.equal(wrong.n, 0);
  const staffCharges = await q(
    'SELECT count(*)::int AS n FROM kit_handout_charge c JOIN kit_handout h ON h.id = c.kit_handout_id WHERE h.staff_id IS NOT NULL',
  );
  assert.equal(staffCharges.n, 0);
  // The fee run's duplicate guard still holds for instalments.
  const { id: inv } = await q(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, 'T-1', '2026-27', 1, current_date, 'draft') RETURNING id`,
    [id.tenant, id.main, id.esha],
  );
  await assert.rejects(
    owner.query(
      `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
       VALUES ($1, $2, $3, 'T-2', '2026-27', 1, current_date, 'draft')`,
      [id.tenant, id.main, id.esha],
    ),
    /invoice_one_per_instalment/,
  );
  await q('DELETE FROM invoice WHERE id = $1', [inv]);
});
