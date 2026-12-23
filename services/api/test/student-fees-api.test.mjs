import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A guardian reads their own children's invoices and receipts (S2-API-21),
 * over HTTP, with the presets the product ships.
 *
 * GET /v1/finance/invoices?studentId= and GET /v1/finance/receipts?studentId=
 * sit behind invoicing_payments R, which the parent preset already holds, and
 * name the child as a row the guard asks about. So the question these tests
 * keep asking is whose: a parent reaches their own children through
 * student_guardian and nobody else's, a pupil with their own login holds no
 * invoicing cell at all, and another school sees nothing - refused at the
 * route, and zero rows underneath it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_famfees_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';

let owner;
let app;
let base;
let school;
let rival;
const token = {};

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
  process.env.AUTHZ_MATRIX = MATRIX;

  school = await buildSchool('famfees-school', 'famfees.example');
  rival = await buildSchool('rival-famfees', 'rival-famfees.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('famfees-school', `${who.toLowerCase()}@famfees.example`);
  }
  token.rival = await signIn('rival-famfees', 'principal@rival-famfees.example');
  token.rivalMum = await signIn('rival-famfees', 'ashamum@rival-famfees.example');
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

async function get(who, path) {
  const response = await fetch(`${base}${path}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const invoicesOf = (who, studentId, year) =>
  get(who, `/v1/finance/invoices?studentId=${studentId}${year ? `&academicYear=${year}` : ''}`);
const receiptsOf = (who, studentId) => get(who, `/v1/finance/receipts?studentId=${studentId}`);

/**
 * One school, with the shipped presets applied by the code the seed and
 * authz:sync use.
 *
 *   principal    no branch, no scope: the school
 *   accounts     the accounts preset on the campus, no scope
 *   teacherA     class teacher of 10-A, {"own_sections": true}
 *   ashaMum      parent, {"own_children": true}, guardian of Asha (10-A)
 *   vikramDad    parent, {"own_children": true}, guardian of Vikram (10-B)
 *   asha         pupil, {"own_record": true}, Asha's own login
 *
 * Asha's bills are one of each kind a family can be shown, and one it must
 * not be: a draft.
 */
async function buildSchool(slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    slug,
  ]);
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  const classId = c.rows[0].id;

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id',
      [tenantId, key],
    );
    roles[key] = rows[0].id;
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const user = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const people = {
    principal: await user('principal'),
    accounts: await user('accounts'),
    teacherA: await user('teacherA'),
    ashaMum: await user('ashaMum'),
    vikramDad: await user('vikramDad'),
    asha: await user('asha'),
  };

  const section = {};
  for (const letter of ['A', 'B']) {
    const s = await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, classId, letter, letter === 'A' ? people.teacherA : null],
    );
    section[letter] = s.rows[0].id;
  }

  const student = async (fullName, admissionNo, sectionId, userId = null) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, admissionNo, fullName, sectionId, userId],
    );
    return rows[0].id;
  };
  const students = {
    asha: await student('Asha Menon', 'ADM-0001', section.A, people.asha),
    vikram: await student('Vikram Rao', 'ADM-0003', section.B),
  };
  for (const [studentId, guardian] of [
    [students.asha, people.ashaMum],
    [students.vikram, people.vikramDad],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Parent')`,
      [tenantId, studentId, guardian],
    );
  }

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.accounts, roles.accounts, branchId, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.ashaMum, roles.parent, branchId, { own_children: true });
  await grant(people.vikramDad, roles.parent, branchId, { own_children: true });
  await grant(people.asha, roles.pupil, branchId, { own_record: true });

  // Heads in the school's own order: transport prints after tuition.
  const head = async (key, name, ordinal) => {
    const { rows } = await owner.query(
      'INSERT INTO fee_head (tenant_id, key, name, ordinal) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, name, ordinal],
    );
    return rows[0].id;
  };
  const heads = { transport: await head('transport', 'Transport', 2), tuition: await head('tuition', 'Tuition', 1) };

  const prefix = slug.slice(0, 3).toUpperCase();
  const invoice = async (studentId, number, instalment, lines, { status = 'issued', dueOn, year = YEAR } = {}) => {
    const { rows } = await owner.query(
      `INSERT INTO invoice
         (tenant_id, branch_id, student_id, number, academic_year, instalment_no, issued_on,
          due_on, status)
       VALUES ($1, $2, $3, $4, $5, $6, DATE '2026-06-01', $7::date, $8) RETURNING id`,
      [tenantId, branchId, studentId, `${prefix}-${number}`, year, instalment, dueOn, status],
    );
    const id = rows[0].id;
    for (const [key, description, paise] of lines) {
      await owner.query(
        `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
         VALUES ($1, $2, $3, $4, $5)`,
        [tenantId, id, heads[key], description, paise],
      );
    }
    return id;
  };
  let paymentNo = 0;
  const payment = async (invoiceId, paise, status, { method = 'upi', paidAt = null } = {}) => {
    paymentNo += 1;
    const gateway = method !== 'cash';
    const { rows } = await owner.query(
      `INSERT INTO payment
         (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
          provider, provider_ref, transfer_account_ref, paid_at, idempotency_key, receipt_no)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12, $13)
       RETURNING id`,
      [
        tenantId,
        branchId,
        invoiceId,
        paise,
        method,
        status,
        status === 'refunded' ? 'refunded' : 'held',
        gateway ? 'razorpay' : null,
        gateway ? `order_${prefix}${paymentNo}` : null,
        gateway ? `acc_${prefix}` : null,
        paidAt,
        `test:${paymentNo}`,
        gateway ? null : `${prefix}/R/${paymentNo}`,
      ],
    );
    return rows[0].id;
  };

  const inv = {
    // Unpaid, two heads, due soonest of the year's.
    q1: await invoice(students.asha, 'Q1', 1, [
      ['transport', 'Transport, first instalment', 300000],
      ['tuition', 'Tuition, first instalment', 1500000],
    ], { dueOn: '2026-06-30' }),
    // Part paid, by a payment that arrived; a pending checkout and a failed
    // attempt against it as well, neither of which is a receipt.
    q2: await invoice(students.asha, 'Q2', 2, [['tuition', 'Tuition, second instalment', 1600000]], {
      dueOn: '2026-09-30',
    }),
    // Paid in full at the counter.
    q3: await invoice(students.asha, 'Q3', 3, [['tuition', 'Tuition, third instalment', 1000000]], {
      dueOn: '2026-12-31',
    }),
    // Voided, with an office note a family is not sent.
    q4: await invoice(students.asha, 'Q4', 4, [['tuition', 'Tuition, late fee', 50000]], {
      dueOn: '2026-08-31',
    }),
    // A draft: not a bill yet.
    q5: await invoice(students.asha, 'Q5', 5, [['tuition', 'Tuition, fourth instalment', 1000000]], {
      status: 'draft',
      dueOn: '2027-03-31',
    }),
    // Last year's, paid and then refunded.
    old: await invoice(students.asha, 'OLD', 1, [['tuition', 'Tuition, 2025-26', 900000]], {
      dueOn: '2025-06-30',
      year: '2025-26',
    }),
    // Another family's.
    vikram: await invoice(students.vikram, 'V1', 1, [['tuition', 'Tuition, first instalment', 1500000]], {
      dueOn: '2026-06-30',
    }),
  };
  await owner.query(
    "UPDATE invoice SET status = 'void', void_reason = 'Raised twice by the office - see ticket 42' WHERE id = $1",
    [inv.q4],
  );

  const pay = {
    q2Part: await payment(inv.q2, 600000, 'succeeded', { paidAt: '2026-09-20T10:15:00Z' }),
    q2Pending: await payment(inv.q2, 1000000, 'pending'),
    q2Failed: await payment(inv.q2, 1000000, 'failed'),
    q3Cash: await payment(inv.q3, 1000000, 'succeeded', { method: 'cash', paidAt: '2026-10-01T05:00:00Z' }),
    oldRefunded: await payment(inv.old, 900000, 'refunded', { paidAt: '2025-06-10T08:00:00Z' }),
    vikram: await payment(inv.vikram, 1500000, 'succeeded', { paidAt: '2026-06-15T09:00:00Z' }),
  };

  return { tenantId, branchId, students, people, roles, inv, pay, prefix };
}

