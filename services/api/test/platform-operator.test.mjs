import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The first platform admin from one command (S4-PLT-55), run for real against
 * a throwaway database, as seed.test.mjs runs the seed: what matters is that
 * it works on a deployment where nothing has been set up.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, '..', 'dist', 'scripts');
const ROOT = join(HERE, '..', '..', '..');
const { verifyPassword } = await import('../dist/auth/password.js');

const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const dbName = `campus_os_operator_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const url = new URL(ADMIN);
url.pathname = `/${dbName}`;
const env = { ...process.env, DATABASE_MIGRATION_URL: url.toString() };

let db;

/** The command, with the password on stdin as a script would pipe it. */
const operator = (args, password) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [join(SCRIPTS, 'platform-operator.js'), ...args], { cwd: ROOT, env });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(`${password}\n`);
  });

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: url.toString(), dir: join(ROOT, 'db', 'migrations') });
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
});

test.after(async () => {
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test('with no platform tenant it says to bootstrap first, and writes nothing', async () => {
  const { code, out } = await operator(['--email', 'ops@campus.example'], 'a long enough password');
  assert.equal(code, 1);
  assert.match(out, /platform:bootstrap first/);
  assert.equal(Number((await one('SELECT count(*) AS c FROM app_user')).c), 0);
});

test('a password shorter than sign-in accepts, or no email, is refused before the database', async () => {
  await promisify(execFile)(process.execPath, [join(SCRIPTS, 'platform-bootstrap.js')], { cwd: ROOT, env });
  const short = await operator(['--email', 'ops@campus.example'], 'admin@123');
  assert.equal(short.code, 1);
  assert.match(short.out, /at least 10 characters/);
  const none = await operator([], 'a long enough password');
  assert.equal(none.code, 1);
  assert.match(none.out, /--email/);
  assert.equal(Number((await one('SELECT count(*) AS c FROM app_user')).c), 0);
});

test('it creates the platform operator, with the password, the role and the audit rows', async () => {
  const { code, out } = await operator(['--email', ' Ops@Campus.Example ', '--name', 'Ops Lead'], 'first password here');
  assert.equal(code, 0, out);
  assert.match(out, /created ops@campus\.example/);
  const user = await one(
    `SELECT u.id, u.full_name, u.email, u.status, c.password_hash FROM app_user u
       JOIN tenant t ON t.id = u.tenant_id AND t.kind = 'platform'
       JOIN user_credential c ON c.user_id = u.id`,
  );
  assert.equal(user.email, 'ops@campus.example', 'stored as sign-in compares it');
  assert.equal(user.full_name, 'Ops Lead');
  assert.equal(user.status, 'active');
  assert.equal(await verifyPassword('first password here', user.password_hash), true);
  const role = await one('SELECT r.key FROM role_grant g JOIN role r ON r.id = g.role_id WHERE g.user_id = $1', [user.id]);
  assert.equal(role.key, 'platform_operator');
  const actions = (await db.query('SELECT action FROM audit_event WHERE entity_id = $1 ORDER BY action', [user.id])).rows.map((r) => r.action);
  assert.deepEqual(actions, ['role_grant.created', 'user.created']);
});

test('run again for the same email it resets the password and ends the old sessions', async () => {
  const user = await one("SELECT id, tenant_id FROM app_user WHERE email = 'ops@campus.example'");
  await db.query(
    `INSERT INTO auth_session (tenant_id, user_id, expires_at, refresh_hash, method)
     VALUES ($1, $2, now() + interval '1 day', 'h', 'password')`,
    [user.tenant_id, user.id],
  );
  const { code, out } = await operator(['--email', 'ops@campus.example'], 'second password here');
  assert.equal(code, 0, out);
  assert.match(out, /password reset for ops@campus\.example/);
  assert.equal(Number((await one('SELECT count(*) AS c FROM app_user')).c), 1, 'a second login');
  const { password_hash } = await one('SELECT password_hash FROM user_credential WHERE user_id = $1', [user.id]);
  assert.equal(await verifyPassword('second password here', password_hash), true);
  assert.equal(await verifyPassword('first password here', password_hash), false);
  const session = await one('SELECT revoked_at, revoked_reason FROM auth_session WHERE user_id = $1', [user.id]);
  assert.ok(session.revoked_at);
  assert.equal(session.revoked_reason, 'password_reset');
  assert.ok(await one("SELECT 1 AS ok FROM audit_event WHERE entity_id = $1 AND action = 'user.password_reset'", [user.id]));
  assert.equal(Number((await one('SELECT count(*) AS c FROM role_grant WHERE user_id = $1', [user.id])).c), 1, 'the role granted twice');
});

test('--all-roles adds the LMS and careers operators, keeping the password when none is given', async () => {
  const user = await one("SELECT id FROM app_user WHERE email = 'ops@campus.example'");
  const { password_hash: before } = await one('SELECT password_hash FROM user_credential WHERE user_id = $1', [user.id]);
  const { code, out } = await operator(['--email', 'ops@campus.example', '--all-roles'], '');
  assert.equal(code, 0, out);
  assert.match(out, /updated ops@campus\.example/);
  const roles = (await db.query('SELECT r.key FROM role_grant g JOIN role r ON r.id = g.role_id WHERE g.user_id = $1 ORDER BY r.key', [user.id])).rows.map((r) => r.key);
  assert.deepEqual(roles, ['careers_operator', 'lms_operator', 'platform_operator'], 'vendor is never granted');
  const { password_hash: after } = await one('SELECT password_hash FROM user_credential WHERE user_id = $1', [user.id]);
  assert.equal(after, before, 'the password changed');
  const grants = (await db.query("SELECT after->>'role' AS role FROM audit_event WHERE entity_id = $1 AND action = 'role_grant.created' ORDER BY 1", [user.id])).rows.map((r) => r.role);
  assert.deepEqual(grants, ['careers_operator', 'lms_operator', 'platform_operator']);
});

test('a new login with no password is refused', async () => {
  const { code, out } = await operator(['--email', 'new@campus.example', '--all-roles'], '');
  assert.equal(code, 1);
  assert.match(out, /new login needs a password/);
  assert.equal(await one("SELECT 1 AS ok FROM app_user WHERE email = 'new@campus.example'"), undefined);
});
