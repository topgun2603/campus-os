import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The store's shelf (S3-API-18), against the real application.
 *
 * A read, so the tests are about what must never be on it and what it must
 * never say:
 *
 * - a draft, an archived course, a listing taken off sale, or a course with
 *   no listing at all;
 * - another school's course, whatever the filters name;
 * - a campus the caller does not work at (reached the way listCourses is);
 * - a price that is not the listing's arithmetic;
 * - `held` answered about a child the caller does not reach.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_store_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

  school = await buildSchool('store-school', 'store.example');
  rival = await buildSchool('rival-store', 'rival-store.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'creator', 'teacherMain', 'parent', 'learner', 'clerk']) {
    token[who] = await signIn('store-school', `${who.toLowerCase()}@store.example`);
  }
  token.rival = await signIn('rival-store', 'principal@rival-store.example');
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

/** GET the shelf. `query` is a list of pairs, so a parameter can repeat. */
async function shelf(who, query = []) {
  const search = new URLSearchParams(query).toString();
  const response = await fetch(`${base}/v1/learning/store${search ? `?${search}` : ''}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const titles = (body) => body.items.map((i) => i.title).sort();

async function buildSchool(slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const tenantId = t.rows[0].id;
  const branch = async (code) =>
    (
      await owner.query(
        'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
        [tenantId, code],
      )
    ).rows[0].id;
  const main = await branch('MAIN');
  const north = await branch('NORTH');

  const klass = async (branchId, name, ordinal) =>
    (
      await owner.query(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, branchId, YEAR, name, ordinal],
      )
    ).rows[0].id;
  const classes = {
    g10Main: await klass(main, 'Grade 10', 10),
    g9Main: await klass(main, 'Grade 9', 9),
    g10North: await klass(north, 'Grade 10', 10),
  };

  const subject = async (branchId, code, name, ordinal) =>
    (
      await owner.query(
        `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, branchId, YEAR, code, name, ordinal],
      )
    ).rows[0].id;
  const subjects = {
    mathsMain: await subject(main, 'MATH', 'Mathematics', 1),
    scienceMain: await subject(main, 'SCI', 'Science', 2),
    mathsNorth: await subject(north, 'MATH', 'Mathematics', 1),
  };

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const people = {};
  for (const key of ['principal', 'creator', 'teacherMain', 'parent', 'learner', 'clerk']) {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key === 'creator' ? 'Meera Pillai' : key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    people[key] = rows[0].id;
  }

  const section = (
    await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, 'A', $3) RETURNING id`,
      [tenantId, classes.g10Main, people.teacherMain],
    )
  ).rows[0].id;
  const student = async (name, no) =>
    (
      await owner.query(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, main, no, name, section],
      )
    ).rows[0].id;
  const students = { asha: await student('Asha Menon', 'ADM-1'), vikram: await student('Vikram Rao', 'ADM-2') };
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
    principal: await role('principal', [['smart_lms', 'A'], ['student_records', 'W']]),
    teacher: await role('class_teacher', [['smart_lms', 'W'], ['student_records', 'R']]),
    // A parent with the LMS and no academic structure: the person the old
    // store failed for.
    parent: await role('parent', [['smart_lms', 'R']]),
    clerk: await role('clerk', [['attendance', 'R']]),
  };
  const grant = (userId, roleId, branchId, scope) =>
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, roleId, branchId, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.creator, roles.teacher, null, null);
  // Works at MAIN only. NORTH's course is not on their shelf, as it is not in
  // their listCourses.
  await grant(people.teacherMain, roles.teacher, main, { own_sections: true });
  await grant(people.parent, roles.parent, null, { own_children: true });
  await grant(people.learner, roles.parent, null, { own_children: true });
  await grant(people.clerk, roles.clerk, null, null);

  const lesson = (
    await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
          visibility, school_review_state, school_reviewed_by, school_reviewed_at)
       VALUES ($1, $2, 'video', 'Completing the square', $3, 'staff', $4, 600, 'premium',
               'approved', $4, now())
       RETURNING id`,
      [tenantId, main, classes.g10Main, people.creator],
    )
  ).rows[0].id;

  /**
   * A course, and its listing when it has one. Written as the owner, past the
   * API's own refusals, so the shelf is tested against states the purchase
   * path would never create as well as ones it would.
   */
  const course = async ({
    title,
    branchId = main,
    classId = null,
    subjectId = null,
    status = 'published',
    listing = { pricePaise: 49900, gstRateBp: 1800, onSale: true },
    summary = null,
    publishedDaysAgo = 1,
  }) => {
    const { rows } = await owner.query(
      `INSERT INTO course (tenant_id, branch_id, class_id, subject_id, title, summary,
                           academic_year, owner_user_id, status, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::text,
               CASE WHEN $9::text = 'draft' THEN NULL ELSE now() - make_interval(days => $10) END)
       RETURNING id`,
      [tenantId, branchId, classId, subjectId, title, summary, YEAR, people.creator, status, publishedDaysAgo],
    );
    const id = rows[0].id;
    if (listing) {
      await owner.query(
        `INSERT INTO course_listing
           (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
            creator_user_id, creator_share_bp, on_sale)
         VALUES ($1, $2, $3, $4, $5, '999293', $6, 7000, $7)`,
        [tenantId, branchId, id, listing.pricePaise, listing.gstRateBp, people.creator, listing.onSale],
      );
    }
    return id;
  };

  const courses = {
    quadratics: await course({
      title: 'Quadratics masterclass',
      classId: classes.g10Main,
      subjectId: subjects.mathsMain,
      summary: 'Roots, discriminants and the 100% method',
      publishedDaysAgo: 1,
    }),
    light: await course({
      title: 'Light and reflection',
      classId: classes.g10Main,
      subjectId: subjects.scienceMain,
      // An exempt supply: no GST on top.
      listing: { pricePaise: 29900, gstRateBp: 0, onSale: true },
      publishedDaysAgo: 2,
    }),
    fractions: await course({
      title: 'Fractions without fear',
      classId: classes.g9Main,
      subjectId: subjects.mathsMain,
      publishedDaysAgo: 3,
    }),
    north: await course({
      title: 'Quadratics at North',
      branchId: north,
      classId: classes.g10North,
      subjectId: subjects.mathsNorth,
      listing: { pricePaise: 9999, gstRateBp: 1800, onSale: true },
      publishedDaysAgo: 4,
    }),
    // Never on the shelf.
    draft: await course({ title: 'Quadratics draft', classId: classes.g10Main, status: 'draft' }),
    archived: await course({ title: 'Quadratics last year', classId: classes.g10Main, status: 'archived' }),
    withdrawn: await course({
      title: 'Quadratics withdrawn',
      classId: classes.g10Main,
      listing: { pricePaise: 49900, gstRateBp: 1800, onSale: false },
    }),
    unlisted: await course({ title: 'Quadratics free', classId: classes.g10Main, listing: null }),
  };
  await owner.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 1)`,
    [tenantId, courses.quadratics, lesson],
  );

  return { tenantId, main, north, classes, subjects, people, students, courses };
}

/**
 * A live seat, written as the webhook would leave one. The order is pending
 * rather than paid, which the entitlement table does not care about and which
 * spares the invoice series; what `held` reads is the entitlement.
 */
async function grantSeat(s, courseId, holder) {
  const listing = (
    await owner.query('SELECT id, branch_id FROM course_listing WHERE course_id = $1', [courseId])
  ).rows[0];
  const order = (
    await owner.query(
      `INSERT INTO course_order
         (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, for_student_id, seats,
          unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac,
          creator_user_id, creator_share_bp, creator_paise, school_paise, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 49900, 49900, 1800, 8982, 58882, '999293',
               $8, 7000, 34930, 14970, $9)
       RETURNING id`,
      [
        s.tenantId,
        listing.branch_id,
        courseId,
        listing.id,
        holder.studentId ? 'student' : 'self',
        holder.userId ?? s.people.parent,
        holder.studentId ?? null,
        s.people.creator,
        randomUUID(),
      ],
    )
  ).rows[0].id;
  return (
    await owner.query(
      `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, holder_user_id, student_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [s.tenantId, listing.branch_id, courseId, order, holder.studentId ? null : holder.userId, holder.studentId ?? null],
    )
  ).rows[0].id;
}

