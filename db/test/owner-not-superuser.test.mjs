import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The database's own code, run by an owner that is not a superuser. S1-DAT-12.
 *
 * Every other test in this repository migrates as `postgres`, a superuser,
 * which bypasses row level security whatever a table says. So every SECURITY
 * DEFINER function - which runs as its owner, the role that ran the migration
 * - has only ever been tested by somebody for whom no policy exists. On RDS
 * the owner is the master user: not a superuser, and every table FORCEs row
 * level security, whose policies were written for ai_school_app alone. For an
 * owner no policy names, FORCE means no row at all - the admissions guard
 * found no allowed moves, the exam guards counted nothing and waved
 * everything through or refused everything, sign-in resolved no school, and
 * the AI service's audit write was refused.
 *
 * This file builds that database: an owner role with no SUPERUSER and no
 * BYPASSRLS (CREATEDB and CREATEROLE, as RDS's master has), the database
 * created OWNED by it, migrated BY it. Then it calls every SECURITY DEFINER
 * function the schema has, the way the API and the AI service do, and holds
 * each to what it is for. A catalogue walk makes a new one fail here until
 * somebody adds it.
 *
 * It is also the proof that a fresh production database migrates at all
 * (S1-DAT-13): the database starts empty and the owner applies every
 * migration, 0001 to the latest, with nothing lent to it. Until then 0042 -
 * which seeds the open learning tenant into `tenant`, where no policy lets
 * the owner write - needed BYPASSRLS granted for that one file. The migrator
 * now lifts FORCE on the two tables 0042 writes, inside its transaction only
 * (LIFTS_FORCE in packages/migrate), and this file grants nothing.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const suffix = randomUUID().replaceAll('-', '').slice(0, 20);
const dbName = `ai_school_owner_${suffix}`;
const OWNER = `ai_school_owner_${suffix}`;
const OWNER_PASSWORD = `owner-${suffix}`;

/**
 * Every SECURITY DEFINER function in the schema, and so every piece of the
 * database's own code that runs as the owner. Adding one to a migration
 * without a test below fails 'every definer is exercised here'.
 */
const DEFINERS = [
  'admission_stage_guard()',
  'ai_proposal_needs_consent()',
  'ai_proposal_proposed()',
  'app_build_floor_for(text,uuid)',
  'app_list_schools()',
  'app_platform_tenant()',
  'app_resolve_payment(text,text)',
  'app_resolve_payment_attempt(text,text)',
  'app_resolve_tenant(text)',
  'app_resolve_video(text,text,text)',
  'exam_mark_lock_guard()',
  'exam_paper_item_seal_guard()',
  'exam_paper_seal_guard()',
];

/** What the owner's own migrate() reported, and what was on disk. */
let migrated;
let files;

let admin; // superuser, in the harness database: fixtures only
let owner; // the owner role itself, for what its own policies let it see
let app; // ai_school_app, as the API connects
let ai; // ai_school_ai, as the AI service does (SET ROLE on a superuser session)

const A = {};
const B = {};

function urlFor(user, password) {
  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  if (user) {
    url.username = user;
    url.password = password;
  }
  return url.toString();
}

async function asking(connectionString, fn) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** A committed transaction scoped to one tenant, the way the API writes. */
async function inTenant(client, tenantId, fn) {
  await client.query('BEGIN');
  try {
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

/** The same, rolled back: for what a test only needs to try. */
async function trying(client, tenantId, fn) {
  await client.query('BEGIN');
  try {
    if (tenantId) await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
  }
}

let n = 0;

/**
 * A school, with what the tests below need of it: a branch, a class with a
 * student, a subject and an exam, and a payment with a provider reference.
 * Written by the superuser - none of it fires a definer.
 */
async function school(t, slug) {
  n += 1;
  const stamp = `${n}${Date.now().toString(36)}`;
  const tenant = await admin.query(
    "INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id",
    [`${slug}-${stamp}`],
  );
  t.id = tenant.rows[0].id;
  t.slug = `${slug}-${stamp}`;

  await inTenant(admin, t.id, async (db) => {
    const branch = await db.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
      [t.id],
    );
    t.branch = branch.rows[0].id;

    const klass = await db.query(
      `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
       VALUES ($1, $2, 'Grade 9', '2026-27', 9) RETURNING id`,
      [t.id, t.branch],
    );
    t.classId = klass.rows[0].id;

    const student = await db.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
       VALUES ($1, $2, $3, 'A Child', 'enrolled') RETURNING id`,
      [t.id, t.branch, `ADM-${stamp}`],
    );
    t.student = student.rows[0].id;

    const invoice = await db.query(
      `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
       VALUES ($1, $2, $3, $4, '2026-27', current_date + 7, 'issued') RETURNING id`,
      [t.id, t.branch, t.student, `INV-${stamp}`],
    );
    t.providerRef = `pay_${stamp}`;
    const payment = await db.query(
      `INSERT INTO payment
         (tenant_id, branch_id, invoice_id, amount_paise, method, status, provider, provider_ref,
          idempotency_key, transfer_account_ref)
       VALUES ($1, $2, $3, 100000, 'upi', 'pending', 'razorpay', $4, $5, $6) RETURNING id`,
      [t.id, t.branch, invoice.rows[0].id, t.providerRef, `k-${stamp}`, `acc_${stamp}`],
    );
    t.payment = payment.rows[0].id;
    // The captured attempt, as a capture webhook writes it (S2-PAY-07).
    t.attemptRef = `pay_attempt_${stamp}`;
    await db.query(
      `UPDATE payment SET provider_payload = jsonb_build_object('capture', jsonb_build_object('id', $2::text))
        WHERE id = $1`,
      [t.payment, t.attemptRef],
    );

    const exam = await db.query(
      `INSERT INTO exam (tenant_id, class_id, academic_year, term_label, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', 'Term 2', 'Term 2', '2027-03-01', '2027-03-12') RETURNING id`,
      [t.id, t.classId],
    );
    t.exam = exam.rows[0].id;
    const subject = await db.query(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
       VALUES ($1, $2, '2026-27', 'MATH', 'Mathematics', 1) RETURNING id`,
      [t.id, t.branch],
    );
    t.subject = subject.rows[0].id;
  });
}

/**
 * An application at enquiry, filed the way the API files one. The admissions
 * guard fires on the insert and runs as the owner, so this is under test too.
 */
async function application(t) {
  n += 1;
  return inTenant(app, t.id, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO admission_application
         (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone,
          seeking_class_id, stage)
       VALUES ($1, $2, $3, 'Aarav Sharma', 'Meera Sharma', '+919876500000', $4, 'enquiry')
       RETURNING id`,
      [t.id, t.branch, `APP-${n}-${Date.now().toString(36)}`, t.classId],
    );
    return rows[0].id;
  });
}

/** A draft 80-mark paper for school t, with `items` as its questions. */
async function paper(t, items) {
  // A set of its own, because one exam has one paper per subject per set.
  t.papers = (t.papers ?? 0) + 1;
  const set = String.fromCharCode(64 + t.papers);
  const paperId = await inTenant(admin, t.id, async (db) => {
    const p = await db.query(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, set_label, total_marks,
                               duration_minutes, drafted_by_label)
       VALUES ($1, $2, $3, $4, 80, 180, 'S. Rao') RETURNING id`,
      [t.id, t.exam, t.subject, set],
    );
    const id = p.rows[0].id;
    let ordinal = 0;
    for (const item of items) {
      ordinal += 1;
      // A model's question names an accepted paper proposal (0120), which the
      // API places: written below, after this transaction, as ai_school_app.
      if (item.origin === 'ai_drafted') continue;
      await db.query(
        `INSERT INTO exam_paper_item
           (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin,
            ai_proposal_id, confirmed_by_label, confirmed_at)
         VALUES ($1, $2, $3, $4, 'See solution', $5, $6, $7, $8, $9)`,
        [
          t.id,
          id,
          ordinal,
          `Question ${ordinal}`,
          item.marks,
          item.origin ?? 'teacher_written',
          null,
          item.confirmed ? 'S. Rao' : null,
          item.confirmed ? new Date().toISOString() : null,
        ],
      );
    }
    await db.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [id]);
    return id;
  });
  const drafted = items.map((item, i) => [item, i + 1]).filter(([item]) => item.origin === 'ai_drafted');
  if (drafted.length) {
    const proposal = await acceptedPaperProposal(t, paperId);
    for (const [item, ordinal] of drafted) {
      await inTenant(app, t.id, (db) =>
        db.query(
          `INSERT INTO exam_paper_item
             (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin,
              ai_proposal_id, confirmed_by_label, confirmed_at)
           VALUES ($1, $2, $3, $4, 'See solution', $5, 'ai_drafted', $6, $7, $8)`,
          [
            t.id,
            paperId,
            ordinal,
            `Question ${ordinal}`,
            item.marks,
            proposal,
            item.confirmed ? 'S. Rao' : null,
            item.confirmed ? new Date().toISOString() : null,
          ],
        ),
      );
    }
  }
  return paperId;
}

/** A 'paper' proposal about this paper, filed by the AI role and accepted through the API's role. */
async function acceptedPaperProposal(t, paperId) {
  const user = await inTenant(admin, t.id, (db) =>
    db.query(
      "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'S. Rao', $2) RETURNING id",
      [t.id, `rao-${randomUUID()}@example.test`],
    ),
  );
  const filed = await inTenant(ai, t.id, (db) =>
    db.query(
      `INSERT INTO ai_proposal (tenant_id, kind, entity_type, entity_id, payload, evidence, model)
       VALUES ($1, 'paper', 'exam_paper', $2, '{}', '[{"signal":"bank_gap","detail":"Drafted."}]',
               'fake/paper-1')
       RETURNING id`,
      [t.id, paperId],
    ),
  );
  const proposal = filed.rows[0].id;
  await inTenant(app, t.id, (db) =>
    db.query(
      `UPDATE ai_proposal SET status = 'accepted', confirmed_by = $2, confirmed_by_label = 'S. Rao',
              confirmed_at = now()
        WHERE id = $1`,
      [proposal, user.rows[0].id],
    ),
  );
  return proposal;
}

/** Signs a paper off as the API does: ai_school_app, in the school's tenant. */
function signOff(t, paperId) {
  return inTenant(app, t.id, (db) =>
    db.query(
      `UPDATE exam_paper
          SET status = 'signed_off', signed_off_by_label = 'R. Iyer', signed_off_at = now(),
              sealed_until = '2027-03-18'
        WHERE id = $1`,
      [paperId],
    ),
  );
}

test.before(async () => {
  await asking(ADMIN, async (c) => {
    // RDS's master: CREATEDB and CREATEROLE, and neither SUPERUSER nor
    // BYPASSRLS. That last is the attribute this whole file is about.
    await c.query(
      `CREATE ROLE ${OWNER} LOGIN PASSWORD '${OWNER_PASSWORD}'
         NOSUPERUSER NOBYPASSRLS CREATEDB CREATEROLE`,
    );
    await c.query(`CREATE DATABASE ${dbName} OWNER ${OWNER}`);
  });

  // RDS lets its master create pgvector; a role here cannot, because the
  // extension is not marked trusted. Created ahead, as the master would.
  await asking(urlFor(), (c) => c.query('CREATE EXTENSION IF NOT EXISTS vector'));

  files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
  migrated = await migrate({ databaseUrl: urlFor(OWNER, OWNER_PASSWORD), dir: MIGRATIONS });

  admin = new pg.Client({ connectionString: urlFor() });
  await admin.connect();
  owner = new pg.Client({ connectionString: urlFor(OWNER, OWNER_PASSWORD) });
  await owner.connect();
  app = new pg.Client({ connectionString: urlFor('ai_school_app', 'ai_school_dev') });
  await app.connect();
  ai = new pg.Client({ connectionString: urlFor() });
  await ai.connect();
  await ai.query('SET ROLE ai_school_ai');

  await school(A, 'alpha');
  await school(B, 'beta');
});

test.after(async () => {
  await ai?.end();
  await app?.end();
  await owner?.end();
  await admin?.end();
  await asking(ADMIN, async (c) => {
    await c.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await c.query(`DROP ROLE IF EXISTS ${OWNER}`);
  });
});

// ------------------------------------------------------------ the harness

test('the harness is what RDS is: the owner of every definer is no superuser and bypasses nothing', async () => {
  const { rows } = await admin.query(
    `SELECT p.oid::regprocedure::text AS fn, r.rolname, r.rolsuper, r.rolbypassrls
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
       JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.prosecdef`,
  );
  assert.ok(rows.length > 0);
  for (const row of rows) {
    assert.deepEqual(
      { owner: row.rolname, superuser: row.rolsuper, bypassrls: row.rolbypassrls },
      { owner: OWNER, superuser: false, bypassrls: false },
      row.fn,
    );
  }
  const who = await app.query('SELECT current_user');
  assert.equal(who.rows[0].current_user, 'ai_school_app');
  const ai_ = await ai.query('SELECT current_user');
  assert.equal(ai_.rows[0].current_user, 'ai_school_ai');
});

test('every definer is exercised here', async () => {
  const { rows } = await admin.query(
    `SELECT p.oid::regprocedure::text AS fn
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
      WHERE p.prosecdef
      ORDER BY 1`,
  );
  assert.deepEqual(
    rows.map((r) => r.fn.replaceAll(' ', '')),
    [...DEFINERS].sort(),
    'A SECURITY DEFINER function runs as the owner. Exercise it in this file, as the role ' +
      'that calls it, before it reaches a database whose owner is not a superuser.',
  );
});

test('an empty database migrates as that owner, 0001 to the latest, with nothing lent to it', async () => {
  assert.equal(migrated.alreadyApplied, 0, 'the database was not empty');
  assert.deepEqual(
    migrated.applied.map((m) => m.filename),
    files,
    'A migration the owner cannot apply stops a fresh production database. If it writes rows ' +
      'into a table that FORCEs row level security, lift FORCE for those tables in its own text.',
  );
  assert.equal(migrated.applied[0].version, '0001');

  const { rows } = await admin.query(
    `SELECT rolsuper, rolbypassrls, (SELECT count(*)::int FROM schema_migration
                                       WHERE applied_by <> $1) AS by_others
       FROM pg_roles WHERE rolname = $1`,
    [OWNER],
  );
  assert.deepEqual(rows[0], { rolsuper: false, rolbypassrls: false, by_others: 0 });

  // What 0042 seeds is there, and its tables are forced again.
  const open = await admin.query(
    `SELECT t.kind, b.code FROM tenant t JOIN branch b ON b.tenant_id = t.id
      WHERE t.slug = 'open-learning'`,
  );
  assert.deepEqual(open.rows, [{ kind: 'open', code: 'OPEN' }]);
});

test('every table that has row level security still forces it once the owner is done', async () => {
  const { rows } = await admin.query(
    `SELECT c.oid::regclass::text AS t
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      WHERE c.relkind IN ('r', 'p') AND c.relrowsecurity AND NOT c.relforcerowsecurity`,
  );
  assert.deepEqual(rows, []);
  const lifted = await admin.query(
    `SELECT relname, relforcerowsecurity FROM pg_class
      WHERE oid IN ('tenant'::regclass, 'branch'::regclass) ORDER BY 1`,
  );
  assert.deepEqual(lifted.rows, [
    { relname: 'branch', relforcerowsecurity: true },
    { relname: 'tenant', relforcerowsecurity: true },
  ]);
});

// ------------------------------------------------------- before a session

test('sign-in resolves a school from its subdomain, before anybody is anybody', async () => {
  const { rows } = await app.query('SELECT app_resolve_tenant($1) AS id', [A.slug]);
  assert.equal(rows[0].id, A.id);
  const other = await app.query('SELECT app_resolve_tenant($1) AS id', [B.slug]);
  assert.equal(other.rows[0].id, B.id);
  const none = await app.query("SELECT app_resolve_tenant('no-such-school') AS id");
  assert.equal(none.rows[0].id, null);
});

test('a webhook finds its payment and the school it belongs to', async () => {
  const { rows } = await app.query('SELECT * FROM app_resolve_payment($1, $2)', [
    'razorpay',
    A.providerRef,
  ]);
  assert.deepEqual(rows, [{ id: A.payment, tenant_id: A.id }]);
});

test('a transfer webhook finds its payment by the captured attempt, and only that one', async () => {
  const { rows } = await app.query('SELECT * FROM app_resolve_payment_attempt($1, $2)', [
    'razorpay',
    A.attemptRef,
  ]);
  assert.deepEqual(rows, [{ id: A.payment, tenant_id: A.id }]);
  const none = await app.query('SELECT * FROM app_resolve_payment_attempt($1, $2)', [
    'razorpay',
    'pay_nobody',
  ]);
  assert.deepEqual(none.rows, []);
});

test('a webhook finds nothing for a video that is not ours, and does not fail for lack of rights', async () => {
  // The definer reads content_video as the owner. A row would need a whole
  // lesson behind it; what this proves is that the owner, who is no superuser
  // here, can run it at all, and that an unknown reference answers with nothing.
  const { rows } = await app.query('SELECT * FROM app_resolve_video($1, $2, $3)', [
    'mux',
    'upload-that-is-not-ours',
    null,
  ]);
  assert.deepEqual(rows, []);
});

test('the build gate answers before anybody is signed in', async () => {
  // One row, always: a floor of null means none is set. What it proves here is
  // that the owner, who is no superuser, can read the table the policy closes
  // to the caller.
  const { rows } = await app.query('SELECT * FROM app_build_floor_for($1, $2)', ['parent', A.id]);
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['minimum_build', 'store_url']);
});

test('a platform operator sees every school', async () => {
  const { rows } = await app.query('SELECT slug FROM app_list_schools()');
  const slugs = rows.map((r) => r.slug);
  assert.ok(slugs.includes(A.slug) && slugs.includes(B.slug), slugs.join(', '));
});

test('a capture webhook finds the platform tenant, to write the platform’s commission invoice', async () => {
  const none = await app.query('SELECT app_platform_tenant() AS id');
  const existing = (await admin.query("SELECT id FROM tenant WHERE kind = 'platform'")).rows[0]?.id ?? null;
  assert.equal(none.rows[0].id, existing);
  const platform =
    existing ??
    (await admin.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id"))
      .rows[0].id;
  const { rows } = await app.query('SELECT app_platform_tenant() AS id');
  assert.equal(rows[0].id, platform);
});

// ------------------------------------------------------------- admissions

test('an application starts its history, and a move the pipeline allows is recorded', async () => {
  const id = await application(A);
  const history = await trying(app, A.id, (db) =>
    db.query(
      'SELECT from_stage, to_stage FROM admission_stage_event WHERE application_id = $1',
      [id],
    ),
  );
  assert.deepEqual(history.rows, [{ from_stage: null, to_stage: 'enquiry' }]);

  const moved = await trying(app, A.id, async (db) => {
    await db.query("UPDATE admission_application SET stage = 'applied' WHERE id = $1", [id]);
    const { rows } = await db.query(
      `SELECT from_stage, to_stage FROM admission_stage_event
        WHERE application_id = $1 ORDER BY occurred_at, to_stage`,
      [id],
    );
    return rows;
  });
  assert.deepEqual(moved, [
    { from_stage: null, to_stage: 'enquiry' },
    { from_stage: 'enquiry', to_stage: 'applied' },
  ]);
});

test('a move the pipeline does not allow is still refused', async () => {
  const id = await application(A);
  await assert.rejects(
    trying(app, A.id, (db) =>
      db.query("UPDATE admission_application SET stage = 'offered' WHERE id = $1", [id]),
    ),
    /cannot go from enquiry to offered/,
  );
});

// ------------------------------------------------------------------ exams

test('a paper whose questions add up signs off', async () => {
  const id = await paper(A, [{ marks: 40 }, { marks: 40 }]);
  await signOff(A, id);
  const { rows } = await admin.query('SELECT status FROM exam_paper WHERE id = $1', [id]);
  assert.equal(rows[0].status, 'signed_off');
});

test('a paper with a question a model wrote and nobody confirmed does not', async () => {
  const id = await paper(A, [{ marks: 40 }, { marks: 40, origin: 'ai_drafted' }]);
  await assert.rejects(signOff(A, id), /1 question\(s\) a model wrote and nobody confirmed/);
});

test('a paper whose questions do not add up does not', async () => {
  const id = await paper(A, [{ marks: 40 }]);
  await assert.rejects(signOff(A, id), /come to 40 marks and the blueprint says 80/);
});

test('the questions of a signed-off paper do not move', async () => {
  const id = await paper(A, [{ marks: 80 }]);
  await signOff(A, id);
  await assert.rejects(
    trying(app, A.id, (db) =>
      db.query("UPDATE exam_paper_item SET prompt = 'Swapped the night before' WHERE paper_id = $1", [
        id,
      ]),
    ),
    /questions of a signed-off exam paper cannot be changed/,
  );
});

test('marks go in against a signed-off paper on an open sheet, and only up to its total', async () => {
  const id = await paper(A, [{ marks: 80 }]);
  await signOff(A, id);
  await inTenant(admin, A.id, (db) =>
    db.query('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [A.id, id]),
  );

  const mark = (marks) =>
    trying(app, A.id, (db) =>
      db.query(
        `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id,
                                marks_awarded, entered_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, 'R. Iyer') RETURNING marks_awarded`,
        [A.id, id, A.exam, A.subject, A.student, marks],
      ),
    );

  const ok = await mark(72);
  assert.equal(Number(ok.rows[0].marks_awarded), 72);
  await assert.rejects(mark(90), /A mark of 90\.00 is more than the paper's 80 marks/);
});

test('marks do not go in against a paper nobody signed off', async () => {
  const id = await paper(A, [{ marks: 80 }]);
  await assert.rejects(
    trying(app, A.id, (db) =>
      db.query(
        `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id,
                                marks_awarded, entered_by_label)
         VALUES ($1, $2, $3, $4, $5, 50, 'R. Iyer')`,
        [A.id, id, A.exam, A.subject, A.student],
      ),
    ),
    /only against a signed-off exam paper/,
  );
});

// --------------------------------------------------------------- the AI

const proposal = (t, overrides = {}) => ({
  tenant_id: t.id,
  branch_id: t.branch,
  kind: 'paper',
  entity_type: 'exam_paper',
  entity_id: t.exam,
  payload: JSON.stringify({ items: [] }),
  evidence: JSON.stringify([{ signal: 'bank_item', detail: 'Drawn from the bank' }]),
  confidence: 0.8,
  model: 'fake/deterministic-1',
  request_id: `req-${randomUUID().slice(0, 8)}`,
  ...overrides,
});

async function propose(t, overrides) {
  const values = proposal(t, overrides);
  const cols = Object.keys(values);
  return inTenant(ai, t.id, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO ai_proposal (${cols.join(', ')})
       VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(values),
    );
    return rows[0].id;
  });
}

test('a proposal the AI service files is audited, and a regenerate supersedes the first', async () => {
  const first = await propose(A);
  const second = await propose(A, { supersedes_id: first });

  const { rows: audit } = await admin.query(
    `SELECT action, entity_id FROM audit_event
      WHERE tenant_id = $1 AND entity_type = 'ai_proposal' AND entity_id = ANY($2::uuid[])
      ORDER BY occurred_at, action`,
    // These two only: the paper tests above file accepted paper proposals too.
    [A.id, [first, second]],
  );
  assert.deepEqual(
    audit.map((r) => `${r.action} ${r.entity_id === first ? 'first' : 'second'}`).sort(),
    ['ai_proposal.proposed first', 'ai_proposal.proposed second', 'ai_proposal.superseded first'],
  );

  const { rows } = await admin.query(
    'SELECT status, superseded_by_id FROM ai_proposal WHERE id = $1',
    [first],
  );
  assert.deepEqual(rows[0], { status: 'superseded', superseded_by_id: second });
});

test('an answer-sheet read needs the consent on record in its own school, and a withdrawal stops it', async () => {
  // ai_proposal_needs_consent (0133) reads pupil_consent as the owner: with no
  // policy for it, it would see no consent anywhere and refuse every read - or,
  // written the other way, wave every one through.
  const read = (t, student) =>
    propose(t, { kind: 'ocr', payload: JSON.stringify({ studentId: student, marks: 7 }) });
  const record = async (t, decision) => {
    const user = await inTenant(admin, t.id, (db) =>
      db.query("INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'P. Rao', $2) RETURNING id", [
        t.id,
        `rao-${randomUUID()}@example.test`,
      ]),
    );
    await inTenant(app, t.id, (db) =>
      db.query(
        `INSERT INTO pupil_consent
           (tenant_id, branch_id, student_id, purpose, decision, given_by_name, given_by_relationship,
            method, evidence_ref, notice_version, decided_at, recorded_by_user_id, recorded_by_label,
            idempotency_key)
         VALUES ($1, $2, $3, 'ai_answer_sheet_reading', $4, 'A guardian', 'Mother', 'signed_form',
                 'Form 1', '2026-04', now(), $5, 'P. Rao', $6)`,
        [t.id, t.branch, t.student, decision, user.rows[0].id, randomUUID()],
      ),
    );
  };

  await assert.rejects(read(A, A.student), /No parental consent/);
  await record(A, 'granted');
  assert.ok(await read(A, A.student));
  // B's school sees none of A's records: a read filed into B naming A's child is refused.
  await assert.rejects(read(B, A.student), /No parental consent/);
  await record(A, 'withdrawn');
  await assert.rejects(read(A, A.student), /withdrawn/);
});

// ---------------------------------------- and what the owner gains by it

test('the owner, acting for one school, still sees and writes nothing of another', async () => {
  const bPaper = await paper(B, [{ marks: 80 }]);
  await trying(owner, A.id, async (db) => {
    for (const table of ['exam_paper', 'exam_paper_item', 'exam_mark_sheet', 'ai_proposal']) {
      const { rows } = await db.query(
        `SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`,
        [B.id],
      );
      assert.equal(rows[0].n, 0, `${table}: the owner acting for A read B's rows`);
    }
    const p = await db.query('SELECT 1 FROM exam_paper WHERE id = $1', [bPaper]);
    assert.equal(p.rows.length, 0);
  });

  const bApplication = await application(B);
  await assert.rejects(
    trying(owner, A.id, (db) =>
      db.query(
        `INSERT INTO admission_stage_event (tenant_id, application_id, to_stage)
         VALUES ($1, $2, 'applied')`,
        [B.id, bApplication],
      ),
    ),
    /row-level security/,
  );
  // The control: for its own school, the same insert is what the guard does.
  await trying(owner, B.id, (db) =>
    db.query(
      `INSERT INTO admission_stage_event (tenant_id, application_id, to_stage)
       VALUES ($1, $2, 'applied')`,
      [B.id, bApplication],
    ),
  );
});

