import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Only a guardian or staff starts a course purchase (S3-API-20), over HTTP,
 * with the presets the product ships rather than cells a test authored.
 *
 * The owner's rule (2026-10-22): a pupil does not open an order - not for
 * themselves, not for a classmate. Buying used to need smart_lms R, which a
 * pupil holds to open the catalogue and play a lesson. Now it needs W on
 * course_purchases, a cell the parent and staff presets hold and the pupil
 * preset does not.
 *
 * Because it is a cell and not a test of who is asking, the same mechanism
 * turns a parent away when a school takes the cell off the parent row - with
 * no code change - and that is proved here as well.
 *
 * Razorpay is a fake HTTP server on a loopback port, as in
 * course-purchases-api.test.mjs. Every refusal here is checked to have
 * reached it not at all.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_buyrule_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';

let owner;
let app;
let base;
let fake;
let school;
let rival;
const token = {};

/** Every order the fake aggregator was asked to open. */
const aggregatorOrders = [];

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      if (request.method === 'POST' && request.url === '/orders') {
        const sent = JSON.parse(body);
        const order = {
          id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
          amount: sent.amount,
          currency: 'INR',
          receipt: sent.receipt,
          status: 'created',
        };
        aggregatorOrders.push(order);
        response.end(JSON.stringify(order));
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
  process.env.AUTHZ_MATRIX = MATRIX;
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'a-webhook-secret';
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  school = await buildSchool('buyrule-school', 'buyrule.example');
  rival = await buildSchool('rival-buyrule', 'rival-buyrule.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('buyrule-school', `${who.toLowerCase()}@buyrule.example`);
  }
  token.rival = await signIn('rival-buyrule', 'principal@rival-buyrule.example');

  // The course goes on sale the way a school puts it there.
  const listed = await call('principal', 'PUT', `/v1/learning/courses/${school.courseId}/listing`, {
    pricePaise: 49900,
    gstRateBp: 1800,
    hsnSac: '999293',
    creatorUserId: school.people.teacherA,
    creatorShareBp: 7000,
  });
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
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

async function call(who, method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const get = (who, path) => call(who, 'GET', path);

/** POST /v1/learning/purchases for a child, or for the caller with no child. */
const buy = (who, studentId) =>
  call(who, 'POST', '/v1/learning/purchases', {
    courseId: school.courseId,
    ...(studentId ? { studentId } : {}),
  });

/** What a purchase writes, counted: so a refusal can be shown to write none of it. */
async function written(tenantId) {
  const { rows } = await owner.query(
    `SELECT (SELECT count(*)::int FROM course_order WHERE tenant_id = $1) AS orders,
            (SELECT count(*)::int FROM audit_event
              WHERE tenant_id = $1 AND action = 'course_order.opened') AS audited`,
    [tenantId],
  );
  return { ...rows[0], aggregator: aggregatorOrders.length };
}

/**
 * One school, with the shipped presets applied by the code the seed and
 * authz:sync use - so these tests are about the matrix in the repository.
 *
 *   principal    no branch, no scope: the school
 *   teacherA     class teacher of 10-A, {"own_sections": true}; the course's creator
 *   ashaMum      parent, {"own_children": true}, guardian of Asha (10-A)
 *   vikramDad    parent, {"own_children": true}, guardian of Vikram (10-B)
 *   asha         pupil, {"own_record": true}, Asha's own login
 *   rohan        pupil, {"own_record": true}, Rohan's own login - Asha's classmate
 */
const SCHOOL_GSTINS = ['33AAATG0001A1ZZ', '33AAATG0001A2ZY'];
let schoolsBuilt = 0;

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
  // Onboarded the way a school must be before it can sell: a linked account
  // to pay (S2-PAY-05) and a GSTIN for the tax invoice (S3-API-19). Synthetic,
  // checksum-valid registrations, one per school.
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [tenantId, `acc_${slug.replaceAll('-', '_')}`],
  );
  await owner.query("UPDATE tenant SET gstin = $2, state_code = '33' WHERE id = $1", [
    tenantId,
    SCHOOL_GSTINS[schoolsBuilt++ % SCHOOL_GSTINS.length],
  ]);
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
    teacherA: await user('teacherA'),
    teacherB: await user('teacherB'),
    ashaMum: await user('ashaMum'),
    vikramDad: await user('vikramDad'),
    asha: await user('asha'),
    rohan: await user('rohan'),
  };

  const section = {};
  for (const [letter, teacher] of [
    ['A', people.teacherA],
    ['B', people.teacherB],
  ]) {
    const s = await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, classId, letter, teacher],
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
    rohan: await student('Rohan Iyer', 'ADM-0002', section.A, people.rohan),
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
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.ashaMum, roles.parent, branchId, { own_children: true });
  await grant(people.vikramDad, roles.parent, branchId, { own_children: true });
  await grant(people.asha, roles.pupil, branchId, { own_record: true });
  await grant(people.rohan, roles.pupil, branchId, { own_record: true });

  // A sale is refused without this year's taxable series.
  await owner.query(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
     VALUES ($1, $2, 'taxable', app_financial_year(now()), 'TX')`,
    [tenantId, branchId],
  );

  // A published course with a premium lesson in it, straight into the tables:
  // authoring is not what this file is about.
  const { rows: lesson } = await owner.query(
    `INSERT INTO content_item
       (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
        visibility, school_review_state, school_reviewed_by, school_reviewed_at)
     VALUES ($1, $2, 'video', 'Quadratics, the full chapter', $3, 'staff', $4, 600,
             'premium', 'approved', $4, now())
     RETURNING id`,
    [tenantId, branchId, classId, people.teacherA],
  );
  const { rows: course } = await owner.query(
    `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year, owner_user_id,
                         status, published_at)
     VALUES ($1, $2, $3, 'Quadratics masterclass', $4, $5, 'published', now()) RETURNING id`,
    [tenantId, branchId, classId, YEAR, people.teacherA],
  );
  const courseId = course[0].id;
  await owner.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 1)`,
    [tenantId, courseId, lesson[0].id],
  );

  return { tenantId, branchId, classId, section, students, people, roles, courseId };
}