// ============================================================ what is on it

test('only published courses on sale are on the shelf - never a draft, archived, withdrawn or unlisted one', async () => {
  const { status, body } = await shelf('parent');
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(titles(body), [
    'Fractions without fear',
    'Light and reflection',
    'Quadratics at North',
    'Quadratics masterclass',
  ]);
  assert.equal(body.total, 4);
  const ids = body.items.map((i) => i.id);
  for (const never of ['draft', 'archived', 'withdrawn', 'unlisted']) {
    assert.ok(!ids.includes(school.courses[never]), `${never} is on the shelf`);
  }

  // Searching for them by name does not find them either.
  const searched = await shelf('parent', [['q', 'quadratics']]);
  assert.deepEqual(titles(searched.body), ['Quadratics at North', 'Quadratics masterclass']);
});

test('a course taken off sale leaves the shelf, and comes back when put on sale', async () => {
  await owner.query('UPDATE course_listing SET on_sale = false WHERE course_id = $1', [
    school.courses.fractions,
  ]);
  try {
    const { body } = await shelf('principal');
    assert.ok(!body.items.some((i) => i.id === school.courses.fractions));
    assert.equal(body.total, 3);
    // And its chip goes with it: nothing in Grade 9 is for sale now.
    assert.ok(!body.classes.some((c) => c.name === 'Grade 9'));
  } finally {
    await owner.query('UPDATE course_listing SET on_sale = true WHERE course_id = $1', [
      school.courses.fractions,
    ]);
  }
  const { body } = await shelf('principal');
  assert.ok(body.items.some((i) => i.id === school.courses.fractions));
});

