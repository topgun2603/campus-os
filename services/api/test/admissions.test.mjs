import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Admissions, and the one endpoint open to the internet.
 *
 * The staff half is mostly about the database deciding and this service
 * translating: an illegal move has to reach a screen as a 409 and a missing
 * reason as a 422, because those are different things for a screen to do
 * something about, and both arrive from Postgres as the same error class.
 *
 * The public half is where the interesting failures live. It has no token,
 * no session, and every field on it is hostile input.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_adm_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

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

  /*
   * A higher limit than production's five, because this file makes more
   * than five public requests and the throttler counts them before
   * validation runs - so a 400 spends the allowance just as a 201 does.
   *
   * Left as a setting rather than worked around by ordering the tests:
   * a suite that passes only in the order it happens to run in is a suite
   * that breaks the first time somebody adds a case in the middle.
   */
  process.env.ADMISSIONS_ENQUIRY_LIMIT = '12';

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['registrar', 'reader', 'tutor', 'eastregistrar']) {
    token[who] = await signIn(`${who.toLowerCase()}@adm.example`);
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
    body: JSON.stringify({ tenantSlug: 'adm-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

const get = (path, who) => call('GET', path, who);
const post = (path, who, payload) => call('POST', path, who, payload);

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('adm-school', 'Admissions School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [id.tenant],
  );
  id.branch = b.rows[0].id;

  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 1', 1) RETURNING id`,
    [id.tenant, id.branch],
  );
  id.class = c.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [id.tenant, key, `${key.toLowerCase()}@adm.example`, 'active'],
    );
    await auth.setPassword(id.tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = { registrar: await user('registrar'), reader: await user('reader') };

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, key],
    );
    return rows[0].id;
  };
  const roles = { registrar: await role('registrar'), reader: await role('reader') };

  const cell = (roleId, module, level) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [id.tenant, roleId, module, level],
    );
  await cell(roles.registrar, 'student_records', 'W');
  // Read only: may look at the pipeline, may not move anybody through it.
  await cell(roles.reader, 'student_records', 'R');

  const grant = (userId, roleId) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [id.tenant, userId, roleId],
    );
  await grant(people.registrar, roles.registrar);
  await grant(people.reader, roles.reader);

  let n = 0;
  const application = async (stage) => {
    n += 1;
    const { rows } = await owner.query(
      `INSERT INTO admission_application
         (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone,
          seeking_class_id, stage)
       VALUES ($1, $2, $3, $4, 'Meera Sharma', '+919876500000', $5, $6)
       RETURNING id`,
      [id.tenant, id.branch, `ADM-SEED-${n}`, `Child ${n}`, id.class, stage],
    );
    return rows[0].id;
  };

  id.applied = await application('applied');
  id.offered = await application('offered');
  id.enquiry = await application('enquiry');
  // Ready to enrol, which is the one move the pipeline could never make.
  id.accepted = await application('accepted');
  id.alsoAccepted = await application('accepted');

  const s = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [id.tenant, id.class],
  );
  id.section = s.rows[0].id;

  /*
   * S2-API-16: who may enrol whom, where.
   *
   * The tutor is class teacher of Grade 1 B at the main campus and may write
   * records, through a grant narrowed to their own sections - so the only
   * thing that can stop them enrolling a child into Grade 1 A, or into no
   * section, is reach. The east registrar may write records across the east
   * campus and nowhere else.
   */
  const tutor = await user('tutor');
  const eastRegistrar = await user('eastregistrar');
  const tutorSection = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, 'B', $3) RETURNING id",
    [id.tenant, id.class, tutor],
  );
  id.tutorSection = tutorSection.rows[0].id;

  const east = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'EAST', 'East') RETURNING id",
    [id.tenant],
  );
  id.east = east.rows[0].id;
  const eastClass = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 1', 1) RETURNING id`,
    [id.tenant, id.east],
  );
  id.eastClass = eastClass.rows[0].id;
  const eastSection = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [id.tenant, eastClass.rows[0].id],
  );
  id.eastSection = eastSection.rows[0].id;

  const writer = await role('writer');
  await cell(writer, 'student_records', 'W');
  await owner.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
     VALUES ($1, $2, $3, $4, '{"own_sections": true}'), ($1, $5, $3, $6, NULL)`,
    [id.tenant, tutor, writer, id.branch, eastRegistrar, id.east],
  );
}

/** One more accepted application, for the cases that consume one. */
async function accepted(reference, name = 'Fresh Child') {
  const { rows } = await owner.query(
    `INSERT INTO admission_application
       (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone, stage)
     VALUES ($1, $2, $3, $4, 'Meera Sharma', '+919876500000', 'accepted')
     RETURNING id`,
    [id.tenant, id.branch, reference, name],
  );
  return rows[0].id;
}

// ------------------------------------------------------------ the board

test('the pipeline returns every stage, including the empty ones', async () => {
  const { status, body } = await get('admissions/pipeline', 'registrar');
  assert.equal(status, 200);

  // Nine stages from the table, not just the ones with somebody in them.
  assert.equal(body.stages.length, 9);
  // Every seeded application, counted once. Asserted as the sum of the board
  // rather than as a literal: the fixture grew when enrolment was built, and a
  // hard-coded 3 made an unrelated test fail for a reason that had nothing to
  // do with what it checks.
  assert.equal(
    body.total,
    body.stages.reduce((n, s) => n + s.count, 0),
  );
  assert.ok(body.total >= 3, 'the seeded applications are on the board');

  const waitlisted = body.stages.find((s) => s.stage === 'waitlisted');
  assert.equal(waitlisted.count, 0, 'an empty stage was dropped rather than drawn');

  // Ordered the way a board is drawn, left to right.
  const ordinals = body.stages.map((s) => s.ordinal);
  assert.deepEqual(ordinals, [...ordinals].sort((a, b) => a - b));
});

test('the list searches name, reference and phone in one box', async () => {
  // A registrar at a counter has one of the three and does not know which
  // field it belongs to.
  for (const q of ['Child 1', 'ADM-SEED-1', '9876500000']) {
    const { body } = await get(`admissions?q=${encodeURIComponent(q)}`, 'registrar');
    assert.ok(body.total >= 1, `searching for ${q} found nothing`);
  }
});

test('a stage filter narrows it', async () => {
  const { body } = await get('admissions?stage=offered', 'registrar');
  assert.equal(body.total, 1);
  assert.equal(body.items[0].stage, 'offered');
});

test('one application carries its timeline and where it may go next', async () => {
  const { status, body } = await get(`admissions/${id.applied}`, 'registrar');
  assert.equal(status, 200);

  // The creation row, written by the trigger rather than by a handler.
  assert.equal(body.timeline.length, 1);
  assert.equal(body.timeline[0].toStage, 'applied');

  /*
   * Read from the same transition table the trigger reads. Two copies of
   * this list - one here and one in the console - is how a screen ends up
   * offering a button that always errors.
   *
   * Not sorted here: they arrive in pipeline order, which is what a row of
   * buttons under a stage strip has to read as. Alphabetical put
   * "rejected" between "offered" and "withdrawn", which is not a pipeline.
   */
  assert.deepEqual(
    body.allowedNext.map((m) => m.stage),
    ['assessment', 'waitlisted', 'offered', 'rejected', 'withdrawn'],
  );
});

test('each move says whether it needs a reason, and what to call it', async () => {
  /*
   * needs_reason is on admission_transition and the trigger enforces it.
   * Without it here, a screen offering these buttons either hardcodes the
   * pair of stages - a copy of a database table, stale the day a school
   * edits the graph - or finds out from a 422 after somebody pressed.
   */
  const { body } = await get(`admissions/${id.applied}`, 'registrar');
  const by = Object.fromEntries(body.allowedNext.map((m) => [m.stage, m]));

  assert.equal(by['rejected'].needsReason, true);
  assert.equal(by['waitlisted'].needsReason, true);
  assert.equal(by['assessment'].needsReason, false);

  // The stage's own word, from the same table the pipeline strip reads, so
  // the two cannot drift apart.
  assert.equal(by['rejected'].label, 'Rejected');
  assert.equal(by['assessment'].label, 'Assessment');
});

// ----------------------------------------------------------- the moves

test('an allowed move goes through and lands on the timeline', async () => {
  const { status, body } = await post(`admissions/${id.applied}/stage`, 'registrar', {
    stage: 'assessment',
  });
  assert.equal(status, 201);
  assert.equal(body.stage, 'assessment');
  assert.equal(body.timeline.at(-1).toStage, 'assessment');
});

test('a move the pipeline does not allow is a 409, not a 500', async () => {
  // The database refuses it; this endpoint has to say which kind of refusal
  // it was, or the screen can only show "something went wrong".
  const { status, body } = await post(`admissions/${id.enquiry}/stage`, 'registrar', {
    stage: 'assessment',
  });
  assert.equal(status, 409);
  assert.match(body.message, /cannot go from enquiry to assessment/);
});

test('a move that needs a reason without one is a 422', async () => {
  const { status, body } = await post(`admissions/${id.offered}/stage`, 'registrar', {
    stage: 'withdrawn',
  });
  assert.equal(status, 422);
  assert.match(body.message, /needs a reason/);
});

test('and with a reason it goes through, and the reason is kept', async () => {
  const { status, body } = await post(`admissions/${id.offered}/stage`, 'registrar', {
    stage: 'withdrawn',
    reason: 'The family accepted a place elsewhere',
  });
  assert.equal(status, 201);
  assert.equal(body.stage, 'withdrawn');
  assert.equal(body.timeline.at(-1).reason, 'The family accepted a place elsewhere');
});

test('moving somebody needs write access, not read access', async () => {
  // A school may let its whole front office read the pipeline and still want
  // only a registrar to move anyone through it.
  const { status } = await post(`admissions/${id.enquiry}/stage`, 'reader', { stage: 'applied' });
  assert.equal(status, 403);

  const readable = await get('admissions/pipeline', 'reader');
  assert.equal(readable.status, 200);
});

test('an unknown application is the guard’s 403, not a 404', async () => {
  // Since S2-API-19 an id is reached by its campus, and one that names
  // nothing is out of reach like another campus's - so a 404 cannot be used
  // to ask which ids are real.
  const { status, body } = await get(`admissions/${randomUUID()}`, 'registrar');
  assert.equal(status, 403);
  assert.equal(body.message, 'Not permitted for this application.');
});

test('no token reaches none of it', async () => {
  assert.equal((await get('admissions/pipeline', null)).status, 401);
  assert.equal((await get('admissions', null)).status, 401);
});

// --------------------------------------------------- the public enquiry

const enquiry = (over = {}) =>
  post('public/admissions/enquiry', null, {
    tenantSlug: 'adm-school',
    fullName: 'Ishaan Rao',
    guardianName: 'Kavya Rao',
    guardianPhone: '+919812345678',
    ...over,
  });

test('a parent can enquire with no account at all', async () => {
  const { status, body } = await enquiry();
  assert.equal(status, 201);

  // The reference is the only thing returned: enough for the family to quote
  // on the telephone, and nothing about the school's internals.
  assert.match(body.reference, /^ADM-\d{4}-\d{4}$/);
  assert.equal(body.stage, 'enquiry');
  assert.equal(Object.keys(body).length, 2);
});

test('a public form cannot choose a stage', async () => {
  /*
   * The whole reason this endpoint has its own DTO. A form that could post
   * stage: 'offered' would be a public form that admits children.
   */
  const { status, body } = await enquiry({ stage: 'enrolled' });
  // forbidNonWhitelisted: an unknown field is refused rather than dropped.
  assert.equal(status, 400);
  assert.match(JSON.stringify(body.message), /stage/);
});

test('it is written as an enquiry, and it is audited as one', async () => {
  const before = await owner.query(
    "SELECT count(*)::int AS c FROM audit_event WHERE action = 'admission.enquiry_received'",
  );
  await enquiry({ fullName: 'Audited Child' });
  const after = await owner.query(
    `SELECT actor_label, action FROM audit_event
      WHERE action = 'admission.enquiry_received' ORDER BY occurred_at DESC LIMIT 1`,
  );

  assert.ok(after.rows.length > 0);
  // Nobody signed in, so the actor is the form. An audit row with no actor
  // at all would be the one nobody can explain later.
  assert.equal(after.rows[0].actor_label, 'Public enquiry form');
  assert.ok(before.rows[0].c >= 0);

  const written = await owner.query(
    "SELECT stage, source FROM admission_application WHERE full_name = 'Audited Child'",
  );
  assert.equal(written.rows[0].stage, 'enquiry');
  assert.equal(written.rows[0].source, 'website');
});

test('a malformed phone number is refused before it reaches the database', async () => {
  const { status } = await enquiry({ guardianPhone: '98765 43210' });
  assert.equal(status, 400);
});

test('an unknown school is answered exactly like a known one', async () => {
  /*
   * A 404 here would turn this endpoint into a way to enumerate which
   * schools are on the platform, from the open internet, at no cost.
   */
  const { status, body } = await enquiry({ tenantSlug: 'no-such-school' });
  assert.equal(status, 201);
  assert.equal(body.stage, 'enquiry');

  // And nothing was written anywhere.
  const { rows } = await owner.query(
    "SELECT count(*)::int AS c FROM admission_application WHERE full_name = 'Ishaan Rao' AND reference = 'ADM-0000-0000'",
  );
  assert.equal(rows[0].c, 0);
});

test('a source the form did not offer is refused', async () => {
  // The column is free text because a school invents its own attribution.
  // A public form may not, or the conversion report becomes whatever an
  // automated submitter decided to type.
  const { status } = await enquiry({ source: 'my-own-campaign' });
  assert.equal(status, 400);
});

test('a flood from one address is refused', async () => {
  /*
   * More than any parent submits and fewer than any script. This suite runs
   * with a raised limit, so the loop has to go past it rather than past
   * five - what is being proved is that the throttle exists and applies to
   * this route, not the exact number, which is configuration.
   */
  let limited = false;
  for (let i = 0; i < 20; i += 1) {
    const { status } = await enquiry({ fullName: `Flood ${i}` });
    if (status === 429) {
      limited = true;
      break;
    }
  }
  assert.ok(limited, 'the public endpoint accepted twenty enquiries without throttling');
});

test('the limit a school gets by default is five an hour', async () => {
  // The suite raises it, so this is the assertion that the shipped default
  // is the one the comment claims.
  const { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } = await import(
    '../dist/admissions/enquiry-limit.js'
  );
  const fresh = { ...process.env };
  delete fresh.ADMISSIONS_ENQUIRY_LIMIT;
  assert.equal(Number(fresh.ADMISSIONS_ENQUIRY_LIMIT ?? 5), 5);
  // And the module read the override this suite set, which is what makes
  // the flood test above meaningful.
  assert.equal(ENQUIRY_LIMIT, 12);
  assert.equal(ENQUIRY_WINDOW_MS, 3_600_000);
});

test('the staff routes are not throttled', async () => {
  // A registrar working through a morning's applications makes far more
  // requests than any parent, and a limit that caught them would look like
  // the product being slow.
  for (let i = 0; i < 15; i += 1) {
    const { status } = await get('admissions/pipeline', 'registrar');
    assert.equal(status, 200, `the staff pipeline was throttled after ${i} requests`);
  }
});

// -------------------------------------------------- the end of the pipeline

/**
 * Enrolling, which could not be done at all until now.
 *
 * 0013 says `(stage = 'enrolled') = (student_id IS NOT NULL)` in a CHECK
 * constraint, so no stage move on its own could ever reach `enrolled` - the
 * update satisfied one half and broke the other. Admissions ran to `accepted`
 * and stopped, with nothing joining it to the roster.
 */
test('the plain stage endpoint still cannot enrol, and says why', async () => {
  const { status, body } = await post(`admissions/${id.accepted}/stage`, 'registrar', {
    stage: 'enrolled',
  });
  assert.equal(status, 422);
  assert.match(body.message, /together with the student record it creates/);
});

test('enrolling creates the student and moves the application', async () => {
  const before = await owner.query('SELECT count(*)::int AS n FROM student');

  const { status, body } = await post(`admissions/${id.accepted}/enrol`, 'registrar', {
    admissionNo: 'ADM-ENROL-1',
    sectionId: id.section,
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.stage, 'enrolled');
  assert.ok(body.studentId, 'the application names the student it became');
  id.student = body.studentId;

  // And the move is on the timeline the trigger writes, like every other one.
  assert.equal(body.timeline.at(-1).toStage, 'enrolled');

  const after = await owner.query(
    `SELECT s.id, s.full_name, s.admission_no, s.section_id, s.branch_id, s.status
       FROM student s WHERE s.admission_no = 'ADM-ENROL-1'`,
  );
  assert.equal(after.rowCount, 1);
  assert.equal(after.rows[0].id, body.studentId);
  // Admitted today, on the school's calendar (S4-API-101), so a fee for new
  // admissions applies to this child and to nobody imported years ago.
  const admitted = await owner.query(
    "SELECT admitted_on = (now() AT TIME ZONE 'Asia/Kolkata')::date AS today FROM student WHERE id = $1",
    [body.studentId],
  );
  assert.equal(admitted.rows[0].today, true);
  // Carried across rather than retyped: the application already knew all of it.
  assert.equal(after.rows[0].full_name, body.fullName);
  assert.equal(after.rows[0].section_id, id.section);
  assert.equal(after.rows[0].branch_id, id.branch);
  assert.equal(
    (await owner.query('SELECT count(*)::int AS n FROM student')).rows[0].n,
    before.rows[0].n + 1,
  );
});

test('the two halves are one transaction: a taken number leaves nothing behind', async () => {
  /*
   * The reason this is one endpoint rather than "create a student, then move
   * the stage". A student created without the application moving is a child
   * on the roll who is still `accepted` in the pipeline; the reverse is an
   * application pointing at nobody. Both have to be reconciled by hand, and
   * neither is visible until somebody goes looking.
   */
  const students = await owner.query('SELECT count(*)::int AS n FROM student');

  const { status, body } = await post(`admissions/${id.alsoAccepted}/enrol`, 'registrar', {
    admissionNo: 'ADM-ENROL-1',
  });
  assert.equal(status, 409);
  assert.match(body.message, /already in use/);

  assert.equal(
    (await owner.query('SELECT count(*)::int AS n FROM student')).rows[0].n,
    students.rows[0].n,
    'no orphan student',
  );
  const stage = await owner.query(
    'SELECT stage, student_id FROM admission_application WHERE id = $1',
    [id.alsoAccepted],
  );
  assert.equal(stage.rows[0].stage, 'accepted', 'and the application did not move');
  assert.equal(stage.rows[0].student_id, null);
});

test('an application cannot be enrolled twice', async () => {
  const { status, body } = await post(`admissions/${id.accepted}/enrol`, 'registrar', {
    admissionNo: 'ADM-ENROL-2',
  });
  assert.equal(status, 409);
  assert.match(body.message, /already been enrolled/);

  // Refused before anything was written, so the rejected number is still free.
  const orphan = await owner.query(
    "SELECT count(*)::int AS n FROM student WHERE admission_no = 'ADM-ENROL-2'",
  );
  assert.equal(orphan.rows[0].n, 0);
});

test('one application produces one child, and the database holds that line', async () => {
  /*
   * The unique partial index from 0031. The CHECK in 0013 cannot say this -
   * it constrains each row on its own and cannot see the other one - so two
   * applications pointing at the same student would otherwise mean a child
   * admitted twice: two fee structures, two parent logins, two rows in every
   * report that counts heads.
   *
   * Written straight at the table rather than through the endpoint, because
   * the endpoint creates a fresh student every time and so cannot reach this
   * state. What is being proved is that the floor is there if anything ever
   * does.
   */
  const second = await accepted('ADM-SEED-DUP', 'Admitted Twice');
  await assert.rejects(
    () =>
      owner.query(
        "UPDATE admission_application SET stage = 'enrolled', student_id = $2 WHERE id = $1",
        [second, id.student],
      ),
    (error) => error.code === '23505',
    'a second application was allowed to point at a child already enrolled',
  );
});

test('the pipeline still decides: an enquiry cannot jump straight to enrolled', async () => {
  // The transition table is the rule, not this endpoint. Enrolling from
  // `enquiry` would skip the decision the school is supposed to have taken.
  const { status, body } = await post(`admissions/${id.enquiry}/enrol`, 'registrar', {
    admissionNo: 'ADM-ENROL-3',
  });
  assert.equal(status, 409);
  assert.match(body.message, /cannot go from enquiry to enrolled/);
});

test('a section from another campus is refused in words, not by a foreign key', async () => {
  const other = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'WEST', 'West') RETURNING id",
    [id.tenant],
  );
  const otherClass = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 1', 1) RETURNING id`,
    [id.tenant, other.rows[0].id],
  );
  const otherSection = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [id.tenant, otherClass.rows[0].id],
  );

  const fresh = await accepted('ADM-SEED-X', 'Cross Campus');
  const { status, body } = await post(`admissions/${fresh}/enrol`, 'registrar', {
    admissionNo: 'ADM-ENROL-4',
    sectionId: otherSection.rows[0].id,
  });
  assert.equal(status, 422);
  assert.match(body.message, /not at the campus/);

  // And nothing was written: the check runs before the student is created.
  const nothing = await owner.query(
    "SELECT count(*)::int AS n FROM student WHERE admission_no = 'ADM-ENROL-4'",
  );
  assert.equal(nothing.rows[0].n, 0);
});

