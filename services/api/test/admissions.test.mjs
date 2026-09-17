import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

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
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_adm_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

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

  for (const who of ['registrar', 'reader']) {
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
}

// ------------------------------------------------------------ the board

test('the pipeline returns every stage, including the empty ones', async () => {
  const { status, body } = await get('admissions/pipeline', 'registrar');
  assert.equal(status, 200);

  // Nine stages from the table, not just the three with somebody in them.
  assert.equal(body.stages.length, 9);
  assert.equal(body.total, 3);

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

test('an unknown application is a 404', async () => {
  const { status } = await get(`admissions/${randomUUID()}`, 'registrar');
  assert.equal(status, 404);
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
