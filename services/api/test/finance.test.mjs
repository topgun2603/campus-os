import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The three finance endpoints.
 *
 * What is worth testing is not that they return numbers - it is that the
 * numbers describe the whole school rather than the page, that a voided
 * invoice is not a debt, and that a class teacher with the money module
 * granted sees their own class's arrears and not the school's. The last one
 * is the permission system and the scope system disagreeing in a way that
 * would look exactly like a working screen.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_fin_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
const token = {};
const id = {};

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

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacherA', 'nurse']) {
    token[who] = await signIn(`${who.toLowerCase()}@fin.example`);
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'fin-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const get = async (path, who) => {
  const response = await fetch(`${base}/v1/finance/${path}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('fin-school', 'Finance School') RETURNING id",
  );
  const tenantId = t.rows[0].id;
  id.tenant = tenantId;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  id.branch = b.rows[0].id;

  const b2 = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'NORTH', 'North') RETURNING id",
    [tenantId],
  );
  id.branch2 = b2.rows[0].id;

  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Grade 8', 8) RETURNING id`,
    [tenantId, id.branch, YEAR],
  );

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, `${key.toLowerCase()}@fin.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    teacherA: await user('teacherA'),
    nurse: await user('nurse'),
  };

  const section = {};
  for (const [letter, teacher] of [
    ['A', people.teacherA],
    ['B', null],
  ]) {
    const s = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, c.rows[0].id, letter, teacher],
    );
    section[letter] = s.rows[0].id;
  }

  let n = 0;
  const student = async (sectionId, branchId = id.branch) => {
    n += 1;
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
       VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
      [tenantId, branchId, `ADM-${n}`, `Child ${n}`, sectionId],
    );
    return rows[0].id;
  };

  id.inA = [await student(section.A), await student(section.A)];
  id.inB = [await student(section.B)];

  const head = await owner.query(
    `INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition')
     RETURNING id`,
    [tenantId],
  );

  let inv = 0;
  /**
   * An invoice built the way the schema intends, from a line and a payment.
   *
   * The first version of this fixture set gross_paise and paid_paise
   * directly and was wrong in a way worth keeping a note of:
   * invoice_recompute fires on every payment and rebuilds the invoice from
   * its lines, so an invoice with no lines was silently reset to zero and
   * marked paid the moment a payment touched it. The schema is right and
   * the fixture was lying - which is exactly the failure mode that makes a
   * fixture worse than no test.
   */
  const invoice = async (studentId, amount, paid, dueDaysAgo, status = 'issued') => {
    inv += 1;
    const { rows } = await owner.query(
      `INSERT INTO invoice
         (tenant_id, branch_id, student_id, number, academic_year, instalment_no,
          due_on, status, void_reason)
       VALUES ($1, $2, $3, $4, $5, $6, current_date - $7::int, $8, $9)
       RETURNING id`,
      [
        tenantId,
        id.branch,
        studentId,
        `INV-${inv}`,
        YEAR,
        inv,
        dueDaysAgo,
        status,
        status === 'void' ? 'raised in error' : null,
      ],
    );
    const invoiceId = rows[0].id;

    await owner.query(
      `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
       VALUES ($1, $2, $3, 'Tuition', $4)`,
      [tenantId, invoiceId, head.rows[0].id, amount],
    );

    if (paid > 0) {
      await owner.query(
        `INSERT INTO payment
           (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
            provider, provider_ref, paid_at, settled_at, idempotency_key)
         VALUES ($1, $2, $3, $4, 'upi', 'succeeded', 'settled', 'acme-pay', $5, now(), now(), $6)`,
        [tenantId, id.branch, invoiceId, paid, randomUUID(), randomUUID()],
      );
    }

    return invoiceId;
  };

  // Child 1 owes 40,000 paise across two invoices, the older 30 days overdue.
  await invoice(id.inA[0], 5000000, 4600000, 30);
  await invoice(id.inA[0], 1000000, 0, 5);
  // Child 2 has paid in full.
  await invoice(id.inA[1], 2000000, 2000000, 10);
  // Child 3, in the other section, owes a lot and is badly overdue.
  const owed = await invoice(id.inB[0], 8000000, 0, 90);
  id.owedInvoice = owed;

  /*
   * A voided invoice for a large amount.
   *
   * It must not appear in billed, in outstanding, or in the invoice count -
   * a voided invoice is one the school decided should not have existed, and
   * leaving it in makes the collection rate look worse than it is and the
   * arrears a debt nobody owes.
   */
  id.voidInvoice = await invoice(id.inA[1], 99000000, 0, 60, 'void');

  // Payments, for the settlement endpoint.
  /*
   * Two payments still in escrow, for the settlement endpoint.
   *
   * 'succeeded', not 'captured' - the schema's own vocabulary - and
   * payment_only_succeeded_settles refuses a settled payment that did not
   * succeed. Money cannot reach a school's account from a payment that
   * failed.
   *
   * They are deliberately against the void invoice, so they move the escrow
   * figures without changing what anybody is billed: a void invoice's
   * totals are left alone by invoice_recompute.
   */
  const pay = (amount, escrow) =>
    owner.query(
      `INSERT INTO payment
         (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
          provider, provider_ref, paid_at, idempotency_key)
       VALUES ($1, $2, $3, $4, 'upi', 'succeeded', $5, 'acme-pay', $6, now(), $7)`,
      [tenantId, id.branch, id.voidInvoice, amount, escrow, randomUUID(), randomUUID()],
    );
  await pay(2000000, 'held');
  await pay(1000000, 'held');
  /*
   * And two that never brought money in, which also sit in 'held': a cheque the
   * bank returned and a UPI payment still waiting on the gateway (S4-API-131).
   */
  for (const [amount, status] of [[700000, 'failed'], [400000, 'pending']]) {
    await owner.query(
      `INSERT INTO payment
         (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
          provider, provider_ref, paid_at, idempotency_key)
       VALUES ($1, $2, $3, $4, 'upi', $5, 'held', 'acme-pay', $6, now(), $7)`,
      [tenantId, id.branch, id.voidInvoice, amount, status, randomUUID(), randomUUID()],
    );
  }

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    return rows[0].id;
  };
  const roles = {
    principal: await role('principal'),
    class_teacher: await role('class_teacher'),
    nurse: await role('nurse'),
  };

  const cell = (roleId, module, level) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [tenantId, roleId, module, level],
    );

  await cell(roles.principal, 'student_records', 'W');
  await cell(roles.principal, 'invoicing_payments', 'A');

  /*
   * A class teacher who may see money.
   *
   * Unusual, and deliberately chosen: it is the case where the permission
   * says yes and the scope still has to say "only your class". A school
   * that grants the module to a teacher must not thereby hand them the
   * whole school's arrears.
   */
  await cell(roles.class_teacher, 'student_records', 'R');
  await cell(roles.class_teacher, 'invoicing_payments', 'R');

  // The nurse reads students and has no business with money at all.
  await cell(roles.nurse, 'student_records', 'R');

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, id.branch, { own_sections: true });
  await grant(people.nurse, roles.nurse, id.branch, null);
}

// ----------------------------------------------------------- collection

test('the fixture is what the tests below assume', async () => {
  // Written first because the arithmetic in the rest of this file is only
  // meaningful if the rows are what it thinks they are.
  const { rows } = await owner.query(
    `SELECT s.full_name, i.net_paise, i.paid_paise, i.status
       FROM invoice i JOIN student s ON s.id = i.student_id
      ORDER BY s.full_name, i.instalment_no`,
  );
  console.log('fixture invoices:', rows);

  const issued = rows.filter((r) => r.status !== 'void');
  assert.equal(issued.length, 4);
  assert.equal(
    issued.reduce((sum, r) => sum + Number(r.net_paise), 0),
    16000000,
  );
});

test('the collection summary adds up, and says so in paise', async () => {
  const { status, body } = await get('collection', 'principal');
  assert.equal(status, 200);

  // 50,00,000 + 10,00,000 + 20,00,000 + 80,00,000, and not the void one.
  assert.equal(body.billed.paise, 16000000);
  assert.equal(body.collected.paise, 6600000);
  assert.equal(body.outstanding.paise, 9400000);
  assert.equal(body.invoices, 4);
  assert.equal(body.academicYear, YEAR);
});

test('a voided invoice is not a debt', async () => {
  // 9,90,00,000 paise of voided invoice. If it were counted, billed would be
  // an order of magnitude larger and the collection rate would read as a
  // school in crisis.
  const { body } = await get('collection', 'principal');
  assert.ok(body.billed.paise < 99000000, 'the voided invoice is in the totals');
});

test('money is formatted the way India groups it', async () => {
  const { body } = await get('collection', 'principal');
  // ₹1,60,000 - lakh grouping, not ₹160,000. en-US grouping in a fee figure
  // reads as foreign software to the person checking it.
  assert.equal(body.billed.display, '₹1,60,000');
});

test('a school that has billed nothing has collected nothing, not everything', async () => {
  // 0/0 rendered as 100% is a school in perfect health on the day it opens.
  const { body } = await get('collection', 'principal', '');
  const empty = await get('collection?academicYear=2099-00', 'principal');
  assert.equal(empty.body.billed.paise, 0);
  assert.equal(empty.body.collectedPercent, 0);
  assert.ok(body.collectedPercent > 0);
});

test('the percentage is collected over billed, to one decimal', async () => {
  const { body } = await get('collection', 'principal');
  // 66,00,000 of 1,60,00,000.
  assert.equal(body.collectedPercent, 41.3);
});

// ---------------------------------------------------------- outstanding

test('who owes what, biggest first, grouped by child', async () => {
  const { status, body } = await get('outstanding', 'principal');
  assert.equal(status, 200);

  assert.equal(body.items.length, 2, 'the child who paid in full is listed as owing');
  assert.equal(body.items[0].outstanding.paise, 8000000);
  assert.equal(body.items[1].outstanding.paise, 1400000);
  // Two invoices behind, reported as one row for the family.
  assert.equal(body.items[1].invoices, 2);
});

test('the totals describe the result, not the page', async () => {
  /*
   * The student list makes this mistake impossible and money deserves the
   * same guarantee: a total assembled from the rows that fitted on a page
   * is a total of that page being displayed as a total of everything.
   */
  const { body } = await get('outstanding?pageSize=1', 'principal');
  assert.equal(body.items.length, 1);
  assert.equal(body.total, 2);
  assert.equal(body.totalOutstanding.paise, 9400000);
});

test('overdue days come from the oldest unpaid invoice', async () => {
  const { body } = await get('outstanding?sort=overdue', 'principal');
  // Ninety days, which is the one the clerk telephones about first.
  assert.equal(body.items[0].overdueDays, 90);
});

test('a child who owes nothing is absent, not a zero row', async () => {
  const { body } = await get('outstanding', 'principal');
  assert.ok(
    !body.items.some((r) => r.outstanding.paise === 0),
    'a settled family is listed as owing nothing rather than not listed',
  );
});

test('sorting is the server’s, and only on what it can order by', async () => {
  const byName = await get('outstanding?sort=name', 'principal');
  const names = byName.body.items.map((r) => r.studentName);
  assert.deepEqual(names, [...names].sort());

  // A column the API does not order by is refused rather than ignored.
  const bad = await get('outstanding?sort=whatever', 'principal');
  assert.equal(bad.status, 400);
});

// ------------------------------------------------------------ the scope

test('a class teacher sees their own class’s arrears, not the school’s', async () => {
  /*
   * The permission says yes and the scope still narrows it. This is the
   * case that would look exactly like a working screen while handing a
   * teacher every family's debt in the school.
   */
  const { status, body } = await get('outstanding', 'teacherA');
  assert.equal(status, 200);

  const ids = body.items.map((r) => r.studentId);
  assert.ok(ids.includes(id.inA[0]), 'the teacher cannot see their own pupil');
  assert.ok(!ids.includes(id.inB[0]), "another section's family is visible to this teacher");
  assert.equal(body.total, 1);
});

test('and their collection summary is their class too', async () => {
  const { body } = await get('collection', 'teacherA');
  // Only Child 1 and Child 2's invoices, not the 80,00,000 in section B.
  assert.equal(body.billed.paise, 8000000);
});

test('no money module is a refusal, not an empty list', async () => {
  // An empty list reads as "your school owes nothing". A 403 says the thing
  // that is actually true.
  for (const path of ['collection', 'outstanding', 'settlements']) {
    const { status } = await get(path, 'nurse');
    assert.equal(status, 403, `${path} answered ${status} for somebody with no access`);
  }
});

test('no token is a 401 on all three', async () => {
  for (const path of ['collection', 'outstanding', 'settlements']) {
    const { status } = await get(path, null);
    assert.equal(status, 401);
  }
});

// ---------------------------------------------------------- settlements

test('escrow is reported apart from settled, because they are different facts', async () => {
  const { status, body } = await get('settlements', 'principal');
  assert.equal(status, 200);

  // Collected from parents but not yet in the school's account: the two
  // 'held' payments. Settled is the money from the paid invoices, which the
  // fixture marks settled as it creates them.
  assert.equal(body.inEscrow.paise, 3000000);
  assert.equal(body.settled.paise, 6600000);

  const held = body.byState.find((r) => r.escrowState === 'held');
  assert.equal(held.payments, 2);
});

test('S4-API-131: a bounced or pending payment is not money in escrow', async () => {
  // The fixture also holds a failed 7,000 and a pending 4,000 in 'held'.
  const { body } = await get('settlements', 'principal');
  assert.equal(body.inEscrow.paise, 3000000, 'only the two payments that succeeded');
  const held = body.byState.find((r) => r.escrowState === 'held');
  assert.equal(held.payments, 2);
  assert.equal(held.amount.paise, 3000000);
});

test('the provider is reported from the data, not assumed', async () => {
  /*
   * DEC-02 is open - which aggregator, and what the split limits are. The
   * payment row carries a vendor-neutral provider name for that reason, and
   * this reports what is actually there.
   */
  const { body } = await get('settlements', 'principal');
  assert.equal(body.provider, 'acme-pay');
});

test('a campus filter narrows the settlement view', async () => {
  const other = await get(`settlements?branchId=${id.branch2}`, 'principal');
  assert.equal(other.body.inEscrow.paise, 0);
  assert.equal(other.body.settled.paise, 0);
  // And with no payments at all, no provider is claimed.
  assert.equal(other.body.provider, null);
});