// ================================================================ a guardian

test('a parent lists their own child’s bills, newest due first, drafts left out', async () => {
  const { status, body } = await invoicesOf('ashaMum', school.students.asha);
  assert.equal(status, 200, JSON.stringify(body));

  assert.deepEqual(
    body.map((i) => i.number),
    ['Q3', 'Q2', 'Q4', 'Q1', 'OLD'].map((n) => `${school.prefix}-${n}`),
    'every year, newest due first, and never the draft',
  );
  assert.ok(body.every((i) => i.studentId === school.students.asha));
  assert.ok(!body.some((i) => i.id === school.inv.q5), 'a draft is not a bill yet');
  assert.ok(!body.some((i) => i.id === school.inv.vikram), 'and another family’s is not here');

  const byId = Object.fromEntries(body.map((i) => [i.id, i]));

  // Unpaid, two heads: the title follows the school's head order, not the alphabet.
  assert.deepEqual(byId[school.inv.q1], {
    id: school.inv.q1,
    studentId: school.students.asha,
    number: `${school.prefix}-Q1`,
    title: 'Tuition, first instalment + Transport, first instalment',
    academicYear: YEAR,
    instalmentNo: 1,
    issuedOn: '2026-06-01',
    dueOn: '2026-06-30',
    net: { paise: 1800000, display: '₹18,000' },
    paid: { paise: 0, display: '₹0' },
    owed: { paise: 1800000, display: '₹18,000' },
    status: 'issued',
    payable: true,
  });

  // Part paid: only the money that arrived counts, not the pending checkout.
  const q2 = byId[school.inv.q2];
  assert.equal(q2.status, 'part_paid');
  assert.deepEqual([q2.net.paise, q2.paid.paise, q2.owed.paise], [1600000, 600000, 1000000]);
  assert.equal(q2.payable, true);

  const q3 = byId[school.inv.q3];
  assert.equal(q3.status, 'paid');
  assert.equal(q3.owed.paise, 0);
  assert.equal(q3.payable, false);

  // Voided: shown, nothing owed, and the office's note does not travel.
  const q4 = byId[school.inv.q4];
  assert.equal(q4.status, 'void');
  assert.equal(q4.owed.paise, 0);
  assert.equal(q4.payable, false);
  assert.ok(!JSON.stringify(body).includes('ticket 42'), 'the void reason is the office’s');
});

