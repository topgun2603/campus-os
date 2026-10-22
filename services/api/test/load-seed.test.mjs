import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The load seed (S3-OPS-02), run for real against a throwaway database, and
 * then used the way the k6 model uses it.
 *
 * The second half is the point. A load seed whose sessions do not refresh, or
 * whose parents have no published results to read, produces a load test that
 * measures a stream of 401s and empty arrays - fast, green, and meaningless.
 * So each journey the model drives is walked once here, over HTTP, against
 * the API the model will hit.
 */
const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'dist', 'scripts', 'load-seed.js');
const ROOT = join(HERE, '..', '..', '..');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_load_seed_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const scratch = mkdtempSync(join(tmpdir(), 'load-seed-'));
const OUT = join(scratch, 'sessions.json');

let db;
let app;
let base;
let sessions;

const seed = (args = [], extraEnv = {}) =>
  run(process.execPath, [SCRIPT, '--schools', '2', '--sessions', '6', '--out', OUT, ...args], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_MIGRATION_URL: ownerUrl.toString(), ...extraEnv },
  });

const count = async (sql, params = []) => Number((await db.query(sql, params)).rows[0].c);

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: join(ROOT, 'db', 'migrations') });

  db = new pg.Client({ connectionString: ownerUrl.toString() });
  await db.connect();
});