test('each course carries its class and subject names and the listing’s price, before and after GST', async () => {
  const { body } = await shelf('parent');
  const byTitle = Object.fromEntries(body.items.map((i) => [i.title, i]));

  const q = byTitle['Quadratics masterclass'];
  assert.equal(q.id, school.courses.quadratics);
  assert.equal(q.branchId, school.main);
  assert.equal(q.classId, school.classes.g10Main);
  assert.equal(q.className, 'Grade 10');
  assert.equal(q.subjectId, school.subjects.mathsMain);
  assert.equal(q.subjectName, 'Mathematics');
  assert.equal(q.academicYear, YEAR);
  assert.equal(q.summary, 'Roots, discriminants and the 100% method');
  assert.equal(q.itemCount, 1);
  assert.equal(q.pricePaise, 49900);
  assert.equal(q.gstRateBp, 1800);
  assert.equal(q.taxPaise, 8982);
  assert.equal(q.totalPaise, 58882);
  assert.equal(q.creatorName, 'Meera Pillai');
  assert.equal(q.held, false);
  assert.ok(q.publishedAt);
  // The split is the school's and the creator's business, not the buyer's.
  assert.equal(q.creatorShareBp, undefined);

  // Exempt: nothing on top.
  const light = byTitle['Light and reflection'];
  assert.deepEqual([light.taxPaise, light.totalPaise], [0, 29900]);

  // ₹99.99 at 18% is ₹17.9982 of tax, rounded half up to ₹18.00 - the
  // checkout's arithmetic, not a second copy of it.
  const north = byTitle['Quadratics at North'];
  assert.deepEqual([north.taxPaise, north.totalPaise], [1800, 11799]);

  // And it agrees with the listing endpoint to the paisa.
  const listing = await fetch(`${base}/v1/learning/courses/${school.courses.north}/listing`, {
    headers: { authorization: `Bearer ${token.parent}` },
  }).then((r) => r.json());
  assert.deepEqual([listing.taxPaise, listing.totalPaise], [north.taxPaise, north.totalPaise]);
});

test('newest on the shelf first, and pages that neither overlap nor skip', async () => {
  const all = await shelf('parent');
  assert.deepEqual(
    all.body.items.map((i) => i.title),
    ['Quadratics masterclass', 'Light and reflection', 'Fractions without fear', 'Quadratics at North'],
  );

  const one = await shelf('parent', [['pageSize', '3'], ['page', '1']]);
  const two = await shelf('parent', [['pageSize', '3'], ['page', '2']]);
  assert.equal(one.body.items.length, 3);
  assert.equal(two.body.items.length, 1);
  assert.deepEqual([one.body.total, two.body.total], [4, 4]);
  assert.deepEqual(
    [...one.body.items, ...two.body.items].map((i) => i.id),
    all.body.items.map((i) => i.id),
  );

  const past = await shelf('parent', [['page', '9']]);
  assert.equal(past.status, 200);
  assert.deepEqual([past.body.items.length, past.body.total], [0, 0]);
});

