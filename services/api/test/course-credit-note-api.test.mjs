import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A GST credit note for every refunded in-school course sale (S2-PAY-17,
 * 0118), against the real application.
 *
 * 0110 reversed a network sale's tax invoice with the seller's credit note.
 * A school's own sale to its families - for a learner, a child, a section or
 * a class - is the same supply on the same kind of invoice, and its refund
 * owes the same document. What must never happen:
 *
 * - a taxable sale refunded with its tax invoice left standing;
 * - two notes for one refund: a second press, two at once, the aggregator's
 *   notice replayed after the school's own refund;
 * - a note for money that did not go back, or went back only in part;
 * - a "credit note" against an exempt sale's bill of supply, which charged no
 *   tax to reverse;
 * - a note that disagrees with its invoice;
 * - any of it unaudited, or visible from another school.
 *
 * Razorpay is a fake HTTP server on a loopback port, as in
 * course-purchases-api.test.mjs.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_cn_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const YEAR = '2026-27';
const SCHOOL_GSTIN = '33AAATG0001A1ZZ';

let owner;
let app;
let base;
let fake;
let school;
let rival;
const token = {};
const stub = { refunds: [], refuseRefund: false };

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const url = request.url ?? '';
      response.setHeader('content-type', 'application/json');
      if (request.method === 'POST' && url === '/orders') {
        const sent = JSON.parse(body);
        response.end(
          JSON.stringify({
            id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
            amount: sent.amount,
            currency: 'INR',
            receipt: sent.receipt,
            status: 'created',
          }),
        );
        return;
      }
      const refund = /^\/payments\/([^/]+)\/refund$/.exec(url);
      if (request.method === 'POST' && refund) {
        if (stub.refuseRefund) {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: { description: 'Refund refused' } }));
          return;
        }
        const sent = JSON.parse(body);
        const made = {
          id: `rfnd_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
          payment_id: refund[1],
          amount: sent.amount,
          status: 'processed',
        };
        stub.refunds.push(made);
        response.end(JSON.stringify(made));
        return;
      }
      response.statusCode = 404;
      response.end(JSON.stringify({ error: { description: 'no such thing' } }));
    });
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));

  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  school = await buildSchool('cn-school', 'cn.example');
  rival = await buildSchool('cn-rival', 'cn-rival.example');
  for (const s of [school, rival]) {
    await owner.query("UPDATE tenant SET gstin = $2, state_code = '33' WHERE id = $1", [s.tenantId, SCHOOL_GSTIN]);
  }

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'creator', 'coordinator', 'parent', 'learner']) {
    token[who] = await signIn('cn-school', `${who}@cn.example`);
  }
  token.rival = await signIn('cn-rival', 'principal@cn-rival.example');

  // The school prices its course at 18%, and a second course exempt.
  for (const [course, gstRateBp] of [
    [school.paidCourse, 1800],
    [school.exemptCourse, 0],
  ]) {
    const listed = await put('principal', `learning/courses/${course}/listing`, {
      pricePaise: 49900,
      gstRateBp,
      hsnSac: '999293',
      creatorUserId: school.people.creator,
      creatorShareBp: 7000,
    });
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  await new Promise((resolve) => fake?.close(resolve));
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

const call = async (who, method, path, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (who, path) => call(who, 'GET', path);
const post = (who, path, body) => call(who, 'POST', path, body);
const put = (who, path, body) => call(who, 'PUT', path, body);

const webhook = async (event) => {
  const raw = JSON.stringify(event);
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature },
    body: raw,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const paymentEvent = (event, orderId, amount, extra = {}) => ({
  event,
  payload: {
    payment: {
      entity: {
        id: extra.id ?? `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
        order_id: orderId,
        amount,
        status: event === 'payment.captured' ? 'captured' : 'refunded',
        method: 'upi',
        ...extra,
      },
    },
  },
});