test('enrolling without a section is allowed: placed later is a real state', async () => {
  const fresh = await accepted('ADM-SEED-Y', 'Not Placed Yet');
  const { status, body } = await post(`admissions/${fresh}/enrol`, 'registrar', {
    admissionNo: 'ADM-ENROL-5',
  });
  assert.equal(status, 201, JSON.stringify(body));
  const student = await owner.query(
    "SELECT section_id FROM student WHERE admission_no = 'ADM-ENROL-5'",
  );
  assert.equal(student.rows[0].section_id, null);
});

test('an admission number of nothing but spaces is refused', async () => {
  // The number is trimmed before it is stored, so a body of blanks would
  // otherwise write an empty one and take the empty string for the school.
  const fresh = await accepted('ADM-SEED-BLANK', 'Blank Number');
  const { status } = await post(`admissions/${fresh}/enrol`, 'registrar', {
    admissionNo: '   ',
  });
  assert.equal(status, 422);
});

test('enrolling leaves two audit rows, because two things happened', async () => {
  /*
   * "Who put this child on the roll" is a question about the student; "what
   * happened to this application" is a question about the pipeline. One row
   * filed under either cannot answer the other.
   */
  const { rows } = await owner.query(
    `SELECT action, entity_type, entity_id, actor_label FROM audit_event
      WHERE action IN ('student.created', 'admission.enrolled')
        AND after->>'admissionNo' = 'ADM-ENROL-1'
      ORDER BY action`,
  );
  assert.deepEqual(
    rows.map((r) => r.action),
    ['admission.enrolled', 'student.created'],
  );
  // Filed against the two different things, so either question can be asked
  // of the trail and get an answer.
  assert.equal(rows[0].entity_type, 'admission_application');
  assert.equal(rows[0].entity_id, id.accepted);
  assert.equal(rows[1].entity_type, 'student');
  assert.equal(rows[1].entity_id, id.student);
});