test('with no school in hand the owner sees no school data at all', async () => {
  await trying(owner, null, async (db) => {
    for (const table of ['exam_paper', 'exam_paper_item', 'question_bank_item', 'ai_proposal']) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(rows[0].n, 0, table);
    }
  });
});

test('nor does it by naming a partition: each holds its parent’s policies (S1-DAT-14)', async () => {
  // As the API writes it, through the parent; the trail and the register land
  // in this month's partitions and the default.
  const month = `_${new Date().toISOString().slice(0, 7).replace('-', '_')}`;
  await inTenant(admin, B.id, (db) =>
    db.query(
      `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind, occurred_at)
       VALUES ($1, 'student.created', 'student', 'now', 'system', now()),
              ($1, 'student.created', 'student', 'later', 'system', now() + interval '5 years')`,
      [B.id],
    ),
  );
  await inTenant(admin, B.id, (db) =>
    db.query(
      `INSERT INTO attendance_mark
         (tenant_id, branch_id, student_id, attendance_date, state, source, client_ts, idempotency_key)
       VALUES ($1, $2, $3, current_date, 'present', 'rfid', now(), $4)`,
      [B.id, B.branch, B.student, `k-${randomUUID()}`],
    ),
  );

  for (const p of [`audit_event${month}`, 'audit_event_default', `attendance_mark${month}`]) {
    const all = await admin.query(`SELECT count(*)::int AS n FROM ${p} WHERE tenant_id = $1`, [B.id]);
    assert.ok(all.rows[0].n > 0, `${p} has none of B's rows to hide`);
    for (const as of [A.id, null]) {
      await trying(owner, as, async (db) => {
        const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${p} WHERE tenant_id = $1`, [
          B.id,
        ]);
        assert.equal(rows[0].n, 0, `${p}: the owner read B's rows by name, acting for ${as ?? 'nobody'}`);
      });
    }
  }
});
