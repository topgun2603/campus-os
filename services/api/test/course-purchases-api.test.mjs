import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Courses that can be bought (S3-API-11), against the real application.
 *
 * Money and access, so the tests are about what must never happen:
 *
 * - a premium lesson playing for somebody who has not paid for it, or who
 *   was paid back;
 * - a webhook nobody signed being believed, or a replayed one granting or
 *   invoicing twice;
 * - a creator's share and the school's share that do not add up to the
 *   paisa;
 * - a room bought for by somebody who does not reach it;
 * - one school's purchase or entitlement being visible from another;
 * - any of it happening without an audit row.
 *
 * Razorpay is a fake HTTP server on a loopback port, exactly as in
 * payments-api.test.mjs.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_buy_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const YEAR = '2026-27';
/*
 * The selling school's GSTIN: Tamil Nadu (33), a made-up trust's PAN, and the
 * check character the standard checksum calls for. Synthetic - it belongs to
 * nobody - but valid, because the database refuses one that is not.
 */
const SCHOOL_GSTIN = '33AAATG0001A1ZZ';

let owner;
let app;
let base;
let fake;
let school;
let rival;
let saleAmounts;
const token = {};

/** What the fake Razorpay will answer with next. */
const stub = {
  orders: [],
  refunds: [],
  refuseRefund: false,
  transfers: [],
  calls: [],
  // When set, an order is never answered (S2-PAY-06).
  hangOrders: false,
};
/** Order requests the fake is holding open. */
const hung = new Set();

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const url = request.url ?? '';
      stub.calls.push({ method: request.method, url, body });
      response.setHeader('content-type', 'application/json');

      if (request.method === 'POST' && url === '/orders' && stub.hangOrders) {
        hung.add(response);
        response.on('close', () => hung.delete(response));
        return;
      }
      if (request.method === 'POST' && url === '/orders') {
        const sent = JSON.parse(body);
        const order = {
          id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
          amount: sent.amount,
          currency: 'INR',
          receipt: sent.receipt,
          status: 'created',
        };
        // What was asked for is kept beside what was answered, for the
        // assertions about where the money goes.
        stub.orders.push({ ...order, transfers: sent.transfers });
        response.end(JSON.stringify(order));
        return;
      }

      const refund = /^\/payments\/([^/]+)\/refund$/.exec(url);
      if (request.method === 'POST' && refund) {
        if (stub.refuseRefund) {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: { description: 'The payment has been fully refunded already' } }));
          return;
        }
        const sent = JSON.parse(body);
        const made = {
          id: `rfnd_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
          payment_id: refund[1],
          amount: sent.amount,
          status: 'processed',
        };
        stub.refunds.push({ ...made, reverse_all: sent.reverse_all });
        response.end(JSON.stringify(made));
        return;
      }

      if (request.method === 'GET' && url.startsWith('/transfers?')) {
        // Route's transfer list: one page, filtered by settlement when asked.
        const query = new URLSearchParams(url.slice('/transfers?'.length));
        const settlement = query.get('recipient_settlement_id');
        const items = Number(query.get('skip') ?? 0) > 0
          ? []
          : stub.transfers.filter((t) => !settlement || t.recipient_settlement_id === settlement);
        response.end(JSON.stringify({ items }));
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

  school = await buildSchool('buy-school', 'buy.example');
  rival = await buildSchool('rival-buy', 'rival-buy.example');
  // Registered for GST, so its taxable sales can be invoiced (S3-API-19).
  // The rival is not: nothing it does here is a sale.
  await owner.query("UPDATE tenant SET gstin = $2, state_code = '33' WHERE id = $1", [
    school.tenantId,
    SCHOOL_GSTIN,
  ]);

  ({ saleAmounts } = await import('../dist/payments/sale-split.js'));

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'creator', 'teacherB', 'coordinator', 'parent', 'learner']) {
    token[who] = await signIn('buy-school', `${who.toLowerCase()}@buy.example`);
  }
  token.rival = await signIn('rival-buy', 'principal@rival-buy.example');
});

test.after(async () => {
  for (const response of hung) response.destroy();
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

/** A webhook exactly as Razorpay sends one: raw bytes, signed. */
const webhook = async (event, { mangle = false } = {}) => {
  const raw = JSON.stringify(event);
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
  const flipped = `${signature.slice(0, -1)}${(Number.parseInt(signature.slice(-1), 16) ^ 1).toString(16)}`;
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': mangle ? flipped : signature },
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
        status: event === 'payment.captured' ? 'captured' : event === 'payment.failed' ? 'failed' : 'refunded',
        method: 'upi',
        ...extra,
      },
    },
  },
});

const events = async (tenantId, action) => {
  const { rows } = await owner.query(
    `SELECT action, entity_id, actor_user_id, actor_label, summary, reason, after
       FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
    [tenantId, action],
  );
  return rows;
};

const orderRow = async (id) =>
  (await owner.query('SELECT * FROM course_order WHERE id = $1', [id])).rows[0];

const liveEntitlements = async (orderId) =>
  Number(
    (
      await owner.query(
        "SELECT count(*) FROM course_entitlement WHERE order_id = $1 AND status = 'active'",
        [orderId],
      )
    ).rows[0].count,
  );