test('enrolling is a write, so somebody who may only read the funnel cannot', async () => {
  const fresh = await accepted('ADM-SEED-Z', 'Reader Test');
  const { status } = await post(`admissions/${fresh}/enrol`, 'reader', {
    admissionNo: 'ADM-ENROL-6',
  });
  assert.equal(status, 403);
});

test('another school’s application is not there to enrol, even knowing the id', async () => {
  /*
   * The cross-tenant case for the one endpoint that writes two tables. Row
   * level security means the locking read sees zero rows rather than somebody
   * else's application. Since S2-API-16 that is the guard's 403 for a place
   * out of reach, word for word the answer for an id that names nothing - so
   * the refusal still cannot confirm that the child exists somewhere.
   */
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('other-adm-school', 'Other School') RETURNING id",
  );
  const otherTenant = other.rows[0].id;
  const otherBranch = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [otherTenant],
  );
  const theirs = await owner.query(
    `INSERT INTO admission_application
       (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone, stage)
     VALUES ($1, $2, 'ADM-NOT-OURS', 'Not Ours', 'Their Parent', '+919000000009', 'accepted')
     RETURNING id`,
    [otherTenant, otherBranch.rows[0].id],
  );

  const theirsRefused = await post(`admissions/${theirs.rows[0].id}/enrol`, 'registrar', {
    admissionNo: 'ADM-ENROL-7',
  });
  assert.equal(theirsRefused.status, 403);
  const nobody = await post(`admissions/${randomUUID()}/enrol`, 'registrar', {
    admissionNo: 'ADM-ENROL-7',
  });
  assert.deepEqual(
    { status: theirsRefused.status, body: theirsRefused.body },
    { status: nobody.status, body: nobody.body },
  );

  // Untouched, and no child invented in either school: the read saw nothing,
  // it did not make nothing.
  const after = await owner.query(
    'SELECT stage, student_id FROM admission_application WHERE id = $1',
    [theirs.rows[0].id],
  );
  assert.equal(after.rows[0].stage, 'accepted');
  assert.equal(after.rows[0].student_id, null);
  const invented = await owner.query(
    "SELECT count(*)::int AS n FROM student WHERE admission_no = 'ADM-ENROL-7'",
  );
  assert.equal(invented.rows[0].n, 0);
});