// ============================================================ the presets

test('the presets: everybody who reads the LMS starts a purchase, except the pupil', async () => {
  // Before S3-API-20 anybody with smart_lms could buy. Nobody but the pupil
  // may have lost that, and the pupil must have.
  const { rows } = await owner.query(
    `SELECT r.key,
            max(p.level) FILTER (WHERE p.module = 'smart_lms') AS lms,
            max(p.level) FILTER (WHERE p.module = 'course_purchases') AS buys
       FROM role r LEFT JOIN role_permission p ON p.role_id = r.id
      WHERE r.tenant_id = $1
      GROUP BY r.key ORDER BY r.key`,
    [school.tenantId],
  );
  const lms = rows.filter((r) => r.lms);
  assert.ok(lms.length >= 4, 'the matrix should have several LMS roles to compare');
  assert.deepEqual(
    lms.filter((r) => r.buys !== 'W').map((r) => r.key),
    ['pupil'],
    'only the pupil reads the LMS without starting a purchase',
  );
  // And nobody holds it who could not buy before: it is not a wider door. The
  // one exception is the accounts preset, which holds R only (S3-API-49) to
  // open course invoices; it cannot start a purchase, and has no LMS.
  assert.deepEqual(
    rows.filter((r) => r.buys && !r.lms).map((r) => `${r.key}:${r.buys}`),
    ['accounts:R'],
  );
});

// ================================================================ a pupil

test('a pupil cannot open an order, for themselves or anybody, and nothing is written', async () => {
  const before = await written(school.tenantId);

  for (const [who, studentId] of [
    ['asha', school.students.asha], // their own record, which they reach
    ['asha', undefined], // a seat on their own account
    ['rohan', school.students.asha], // a classmate
  ]) {
    const { status, body } = await buy(who, studentId);
    assert.equal(status, 403, `${who} for ${studentId ?? 'self'}: ${JSON.stringify(body)}`);
    assert.equal(body.orderId, undefined, 'no checkout in a refusal');
  }

  // Not an order here, not an order at the aggregator, not an audit row.
  assert.deepEqual(await written(school.tenantId), before);
});

test('the pupil still sees the course and its price: the catalogue is not the till', async () => {
  // smart_lms R is untouched. A child can see what is on offer and ask; a
  // guardian is the one who buys.
  const { status, body } = await get('asha', `/v1/learning/courses/${school.courseId}/listing`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.pricePaise, 49900);
});

// ============================================================== a guardian