async function buildSchool(slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  // Onboarded with the aggregator, so a sale has a school to pay (S2-PAY-05).
  const linkedAccount = `acc_${slug.replaceAll('-', '_')}`;
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [tenantId, linkedAccount],
  );
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  const classId = c.rows[0].id;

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
  const people = {};
  for (const key of ['principal', 'creator', 'teacherB', 'coordinator', 'parent', 'learner']) {
    people[key] = await user(key);
  }

  const section = {};
  for (const [name, teacher] of [
    ['A', people.creator],
    ['B', people.teacherB],
  ]) {
    const s = await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, classId, name, teacher],
    );
    section[name] = s.rows[0].id;
  }
  // The coordinator is class teacher of C, so their own_sections reach is C
  // and not A or B - and not the class, which is all three.
  await owner.query(
    `INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, 'C', $3)`,
    [tenantId, classId, people.coordinator],
  );
  const sectionC = (
    await owner.query("SELECT id FROM section WHERE tenant_id = $1 AND name = 'C'", [tenantId])
  ).rows[0].id;
  section.C = sectionC;

  const student = async (name, no, sectionId, status = 'enrolled') =>
    (
      await owner.query(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, branchId, no, name, sectionId, status],
      )
    ).rows[0].id;
  const students = {
    asha: await student('Asha Menon', 'ADM-1', section.A),
    rohan: await student('Rohan Iyer', 'ADM-2', section.A),
    vikram: await student('Vikram Rao', 'ADM-3', section.B),
    c1: await student('Chitra One', 'ADM-4', section.C),
    c2: await student('Chitra Two', 'ADM-5', section.C),
    c3: await student('Chitra Three', 'ADM-6', section.C),
    // Left the school. Not a seat in any room.
    gone: await student('Gone Away', 'ADM-7', section.C, 'withdrawn'),
  };
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenantId, students.asha, people.parent],
  );

  const role = async (key, cells) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    for (const [module, level] of cells) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
         VALUES ($1, $2, $3, $4, NULL)`,
        [tenantId, rows[0].id, module, level],
      );
    }
    return rows[0].id;
  };
  const roles = {
    principal: await role('principal', [
      ['smart_lms', 'A'],
      // Starting a purchase is its own cell (S3-API-20); see
      // course-purchase-permission-api.test.mjs for who holds it.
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
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.creator, roles.teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.teacher, branchId, { own_sections: true });
  await grant(people.coordinator, roles.coordinator, branchId, { own_sections: true });
  await grant(people.parent, roles.parent, null, { own_children: true });
  // An open learner, as far as this tenant is concerned: R on the LMS and
  // nobody's guardian. They buy for themselves.
  await grant(people.learner, roles.parent, null, { own_children: true });

  // This year's taxable series, which a sale is refused without.
  await owner.query(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
     VALUES ($1, $2, 'taxable', app_financial_year(now()), 'TX')`,
    [tenantId, branchId],
  );

  // A premium lesson with media, a school lesson with media, and a published
  // course holding both.
  const content = async (title, visibility) => {
    const { rows } = await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
          visibility, school_review_state, school_reviewed_by, school_reviewed_at)
       VALUES ($1, $2, 'video', $3, $4, 'staff', $5, 600, $6, 'approved', $5, now())
       RETURNING id`,
      [tenantId, branchId, title, classId, people.creator, visibility],
    );
    const id = rows[0].id;
    await owner.query(
      `UPDATE content_item SET media_key = $2, media_content_type = 'video/mp4' WHERE id = $1`,
      [id, `${tenantId}/content/${id}/${randomUUID()}`],
    );
    return id;
  };
  const premium = await content('Quadratics, the full chapter', 'premium');
  const free = await content('Chapter 4 recap', 'school');

  const course = async (title, items) => {
    const { rows } = await owner.query(
      `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year, owner_user_id,
                           status, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'published', now()) RETURNING id`,
      [tenantId, branchId, classId, title, YEAR, people.creator],
    );
    let position = 0;
    for (const item of items) {
      position += 1;
      await owner.query(
        `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
         VALUES ($1, $2, $3, $4)`,
        [tenantId, rows[0].id, item, position],
      );
    }
    return rows[0].id;
  };
  const paidCourse = await course('Quadratics masterclass', [free, premium]);
  const freeCourse = await course('Recap only', [free]);

  return {
    tenantId,
    branchId,
    linkedAccount,
    classId,
    section,
    students,
    people,
    premium,
    free,
    paidCourse,
    freeCourse,
  };
}

const LISTING = (creatorUserId) => ({
  pricePaise: 49900,
  gstRateBp: 1800,
  hsnSac: '999293',
  creatorUserId,
  creatorShareBp: 7000,
});

/** Opens a purchase and captures it through a signed webhook. */
async function buyAndCapture(who, path, body) {
  const opened = await post(who, path, body);
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const captureId = `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const hook = await webhook(
    paymentEvent('payment.captured', opened.body.orderId, opened.body.amountPaise, { id: captureId }),
  );
  assert.equal(hook.status, 200);
  assert.equal(hook.body.status, 'applied');
  return { ...opened.body, captureId };
}

// ======================================================= the arithmetic

