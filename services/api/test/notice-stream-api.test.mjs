import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S4-API-80: a person's notices stream to their open console.
 *
 * Real API, real tokens, a database of its own. Held here: a notice written for
 * A arrives on A's open stream; B in the same school hears nothing; a person in
 * another school hears nothing; a rolled-back insert is never pushed; the
 * stream carries an id and no text; no token is a 401 before any stream byte;
 * and closing the request unsubscribes.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_nstream_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
let owner;
let app;
let base;
let stream;
const schools = {};
const token = {};
const openReaders = [];

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const pem = await TokensService.generatePem();
  process.env.AUTH_JWT_PRIVATE_KEY = pem.privateKey;
  process.env.AUTH_JWT_PUBLIC_KEY = pem.publicKey;
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  delete process.env.REDIS_URL;

  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  schools.a = await buildSchool(auth, 'nstream-school');
  schools.other = await buildSchool(auth, 'nstream-other');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  const { NoticeStream } = await import('../dist/me/notice-stream.js');
  stream = app.get(NoticeStream, { strict: false });

  token.alice = await signIn('alice@nstream-school.example', 'nstream-school');
  token.bob = await signIn('bob@nstream-school.example', 'nstream-school');
  token.alice2 = await signIn('alice@nstream-other.example', 'nstream-other');

  // The LISTEN connects in the background: wait until a probe is heard.
  const probe = await open('alice');
  for (let i = 0; i < 25; i += 1) {
    await notice('a', 'alice');
    if (await probe.next(200)) break;
  }
  probe.close();
  await waitFor(() => stream.subscribers === 0);
});

test.after(async () => {
  for (const reader of openReaders) reader.close();
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function buildSchool(auth, slug) {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const branchId = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const users = {};
  for (const key of ['alice', 'bob']) {
    users[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key}@${slug}.example`],
    );
    await auth.setPassword(tenantId, users[key], PASSWORD);
  }
  return { slug, tenantId, branchId, users };
}

async function signIn(email, slug) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

/** Insert a notice for a person of school `which`, on the owner connection unless given one. */
async function notice(which, who, client = owner) {
  const school = which === 'a' ? schools.a : schools.other;
  const { rows } = await client.query(
    `INSERT INTO user_notice (tenant_id, branch_id, user_id, kind, title, body)
     VALUES ($1, $2, $3, 'test', 'A secret title', 'A secret body') RETURNING id`,
    [school.tenantId, school.branchId, school.users[who]],
  );
  return rows[0].id;
}

async function waitFor(condition, ms = 3000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return condition();
}

/** An open stream, read by hand. `next(ms)` is the next event, or null on silence. */
async function open(who) {
  const controller = new AbortController();
  const response = await fetch(`${base}/v1/me/notices/stream`, {
    headers: { authorization: `Bearer ${token[who]}` },
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  assert.equal(response.headers.get('x-accel-buffering'), 'no');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const read = () => reader.read().catch(() => ({ done: true }));
  let pending = read();
  const handle = {
    raw: () => buffer,
    async next(ms) {
      for (;;) {
        const split = buffer.indexOf('\n\n');
        if (split >= 0) {
          const block = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          if (block.startsWith(':')) continue;
          const event = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          return { event, data: JSON.parse(data) };
        }
        const timeout = new Promise((resolve) => setTimeout(() => resolve('silence'), ms));
        const got = await Promise.race([pending, timeout]);
        if (got === 'silence' || got.done) return null;
        buffer += decoder.decode(got.value, { stream: true });
        pending = read();
      }
    },
    close: () => controller.abort(),
  };
  openReaders.push(handle);
  return handle;
}

test('a notice written for A arrives on the open stream of A, as an id alone', async () => {
  const a = await open('alice');
  const id = await notice('a', 'alice');
  const event = await a.next(2000);
  assert.equal(event.event, 'notice');
  assert.deepEqual(event.data, { id });
  assert.ok(!a.raw().includes('secret'));
  a.close();
});

test('B in the same school and a person in another school hear nothing', async () => {
  const bob = await open('bob');
  const stranger = await open('alice2');
  const alice = await open('alice');
  await notice('a', 'alice');
  assert.ok(await alice.next(2000), 'alice hears her own');
  // The same user name in the other school is a different person: only they hear this.
  const theirs = await notice('other', 'alice');
  assert.deepEqual((await stranger.next(2000))?.data, { id: theirs });
  assert.equal(await bob.next(500), null);
  assert.equal(await alice.next(300), null);
  bob.close();
  stranger.close();
  alice.close();
});

test('a rolled-back insert is never pushed', async () => {
  const alice = await open('alice');
  await owner.query('BEGIN');
  await notice('a', 'alice');
  await owner.query('ROLLBACK');
  assert.equal(await alice.next(600), null);
  const real = await notice('a', 'alice');
  assert.deepEqual((await alice.next(2000))?.data, { id: real });
  alice.close();
});

test('no token is a 401 before any stream byte', async () => {
  const response = await fetch(`${base}/v1/me/notices/stream`);
  assert.equal(response.status, 401);
  assert.doesNotMatch(response.headers.get('content-type') ?? '', /event-stream/);
  assert.ok(!(await response.text()).includes('event:'));
});

test('closing the request unsubscribes', async () => {
  await waitFor(() => stream.subscribers === 0);
  const a = await open('alice');
  assert.ok(await waitFor(() => stream.subscribers === 1));
  a.close();
  assert.ok(await waitFor(() => stream.subscribers === 0), `still ${stream.subscribers}`);
});
