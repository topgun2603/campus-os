import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A course's moderated discussion (S3-API-17), against the real application.
 *
 * The seating is the database's (0052), so what this file proves is the whole
 * path a family takes: the course screen names the channel, buying a seat puts
 * the child in it and the parent beside them as an observer, a refund takes
 * both out again in the same transaction, and nobody who is neither on the
 * course nor on the staff register can be put in it - whoever asks, however
 * they ask. Every one of those moves is on the audit trail.
 *
 * Razorpay is a fake HTTP server on a loopback port, as in the purchase tests.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_course_chat_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const YEAR = '2026-27';

let owner;
let app;
let base;
let fake;
let school;
let rival;
const token = {};
const state = {};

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
        const sent = JSON.parse(body);
        response.end(
          JSON.stringify({
            id: `rfnd_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
            payment_id: refund[1],
            amount: sent.amount,
            status: 'processed',
          }),
        );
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
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';

  school = await buildSchool('discuss-school', 'discuss.example');
  rival = await buildSchool('rival-discuss', 'rival-discuss.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'annexTeacher', 'parent', 'pupil', 'otherParent', 'stranger']) {
    token[who] = await signIn('discuss-school', `${who.toLowerCase()}@discuss.example`);
  }
  token.rival = await signIn('rival-discuss', 'principal@rival-discuss.example');

  // The listing, priced as a principal prices it.
  const listed = await call('principal', 'PUT', `learning/courses/${school.course}/listing`, {
    pricePaise: 49900,
    gstRateBp: 1800,
    hsnSac: '999293',
    creatorUserId: school.people.teacher,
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

// ------------------------------------------------------------------ plumbing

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
const patch = (who, path, body) => call(who, 'PATCH', path, body);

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

const captured = (orderId, amount) => ({
  event: 'payment.captured',
  payload: {
    payment: {
      entity: {
        id: `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
        order_id: orderId,
        amount,
        status: 'captured',
        method: 'upi',
      },
    },
  },
});