test('one year at a time when asked', async () => {
  const { status, body } = await invoicesOf('ashaMum', school.students.asha, '2025-26');
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.map((i) => i.id), [school.inv.old]);

  const malformed = await invoicesOf('ashaMum', school.students.asha, 'last-year');
  assert.equal(malformed.status, 400);
});

test('a parent lists their own child’s receipts: money that arrived, and nothing else', async () => {
  const { status, body } = await receiptsOf('ashaMum', school.students.asha);
  assert.equal(status, 200, JSON.stringify(body));

  assert.deepEqual(
    body.map((r) => r.id),
    [school.pay.q3Cash, school.pay.q2Part, school.pay.oldRefunded],
    'newest first; the pending checkout and the failed attempt are not receipts',
  );

  assert.deepEqual(body[1], {
    id: school.pay.q2Part,
    invoiceId: school.inv.q2,
    invoiceNumber: `${school.prefix}-Q2`,
    invoiceTitle: 'Tuition, second instalment',
    amount: { paise: 600000, display: '₹6,000' },
    method: 'upi',
    status: 'succeeded',
    paidAt: '2026-09-20T10:15:00.000Z',
    reference: `order_${school.prefix}1`,
    // Paid online, numbered all the same (S4-API-136): the campus's series gave it one.
    receiptNo: 'RCT-MAIN/2627/00001',
  });

  // At the counter: no aggregator reference, the school's own receipt number.
  assert.equal(body[0].method, 'cash');
  assert.equal(body[0].reference, null);
  assert.ok(body[0].receiptNo);

  assert.equal(body[2].status, 'refunded');
});