test('the split is exact to the paisa, and the leftover paisa is the school’s', () => {
  // ₹99.99 x 3 at 18%, a third to the creator: nothing divides.
  const odd = saleAmounts({ unitPricePaise: 9999, seats: 3, gstRateBp: 1800, creatorShareBp: 3333 });
  assert.equal(odd.pricePaise, 29997);
  assert.equal(odd.taxPaise, 5399); // 5399.46, rounded half up
  assert.equal(odd.totalPaise, 35396);
  assert.equal(odd.creatorPaise, 9998); // 9998.0001, floored
  assert.equal(odd.schoolPaise, 19999);

  // Half a paisa of tax rounds up.
  assert.equal(saleAmounts({ unitPricePaise: 25, seats: 1, gstRateBp: 1800, creatorShareBp: 0 }).taxPaise, 5);
  // One paisa, half to the creator: the creator gets nothing, the school the paisa.
  const one = saleAmounts({ unitPricePaise: 1, seats: 1, gstRateBp: 0, creatorShareBp: 5000 });
  assert.deepEqual([one.creatorPaise, one.schoolPaise], [0, 1]);

  // And for a thousand awkward sales, the two halves always meet.
  for (let i = 0; i < 1000; i += 1) {
    const terms = {
      unitPricePaise: 1 + Math.floor(Math.random() * 10_000_000),
      seats: 1 + Math.floor(Math.random() * 60),
      gstRateBp: Math.floor(Math.random() * 2801),
      creatorShareBp: Math.floor(Math.random() * 10_001),
    };
    const out = saleAmounts(terms);
    assert.equal(out.creatorPaise + out.schoolPaise, out.pricePaise, JSON.stringify(terms));
    assert.equal(out.totalPaise, out.pricePaise + out.taxPaise);
    assert.ok(Number.isInteger(out.creatorPaise) && out.creatorPaise >= 0);
    assert.equal(
      BigInt(out.creatorPaise),
      (BigInt(out.pricePaise) * BigInt(terms.creatorShareBp)) / 10000n,
    );
  }

  assert.throws(() => saleAmounts({ unitPricePaise: 0, seats: 1, gstRateBp: 0, creatorShareBp: 0 }));
  assert.throws(() => saleAmounts({ unitPricePaise: 10.5, seats: 1, gstRateBp: 0, creatorShareBp: 0 }));
});

// ========================================================== the listing

test('a teacher cannot put a price on a course; that is an approval', async () => {
  const { status } = await put('creator', `learning/courses/${school.paidCourse}/listing`, LISTING(school.people.creator));
  assert.equal(status, 403);
});

test('the creator must be somebody who authors here, not any user', async () => {
  const { status, body } = await put(
    'principal',
    `learning/courses/${school.paidCourse}/listing`,
    LISTING(school.people.parent),
  );
  assert.equal(status, 422, JSON.stringify(body));
  assert.match(body.message, /authors LMS content/);
});

test('a course with nothing premium in it cannot be sold', async () => {
  const { status, body } = await put(
    'principal',
    `learning/courses/${school.freeCourse}/listing`,
    LISTING(school.people.creator),
  );
  assert.equal(status, 422);
  assert.match(body.message, /premium/);
});

test('a principal prices the course, and the price is audited', async () => {
  const { status, body } = await put(
    'principal',
    `learning/courses/${school.paidCourse}/listing`,
    LISTING(school.people.creator),
  );
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.pricePaise, 49900);
  assert.equal(body.taxPaise, 8982);
  assert.equal(body.totalPaise, 58882);
  assert.equal(body.creatorName, 'creator');

  const [event] = await events(school.tenantId, 'course.listed');
  assert.ok(event, 'pricing a course is audited');
  assert.equal(event.actor_user_id, school.people.principal);
  assert.equal(event.after.creatorShareBp, 7000);

  // A parent can read the price, which is the course card.
  assert.equal((await get('parent', `learning/courses/${school.paidCourse}/listing`)).status, 200);
});

// ======================================================= the entitlement

test('no playback of a premium lesson without an entitlement', async () => {
  const refused = await get('parent', `learning/content/${school.premium}/playback`);
  assert.equal(refused.status, 402, JSON.stringify(refused.body));
  assert.match(refused.body.message, /paid course/);

  // The school's own lesson in the same course plays for everybody.
  assert.equal((await get('parent', `learning/content/${school.free}/playback`)).status, 200);
  // Authors and reviewers are not asked: they make and approve what is sold.
  assert.equal((await get('principal', `learning/content/${school.premium}/playback`)).status, 200);
  assert.equal((await get('creator', `learning/content/${school.premium}/playback`)).status, 200);
});

// ============================================================== buying

test('buying for somebody else’s child is refused by reach', async () => {
  // teacherB's section is B; Asha is in A.
  const { status } = await post('teacherB', 'learning/purchases', {
    courseId: school.paidCourse,
    studentId: school.students.asha,
  });
  assert.equal(status, 403);
});

test('a taxable sale is refused, before any money is asked for, by a school with no GSTIN', async () => {
  // As if the school had never registered. Restored at the end.
  await owner.query('UPDATE tenant SET gstin = NULL WHERE id = $1', [school.tenantId]);
  const ordersBefore = stub.orders.length;
  try {
    const { status, body } = await post('parent', 'learning/purchases', {
      courseId: school.paidCourse,
      studentId: school.students.asha,
    });
    assert.equal(status, 422, JSON.stringify(body));
    assert.match(body.message, /no GSTIN recorded/);

    // Refused rather than taken and invoiced incomplete: no order, no
    // payment row, and the aggregator was never asked.
    const { rows } = await owner.query(
      'SELECT count(*) FROM course_order WHERE tenant_id = $1',
      [school.tenantId],
    );
    assert.equal(Number(rows[0].count), 0);
    assert.equal(stub.orders.length, ordersBefore);
  } finally {
    await owner.query('UPDATE tenant SET gstin = $2 WHERE id = $1', [school.tenantId, SCHOOL_GSTIN]);
  }
});