const events = async (action, tenantId = school.tenantId) => {
  const { rows } = await owner.query(
    `SELECT action, entity_id, actor_user_id, summary, reason, after
       FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
    [tenantId, action],
  );
  return rows;
};

/** Current seats, as {user: "party/role/child"}. */
async function roster(channelId) {
  const { rows } = await owner.query(
    `SELECT user_id, party_kind, member_role, on_behalf_of_student_id
       FROM chat_channel_member WHERE channel_id = $1 AND left_at IS NULL`,
    [channelId],
  );
  return Object.fromEntries(
    rows.map((r) => [r.user_id, `${r.party_kind}/${r.member_role}/${r.on_behalf_of_student_id}`]),
  );
}

const message = (text) => ({
  body: text,
  clientTs: new Date().toISOString(),
  idempotencyKey: randomUUID(),
});

/**
 * A school with a course for sale and the people its discussion is about.
 *
 * Asha has a login of her own (the pupil) and a parent; Rohan has none, and a
 * parent of his own (otherParent). The teacher is on the register at the main
 * campus and teaches 10-A; annexTeacher is on the register at the annex and
 * holds the LMS there only. The stranger has an account, the LMS at R, and is
 * nobody's anything.
 */
async function buildSchool(slug, domain) {
  const tenantId = (
    await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])
  ).rows[0].id;
  const branch = async (code) =>
    (
      await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [
        tenantId,
        code,
      ])
    ).rows[0].id;
  const branchId = await branch('MAIN');
  const annexId = await branch('ANNEX');
  // Onboarded with the aggregator, so a course sale has a school to pay.
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status)
     VALUES ($1, 'razorpay', $2, 'active')`,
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
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const people = {};
  for (const key of ['principal', 'teacher', 'annexTeacher', 'parent', 'pupil', 'otherParent', 'stranger']) {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    people[key] = rows[0].id;
  }

  for (const [key, at] of [
    ['principal', branchId],
    ['teacher', branchId],
    ['annexTeacher', annexId],
  ]) {
    await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $3, $4, '2024-06-01')`,
      [tenantId, at, key, people[key]],
    );
  }

  const sectionId = (
    await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, 'A', $3) RETURNING id`,
      [tenantId, classId, people.teacher],
    )
  ).rows[0].id;

  const student = async (name, no, login) =>
    (
      await owner.query(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, branchId, no, name, sectionId, login],
      )
    ).rows[0].id;
  const students = {
    asha: await student('Asha Menon', 'ADM-1', people.pupil),
    rohan: await student('Rohan Iyer', 'ADM-2', null),
  };
  for (const [kid, parent] of [
    [students.asha, people.parent],
    [students.rohan, people.otherParent],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Mother')`,
      [tenantId, kid, parent],
    );
  }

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
      // The discussion is a chat channel: chat is its own cell (ADR-0035).
      ['chat', 'A'],
      ['invoicing_payments', 'A'],
      ['student_records', 'W'],
    ]),
    teacher: await role('class_teacher', [
      ['smart_lms', 'W'],
      ['chat', 'W'],
      ['student_records', 'R'],
    ]),
    family: await role('family', [
      ['smart_lms', 'R'],
      ['chat', 'R'],
      // Starting a purchase is its own cell (S3-API-20).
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
  await grant(people.teacher, roles.teacher, branchId, { own_sections: true });
  await grant(people.annexTeacher, roles.teacher, annexId, { own_sections: true });
  for (const key of ['parent', 'pupil', 'otherParent', 'stranger']) {
    await grant(people[key], roles.family, null, { own_children: true });
  }

  await owner.query(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
     VALUES ($1, $2, 'taxable', app_financial_year(now()), 'TX')`,
    [tenantId, branchId],
  );
  // A taxable sale needs the school's GSTIN (S3-API-19). Synthetic, and
  // checksum-valid because the database refuses one that is not.
  await owner.query("UPDATE tenant SET gstin = '33AAATG0001A1ZZ', state_code = '33' WHERE id = $1", [
    tenantId,
  ]);

  const premium = (
    await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
          visibility, school_review_state, school_reviewed_by, school_reviewed_at)
       VALUES ($1, $2, 'video', 'Quadratics, the full chapter', $3, 'staff', $4, 600, 'premium',
               'approved', $4, now())
       RETURNING id`,
      [tenantId, branchId, classId, people.teacher],
    )
  ).rows[0].id;
  const course = (
    await owner.query(
      `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year, owner_user_id,
                           status, published_at)
       VALUES ($1, $2, $3, 'Quadratics masterclass', $4, $5, 'published', now()) RETURNING id`,
      [tenantId, branchId, classId, YEAR, people.teacher],
    )
  ).rows[0].id;
  await owner.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position) VALUES ($1, $2, $3, 1)`,
    [tenantId, course, premium],
  );

  return { tenantId, branchId, annexId, people, students, course };
}

// ======================================================= opening it

test('a course has no discussion until somebody from the school opens one', async () => {
  const { status, body } = await get('parent', `learning/courses/${school.course}`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.discussion, null);
});

test('a parent cannot open a course’s discussion', async () => {
  const { status } = await post('parent', `learning/courses/${school.course}/discussion`, {
    moderatorUserId: school.people.teacher,
  });
  assert.equal(status, 403);
});

test('a teacher on another campus cannot open it', async () => {
  const { status, body } = await post('annexTeacher', `learning/courses/${school.course}/discussion`, {
    moderatorUserId: school.people.annexTeacher,
  });
  assert.equal(status, 403, JSON.stringify(body));
  assert.match(body.message, /campus/);
});

test('the moderator has to be on the staff register, and the attempt is recorded', async () => {
  const { status, body } = await post('teacher', `learning/courses/${school.course}/discussion`, {
    moderatorUserId: school.people.stranger,
  });
  assert.equal(status, 403, JSON.stringify(body));
  assert.match(body.message, /staff/);

  const { rows } = await owner.query('SELECT 1 FROM chat_channel WHERE course_id = $1', [school.course]);
  assert.equal(rows.length, 0, 'nothing was written');

  const [refusal] = await events('chat_channel.roster_refused');
  assert.ok(refusal, 'a refused moderator is on the record');
  assert.equal(refusal.actor_user_id, school.people.teacher);
  assert.equal(refusal.after.attemptedModerator, school.people.stranger);
});

test('another school’s course is not there to open', async () => {
  const { status } = await post('rival', `learning/courses/${school.course}/discussion`, {
    moderatorUserId: rival.people.teacher,
  });
  assert.equal(status, 404);
});

test('a teacher opens it, moderating it, and the course names it', async () => {
  const { status, body } = await post('teacher', `learning/courses/${school.course}/discussion`, {
    moderatorUserId: school.people.teacher,
    topic: 'Questions on this week’s lessons',
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.kind, 'group');
  assert.equal(body.status, 'open');
  assert.equal(body.name, 'Quadratics masterclass · Discussion');
  assert.equal(body.moderatorUserId, school.people.teacher);
  assert.deepEqual(
    body.members.map((m) => [m.userId, m.partyKind, m.memberRole]),
    [[school.people.teacher, 'staff', 'moderator']],
    'nobody is on the course yet, so nobody else is in it',
  );
  state.channel = body.id;

  const [opened] = await events('course_discussion.opened');
  assert.equal(opened.entity_id, state.channel);
  assert.equal(opened.actor_user_id, school.people.teacher);
  assert.equal(opened.after.courseId, school.course);

  const course = await get('teacher', `learning/courses/${school.course}`);
  assert.deepEqual(course.body.discussion, {
    channelId: state.channel,
    name: 'Quadratics masterclass · Discussion',
    status: 'open',
    moderatorUserId: school.people.teacher,
    moderatorName: 'teacher',
    mySeat: 'moderator',
  });
});

test('a course has one discussion, not two', async () => {
  const { status, body } = await post('principal', `learning/courses/${school.course}/discussion`, {
    moderatorUserId: school.people.principal,
  });
  assert.equal(status, 409, JSON.stringify(body));
  assert.match(body.message, /already has its discussion/);
});

// ======================================================= who sits in it

test('buying a seat for a child seats them, and their parent as an observer', async () => {
  const opened = await post('parent', 'learning/purchases', {
    courseId: school.course,
    studentId: school.students.asha,
  });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const hook = await webhook(captured(opened.body.orderId, opened.body.amountPaise));
  assert.equal(hook.body.status, 'applied', JSON.stringify(hook.body));
  state.ashaOrder = opened.body.purchaseId;

  assert.deepEqual(await roster(state.channel), {
    [school.people.teacher]: 'staff/moderator/null',
    [school.people.pupil]: `student/member/${school.students.asha}`,
    [school.people.parent]: `guardian/observer/${school.students.asha}`,
  });

  const [followed] = await events('course_discussion.seats_followed');
  assert.ok(followed, 'the seats taken are on the record beside the payment');
  assert.equal(followed.entity_id, school.course);
  assert.equal(followed.after.seated, 2);
  assert.equal(followed.after.unseated, 0);

  assert.equal((await get('parent', `learning/courses/${school.course}`)).body.discussion.mySeat, 'observer');
  assert.equal((await get('pupil', `learning/courses/${school.course}`)).body.discussion.mySeat, 'member');
  // The stranger sees the course has a discussion, and holds no seat in it.
  assert.equal((await get('stranger', `learning/courses/${school.course}`)).body.discussion.mySeat, null);

  const threads = await get('parent', 'chat/channels');
  assert.ok(threads.body.items.some((c) => c.id === state.channel), 'in the parent’s thread list');
});

test('the pupil posts in it; the parent reads and may not post', async () => {
  const sent = await post('pupil', `chat/channels/${state.channel}/messages`, message('Is Q4 a trick?'));
  assert.equal(sent.status, 201, JSON.stringify(sent.body));

  const read = await get('parent', `chat/channels/${state.channel}/messages`);
  assert.equal(read.status, 200);
  assert.equal(read.body.messages.length, 1);

  const refused = await post('parent', `chat/channels/${state.channel}/messages`, message('Hello all'));
  assert.equal(refused.status, 403, JSON.stringify(refused.body));
});

test('the stranger cannot read it', async () => {
  const { status } = await get('stranger', `chat/channels/${state.channel}/messages`);
  assert.equal(status, 404);
});

test('an unrelated adult cannot be seated, however the moderator asks', async () => {
  const attempts = [
    // Not on the staff register.
    [{ userId: school.people.stranger, partyKind: 'staff' }, /staff register/],
    // Not linked to the child they claim.
    [
      {
        userId: school.people.stranger,
        partyKind: 'guardian',
        memberRole: 'observer',
        onBehalfOfStudentId: school.students.asha,
      },
      /guardians/,
    ],
    // A real guardian - of a child who is not on the course.
    [
      {
        userId: school.people.otherParent,
        partyKind: 'guardian',
        memberRole: 'observer',
        onBehalfOfStudentId: school.students.rohan,
      },
      /not on this course/,
    ],
    // A real guardian of a child who is, as somebody who may post.
    [
      {
        userId: school.people.parent,
        partyKind: 'guardian',
        memberRole: 'member',
        onBehalfOfStudentId: school.students.asha,
      },
      /observer/,
    ],
  ];

  const before = await roster(state.channel);
  const refusalsBefore = (await events('chat_channel.roster_refused')).length;
  for (const [member, why] of attempts) {
    const { status, body } = await patch('teacher', `chat/channels/${state.channel}/members`, {
      add: [member],
    });
    assert.equal(status, 403, `${JSON.stringify(member)} -> ${JSON.stringify(body)}`);
    assert.match(body.message, why);
  }
  assert.deepEqual(await roster(state.channel), before, 'nothing changed');
  assert.equal(
    (await events('chat_channel.roster_refused')).length,
    refusalsBefore + attempts.length,
    'every attempt is on the record',
  );
});

test('enrolling a child seats their guardian; a child with no login of their own is not seated', async () => {
  const { status, body } = await post('teacher', `learning/courses/${school.course}/enrolments`, {
    studentIds: [school.students.rohan],
    source: 'manual',
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.enrolled, 1);

  const now = await roster(state.channel);
  assert.equal(now[school.people.otherParent], `guardian/observer/${school.students.rohan}`);

  const followed = await events('course_discussion.seats_followed');
  assert.equal(followed.at(-1).after.cause, 'an enrolment');
  assert.equal(followed.at(-1).after.seated, 1);
});

test('a refunded child loses their seat, and their parent with them', async () => {
  const { status, body } = await post('principal', `learning/purchases/${state.ashaOrder}/refund`, {
    reason: 'Bought for the wrong child',
  });
  assert.equal(status, 201, JSON.stringify(body));

  assert.deepEqual(await roster(state.channel), {
    [school.people.teacher]: 'staff/moderator/null',
    [school.people.otherParent]: `guardian/observer/${school.students.rohan}`,
  });

  const followed = (await events('course_discussion.seats_followed')).at(-1);
  assert.equal(followed.actor_user_id, school.people.principal);
  assert.equal(followed.after.unseated, 2);
  assert.match(followed.summary, /refund/);

  // Off the course screen, out of the thread list, and unable to post.
  assert.equal((await get('pupil', `learning/courses/${school.course}`)).body.discussion.mySeat, null);
  assert.ok(!(await get('pupil', 'chat/channels')).body.items.some((c) => c.id === state.channel));
  const late = await post('pupil', `chat/channels/${state.channel}/messages`, message('Still here?'));
  assert.equal(late.status, 403, JSON.stringify(late.body));
  assert.match(late.body.message, /no longer on this course/);
});

test('with no adult on the register in it nobody is seated, until a new moderator is named', async () => {
  // The moderator leaves the school. Their seat is still there and no longer counts.
  await owner.query(
    "UPDATE staff SET status = 'left', left_on = '2026-10-01' WHERE tenant_id = $1 AND user_id = $2",
    [school.tenantId, school.people.teacher],
  );
  try {
    const enrolled = await post('principal', `learning/courses/${school.course}/enrolments`, {
      studentIds: [school.students.asha],
      source: 'manual',
    });
    assert.equal(enrolled.status, 201, JSON.stringify(enrolled.body));
    assert.equal(
      (await roster(state.channel))[school.people.pupil],
      undefined,
      'a child is not put in a room with no adult from the school',
    );

    const named = await post('principal', `chat/channels/${state.channel}/moderator`, {
      userId: school.people.principal,
    });
    assert.equal(named.status, 201, JSON.stringify(named.body));
    const now = await roster(state.channel);
    assert.equal(now[school.people.pupil], `student/member/${school.students.asha}`);
    assert.equal(now[school.people.parent], `guardian/observer/${school.students.asha}`);
    assert.equal((await events('course_discussion.seats_followed')).at(-1).after.cause, 'a new moderator');
  } finally {
    await owner.query("UPDATE staff SET status = 'active', left_on = NULL WHERE tenant_id = $1 AND user_id = $2", [
      school.tenantId,
      school.people.teacher,
    ]);
  }
});

test('a child who leaves the school leaves the discussion, on the record', async () => {
  const { status, body } = await patch('principal', `students/${school.students.asha}`, {
    status: 'withdrawn',
  });
  assert.equal(status, 200, JSON.stringify(body));

  const now = await roster(state.channel);
  assert.equal(now[school.people.pupil], undefined);
  assert.equal(now[school.people.parent], undefined);

  const followed = (await events('course_discussion.seats_followed')).at(-1);
  assert.equal(followed.entity_id, school.students.asha);
  assert.equal(followed.after.unseated, 2);
});

// ======================================================= another school

test('another school cannot see the discussion or the course that names it', async () => {
  assert.equal((await get('rival', `chat/channels/${state.channel}`)).status, 404);
  assert.equal((await get('rival', `chat/channels/${state.channel}/messages`)).status, 404);
  assert.equal((await get('rival', `learning/courses/${school.course}`)).status, 404);
  const { rows } = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action LIKE 'course_discussion.%'",
    [rival.tenantId],
  );
  assert.equal(rows[0].n, 0);
});