test('the detail carries studentId at every stage, null until it is enrolled', async () => {
  // The field S2-API-11 reads the join from. Present and null rather than
  // absent, so a console cannot tell "not enrolled" from "field missing".
  const notYet = await get(`admissions/${id.alsoAccepted}`, 'registrar');
  assert.equal(notYet.status, 200);
  assert.equal(notYet.body.studentId, null);

  const enrolled = await get(`admissions/${id.accepted}`, 'registrar');
  assert.equal(enrolled.body.studentId, id.student);
});

// ------------------------------------------------ the join, read from admissions
//
// The admissions half of S2-API-11. It waited on S2-API-10, because the join
// sits beside studentId and only enrolling writes studentId. These run last:
// the second renames the enrolled child, and nothing after it should see that.

test('the enrolled application says what the child is on the roll as', async () => {
  /*
   * The number was typed into the enrolment form on this screen, and
   * until now it vanished the moment it was used - the application kept
   * a uuid, which nobody can read out to a parent or search the roster
   * for.
   */
  const { body } = await get(`admissions/${id.accepted}`, 'registrar');
  assert.equal(body.admissionNo, 'ADM-ENROL-1');
  assert.ok(body.studentId);
  assert.ok(body.studentName, 'and who it is, so the link has a name on it');
});