test('a buyer’s state has to be a GST state code', async () => {
  for (const buyerStateCode of ['99', '25', 'KA', '029']) {
    const { status } = await post('parent', 'learning/purchases', {
      courseId: school.paidCourse,
      studentId: school.students.asha,
      buyerStateCode,
    });
    assert.equal(status, 400, buyerStateCode);
  }
});

test('a parent buys for their child: a pending order and nothing granted yet', async () => {
  const { status, body } = await post('parent', 'learning/purchases', {
    courseId: school.paidCourse,
    studentId: school.students.asha,
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.amountPaise, 58882);
  assert.equal(body.seats, 1);
  assert.equal(body.keyId, 'rzp_test_key');
  assert.ok(!JSON.stringify(body).includes('rzp_test_secret'));

  // The aggregator was asked for the listing's amount, not anything sent.
  const sent = stub.orders.find((o) => o.id === body.orderId);
  assert.equal(sent.amount, 58882);
  // And the whole of it - tax and the creator's share included - goes to
  // the school in one transfer. The creator is paid by the school, as a
  // ledger fact (ADR-0009); nothing is split at the aggregator.
  assert.deepEqual(
    sent.transfers.map((t) => [t.account, t.amount, t.on_hold]),
    [[school.linkedAccount, 58882, false]],
  );

  const order = await orderRow(body.purchaseId);
  assert.equal(order.status, 'pending');
  assert.equal(order.split_state, 'none');
  assert.equal(order.invoice_number, null);
  assert.equal(Number(order.creator_paise) + Number(order.school_paise), 49900);
  assert.equal(await liveEntitlements(body.purchaseId), 0);

  // Paying is not playing until the aggregator says so.
  assert.equal((await get('parent', `learning/content/${school.premium}/playback`)).status, 402);

  assert.equal((await events(school.tenantId, 'course_order.opened')).length, 1);
  school.ashaOrder = body;
});

test('a double tap is one order, not two', async () => {
  const again = await post('parent', 'learning/purchases', {
    courseId: school.paidCourse,
    studentId: school.students.asha,
  });
  assert.equal(again.status, 201);
  assert.equal(again.body.purchaseId, school.ashaOrder.purchaseId);
  assert.equal(again.body.orderId, school.ashaOrder.orderId);
});

test('a webhook with a bad signature is refused and changes nothing', async () => {
  const { status } = await webhook(
    paymentEvent('payment.captured', school.ashaOrder.orderId, school.ashaOrder.amountPaise),
    { mangle: true },
  );
  assert.equal(status, 401);
  assert.equal((await orderRow(school.ashaOrder.purchaseId)).status, 'pending');
  assert.equal(await liveEntitlements(school.ashaOrder.purchaseId), 0);
});

test('a capture for the wrong amount grants nothing', async () => {
  const { body } = await webhook(
    paymentEvent('payment.captured', school.ashaOrder.orderId, school.ashaOrder.amountPaise - 1),
  );
  assert.equal(body.status, 'ignored');
  assert.equal((await orderRow(school.ashaOrder.purchaseId)).status, 'pending');
  assert.equal(await liveEntitlements(school.ashaOrder.purchaseId), 0);
});

test('the signed capture pays the order, numbers the invoice and grants the seat', async () => {
  school.ashaCapture = `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const { status, body } = await webhook(
    paymentEvent('payment.captured', school.ashaOrder.orderId, school.ashaOrder.amountPaise, {
      id: school.ashaCapture,
    }),
  );
  assert.equal(status, 200);
  assert.equal(body.status, 'applied');

  const order = await orderRow(school.ashaOrder.purchaseId);
  assert.equal(order.status, 'paid');
  assert.equal(order.split_state, 'held');
  assert.match(order.invoice_number, /^TX\/\d{4}\/00001$/);
  assert.ok(order.invoice_number.length <= 16);
  assert.equal(await liveEntitlements(school.ashaOrder.purchaseId), 1);

  // And now it plays, for the guardian of the child who holds it.
  const grant = await get('parent', `learning/content/${school.premium}/playback`);
  assert.equal(grant.status, 200, JSON.stringify(grant.body));

  const paid = await events(school.tenantId, 'course_order.paid');
  assert.equal(paid.length, 1);
  assert.equal(paid[0].actor_label, 'Razorpay webhook');
  assert.equal(paid[0].after.creatorPaise, 34930);
  assert.equal(paid[0].after.schoolPaise, 14970);
  assert.equal((await events(school.tenantId, 'course_entitlement.granted')).length, 1);

  const purchase = await get('parent', `learning/purchases/${school.ashaOrder.purchaseId}`);
  assert.equal(purchase.body.status, 'paid');
  assert.equal(purchase.body.invoiceNumber, order.invoice_number);

  // The tax invoice names its supplier and its place of supply (S3-API-19).
  // The parent gave no state, so the supply is made where the campus is -
  // Tamil Nadu, the school's own - and it is not inter-state.
  assert.equal(order.supplier_gstin, SCHOOL_GSTIN);
  assert.equal(order.place_of_supply, '33');
  assert.equal(purchase.body.supplierGstin, SCHOOL_GSTIN);
  assert.equal(purchase.body.placeOfSupply, '33');
  assert.equal(purchase.body.placeOfSupplyState, 'Tamil Nadu');
  assert.equal(purchase.body.interState, false);
  assert.equal(paid[0].after.supplierGstin, SCHOOL_GSTIN);
  assert.equal(paid[0].after.placeOfSupply, '33');
  const [opened] = await events(school.tenantId, 'course_order.opened');
  assert.equal(opened.after.placeOfSupplyFrom, 'campus');

  const held = await get('parent', 'learning/entitlements');
  assert.equal(held.body.length, 1);
  assert.equal(held.body[0].studentName, 'Asha Menon');
});

test('a replayed capture grants nothing twice and numbers no second invoice', async () => {
  const { rows: before } = await owner.query(
    'SELECT next_number FROM invoice_series WHERE tenant_id = $1',
    [school.tenantId],
  );
  const { body } = await webhook(
    paymentEvent('payment.captured', school.ashaOrder.orderId, school.ashaOrder.amountPaise, {
      id: school.ashaCapture,
    }),
  );
  assert.equal(body.status, 'ignored');

  const { rows: after } = await owner.query(
    'SELECT next_number FROM invoice_series WHERE tenant_id = $1',
    [school.tenantId],
  );
  assert.equal(after[0].next_number, before[0].next_number);
  assert.equal(await liveEntitlements(school.ashaOrder.purchaseId), 1);
  assert.equal((await events(school.tenantId, 'course_order.paid')).length, 1);
  assert.equal((await events(school.tenantId, 'payment.capture_replayed')).length, 1);
});

test('buying a seat that is already held is refused', async () => {
  const { status } = await post('parent', 'learning/purchases', {
    courseId: school.paidCourse,
    studentId: school.students.asha,
  });
  assert.equal(status, 409);
});

test('a failed payment grants nothing and the lesson stays locked', async () => {
  const opened = await post('learner', 'learning/purchases', { courseId: school.paidCourse });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));

  const { body } = await webhook(paymentEvent('payment.failed', opened.body.orderId, opened.body.amountPaise, {
    error_description: 'Payment declined by the bank',
  }));
  assert.equal(body.status, 'applied');

  const order = await orderRow(opened.body.purchaseId);
  assert.equal(order.status, 'failed');
  assert.equal(order.split_state, 'none');
  assert.equal(order.invoice_number, null);
  assert.equal(await liveEntitlements(opened.body.purchaseId), 0);
  assert.equal((await get('learner', `learning/content/${school.premium}/playback`)).status, 402);
  assert.equal((await events(school.tenantId, 'course_order.failed')).length, 1);

  school.learnerOrder = opened.body;
});

test('a retried attempt that succeeds after a failure is honoured: the money arrived', async () => {
  const { body } = await webhook(
    paymentEvent('payment.captured', school.learnerOrder.orderId, school.learnerOrder.amountPaise),
  );
  // The payment row was marked failed by the first attempt, and a capture
  // on a failed row is still a capture.
  assert.equal(body.status, 'applied');
  const order = await orderRow(school.learnerOrder.purchaseId);
  assert.equal(order.status, 'paid');
  assert.match(order.invoice_number, /\/00002$/);
  // A self purchase is held by the user, which is what an open learner has.
  assert.equal((await get('learner', `learning/content/${school.premium}/playback`)).status, 200);
});

test('an inter-state sale: the buyer’s state is the place of supply, under the school’s GSTIN', async () => {
  // A buyer in Karnataka, a school registered in Tamil Nadu.
  const bought = await buyAndCapture('teacherB', 'learning/purchases', {
    courseId: school.paidCourse,
    buyerStateCode: '29',
  });

  const order = await orderRow(bought.purchaseId);
  assert.equal(order.status, 'paid');
  assert.ok(order.invoice_number);
  assert.equal(order.supplier_gstin, SCHOOL_GSTIN);
  assert.equal(order.place_of_supply, '29');

  const purchase = await get('teacherB', `learning/purchases/${bought.purchaseId}`);
  assert.equal(purchase.status, 200);
  assert.equal(purchase.body.placeOfSupply, '29');
  assert.equal(purchase.body.placeOfSupplyState, 'Karnataka');
  assert.equal(purchase.body.interState, true);
  // The tax is the tax: where it is supplied changes which tax, not how much.
  assert.equal(purchase.body.taxPaise, 8982);

  const opened = (await events(school.tenantId, 'course_order.opened')).find(
    (e) => e.entity_id === bought.purchaseId,
  );
  assert.equal(opened.after.placeOfSupply, '29');
  assert.equal(opened.after.placeOfSupplyFrom, 'buyer');
});

test('an issued invoice’s supplier and place of supply cannot be edited afterwards', async () => {
  await assert.rejects(
    owner.query("UPDATE course_order SET place_of_supply = '29' WHERE id = $1", [
      school.ashaOrder.purchaseId,
    ]),
    /supplier GSTIN and place of supply are fixed/,
  );
  await assert.rejects(
    owner.query('UPDATE course_order SET supplier_gstin = NULL WHERE id = $1', [
      school.ashaOrder.purchaseId,
    ]),
    /are fixed/,
  );
});

// ============================================================== refunds

test('a refund the aggregator refuses changes nothing', async () => {
  stub.refuseRefund = true;
  try {
    const { status, body } = await post(
      'principal',
      `learning/purchases/${school.ashaOrder.purchaseId}/refund`,
      { reason: 'Bought twice by mistake' },
    );
    assert.equal(status, 502, JSON.stringify(body));
  } finally {
    stub.refuseRefund = false;
  }
  assert.equal((await orderRow(school.ashaOrder.purchaseId)).status, 'paid');
  assert.equal(await liveEntitlements(school.ashaOrder.purchaseId), 1);
  assert.equal((await events(school.tenantId, 'course_order.refunded')).length, 0);
});

test('only finance can refund', async () => {
  const { status } = await post('parent', `learning/purchases/${school.ashaOrder.purchaseId}/refund`, {
    reason: 'I would like my money back',
  });
  assert.equal(status, 403);
});

test('a refund returns the whole amount, revokes the seat and reverses the split', async () => {
  const { status, body } = await post(
    'principal',
    `learning/purchases/${school.ashaOrder.purchaseId}/refund`,
    { reason: 'Bought for the wrong child' },
  );
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.status, 'refunded');
  assert.equal(body.refundReason, 'Bought for the wrong child');

  // Against the captured attempt, for the whole amount, and taken back from
  // the school's linked account it was transferred to - not paid out of the
  // platform's balance while the school keeps the fee.
  const made = stub.refunds.at(-1);
  assert.equal(made.payment_id, school.ashaCapture);
  assert.equal(made.amount, 58882);
  assert.equal(made.reverse_all, 1);
  const [refundedPayment] = (await events(school.tenantId, 'payment.refunded')).slice(-1);
  assert.equal(refundedPayment.after.transferReversedFrom, school.linkedAccount);

  const order = await orderRow(school.ashaOrder.purchaseId);
  assert.equal(order.split_state, 'reversed');
  assert.equal(order.provider_refund_ref, made.id);
  // The invoice is kept: a refund is a credit against it, not an erasure.
  assert.match(order.invoice_number, /00001$/);
  assert.equal(await liveEntitlements(school.ashaOrder.purchaseId), 0);

  const { rows } = await owner.query(
    'SELECT status, escrow_state FROM payment WHERE course_order_id = $1',
    [school.ashaOrder.purchaseId],
  );
  assert.deepEqual(rows[0], { status: 'refunded', escrow_state: 'refunded' });

  // The lesson locks again.
  assert.equal((await get('parent', `learning/content/${school.premium}/playback`)).status, 402);

  const [refunded] = await events(school.tenantId, 'course_order.refunded');
  assert.equal(refunded.actor_user_id, school.people.principal);
  assert.equal(refunded.reason, 'Bought for the wrong child');
  assert.equal(refunded.after.creatorPaiseReversed, 34930);
  assert.equal((await events(school.tenantId, 'course_entitlement.revoked')).length, 1);
  assert.equal((await events(school.tenantId, 'payment.refunded')).length, 1);
});

test('a refunded order cannot be refunded again, and a late capture does not revive it', async () => {
  const again = await post('principal', `learning/purchases/${school.ashaOrder.purchaseId}/refund`, {
    reason: 'Once more',
  });
  assert.equal(again.status, 409);

  const { body } = await webhook(
    paymentEvent('payment.captured', school.ashaOrder.orderId, school.ashaOrder.amountPaise, {
      id: school.ashaCapture,
    }),
  );
  assert.equal(body.status, 'ignored');
  const { rows } = await owner.query('SELECT status FROM payment WHERE course_order_id = $1', [
    school.ashaOrder.purchaseId,
  ]);
  assert.equal(rows[0].status, 'refunded');
  assert.equal(await liveEntitlements(school.ashaOrder.purchaseId), 0);
});

test('a refund made at the aggregator’s dashboard also takes the seat back', async () => {
  // The learner's order, paid above.
  assert.equal(await liveEntitlements(school.learnerOrder.purchaseId), 1);

  // A partial refund is recorded and takes nothing.
  const partial = await webhook(
    paymentEvent('payment.refunded', school.learnerOrder.orderId, school.learnerOrder.amountPaise, {
      amount_refunded: 100,
    }),
  );
  assert.equal(partial.body.status, 'ignored');
  assert.equal(await liveEntitlements(school.learnerOrder.purchaseId), 1);

  const full = await webhook(
    paymentEvent('payment.refunded', school.learnerOrder.orderId, school.learnerOrder.amountPaise, {
      amount_refunded: school.learnerOrder.amountPaise,
    }),
  );
  assert.equal(full.body.status, 'applied');
  assert.equal((await orderRow(school.learnerOrder.purchaseId)).status, 'refunded');
  assert.equal(await liveEntitlements(school.learnerOrder.purchaseId), 0);
  assert.equal((await get('learner', `learning/content/${school.premium}/playback`)).status, 402);

  // And replayed, it is a no-op.
  const replay = await webhook(
    paymentEvent('payment.refunded', school.learnerOrder.orderId, school.learnerOrder.amountPaise, {
      amount_refunded: school.learnerOrder.amountPaise,
    }),
  );
  assert.equal(replay.body.status, 'ignored');
});

// ============================================================ rooms

test('buying for a room needs A on the LMS', async () => {
  const { status } = await post('teacherB', 'learning/purchases/rooms', {
    courseId: school.paidCourse,
    sectionId: school.section.B,
  });
  assert.equal(status, 403);
});

test('a coordinator can buy for the section they reach and not for one they do not', async () => {
  const theirs = await post('coordinator', 'learning/purchases/rooms', {
    courseId: school.paidCourse,
    sectionId: school.section.A,
  });
  assert.equal(theirs.status, 403, JSON.stringify(theirs.body));

  // A class is every section in it, and they do not reach them all.
  const wholeClass = await post('coordinator', 'learning/purchases/rooms', {
    courseId: school.paidCourse,
    classId: school.classId,
  });
  assert.equal(wholeClass.status, 403);

  const neither = await post('coordinator', 'learning/purchases/rooms', { courseId: school.paidCourse });
  assert.equal(neither.status, 400);
});

test('a room purchase is a seat per child on the day, exact to the paisa', async () => {
  const bought = await buyAndCapture('coordinator', 'learning/purchases/rooms', {
    courseId: school.paidCourse,
    sectionId: school.section.C,
  });
  // Three enrolled children; the withdrawn one is not a seat.
  assert.equal(bought.seats, 3);
  const expected = saleAmounts({ unitPricePaise: 49900, seats: 3, gstRateBp: 1800, creatorShareBp: 7000 });
  assert.equal(bought.amountPaise, expected.totalPaise);

  const order = await orderRow(bought.purchaseId);
  assert.equal(order.kind, 'section');
  assert.equal(Number(order.price_paise), 149700);
  assert.equal(Number(order.creator_paise), 104790);
  assert.equal(Number(order.school_paise), 44910);
  assert.equal(Number(order.creator_paise) + Number(order.school_paise), Number(order.price_paise));
  assert.equal(await liveEntitlements(bought.purchaseId), 3);

  const { rows } = await owner.query(
    "SELECT student_id FROM course_entitlement WHERE order_id = $1 AND status = 'active'",
    [bought.purchaseId],
  );
  assert.ok(!rows.some((r) => r.student_id === school.students.gone));
  school.roomOrder = bought;
});

test('a principal buying for the class pays only for children who do not already have it', async () => {
  const opened = await post('principal', 'learning/purchases/rooms', {
    courseId: school.paidCourse,
    classId: school.classId,
  });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  // Asha, Rohan and Vikram. Section C's three already hold it; Asha's seat
  // was refunded and so is not held.
  assert.equal(opened.body.seats, 3);
});

test('a school whose linked account is suspended cannot sell, and nothing is left behind', async () => {
  const count = async () =>
    Number(
      (await owner.query('SELECT count(*) FROM course_order WHERE tenant_id = $1', [school.tenantId]))
        .rows[0].count,
    );
  const before = await count();
  const ordersBefore = stub.orders.length;
  await owner.query("UPDATE payout_account SET status = 'suspended' WHERE tenant_id = $1", [
    school.tenantId,
  ]);
  try {
    const refused = await post('learner', 'learning/purchases', { courseId: school.paidCourse });
    assert.equal(refused.status, 422, JSON.stringify(refused.body));
    assert.match(refused.body.message, /linked account is suspended/);
    // The course order is rolled back with the payment: no order a family
    // could be asked to pay for, and no order at the aggregator.
    assert.equal(await count(), before);
    assert.equal(stub.orders.length, ordersBefore);
  } finally {
    await owner.query("UPDATE payout_account SET status = 'active' WHERE tenant_id = $1", [
      school.tenantId,
    ]);
  }
});

test('a purchase the aggregator does not answer is closed, and buying again works', async () => {
  /*
   * The course order and its payment are committed before the aggregator is
   * asked (S2-PAY-06), so a timeout cannot roll them back. Both are closed
   * as failed instead - no seat, nothing open - and the buyer is told to try
   * again, which is a fresh purchase.
   */
  const deadline = process.env.RAZORPAY_TIMEOUT_MS;
  process.env.RAZORPAY_TIMEOUT_MS = '400';
  stub.hangOrders = true;
  let refused;
  try {
    refused = await post('learner', 'learning/purchases', { courseId: school.paidCourse });
  } finally {
    stub.hangOrders = false;
    if (deadline === undefined) delete process.env.RAZORPAY_TIMEOUT_MS;
    else process.env.RAZORPAY_TIMEOUT_MS = deadline;
  }
  assert.equal(refused.status, 503, JSON.stringify(refused.body));
  assert.match(refused.body.message, /did not answer in time/);

  const { rows } = await owner.query(
    `SELECT o.id, o.status AS order_status, p.status AS payment_status, p.provider_ref
       FROM course_order o JOIN payment p ON p.course_order_id = o.id
      WHERE o.tenant_id = $1
      ORDER BY o.created_at DESC LIMIT 1`,
    [school.tenantId],
  );
  assert.deepEqual(
    { ...rows[0], id: undefined },
    { id: undefined, order_status: 'failed', payment_status: 'failed', provider_ref: null },
  );
  assert.equal(await liveEntitlements(rows[0].id), 0);
  const { rows: trail } = await owner.query(
    `SELECT action FROM audit_event WHERE entity_id = $1 ORDER BY occurred_at, action`,
    [rows[0].id],
  );
  assert.ok(trail.some((e) => e.action === 'course_order.failed'), JSON.stringify(trail));

  const again = await post('learner', 'learning/purchases', { courseId: school.paidCourse });
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.notEqual(again.body.purchaseId, rows[0].id);
  assert.match(again.body.orderId, /^order_/);
});

// ===================================================== settlement and split

test('settlement makes the creator’s share owed, and the creator sees it', async () => {
  await put('principal', 'settlements/account', {
    providerAccountRef: 'acc_buy_school',
    accountLabel: 'Buy School Trust',
    status: 'active',
  });

  const { rows } = await owner.query(
    'SELECT provider_ref, amount_paise FROM payment WHERE course_order_id = $1',
    [school.roomOrder.purchaseId],
  );
  // Route's view: the order's transfer to the school, settled from the
  // school's linked account.
  const amount = Number(rows[0].amount_paise);
  stub.transfers = [
    {
      id: 'trf_course_1',
      source: rows[0].provider_ref,
      recipient: school.linkedAccount,
      amount,
      recipient_settlement_id: 'setl_course_1',
      recipient_settlement: {
        id: 'setl_course_1',
        amount,
        fees: 0,
        tax: 0,
        status: 'processed',
        created_at: Math.floor(Date.now() / 1000),
      },
    },
  ];

  const imported = await post('principal', 'settlements/import', {});
  assert.equal(imported.status, 201, JSON.stringify(imported.body));
  assert.equal(imported.body.matched, 1);

  const order = await orderRow(school.roomOrder.purchaseId);
  assert.equal(order.split_state, 'owed');
  assert.ok(order.split_settled_at);

  const [matched] = (await events(school.tenantId, 'settlement.payments_matched')).slice(-1);
  assert.equal(matched.after.creatorSharesOwed, 1);

  // The creator's own payout screen: their sales only.
  const mine = await get('creator', 'learning/sales');
  assert.equal(mine.status, 200);
  assert.ok(mine.body.items.length >= 1);
  assert.ok(mine.body.items.every((s) => s.creatorUserId === school.people.creator));
  assert.equal(mine.body.creatorOwedPaise, 104790);

  // A parent sees nobody's sales.
  const parent = await get('parent', 'learning/sales');
  assert.equal(parent.body.items.length, 0);
});

test('a sale refunded after it settled keeps the payout it arrived in', async () => {
  const { status } = await post('principal', `learning/purchases/${school.roomOrder.purchaseId}/refund`, {
    reason: 'The school cancelled the programme',
  });
  assert.equal(status, 201);
  const { rows } = await owner.query(
    'SELECT status, escrow_state, settlement_id FROM payment WHERE course_order_id = $1',
    [school.roomOrder.purchaseId],
  );
  assert.equal(rows[0].escrow_state, 'refunded');
  assert.ok(rows[0].settlement_id, 'which payout the money reached the school in is not erased');
  assert.equal((await orderRow(school.roomOrder.purchaseId)).split_state, 'reversed');
  assert.equal(await liveEntitlements(school.roomOrder.purchaseId), 0);
});

// ============================================================ isolation

test('another school sees none of this school’s purchases or entitlements', async () => {
  const theirs = await get('rival', `learning/purchases/${school.ashaOrder.purchaseId}`);
  assert.equal(theirs.status, 404);

  const sales = await get('rival', 'learning/sales');
  assert.equal(sales.status, 200);
  assert.equal(sales.body.items.length, 0);

  // Another school's course is not for sale here, whatever its id.
  const buy = await post('rival', 'learning/purchases', { courseId: school.paidCourse });
  assert.equal(buy.status, 422);

  // Nor can it refund one.
  const refund = await post('rival', `learning/purchases/${school.learnerOrder.purchaseId}/refund`, {
    reason: 'Not ours to refund',
  });
  assert.equal(refund.status, 404);

  // A live seat at this school, so the function below has something to find.
  await buyAndCapture('learner', 'learning/purchases', { courseId: school.paidCourse });
  assert.equal((await get('learner', `learning/content/${school.premium}/playback`)).status, 200);

  // Underneath, as the application role inside the rival's tenant: zero rows.
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenantId]);
    const home = await client.query('SELECT course_content_entitled($1, $2) AS yes', [
      school.premium,
      school.people.learner,
    ]);
    assert.equal(home.rows[0].yes, true, 'the seat is live at its own school');
    await client.query('ROLLBACK');

    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [rival.tenantId]);
    for (const table of ['course_listing', 'course_order', 'course_entitlement']) {
      const { rows } = await client.query(`SELECT count(*) FROM ${table}`);
      assert.equal(Number(rows[0].count), 0, `${table} leaked across schools`);
    }
    const { rows } = await client.query('SELECT course_content_entitled($1, $2) AS yes', [
      school.premium,
      school.people.learner,
    ]);
    assert.equal(rows[0].yes, false);
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});

test('an entitlement at one school plays nothing at another', async () => {
  // The rival prices its own course and its principal can play its own
  // premium lesson (as an author); its parent cannot, even though a parent at
  // the first school holds a seat on a course with the same shape.
  const listed = await put('rival', `learning/courses/${rival.paidCourse}/listing`, LISTING(rival.people.creator));
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  // The first school's learner id means nothing inside the rival's tenant.
  const crossed = await get('rival', `learning/content/${school.premium}/playback`);
  assert.equal(crossed.status, 404);
});

test('every step left an audit row', async () => {
  for (const action of [
    'course.listed',
    'course_order.opened',
    'payment.started',
    'payment.captured',
    'course_order.paid',
    'course_entitlement.granted',
    'course_order.failed',
    'payment.refunded',
    'course_order.refunded',
    'course_entitlement.revoked',
    'settlement.payments_matched',
  ]) {
    assert.ok((await events(school.tenantId, action)).length > 0, `${action} was never audited`);
  }
});