const events = async (tenantId, action) =>
  (
    await owner.query(
      `SELECT action, entity_id, actor_user_id, actor_label, summary, reason, after, txid
         FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
      [tenantId, action],
    )
  ).rows;

const orderRow = async (id) => (await owner.query('SELECT * FROM course_order WHERE id = $1', [id])).rows[0];
const notesOf = async (orderId) =>
  (await owner.query('SELECT * FROM course_credit_note WHERE order_id = $1', [orderId])).rows;
const creditSeriesNext = async (tenantId) =>
  (
    await owner.query(
      "SELECT coalesce(max(next_number), 0) AS n FROM invoice_series WHERE tenant_id = $1 AND supply = 'credit_note'",
      [tenantId],
    )
  ).rows[0].n;

async function buyAndCapture(who, path, body) {
  const opened = await post(who, path, body);
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const hook = await webhook(paymentEvent('payment.captured', opened.body.orderId, opened.body.amountPaise));
  assert.equal(hook.body?.status, 'applied', JSON.stringify(hook.body));
  return opened.body;
}

const refund = (purchaseId, reason = 'Bought for the wrong child') =>
  post('principal', `learning/purchases/${purchaseId}/refund`, { reason });

async function buildSchool(slug, domain) {
  const tenantId = (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]))
    .rows[0].id;
  const branchId = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [
      tenantId,
    ])
  ).rows[0].id;
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [tenantId, `acc_${slug.replaceAll('-', '_')}`],
  );
  const classId = (
    await owner.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
      [tenantId, branchId, YEAR],
    )
  ).rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const people = {};
  for (const key of ['principal', 'creator', 'coordinator', 'parent', 'learner']) {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    people[key] = rows[0].id;
  }

  const section = {};
  for (const [name, teacher] of [
    ['A', people.creator],
    ['C', people.coordinator],
  ]) {
    section[name] = (
      await owner.query(
        `INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id`,
        [tenantId, classId, name, teacher],
      )
    ).rows[0].id;
  }
  const student = async (name, no, sectionId) =>
    (
      await owner.query(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
        [tenantId, branchId, no, name, sectionId],
      )
    ).rows[0].id;
  const students = {
    asha: await student('Asha Menon', 'ADM-1', section.A),
    c1: await student('Chitra One', 'ADM-2', section.C),
    c2: await student('Chitra Two', 'ADM-3', section.C),
  };
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')`,
    [tenantId, students.asha, people.parent],
  );

  const role = async (key, cells) => {
    const id = (
      await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, key])
    ).rows[0].id;
    for (const [module, level] of cells) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)`,
        [tenantId, id, module, level],
      );
    }
    return id;
  };
  const roles = {
    principal: await role('principal', [
      ['smart_lms', 'A'],
      ['course_purchases', 'W'],
      ['invoicing_payments', 'A'],
      ['student_records', 'W'],
    ]),
    teacher: await role('class_teacher', [
      ['smart_lms', 'W'],
      ['course_purchases', 'W'],
      ['student_records', 'R'],
    ]),
    coordinator: await role('coordinator', [
      ['smart_lms', 'A'],
      ['course_purchases', 'W'],
      ['student_records', 'R'],
    ]),
    parent: await role('parent', [
      ['smart_lms', 'R'],
      ['course_purchases', 'W'],
      ['student_records', 'R'],
    ]),
  };
  const grant = (userId, roleId, branch, scope) =>
    owner.query(`INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)`, [
      tenantId,
      userId,
      roleId,
      branch,
      scope,
    ]);
  await grant(people.principal, roles.principal, null, null);
  await grant(people.creator, roles.teacher, branchId, { own_sections: true });
  await grant(people.coordinator, roles.coordinator, branchId, { own_sections: true });
  await grant(people.parent, roles.parent, null, { own_children: true });
  await grant(people.learner, roles.parent, null, { own_children: true });

  for (const [supply, prefix] of [
    ['taxable', 'TX'],
    ['exempt', 'BS'],
  ]) {
    await owner.query(
      `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
       VALUES ($1, $2, $3, app_financial_year(now()), $4)`,
      [tenantId, branchId, supply, prefix],
    );
  }

  const content = async (title, visibility) => {
    const id = (
      await owner.query(
        `INSERT INTO content_item
           (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
            visibility, school_review_state, school_reviewed_by, school_reviewed_at)
         VALUES ($1, $2, 'video', $3, $4, 'staff', $5, 600, $6, 'approved', $5, now()) RETURNING id`,
        [tenantId, branchId, title, classId, people.creator, visibility],
      )
    ).rows[0].id;
    await owner.query(`UPDATE content_item SET media_key = $2, media_content_type = 'video/mp4' WHERE id = $1`, [
      id,
      `${tenantId}/content/${id}/${randomUUID()}`,
    ]);
    return id;
  };
  const course = async (title, items) => {
    const id = (
      await owner.query(
        `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year, owner_user_id, status, published_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'published', now()) RETURNING id`,
        [tenantId, branchId, classId, title, YEAR, people.creator],
      )
    ).rows[0].id;
    let position = 0;
    for (const item of items) {
      position += 1;
      await owner.query(
        `INSERT INTO course_item (tenant_id, course_id, content_item_id, position) VALUES ($1, $2, $3, $4)`,
        [tenantId, id, item, position],
      );
    }
    return id;
  };
  const paidCourse = await course('Quadratics masterclass', [await content('Quadratics', 'premium')]);
  const exemptCourse = await course('Exam skills, exempt', [await content('Exam skills', 'premium')]);

  return { tenantId, branchId, classId, section, students, people, paidCourse, exemptCourse };
}

/** The note says what its invoice says, in the school's own series. */
async function assertNoteReverses(purchaseId, kind) {
  const order = await orderRow(purchaseId);
  assert.equal(order.kind, kind);
  assert.equal(order.status, 'refunded');
  const notes = await notesOf(purchaseId);
  assert.equal(notes.length, 1, `${kind}: one credit note`);
  const [note] = notes;
  assert.equal(note.tenant_id, school.tenantId);
  assert.equal(note.branch_id, order.branch_id);
  assert.equal(note.against_invoice_number, order.invoice_number);
  assert.match(order.invoice_number, /^TX\//);
  assert.match(note.number, /^CN\/\d{4}\/\d{5}$/);
  assert.equal(note.supplier_gstin, SCHOOL_GSTIN);
  assert.equal(note.place_of_supply, order.place_of_supply);
  assert.equal(note.gst_rate_bp, 1800);
  assert.equal(note.hsn_sac, order.hsn_sac);
  assert.equal(Number(note.price_paise), Number(order.price_paise));
  assert.equal(Number(note.tax_paise), Number(order.tax_paise));
  assert.equal(Number(note.total_paise), Number(order.total_paise));

  // Audited in the same transaction as the refund itself.
  const [refunded] = (await events(school.tenantId, 'course_order.refunded')).filter((e) => e.entity_id === purchaseId);
  const [issued] = (await events(school.tenantId, 'course_credit_note.issued')).filter((e) => e.entity_id === purchaseId);
  assert.ok(issued, `${kind}: the note is audited`);
  assert.equal(issued.txid, refunded.txid, `${kind}: in the refund's own transaction`);
  assert.equal(issued.after.creditNoteNumber, note.number);
  assert.equal(issued.after.againstInvoiceNumber, order.invoice_number);
  return note;
}