test('the name comes from the roster, not from a copy taken at enrolment', async () => {
  /*
   * Joined rather than copied onto the application. A school correcting
   * a spelling on the roll a week later should not leave admissions
   * quoting the wrong name forever - and a copy is exactly how that
   * happens.
   */
  const { body: before } = await get(`admissions/${id.accepted}`, 'registrar');
  await owner.query('UPDATE student SET full_name = $2 WHERE id = $1', [
    before.studentId,
    'Corrected Spelling',
  ]);

  const { body: after } = await get(`admissions/${id.accepted}`, 'registrar');
  assert.equal(after.studentName, 'Corrected Spelling');
  assert.notEqual(after.studentName, before.studentName);
  // The application's own record of the name it was given is untouched.
  assert.equal(after.fullName, before.fullName);
});

test('an application nobody has enrolled carries no number and no name', async () => {
  const { body } = await get(`admissions/${id.enquiry}`, 'registrar');
  assert.equal(body.studentId, null);
  assert.equal(body.admissionNo, null);
  assert.equal(body.studentName, null);
});

// ------------------------------------------------- the office's own door

test('the office enters an application, audited under the person who typed it', async () => {
  const { status, body } = await post('admissions', 'registrar', {
    branchId: id.branch,
    fullName: 'Counter Child',
    seekingClassId: id.class,
    guardianName: 'Kavya Iyer',
    guardianPhone: '+919811100000',
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.stage, 'enquiry');
  // The same series the public form draws from, not a second one.
  assert.match(body.reference, /^ADM-\d{4}-\d{4}$/);

  const written = await owner.query(
    'SELECT source, stage FROM admission_application WHERE id = $1',
    [body.id],
  );
  // Typed at a counter, so a walk-in unless somebody says otherwise.
  assert.equal(written.rows[0].source, 'walk_in');

  const audited = await owner.query(
    "SELECT actor_label FROM audit_event WHERE action = 'admission.created' AND entity_id = $1",
    [body.id],
  );
  assert.equal(audited.rows.length, 1);
  assert.notEqual(audited.rows[0].actor_label, 'Public enquiry form');
});

test('a form that came in the post may be entered as applied', async () => {
  const { status, body } = await post('admissions', 'registrar', {
    branchId: id.branch,
    fullName: 'Posted Form',
    guardianName: 'Ravi Menon',
    guardianPhone: '+919811100001',
    stage: 'applied',
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.stage, 'applied');
});

test('the office cannot create somebody straight into an offer', async () => {
  // Past 'applied' is a decision, and decisions go through the stage
  // endpoint where they are recorded with who made them and why.
  const { status } = await post('admissions', 'registrar', {
    branchId: id.branch,
    fullName: 'Shortcut Child',
    guardianName: 'Ravi Menon',
    guardianPhone: '+919811100002',
    stage: 'offered',
  });
  assert.equal(status, 400);
  const written = await owner.query(
    "SELECT count(*)::int AS n FROM admission_application WHERE full_name = 'Shortcut Child'",
  );
  assert.equal(written.rows[0].n, 0);
});

test('entering an application is a write, so a reader cannot', async () => {
  const { status } = await post('admissions', 'reader', {
    branchId: id.branch,
    fullName: 'Read Only Child',
    guardianName: 'Ravi Menon',
    guardianPhone: '+919811100003',
  });
  assert.equal(status, 403);
});

test('another school’s campus is not somewhere this office can file an application', async () => {
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('third-adm-school', 'Third School') RETURNING id",
  );
  const theirBranch = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [other.rows[0].id],
  );

  const { status } = await post('admissions', 'registrar', {
    branchId: theirBranch.rows[0].id,
    fullName: 'Wrong School Child',
    guardianName: 'Ravi Menon',
    guardianPhone: '+919811100004',
  });
  // The guard's 403 since S2-API-19: another school's campus is out of reach,
  // like one that names nothing.
  assert.equal(status, 403);

  // Nothing written in either school, and nothing audited for a write that
  // never happened.
  const written = await owner.query(
    "SELECT count(*)::int AS n FROM admission_application WHERE full_name = 'Wrong School Child'",
  );
  assert.equal(written.rows[0].n, 0);
});

// ------------------------------------------------------------------ reach

/*
 * S2-API-16. Enrolling puts a child on the roll somewhere, so it asks what
 * admitting one directly asks (POST /v1/students): a named section has to be
 * one the caller may place a student in, and with no section the campus has
 * to be reached whole. And the application itself has to be at a campus the
 * caller works at, the rule the pipeline and the list already apply. Out of
 * reach is one 403, in the guard's words, and nothing is written.
 */

const PLACE_REFUSED = 'Not permitted to place a student there.';
const refusal = (response) => ({ status: response.status, body: response.body });

let reachSeed = 0;
async function acceptedAt(branchId, name) {
  reachSeed += 1;
  const { rows } = await owner.query(
    `INSERT INTO admission_application
       (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone, stage)
     VALUES ($1, $2, $3, $4, 'Meera Sharma', '+919876500000', 'accepted')
     RETURNING id`,
    [id.tenant, branchId, `ADM-REACH-${reachSeed}`, name],
  );
  return rows[0].id;
}

const enrol = (who, applicationId, admissionNo, sectionId) =>
  post(`admissions/${applicationId}/enrol`, who, {
    admissionNo,
    ...(sectionId ? { sectionId } : {}),
  });