test.after(async () => {
  await app?.close();
  await db?.end();
  rmSync(scratch, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const call = async (method, path, token, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

const refresh = async (refreshToken) => {
  const r = await call('POST', 'auth/refresh', null, { refreshToken });
  assert.equal(r.status, 200, r.text);
  return r.body;
};

test('it builds two schools of 1,200 children with results and fees', async () => {
  const { stdout } = await seed();
  assert.match(stdout, /load-school-01, load-school-02/);

  assert.equal(await count("SELECT count(*) c FROM tenant WHERE slug LIKE 'load-school-%'"), 2);
  assert.equal(await count('SELECT count(*) c FROM student'), 2400);
  // Five admissions are four families.
  assert.equal(await count("SELECT count(*) c FROM app_user WHERE phone LIKE '+915%'"), 1920);
  assert.equal(
    await count(
      `SELECT count(*) c FROM (SELECT user_id FROM student_guardian GROUP BY user_id HAVING count(*) = 2) f`,
    ),
    480,
    'one family in four has two children, so the switcher is exercised',
  );

  // Two exams, five subjects, every child: what a parent's results screen draws.
  assert.equal(await count("SELECT count(*) c FROM exam_mark_sheet WHERE status = 'published'"), 240);
  assert.equal(await count('SELECT count(*) c FROM exam_mark'), 2400 * 10);
  assert.ok(await count('SELECT count(*) c FROM exam_mark WHERE absent') > 0, 'some children were absent');

  assert.equal(await count("SELECT count(*) c FROM invoice WHERE status = 'issued' AND net_paise > 0"), 2400);

  sessions = JSON.parse(readFileSync(OUT, 'utf8'));
  assert.equal(sessions.parents.length, 6);
  assert.equal(sessions.staff.length, 6);
  assert.equal(sessions.schools.length, 2);
  assert.equal(sessions.schools[0].invoices.length, 1200);
});

test('no parent number is one an Indian mobile could hold', async () => {
  // Mobiles begin 6-9. If a real SMS provider is ever configured where this
  // runs, a code for one of these families must reach nobody.
  assert.equal(
    await count(
      "SELECT count(*) c FROM app_user u JOIN tenant t ON t.id = u.tenant_id WHERE t.slug LIKE 'load-school-%' AND u.phone !~ '^\\+915'",
    ),
    0,
  );
});

test('issuing sessions is in the audit trail', async () => {
  assert.equal(await count("SELECT count(*) c FROM audit_event WHERE action = 'auth.sessions_issued'"), 2);
});

test('running it again changes no data, and replaces the sessions', async () => {
  const before = {
    students: await count('SELECT count(*) c FROM student'),
    marks: await count('SELECT count(*) c FROM exam_mark'),
    invoices: await count('SELECT count(*) c FROM invoice'),
    lines: await count('SELECT count(*) c FROM invoice_line'),
    grants: await count('SELECT count(*) c FROM role_grant'),
    sample: (await db.query("SELECT full_name FROM student WHERE admission_no = 'LS01-00742'")).rows[0]
      .full_name,
    mark: (
      await db.query(
        `SELECT m.marks_awarded::text AS m FROM exam_mark m JOIN student s ON s.id = m.student_id
          JOIN exam e ON e.id = m.exam_id JOIN subject j ON j.id = m.subject_id
         WHERE s.admission_no = 'LS01-01111' AND e.name = 'Half-Yearly' AND j.code = 'SCI'`,
      )
    ).rows[0].m,
  };
  const firstRun = sessions;

  await seed();

  assert.equal(await count('SELECT count(*) c FROM student'), before.students);
  assert.equal(await count('SELECT count(*) c FROM exam_mark'), before.marks);
  assert.equal(await count('SELECT count(*) c FROM invoice'), before.invoices);
  assert.equal(await count('SELECT count(*) c FROM invoice_line'), before.lines);
  assert.equal(await count('SELECT count(*) c FROM role_grant'), before.grants);
  assert.equal(
    (await db.query("SELECT full_name FROM student WHERE admission_no = 'LS01-00742'")).rows[0].full_name,
    before.sample,
  );

  sessions = JSON.parse(readFileSync(OUT, 'utf8'));
  assert.notEqual(sessions.parents[0].refreshToken, firstRun.parents[0].refreshToken);
  assert.equal(
    await count("SELECT count(*) c FROM auth_session WHERE revoked_at IS NULL"),
    12,
    'only the newest run’s sessions are live',
  );
  // Kept for the deterministic check below.
  sessions.previousMark = before.mark;
});

test('the same marks on a database built from nothing, however many schools', async () => {
  // Deterministic, so a slow request for one child can be looked at again -
  // and a school's data does not depend on how many others were built with it.
  const otherName = `${dbName}_b`.slice(0, 60);
  const otherUrl = new URL(ownerUrl.toString());
  otherUrl.pathname = `/${otherName}`;
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${otherName}`);
  try {
    await migrate({ databaseUrl: otherUrl.toString(), dir: join(ROOT, 'db', 'migrations') });
    await run(process.execPath, [SCRIPT, '--schools', '1', '--sessions', '1', '--out', join(scratch, 'b.json')], {
      cwd: ROOT,
      env: { ...process.env, DATABASE_MIGRATION_URL: otherUrl.toString() },
    });
    const other = new pg.Client({ connectionString: otherUrl.toString() });
    await other.connect();
    const { rows } = await other.query(
      `SELECT m.marks_awarded::text AS m FROM exam_mark m JOIN student s ON s.id = m.student_id
        JOIN exam e ON e.id = m.exam_id JOIN subject j ON j.id = m.subject_id
       WHERE s.admission_no = 'LS01-01111' AND e.name = 'Half-Yearly' AND j.code = 'SCI'`,
    );
    await other.end();
    assert.equal(rows[0].m, sessions.previousMark);
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${otherName} WITH (FORCE)`);
    await admin.end();
  }
});

test('it refuses to run against production', async () => {
  await assert.rejects(
    () => seed([], { NODE_ENV: 'production' }),
    (error) => /must never run against production/.test(String(error.stderr ?? error)),
  );
});

// ------------------------------------------- the journeys the model drives

test('the API, booted over the seeded database', async () => {
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  // The local truth the model is written around: no aggregator keys.
  for (const key of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) {
    delete process.env[key];
  }
  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

test('results day: a parent session refreshes, finds its children and reads published results', async () => {
  const pair = await refresh(sessions.parents[0].refreshToken);

  const children = await call('GET', 'me/children', pair.accessToken);
  assert.equal(children.status, 200, children.text);
  assert.ok(children.body.length >= 1);

  for (const child of children.body) {
    const results = await call('GET', `exams/results?studentId=${child.id}`, pair.accessToken);
    assert.equal(results.status, 200, results.text);
    assert.equal(results.body.length, 10, 'two exams, five subjects');
  }

  // Single use: the rotated token is what the next app open presents.
  const again = await refresh(pair.refreshToken);
  assert.ok(again.accessToken);
});

test('a load parent reaches no other school’s child', async () => {
  // Sessions are spread round-robin, so 0 is school one and 1 is school two.
  assert.equal(sessions.parents[0].school, 0);
  assert.equal(sessions.parents[1].school, 1);
  const one = await refresh(sessions.parents[2].refreshToken);
  const two = await refresh(sessions.parents[1].refreshToken);
  const theirs = await call('GET', 'me/children', two.accessToken);
  const child = theirs.body[0].id;

  const crossed = await call('GET', `exams/results?studentId=${child}`, one.accessToken);
  assert.equal(crossed.status, 403, crossed.text);
});

test('fee deadline: an accounts session reads the arrears and opens a payment, which is 501 here', async () => {
  const pair = await refresh(sessions.staff[0].refreshToken);

  const outstanding = await call('GET', 'finance/outstanding?sort=amount&pageSize=20', pair.accessToken);
  assert.equal(outstanding.status, 200, outstanding.text);
  assert.equal(outstanding.body.total, 1200);

  const collection = await call('GET', 'finance/collection', pair.accessToken);
  assert.equal(collection.status, 200, collection.text);

  // Razorpay is not configured, so opening a payment is refused after the
  // invoice is read and before anything is kept. That is the honest local
  // ceiling of the fee-deadline model; the README says what it leaves out.
  const order = await call('POST', 'payments/orders', pair.accessToken, {
    invoiceId: sessions.schools[0].invoices[0],
  });
  assert.equal(order.status, 501, order.text);
  assert.equal(await count('SELECT count(*) c FROM payment'), 0, 'a refused order leaves no payment');
});

test('a parent cannot open a payment today, which is why the model uses accounts sessions', async () => {
  // If this starts passing with 201/501, parents have been given W on
  // invoicing_payments and the fee-deadline model should move payment
  // initiation onto parent sessions. load/README.md says so.
  const pair = await refresh(sessions.parents[3].refreshToken);
  const order = await call('POST', 'payments/orders', pair.accessToken, {
    invoiceId: sessions.schools[sessions.parents[3].school].invoices[0],
  });
  assert.equal(order.status, 403, order.text);
});