// ================================================================ the chips

test('the chips are one per name, carrying every id by that name, in the school’s order', async () => {
  const { body } = await shelf('parent');
  assert.deepEqual(
    body.classes.map((c) => [c.name, c.ids.slice().sort(), c.courses]),
    [
      ['Grade 9', [school.classes.g9Main], 1],
      ['Grade 10', [school.classes.g10Main, school.classes.g10North].sort(), 3],
    ],
  );
  assert.deepEqual(
    body.subjects.map((s) => [s.name, s.ids.slice().sort(), s.courses]),
    [
      ['Mathematics', [school.subjects.mathsMain, school.subjects.mathsNorth].sort(), 3],
      ['Science', [school.subjects.scienceMain], 1],
    ],
  );
});

test('filters narrow the courses but not the chips', async () => {
  const unfiltered = await shelf('parent');

  // One chip is two classes, so the parameter repeats.
  const grade10 = await shelf('parent', [
    ['classId', school.classes.g10Main],
    ['classId', school.classes.g10North],
  ]);
  assert.equal(grade10.status, 200, JSON.stringify(grade10.body));
  assert.deepEqual(titles(grade10.body), [
    'Light and reflection',
    'Quadratics at North',
    'Quadratics masterclass',
  ]);
  assert.equal(grade10.body.total, 3);
  assert.deepEqual(grade10.body.classes, unfiltered.body.classes);
  assert.deepEqual(grade10.body.subjects, unfiltered.body.subjects);

  // Sent once, it is still a list of one.
  const grade9 = await shelf('parent', [['classId', school.classes.g9Main]]);
  assert.deepEqual(titles(grade9.body), ['Fractions without fear']);

  const science = await shelf('parent', [['subjectId', school.subjects.scienceMain]]);
  assert.deepEqual(titles(science.body), ['Light and reflection']);

  const both = await shelf('parent', [
    ['classId', school.classes.g10Main],
    ['subjectId', school.subjects.mathsMain],
  ]);
  assert.deepEqual(titles(both.body), ['Quadratics masterclass']);
});

test('the search wants every word, in any case, across title, summary, class and subject', async () => {
  const cases = [
    ['QUADR', ['Quadratics at North', 'Quadratics masterclass']],
    // A class name, which is not in any title.
    ['grade 9', ['Fractions without fear']],
    // A subject name and a title word together.
    ['mathematics fractions', ['Fractions without fear']],
    ['science', ['Light and reflection']],
    // From the summary.
    ['discriminants', ['Quadratics masterclass']],
    // Every word: "north" and "science" are never on one course.
    ['north science', []],
    // Characters, not a pattern. "%" matches the summary that has one in it,
    // and "_" matches nothing because nothing has one.
    ['100%', ['Quadratics masterclass']],
    ['_', []],
    // Only space: no search at all.
    ['   ', ['Fractions without fear', 'Light and reflection', 'Quadratics at North', 'Quadratics masterclass']],
  ];
  for (const [q, expected] of cases) {
    const { status, body } = await shelf('parent', [['q', q]]);
    assert.equal(status, 200, `${q}: ${JSON.stringify(body)}`);
    assert.deepEqual(titles(body), expected, `searching "${q}"`);
    assert.equal(body.total, expected.length, `total for "${q}"`);
  }
});

// =========================================================== who sees what

test('reached the way listCourses is: a teacher at one campus sees that campus’s shelf', async () => {
  const { body } = await shelf('teacherMain');
  assert.deepEqual(titles(body), [
    'Fractions without fear',
    'Light and reflection',
    'Quadratics masterclass',
  ]);
  // The chip for Grade 10 is MAIN's alone for them: NORTH's id is not leaked
  // through a chip either.
  const grade10 = body.classes.find((c) => c.name === 'Grade 10');
  assert.deepEqual(grade10.ids, [school.classes.g10Main]);

  // And it is the same set listCourses gives them, less what is not for sale.
  const listed = await fetch(`${base}/v1/learning/courses?status=published&pageSize=200`, {
    headers: { authorization: `Bearer ${token.teacherMain}` },
  }).then((r) => r.json());
  const listedIds = new Set(listed.items.map((c) => c.id));
  for (const item of body.items) assert.ok(listedIds.has(item.id), item.title);
  assert.ok(!listedIds.has(school.courses.north));
});