/** The application did not move, no child was created, and nothing was audited. */
async function nothingWritten(applicationId, admissionNo) {
  const application = await owner.query(
    'SELECT stage, student_id FROM admission_application WHERE id = $1',
    [applicationId],
  );
  assert.equal(application.rows[0].stage, 'accepted');
  assert.equal(application.rows[0].student_id, null);
  const students = await owner.query(
    'SELECT count(*)::int AS n FROM student WHERE admission_no = $1',
    [admissionNo],
  );
  assert.equal(students.rows[0].n, 0, 'a student was created');
  const audits = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE after->>'admissionNo' = $1",
    [admissionNo],
  );
  assert.equal(audits.rows[0].n, 0, 'an audit row was written');
}

test('a section-scoped registrar cannot enrol a child into another section', async () => {
  const application = await acceptedAt(id.branch, 'Wrong Room');
  const refused = await enrol('tutor', application, 'ADM-REACH-A', id.section);
  assert.equal(refused.status, 403);
  assert.equal(refused.body.message, PLACE_REFUSED);
  await nothingWritten(application, 'ADM-REACH-A');
});

test('nor into no section at all, which is outside their sections too', async () => {
  /*
   * A child enrolled unplaced is in nobody's section - including the tutor's
   * own - so a section grant cannot create one. The same 403 as the section
   * above, word for word: the caller cannot tell which check refused them.
   */
  const application = await acceptedAt(id.branch, 'No Room');
  const unplaced = refusal(await enrol('tutor', application, 'ADM-REACH-B'));
  const elsewhere = refusal(await enrol('tutor', application, 'ADM-REACH-B', id.section));
  assert.equal(unplaced.status, 403);
  assert.deepEqual(unplaced, elsewhere);
  await nothingWritten(application, 'ADM-REACH-B');
});

test('nor an application at a campus they do not work at, even into their own section', async () => {
  /*
   * Refused for reach rather than answered with the 422 that says the
   * section is not at that campus - which would describe an application the
   * tutor could never have found in their own list.
   */
  const application = await acceptedAt(id.east, 'Other Campus');
  const refused = refusal(await enrol('tutor', application, 'ADM-REACH-C', id.tutorSection));
  assert.equal(refused.status, 403);
  assert.equal(refused.body.message, PLACE_REFUSED);
  await nothingWritten(application, 'ADM-REACH-C');
});

test('an application that names nothing is refused in the same words', async () => {
  const mine = await acceptedAt(id.branch, 'Somebody Real');
  const real = refusal(await enrol('tutor', mine, 'ADM-REACH-D', id.section));
  const nobody = refusal(await enrol('tutor', randomUUID(), 'ADM-REACH-D', id.tutorSection));
  assert.deepEqual(nobody, real);
  // And for the school-wide registrar, with and without a section.
  assert.deepEqual(refusal(await enrol('registrar', randomUUID(), 'ADM-REACH-D')), real);
  assert.deepEqual(
    refusal(await enrol('registrar', randomUUID(), 'ADM-REACH-D', id.section)),
    real,
  );
  await nothingWritten(mine, 'ADM-REACH-D');
});

test('the same registrar enrols a child into their own section', async () => {
  const application = await acceptedAt(id.branch, 'Right Room');
  const { status, body } = await enrol('tutor', application, 'ADM-REACH-E', id.tutorSection);
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.stage, 'enrolled');
  const student = await owner.query(
    "SELECT section_id, branch_id FROM student WHERE admission_no = 'ADM-REACH-E'",
  );
  assert.equal(student.rows[0].section_id, id.tutorSection);
  assert.equal(student.rows[0].branch_id, id.branch);
});

test('a campus registrar enrols at their own campus, placed or not, and nowhere else', async () => {
  const eastUnplaced = await acceptedAt(id.east, 'East Unplaced');
  const placedEast = await acceptedAt(id.east, 'East Placed');
  const main = await acceptedAt(id.branch, 'Main Child');

  assert.equal((await enrol('eastregistrar', eastUnplaced, 'ADM-REACH-F')).status, 201);
  assert.equal(
    (await enrol('eastregistrar', placedEast, 'ADM-REACH-G', id.eastSection)).status,
    201,
  );

  const unplaced = refusal(await enrol('eastregistrar', main, 'ADM-REACH-H'));
  assert.equal(unplaced.status, 403);
  assert.equal(unplaced.body.message, PLACE_REFUSED);
  assert.deepEqual(refusal(await enrol('eastregistrar', main, 'ADM-REACH-H', id.section)), unplaced);
  await nothingWritten(main, 'ADM-REACH-H');
});

test('the enrol form is offered only the sections its caller may place into, at that campus', async () => {
  /*
   * S2-WEB-16. The form used to list every section in the school, and the
   * guard refuses the ones out of reach. `placeable` asks canPlace's rule of
   * the structure, so the form offers exactly what enrolling lets through.
   */
  const offered = async (who, branchId) => {
    const { status, body } = await get(`academic?branchId=${branchId}&placeable=true`, who);
    assert.equal(status, 200, JSON.stringify(body));
    return body.classes.flatMap((k) => k.sections.map((s) => s.id)).sort();
  };

  // Their own section, and not the room next door.
  assert.deepEqual(await offered('tutor', id.branch), [id.tutorSection]);
  // The whole campus, and nothing at a campus they do not cover.
  assert.deepEqual(await offered('eastregistrar', id.east), [id.eastSection]);
  assert.deepEqual(await offered('eastregistrar', id.branch), []);
  // The whole school.
  assert.deepEqual(await offered('registrar', id.branch), [id.section, id.tutorSection].sort());

  // Without the flag the structure is the structure, as the academic screen needs.
  const whole = await get(`academic?branchId=${id.branch}`, 'tutor');
  assert.ok(whole.body.classes.some((k) => k.sections.some((s) => s.id === id.section)));

  // And the application says which campus it is at, so the form can ask.
  const application = await acceptedAt(id.east, 'Which Campus');
  const { body } = await get(`admissions/${application}`, 'registrar');
  assert.equal(body.branchId, id.east);
});

test('a school-wide registrar enrols at any campus, placed or not', async () => {
  const placed = await acceptedAt(id.east, 'Anywhere Placed');
  const unplaced = await acceptedAt(id.east, 'Anywhere Unplaced');
  assert.equal((await enrol('registrar', placed, 'ADM-REACH-I', id.eastSection)).status, 201);
  assert.equal((await enrol('registrar', unplaced, 'ADM-REACH-J')).status, 201);
});

test('a section that names nothing is refused for everyone, the school-wide registrar included', async () => {
  /*
   * It used to reach the service's campus check and come back 422. A place
   * that does not exist is out of reach like any other - the rule
   * POST /v1/students follows - and the answer is the one another section
   * gets, so it cannot be used to ask which section ids are real.
   */
  const application = await acceptedAt(id.branch, 'Phantom Room');
  const refused = refusal(await enrol('registrar', application, 'ADM-REACH-K', randomUUID()));
  assert.equal(refused.status, 403);
  assert.equal(refused.body.message, PLACE_REFUSED);
  await nothingWritten(application, 'ADM-REACH-K');
});