// ========================================================== every kind

test('a child’s purchase refunded by finance: a credit note against its tax invoice', async () => {
  const bought = await buyAndCapture('parent', 'learning/purchases', {
    courseId: school.paidCourse,
    studentId: school.students.asha,
  });
  const done = await refund(bought.purchaseId);
  assert.equal(done.status, 201, JSON.stringify(done.body));

  const note = await assertNoteReverses(bought.purchaseId, 'student');
  assert.match(note.number, /\/00001$/);
  assert.equal(note.reason, 'Bought for the wrong child');
  // The refund's own answer carries it, and so does the parent's purchase.
  assert.equal(done.body.creditNoteNumber, note.number);
  assert.ok(done.body.creditNoteIssuedOn);
  const theirs = await get('parent', `learning/purchases/${bought.purchaseId}`);
  assert.equal(theirs.body.creditNoteNumber, note.number);

  // The credit note series was opened for the campus, CN, this year.
  const series = (await owner.query('SELECT supply, prefix FROM invoice_series WHERE id = $1', [note.series_id]))
    .rows[0];
  assert.deepEqual(series, { supply: 'credit_note', prefix: 'CN' });
  school.childOrder = bought;
});

test('a double refund gives one note: again is a 409, and the aggregator’s replayed notice adds nothing', async () => {
  const before = await creditSeriesNext(school.tenantId);
  const again = await refund(school.childOrder.purchaseId, 'Once more');
  assert.equal(again.status, 409);

  const hook = await webhook(
    paymentEvent('payment.refunded', school.childOrder.orderId, school.childOrder.amountPaise, {
      amount_refunded: school.childOrder.amountPaise,
    }),
  );
  assert.equal(hook.body.status, 'ignored');

  assert.equal((await notesOf(school.childOrder.purchaseId)).length, 1);
  assert.equal(await creditSeriesNext(school.tenantId), before, 'no number was spent');
  assert.equal(
    (await events(school.tenantId, 'course_credit_note.issued')).filter((e) => e.entity_id === school.childOrder.purchaseId)
      .length,
    1,
  );
});