test('another school’s courses are never on the shelf, whatever the filters name', async () => {
  const mine = await shelf('rival');
  assert.equal(mine.status, 200);
  const rivalIds = new Set(Object.values(rival.courses));
  const schoolIds = new Set(Object.values(school.courses));
  for (const item of mine.body.items) {
    assert.ok(rivalIds.has(item.id));
    assert.ok(!schoolIds.has(item.id));
  }
  assert.equal(mine.body.total, 4);
  for (const chip of [...mine.body.classes, ...mine.body.subjects]) {
    for (const id of chip.ids) {
      assert.ok(!Object.values(school.classes).includes(id));
      assert.ok(!Object.values(school.subjects).includes(id));
    }
  }

  // Naming the other school's classes and subjects finds nothing, rather
  // than finding them.
  const reaching = await shelf('rival', [
    ['classId', school.classes.g10Main],
    ['subjectId', school.subjects.mathsMain],
  ]);
  assert.equal(reaching.status, 200);
  assert.deepEqual([reaching.body.items, reaching.body.total], [[], 0]);

  // And this school's shelf holds none of the rival's.
  const ours = await shelf('parent');
  for (const item of ours.body.items) assert.ok(!rivalIds.has(item.id));
});

test('somebody without the LMS is refused, and nobody signed out gets in', async () => {
  assert.equal((await shelf('clerk')).status, 403);
  assert.equal((await shelf(null)).status, 401);
});

test('a malformed query is refused rather than half-read', async () => {
  for (const query of [
    [['classId', 'not-a-uuid']],
    [['subjectId', school.subjects.mathsMain], ['subjectId', 'nope']],
    [['studentId', 'nope']],
    [['q', 'x'.repeat(101)]],
    [['pageSize', '201']],
    [['page', '0']],
    // Unknown parameters are refused, not dropped.
    [['status', 'draft']],
  ]) {
    const { status } = await shelf('parent', query);
    assert.equal(status, 400, JSON.stringify(query));
  }
});

// ============================================================== held seats

test('held says whether the named child already has the course, and the caller’s own seat otherwise', async () => {
  const seat = await grantSeat(school, school.courses.quadratics, { studentId: school.students.asha });
  await grantSeat(school, school.courses.light, { userId: school.people.learner });

  const held = (body) => body.items.filter((i) => i.held).map((i) => i.title);

  // Asha has Quadratics.
  const forAsha = await shelf('parent', [['studentId', school.students.asha]]);
  assert.equal(forAsha.status, 200, JSON.stringify(forAsha.body));
  assert.deepEqual(held(forAsha.body), ['Quadratics masterclass']);

  // Her mother does not, herself - the same answer buyCourse gives when
  // asked for a seat of her own.
  assert.deepEqual(held((await shelf('parent')).body), []);

  // The learner bought Light for themselves.
  assert.deepEqual(held((await shelf('learner')).body), ['Light and reflection']);

  // A refunded seat is not held.
  await owner.query(
    `UPDATE course_entitlement SET status = 'revoked', revoked_at = now(), revoke_reason = 'Refunded'
      WHERE id = $1`,
    [seat],
  );
  assert.deepEqual(held((await shelf('parent', [['studentId', school.students.asha]])).body), []);
});

test('held is never answered about a child the caller does not reach', async () => {
  // Vikram is not hers.
  const other = await shelf('parent', [['studentId', school.students.vikram]]);
  assert.equal(other.status, 403);

  // Nor is another school's child - the same refusal, not a different one.
  const rivalChild = await shelf('parent', [['studentId', rival.students.asha]]);
  assert.equal(rivalChild.status, 403);
  assert.equal(rivalChild.body.message, other.body.message);

  // The class teacher does reach Vikram.
  assert.equal((await shelf('teacherMain', [['studentId', school.students.vikram]])).status, 200);
});