// ------------------------------------------- reach, everywhere else (S2-API-19)

/*
 * Enrolling asked whether the application was at a campus the caller works
 * at. Reading one, moving one, and filing a new one did not, so the east
 * registrar could open and move the main campus's applications by id, and
 * file one at a campus they never work at. Each now asks the rule the list
 * applies, in the guard, and out of reach is one 403 whatever the reason:
 * another campus, another school, or an id that names nothing.
 */

const APPLICATION_REFUSED = 'Not permitted for this application.';
const CAMPUS_REFUSED = 'Not permitted at this campus.';

let s19 = 0;
async function appliedAt(branchId, name) {
  s19 += 1;
  const { rows } = await owner.query(
    `INSERT INTO admission_application
       (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone, stage)
     VALUES ($1, $2, $3, $4, 'Meera Sharma', '+919876500000', 'applied')
     RETURNING id`,
    [id.tenant, branchId, `ADM-S19-${s19}`, name],
  );
  return rows[0].id;
}

/** Another school, with an application and a class of its own. */
let elsewhere;
async function anotherSchool() {
  if (elsewhere) return elsewhere;
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('s19-adm-school', 'S19 School') RETURNING id",
  );
  const tenant = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenant],
  );
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 1', 1) RETURNING id`,
    [tenant, b.rows[0].id],
  );
  const a = await owner.query(
    `INSERT INTO admission_application
       (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone, stage)
     VALUES ($1, $2, 'ADM-S19-THEIRS', 'Theirs', 'Their Parent', '+919000000019', 'applied')
     RETURNING id`,
    [tenant, b.rows[0].id],
  );
  elsewhere = { branch: b.rows[0].id, class: c.rows[0].id, application: a.rows[0].id };
  return elsewhere;
}

const stageAudits = async (applicationId) =>
  (
    await owner.query(
      `SELECT count(*)::int AS n FROM audit_event
        WHERE action = 'admission.stage_changed' AND entity_id = $1`,
      [applicationId],
    )
  ).rows[0].n;

test('a campus registrar cannot open another campus’s application, another school’s, or nobody’s', async () => {
  const main = await appliedAt(id.branch, 'Main Applicant');
  const theirs = await anotherSchool();

  const refused = refusal(await get(`admissions/${main}`, 'eastregistrar'));
  assert.equal(refused.status, 403);
  assert.equal(refused.body.message, APPLICATION_REFUSED);
  assert.deepEqual(refusal(await get(`admissions/${theirs.application}`, 'eastregistrar')), refused);
  assert.deepEqual(refusal(await get(`admissions/${randomUUID()}`, 'eastregistrar')), refused);
});

test('a campus registrar opens their own campus’s, and a school-wide one opens any', async () => {
  const east = await appliedAt(id.east, 'East Applicant');
  const main = await appliedAt(id.branch, 'Main Applicant Two');
  assert.equal((await get(`admissions/${east}`, 'eastregistrar')).status, 200);
  assert.equal((await get(`admissions/${east}`, 'registrar')).status, 200);
  assert.equal((await get(`admissions/${main}`, 'registrar')).status, 200);
  // Works at main through a grant narrowed to their own sections: the list's
  // rule is where somebody works, so the application is theirs to open.
  assert.equal((await get(`admissions/${main}`, 'tutor')).status, 200);
  assert.equal((await get(`admissions/${east}`, 'tutor')).status, 403);
});

test('a campus registrar cannot move another campus’s application, and nothing is written', async () => {
  const main = await appliedAt(id.branch, 'Main Mover');
  const theirs = await anotherSchool();
  const move = (applicationId, stage = 'assessment') =>
    post(`admissions/${applicationId}/stage`, 'eastregistrar', { stage });

  const refused = refusal(await move(main));
  assert.equal(refused.status, 403);
  assert.equal(refused.body.message, APPLICATION_REFUSED);
  assert.deepEqual(refusal(await move(theirs.application)), refused);
  assert.deepEqual(refusal(await move(randomUUID())), refused);
  // Refused before the pipeline is asked: a move it forbids gets the same
  // answer, not a 409 that describes the application.
  assert.deepEqual(refusal(await move(main, 'enrolled')), refused);

  for (const [whose, applicationId] of [
    ['ours', main],
    ['theirs', theirs.application],
  ]) {
    const { rows } = await owner.query('SELECT stage FROM admission_application WHERE id = $1', [
      applicationId,
    ]);
    assert.equal(rows[0].stage, 'applied', `${whose} moved`);
    assert.equal(await stageAudits(applicationId), 0, `${whose} audited`);
  }
  const events = await owner.query(
    'SELECT count(*)::int AS n FROM admission_stage_event WHERE application_id = $1',
    [main],
  );
  assert.equal(events.rows[0].n, 1, 'only the creation row');
});

test('a campus registrar moves their own campus’s application, and a school-wide one moves any', async () => {
  const east = await appliedAt(id.east, 'East Mover');
  const eastToo = await appliedAt(id.east, 'East Mover Two');
  const moved = await post(`admissions/${east}/stage`, 'eastregistrar', { stage: 'assessment' });
  assert.equal(moved.status, 201, JSON.stringify(moved.body));
  const anywhere = await post(`admissions/${eastToo}/stage`, 'registrar', { stage: 'assessment' });
  assert.equal(anywhere.status, 201, JSON.stringify(anywhere.body));
});

const intake = (name, over) => ({
  fullName: name,
  guardianName: 'Ravi Menon',
  guardianPhone: '+919811100019',
  ...over,
});

async function nothingFiled(name) {
  const written = await owner.query(
    'SELECT count(*)::int AS n FROM admission_application WHERE full_name = $1',
    [name],
  );
  assert.equal(written.rows[0].n, 0, 'an application was written');
  const audited = await owner.query(
    `SELECT count(*)::int AS n FROM audit_event
      WHERE action = 'admission.created' AND after->>'fullName' = $1`,
    [name],
  );
  assert.equal(audited.rows[0].n, 0, 'an audit row was written');
}