test('a parent is refused another family’s child, in the one sentence, on both routes', async () => {
  for (const read of [invoicesOf, receiptsOf]) {
    const { status, body } = await read('ashaMum', school.students.vikram);
    assert.equal(status, 403);
    assert.equal(body.message, 'Not permitted for this student.');
  }
  // An id that names nobody gets the same answer, so a refusal says nothing
  // about whether a child attends.
  const nobody = await invoicesOf('ashaMum', randomUUID());
  assert.equal(nobody.status, 403);
  assert.equal(nobody.body.message, 'Not permitted for this student.');

  // And the other father reads his own, not Asha's.
  const own = await invoicesOf('vikramDad', school.students.vikram);
  assert.equal(own.status, 200);
  assert.deepEqual(own.body.map((i) => i.id), [school.inv.vikram]);
  assert.equal((await receiptsOf('vikramDad', school.students.asha)).status, 403);
});

test('the child must be named, and named as an id', async () => {
  assert.equal((await get('ashaMum', '/v1/finance/invoices')).status, 400);
  assert.equal((await get('ashaMum', '/v1/finance/receipts?studentId=asha')).status, 400);
  assert.equal((await get(null, `/v1/finance/invoices?studentId=${school.students.asha}`)).status, 401);
});

// ============================================== a pupil, a teacher, staff

test('a pupil holds no invoicing cell, so not even their own bills', async () => {
  // Asha reaches her own record (own_record), but the pupil preset has no
  // invoicing_payments: reach is not permission.
  for (const read of [invoicesOf, receiptsOf]) {
    assert.equal((await read('asha', school.students.asha)).status, 403);
  }
});

test('a class teacher reaches the child and holds no invoicing cell either', async () => {
  assert.equal((await invoicesOf('teacherA', school.students.asha)).status, 403);
});

test('the office and the principal read any child on their campus', async () => {
  for (const who of ['accounts', 'principal']) {
    const asha = await invoicesOf(who, school.students.asha);
    assert.equal(asha.status, 200, `${who}: ${JSON.stringify(asha.body)}`);
    assert.equal(asha.body.length, 5);
    const vikram = await receiptsOf(who, school.students.vikram);
    assert.equal(vikram.status, 200);
    assert.deepEqual(vikram.body.map((r) => r.id), [school.pay.vikram]);
  }
});

// ========================================================== another school

test('another school sees none of it: refused at the route, zero rows underneath', async () => {
  // The rival's principal reaches every child of their own school, and a
  // parent there is a guardian of their own Asha - neither reaches ours.
  for (const who of ['rival', 'rivalMum']) {
    for (const read of [invoicesOf, receiptsOf]) {
      const { status, body } = await read(who, school.students.asha);
      assert.equal(status, 403, `${who}: ${JSON.stringify(body)}`);
    }
  }

  // Their own child's bills are theirs, and only theirs.
  const theirs = await invoicesOf('rivalMum', rival.students.asha);
  assert.equal(theirs.status, 200);
  assert.ok(theirs.body.length > 0);
  assert.ok(theirs.body.every((i) => i.number.startsWith(`${rival.prefix}-`)));

  // Underneath the guard: the service itself, asked under the rival's tenant
  // for our child, finds nothing. Row level security is the floor, not the
  // route's check.
  const { StudentFeesService } = await import('../dist/finance/student-fees.service.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const fees = new StudentFeesService(new DatabaseService());
  assert.deepEqual(await fees.invoices(rival.tenantId, { studentId: school.students.asha }), []);
  assert.deepEqual(await fees.receipts(rival.tenantId, { studentId: school.students.asha }), []);
  // And the same call under our own tenant does find them, so the empty
  // answer above is the tenant's doing and not a broken query.
  assert.equal((await fees.invoices(school.tenantId, { studentId: school.students.asha })).length, 5);
});

test('reading writes nothing', async () => {
  const count = async () =>
    Number(
      (await owner.query('SELECT count(*) FROM audit_event WHERE tenant_id = $1', [school.tenantId]))
        .rows[0].count,
    );
  const before = await count();
  await invoicesOf('ashaMum', school.students.asha);
  await receiptsOf('ashaMum', school.students.asha);
  assert.equal(await count(), before);
});