test('a parent buys a seat for their own child', async () => {
  const before = await written(school.tenantId);
  const { status, body } = await buy('ashaMum', school.students.asha);
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.seats, 1);

  const { rows } = await owner.query(
    'SELECT kind, buyer_user_id, for_student_id, status FROM course_order WHERE id = $1',
    [body.purchaseId],
  );
  assert.deepEqual(rows[0], {
    kind: 'student',
    buyer_user_id: school.people.ashaMum,
    for_student_id: school.students.asha,
    status: 'pending',
  });
  assert.deepEqual(await written(school.tenantId), {
    orders: before.orders + 1,
    audited: before.audited + 1,
    aggregator: before.aggregator + 1,
  });
});

test('and not for another family’s child: the cell is not reach', async () => {
  const before = await written(school.tenantId);
  const { status, body } = await buy('ashaMum', school.students.vikram);
  assert.equal(status, 403);
  assert.equal(body.message, 'Not permitted for this student.');
  assert.deepEqual(await written(school.tenantId), before);
});

// ================================================================== staff

test('a class teacher buys for a pupil in their section, and the principal for any', async () => {
  const teacher = await buy('teacherA', school.students.rohan);
  assert.equal(teacher.status, 201, JSON.stringify(teacher.body));
  const principal = await buy('principal', school.students.vikram);
  assert.equal(principal.status, 201, JSON.stringify(principal.body));

  const { rows } = await owner.query(
    'SELECT buyer_user_id, for_student_id FROM course_order WHERE id = ANY($1::uuid[]) ORDER BY for_student_id',
    [[teacher.body.purchaseId, principal.body.purchaseId]],
  );
  assert.deepEqual(
    rows.map((r) => [r.buyer_user_id, r.for_student_id]).sort(),
    [
      [school.people.teacherA, school.students.rohan],
      [school.people.principal, school.students.vikram],
    ].sort(),
  );

  // Reach still decides whose: a class teacher is refused the next section.
  assert.equal((await buy('teacherB', school.students.asha)).status, 403);
});

// ==================================================== the cell is the rule

test('a school that takes the cell off the parent row stops parents too, with no code change', async () => {
  // Vikram already has an order open, from the principal above, so a child
  // nobody has bought for yet keeps this about the cell and nothing else.
  const { rows: kid } = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, 'ADM-0004', 'Meera Rao', $3) RETURNING id`,
    [school.tenantId, school.branchId, school.section.B],
  );
  const meera = kid[0].id;
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Parent')`,
    [school.tenantId, meera, school.people.vikramDad],
  );

  const before = await written(school.tenantId);
  await owner.query(
    `DELETE FROM role_permission WHERE role_id = $1 AND module = 'course_purchases'`,
    [school.roles.parent],
  );
  try {
    const { status } = await buy('vikramDad', meera);
    assert.equal(status, 403);
    assert.deepEqual(await written(school.tenantId), before, 'and nothing is written');
  } finally {
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level)
       VALUES ($1, $2, 'course_purchases', 'W')`,
      [school.tenantId, school.roles.parent],
    );
  }

  // The same parent, child and route, with the row back: the row was the rule.
  const restored = await buy('vikramDad', meera);
  assert.equal(restored.status, 201, JSON.stringify(restored.body));
});

test('and a school that grants it to its pupils has decided to, with no code change either', async () => {
  // The other direction of "a row, not a role": the refusal is the matrix's,
  // so the matrix can lift it. Taken back at once.
  await owner.query(
    `INSERT INTO role_permission (tenant_id, role_id, module, level)
     VALUES ($1, $2, 'course_purchases', 'W')`,
    [school.tenantId, school.roles.pupil],
  );
  try {
    const { status, body } = await buy('asha', undefined);
    assert.equal(status, 201, JSON.stringify(body));
  } finally {
    await owner.query(
      `DELETE FROM role_permission WHERE role_id = $1 AND module = 'course_purchases'`,
      [school.roles.pupil],
    );
  }
  assert.equal((await buy('rohan', undefined)).status, 403);
});

// ========================================================== another school

test('another school’s principal holds the cell and still buys nothing here', async () => {
  const before = await written(school.tenantId);
  const { status } = await call('rival', 'POST', '/v1/learning/purchases', {
    courseId: school.courseId,
    studentId: school.students.asha,
  });
  assert.equal(status, 403, 'the child is out of reach at another school');

  const self = await call('rival', 'POST', '/v1/learning/purchases', { courseId: school.courseId });
  assert.notEqual(self.status, 201, JSON.stringify(self.body));
  assert.deepEqual(await written(school.tenantId), before);
  assert.equal((await written(rival.tenantId)).orders, 0);
});