test('two presses at once are one refund and one note', async () => {
  const bought = await buyAndCapture('coordinator', 'learning/purchases/rooms', {
    courseId: school.paidCourse,
    sectionId: school.section.C,
  });
  const refundsBefore = stub.refunds.length;
  const both = await Promise.all([refund(bought.purchaseId), refund(bought.purchaseId)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  assert.equal(stub.refunds.length, refundsBefore + 1, 'the money went back once');

  const note = await assertNoteReverses(bought.purchaseId, 'section');
  assert.match(note.number, /\/00002$/);
});

test('a class purchase refunded: its note reverses every seat’s tax', async () => {
  const bought = await buyAndCapture('principal', 'learning/purchases/rooms', {
    courseId: school.paidCourse,
    classId: school.classId,
  });
  assert.equal(bought.seats, 3);
  assert.equal((await refund(bought.purchaseId, 'The school cancelled the programme')).status, 201);
  const note = await assertNoteReverses(bought.purchaseId, 'class');
  assert.equal(Number(note.price_paise), 3 * 49900);
});

test('a partial refund at the aggregator issues no note; the full refund then issues one', async () => {
  const bought = await buyAndCapture('learner', 'learning/purchases', { courseId: school.paidCourse });
  const before = await creditSeriesNext(school.tenantId);

  const partial = await webhook(
    paymentEvent('payment.refunded', bought.orderId, bought.amountPaise, { amount_refunded: 100 }),
  );
  assert.equal(partial.body.status, 'ignored');
  assert.equal((await orderRow(bought.purchaseId)).status, 'paid');
  assert.equal((await notesOf(bought.purchaseId)).length, 0, 'no note for money that went back only in part');
  assert.equal(await creditSeriesNext(school.tenantId), before);

  const full = await webhook(
    paymentEvent('payment.refunded', bought.orderId, bought.amountPaise, { amount_refunded: bought.amountPaise }),
  );
  assert.equal(full.body.status, 'applied');
  const note = await assertNoteReverses(bought.purchaseId, 'self');
  // The whole invoice is reversed, not the part that arrived first.
  assert.equal(Number(note.total_paise), bought.amountPaise);
  assert.equal(note.reason, 'Refunded at the payment aggregator');
  const [issued] = (await events(school.tenantId, 'course_credit_note.issued')).filter(
    (e) => e.entity_id === bought.purchaseId,
  );
  assert.equal(issued.actor_label, 'Razorpay webhook');
});

test('a refund the aggregator refuses issues no note', async () => {
  const bought = await buyAndCapture('learner', 'learning/purchases', { courseId: school.paidCourse });
  const before = await creditSeriesNext(school.tenantId);
  stub.refuseRefund = true;
  try {
    assert.equal((await refund(bought.purchaseId)).status, 502);
  } finally {
    stub.refuseRefund = false;
  }
  assert.equal((await notesOf(bought.purchaseId)).length, 0);
  assert.equal(await creditSeriesNext(school.tenantId), before);
  // Then it goes through, and the note takes the next number, with no gap.
  assert.equal((await refund(bought.purchaseId)).status, 201);
  const note = await assertNoteReverses(bought.purchaseId, 'self');
  assert.equal(note.serial, Number(before));
});

// ============================================================ exempt

test('an exempt sale refunded: no credit note against its bill of supply, and the trail says why', async () => {
  const bought = await buyAndCapture('learner', 'learning/purchases', { courseId: school.exemptCourse });
  const order = await orderRow(bought.purchaseId);
  assert.match(order.invoice_number, /^BS\//, 'billed on the exempt series');
  assert.equal(Number(order.tax_paise), 0);
  const before = await creditSeriesNext(school.tenantId);

  const done = await refund(bought.purchaseId, 'Course withdrawn by the school');
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.equal(done.body.status, 'refunded');
  assert.equal(done.body.creditNoteNumber, null);

  assert.equal((await notesOf(bought.purchaseId)).length, 0);
  assert.equal(await creditSeriesNext(school.tenantId), before, 'no credit note number spent');
  const [why] = (await events(school.tenantId, 'course_credit_note.not_required')).filter(
    (e) => e.entity_id === bought.purchaseId,
  );
  assert.ok(why, 'the refund records that no note was owed');
  assert.match(why.summary, /bill of supply/);
  const [refunded] = (await events(school.tenantId, 'course_order.refunded')).filter(
    (e) => e.entity_id === bought.purchaseId,
  );
  assert.equal(why.txid, refunded.txid);

  // And the database refuses one, whoever asks.
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    const series = (
      await owner.query("SELECT id FROM invoice_series WHERE tenant_id = $1 AND supply = 'credit_note'", [
        school.tenantId,
      ])
    ).rows[0].id;
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenantId]);
    await assert.rejects(
      appClient.query(
        `INSERT INTO course_credit_note
           (tenant_id, branch_id, order_id, series_id, serial, number, reason, against_invoice_number,
            against_invoiced_on, hsn_sac, gst_rate_bp, price_paise, tax_paise, total_paise)
         VALUES ($1, $2, $3, $4, 99, 'CN/X/99', 'Not owed', '', now()::date, '', 0, 1, 0, 1)`,
        [school.tenantId, school.branchId, bought.purchaseId, series],
      ),
      /bill of supply charges no tax/,
    );
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});

test('a paid, unrefunded in-school sale still gets no note', async () => {
  const bought = await buyAndCapture('learner', 'learning/purchases', { courseId: school.paidCourse });
  const series = (
    await owner.query("SELECT id FROM invoice_series WHERE tenant_id = $1 AND supply = 'credit_note'", [
      school.tenantId,
    ])
  ).rows[0].id;
  await assert.rejects(
    owner.query(
      `INSERT INTO course_credit_note
         (tenant_id, branch_id, order_id, series_id, serial, number, reason, against_invoice_number,
          against_invoiced_on, hsn_sac, gst_rate_bp, price_paise, tax_paise, total_paise)
       VALUES ($1, $2, $3, $4, 98, 'CN/X/98', 'Not refunded', '', now()::date, '', 0, 1, 0, 1)`,
      [school.tenantId, school.branchId, bought.purchaseId, series],
    ),
    /refunded, invoiced course sale/,
  );
});

// ======================================================== the read side

test('the seller’s sales list shows each note beside its invoice', async () => {
  const { status, body } = await get('principal', 'learning/sales');
  assert.equal(status, 200);
  const refunded = body.items.filter((s) => s.status === 'refunded');
  assert.ok(refunded.length >= 5);
  for (const sale of refunded) {
    const notes = await notesOf(sale.id);
    if (sale.gstRateBp > 0) {
      assert.equal(sale.creditNoteNumber, notes[0].number, `${sale.kind} sale`);
    } else {
      assert.equal(sale.creditNoteNumber, null);
    }
  }
  assert.ok(body.items.filter((s) => s.status === 'paid').every((s) => s.creditNoteNumber === null));

  // Gapless across every kind: 1..n in the one series.
  const { rows } = await owner.query(
    'SELECT serial FROM course_credit_note WHERE tenant_id = $1 ORDER BY serial',
    [school.tenantId],
  );
  assert.deepEqual(
    rows.map((r) => r.serial),
    rows.map((_, i) => i + 1),
  );
});

// ============================================================ isolation

test('another school sees none of these credit notes: zero rows underneath', async () => {
  const theirs = await get('rival', `learning/purchases/${school.childOrder.purchaseId}`);
  assert.equal(theirs.status, 404);
  const sales = await get('rival', 'learning/sales');
  assert.equal(sales.body.items.length, 0);

  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenantId]);
    const home = await appClient.query('SELECT count(*) FROM course_credit_note');
    assert.ok(Number(home.rows[0].count) >= 5, 'the notes are there at their own school');
    await appClient.query('ROLLBACK');

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [rival.tenantId]);
    const away = await appClient.query('SELECT count(*) FROM course_credit_note');
    assert.equal(Number(away.rows[0].count), 0, 'credit notes leaked across schools');
    const series = await appClient.query("SELECT count(*) FROM invoice_series WHERE supply = 'credit_note'");
    assert.equal(Number(series.rows[0].count), 0);
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});