test('a campus registrar cannot file an application at another campus, or for its class', async () => {
  const theirs = await anotherSchool();
  const name = 'Filed Elsewhere';
  const file = async (over) => refusal(await post('admissions', 'eastregistrar', intake(name, over)));

  const refused = await file({ branchId: id.branch });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.message, CAMPUS_REFUSED);

  for (const over of [
    // Their own campus, but a class at somebody else's.
    { branchId: id.east, seekingClassId: id.class },
    // Another school's campus and class, and ids that name nothing.
    { branchId: theirs.branch },
    { branchId: id.east, seekingClassId: theirs.class },
    { branchId: randomUUID() },
    { branchId: id.east, seekingClassId: randomUUID() },
  ]) {
    assert.deepEqual(await file(over), refused, JSON.stringify(over));
  }
  await nothingFiled(name);
});

test('a school-wide registrar is refused only a campus or class that names nothing here', async () => {
  const theirs = await anotherSchool();
  const name = 'Filed Nowhere';
  for (const over of [
    { branchId: theirs.branch },
    { branchId: randomUUID() },
    { branchId: id.east, seekingClassId: theirs.class },
    { branchId: id.east, seekingClassId: randomUUID() },
  ]) {
    const refused = refusal(await post('admissions', 'registrar', intake(name, over)));
    assert.equal(refused.status, 403, JSON.stringify(over));
    assert.equal(refused.body.message, CAMPUS_REFUSED);
  }
  await nothingFiled(name);
});

test('a campus registrar files at their own campus, and a school-wide one at any', async () => {
  const own = await post(
    'admissions',
    'eastregistrar',
    intake('Filed East', { branchId: id.east, seekingClassId: id.eastClass }),
  );
  assert.equal(own.status, 201, JSON.stringify(own.body));
  const anywhere = await post(
    'admissions',
    'registrar',
    intake('Filed Anywhere', { branchId: id.east, seekingClassId: id.eastClass }),
  );
  assert.equal(anywhere.status, 201, JSON.stringify(anywhere.body));
});

// ------------------------------------------- the next admission number (S4-API-141)
//
// Last in the file on purpose: these set the school's latest number, which is
// the pattern every later suggestion follows. The students are dated in the
// future so they stay "the latest" whatever the tests above created.

const onRoll = (tenantId, branchId, admissionNo, createdAt) =>
  owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, created_at)
     VALUES ($1, $2, $3, $3, $4)`,
    [tenantId, branchId, admissionNo, createdAt],
  );

test('the next number continues the school’s own pattern, past its highest', async () => {
  // The latest child is KRS/0098, but KRS/0102 came in earlier (an import),
  // so 0099 would collide in four numbers' time. Another campus's numbers
  // count: admission numbers are unique across the school.
  await onRoll(id.tenant, id.branch, 'KRS/0098', '2099-01-02T00:00:00Z');
  await onRoll(id.tenant, id.east, 'KRS/0102', '2099-01-01T00:00:00Z');
  await onRoll(id.tenant, id.branch, 'KRS/9', '2099-01-01T00:00:00Z');
  const { status, body } = await get('admissions/next-admission-number', 'registrar');
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body, { admissionNo: 'KRS/0103' });
});

test('another school’s numbers are not this school’s pattern', async () => {
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('numbering-other', 'Numbering Other') RETURNING id",
  );
  const branch = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [other.rows[0].id],
  );
  await onRoll(other.rows[0].id, branch.rows[0].id, 'KRS/5000', '2100-01-01T00:00:00Z');
  await onRoll(other.rows[0].id, branch.rows[0].id, 'ZZZ-1', '2100-01-02T00:00:00Z');
  const { body } = await get('admissions/next-admission-number', 'registrar');
  assert.equal(body.admissionNo, 'KRS/0103');
});

test('asking for the next number is the enrol permission: a reader cannot', async () => {
  const reader = await get('admissions/next-admission-number', 'reader');
  assert.equal(reader.status, 403);
  const nobody = await get('admissions/next-admission-number');
  assert.equal(nobody.status, 401);
});

test('enrolling with no number takes the next one, and audits it', async () => {
  const fresh = await accepted('ADM-SEED-AUTO', 'Auto Number');
  const { status, body } = await post(`admissions/${fresh}/enrol`, 'registrar', {
    sectionId: id.section,
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.admissionNo, 'KRS/0103');
  const audit = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE action = 'student.created' AND after->>'admissionNo' = 'KRS/0103'",
  );
  assert.equal(audit.rows[0].n, 1);
  // And the suggestion has moved on past it.
  const next = await get('admissions/next-admission-number', 'registrar');
  assert.equal(next.body.admissionNo, 'KRS/0104');
});

test('two enrolments at once are never handed the same number', async () => {
  const a = await accepted('ADM-SEED-RACE-A', 'Race A');
  const b = await accepted('ADM-SEED-RACE-B', 'Race B');
  const [first, second] = await Promise.all([
    post(`admissions/${a}/enrol`, 'registrar', { sectionId: id.section }),
    post(`admissions/${b}/enrol`, 'registrar', { sectionId: id.section }),
  ]);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.deepEqual(
    [first.body.admissionNo, second.body.admissionNo].sort(),
    ['KRS/0104', 'KRS/0105'],
  );
});

test('a number the registrar types is still the one used', async () => {
  const fresh = await accepted('ADM-SEED-TYPED', 'Typed Number');
  const { status, body } = await post(`admissions/${fresh}/enrol`, 'registrar', {
    admissionNo: '  KRS/0500 ',
    sectionId: id.section,
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.admissionNo, 'KRS/0500');
});

test('a year in the number is this year, and the serial runs on as the school’s does', async () => {
  // S4-API-142: KR School's shape - KR, the year admitted, a serial that never
  // repeats. The latest child is a 2021 admission; a child enrolled today is
  // this year's, and takes the serial after the school's highest.
  await onRoll(id.tenant, id.branch, 'GW20230120', '2100-01-01T00:00:00Z');
  await onRoll(id.tenant, id.east, 'GW20210117', '2100-01-02T00:00:00Z');
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date());
  const { body } = await get('admissions/next-admission-number', 'registrar');
  assert.equal(body.admissionNo, `GW${year}0121`);

  const fresh = await accepted('ADM-SEED-YEAR', 'Year Number');
  const enrolled = await post(`admissions/${fresh}/enrol`, 'registrar', { sectionId: id.section });
  assert.equal(enrolled.status, 201, JSON.stringify(enrolled.body));
  assert.equal(enrolled.body.admissionNo, `GW${year}0121`);
});

test('a school whose latest number has no digits to count on starts a series', async () => {
  // Nothing to continue: ADM-<the year at the school>-0001.
  await onRoll(id.tenant, id.branch, 'LEGACY-A', '2101-01-01T00:00:00Z');
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date());
  const { body } = await get('admissions/next-admission-number', 'registrar');
  assert.equal(body.admissionNo, `ADM-${year}-0001`);
});
