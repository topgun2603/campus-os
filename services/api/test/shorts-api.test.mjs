import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHmac, generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Shorts (S4-API-26, ADR-0024): a creator uploads a vertical clip of at most
 * two minutes (raised from 60 s by S4-API-28) and sends it for review. The clip qualifies by what the video
 * provider measured - a landscape or long clip is never submitted - and the
 * public copy waits in the open tenant as pending. One creator never sees or
 * touches another's shorts, and a learner has no door here at all.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_shorts_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const WEBHOOK_SECRET = 'test-webhook-secret-not-a-real-one';
const ORIGIN = 'https://learn.example';
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PRIVATE_PEM = keys.privateKey.export({ type: 'pkcs8', format: 'pem' });

let owner;
let app;
let base;
let fake;
let storageDir;
let LoggingOtpSender;
const uploads = [];

function startFakeMux() {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      const chunks = [];
      request.on('data', (c) => chunks.push(c));
      request.on('end', () => {
        const url = new URL(request.url, 'http://fake');
        if (request.method === 'POST' && url.pathname === '/video/v1/uploads') {
          const id = `upload-${randomUUID()}`;
          uploads.push(id);
          response.writeHead(201, { 'content-type': 'application/json' });
          return response.end(JSON.stringify({ data: { id, url: `https://storage.fake-mux.example/${id}`, timeout: 3600, status: 'waiting' } }));
        }
        if (request.method === 'DELETE') {
          response.writeHead(204);
          return response.end();
        }
        response.writeHead(404);
        response.end();
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  storageDir = await mkdtemp(join(tmpdir(), 'shorts-'));
  fake = await startFakeMux();
  const fakeUrl = `http://127.0.0.1:${fake.address().port}`;
  Object.assign(process.env, {
    STORAGE_DIR: storageDir,
    DATABASE_URL: appUrl.toString(),
    NODE_ENV: 'test',
    TRUST_PROXY_HOPS: '1',
    MUX_TOKEN_ID: 'test-token-id',
    MUX_TOKEN_SECRET: 'test-token-secret',
    MUX_WEBHOOK_SECRET: WEBHOOK_SECRET,
    MUX_SIGNING_KEY_ID: 'test-signing-key-id',
    MUX_SIGNING_KEY_PRIVATE: Buffer.from(PRIVATE_PEM, 'utf8').toString('base64'),
    MUX_BASE_URL: fakeUrl,
    MUX_STREAM_BASE_URL: fakeUrl,
  });

  ({ LoggingOtpSender } = await import('../dist/auth/index.js'));
  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

test.after(async () => {
  await app?.close();
  await new Promise((r) => (fake ? fake.close(r) : r()));
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
});

let addresses = 0;
const call = async (method, path, { bearer, body } = {}) => {
  addresses += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      origin: ORIGIN,
      'x-forwarded-for': `198.51.100.${addresses % 250}`,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

let phones = 0;
async function creator(displayName = 'Maths with Meera') {
  phones += 1;
  const phone = `+9198333${String(10000 + phones).slice(-5)}`;
  assert.equal((await call('POST', 'creator/signup/otp', { body: { phone } })).status, 202);
  const r = await call('POST', 'creator/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), displayName, legalName: 'Meera K', stateCode: '33' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

async function webhook(event) {
  const body = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${body}`).digest('hex');
  const response = await fetch(`${base}/v1/public/video/mux/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'mux-signature': `t=${t},v1=${signature}` },
    body,
  });
  assert.equal(response.status, 200, await response.text());
}

const muxEvent = (type, data) => ({ type, id: randomUUID(), created_at: new Date().toISOString(), data });

/** Upload a clip for a short and have the provider report it ready, at this size and length. */
async function film(c, shortId, { width = 1080, height = 1920, duration = 42.3 } = {}) {
  const up = await call('POST', `creator/shorts/${shortId}/upload`, { bearer: c.accessToken });
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const uploadId = uploads.at(-1);
  const assetId = `asset-${randomUUID()}`;
  await webhook(muxEvent('video.upload.asset_created', { id: uploadId, asset_id: assetId }));
  await webhook(
    muxEvent('video.asset.ready', {
      id: assetId,
      upload_id: uploadId,
      status: 'ready',
      duration,
      playback_ids: [{ id: `play-${randomUUID()}`, policy: 'signed' }],
      tracks: [{ type: 'video', max_width: width, max_height: height }, { type: 'audio' }],
    }),
  );
}

const newShort = async (c, body = {}) => {
  const r = await call('POST', 'creator/shorts', {
    bearer: c.accessToken,
    body: { caption: 'The discriminant in 40 seconds', durationSeconds: 42, ...body },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
};

test('a vertical clip under a minute goes from upload to review, and the public copy is pending', async () => {
  const c = await creator();
  const s = await newShort(c);
  assert.equal(s.state, 'awaiting_upload');

  await film(c, s.id);
  const ready = await call('GET', `creator/shorts/${s.id}`, { bearer: c.accessToken });
  assert.equal(ready.body.state, 'ready');
  assert.equal(ready.body.width, 1080);
  assert.equal(ready.body.height, 1920);
  assert.equal(ready.body.durationSeconds, 43);

  const sent = await call('POST', `creator/shorts/${s.id}/submit`, { bearer: c.accessToken });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal(sent.body.state, 'in_review');

  const pub = await owner.query('SELECT status, caption, seller_name, width, height, duration_seconds FROM market_short WHERE seller_short_id = $1', [s.id]);
  assert.deepEqual(pub.rows[0], {
    status: 'pending',
    caption: 'The discriminant in 40 seconds',
    seller_name: 'Maths with Meera',
    width: 1080,
    height: 1920,
    duration_seconds: 43,
  });

  const audits = await owner.query(
    "SELECT action FROM audit_event WHERE action LIKE 'short.%' OR action LIKE 'market_short.%' ORDER BY occurred_at",
  );
  assert.ok(['short.created', 'short.submitted', 'market_short.submitted'].every((a) => audits.rows.some((r) => r.action === a)));
});

test('a landscape, square or long clip needs fixing and cannot be submitted', async () => {
  const c = await creator();
  for (const [size, problem] of [
    [{ width: 1920, height: 1080 }, 'not_vertical'],
    [{ width: 1080, height: 1080 }, 'not_vertical'],
    [{ duration: 125.4 }, 'too_long'],
  ]) {
    const s = await newShort(c);
    await film(c, s.id, size);
    const got = await call('GET', `creator/shorts/${s.id}`, { bearer: c.accessToken });
    assert.equal(got.body.state, 'needs_fixing');
    assert.equal(got.body.problem, problem);
    const sent = await call('POST', `creator/shorts/${s.id}/submit`, { bearer: c.accessToken });
    assert.equal(sent.status, 422);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM market_short WHERE seller_short_id = $1', [s.id])).rows[0].n, 0);
  }
});

test('a short with no processed video cannot be submitted; a clip claimed over two minutes is refused up front', async () => {
  const c = await creator();
  const s = await newShort(c);
  assert.equal((await call('POST', `creator/shorts/${s.id}/submit`, { bearer: c.accessToken })).status, 422);
  const long = await call('POST', 'creator/shorts', { bearer: c.accessToken, body: { caption: 'x', durationSeconds: 121 } });
  assert.equal(long.status, 400);
  const blank = await call('POST', 'creator/shorts', { bearer: c.accessToken, body: { caption: '  ', durationSeconds: 10 } });
  assert.equal(blank.status, 400);
});

test('in review it is locked; withdrawn it can be changed and sent again', async () => {
  const c = await creator();
  const s = await newShort(c);
  await film(c, s.id);
  await call('POST', `creator/shorts/${s.id}/submit`, { bearer: c.accessToken });

  assert.equal((await call('PATCH', `creator/shorts/${s.id}`, { bearer: c.accessToken, body: { caption: 'New' } })).status, 409);
  assert.equal((await call('POST', `creator/shorts/${s.id}/upload`, { bearer: c.accessToken })).status, 409);
  assert.equal((await call('POST', `creator/shorts/${s.id}/submit`, { bearer: c.accessToken })).status, 409);

  const out = await call('POST', `creator/shorts/${s.id}/withdraw`, { bearer: c.accessToken });
  assert.equal(out.body.state, 'withdrawn');
  assert.equal((await owner.query('SELECT status FROM market_short WHERE seller_short_id = $1', [s.id])).rows[0].status, 'withdrawn');

  const changed = await call('PATCH', `creator/shorts/${s.id}`, { bearer: c.accessToken, body: { caption: 'Sharper caption' } });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.caption, 'Sharper caption');
  const again = await call('POST', `creator/shorts/${s.id}/submit`, { bearer: c.accessToken });
  assert.equal(again.body.state, 'in_review');
  const pub = await owner.query('SELECT status, caption FROM market_short WHERE seller_short_id = $1', [s.id]);
  assert.equal(pub.rows.length, 1);
  assert.deepEqual(pub.rows[0], { status: 'pending', caption: 'Sharper caption' });
});

test('creator vs creator: neither lists, reads, changes or links into the other', async () => {
  const a = await creator('Teacher A');
  const b = await creator('Teacher B');
  const sa = await newShort(a);
  const course = await owner.query(
    `INSERT INTO course (tenant_id, branch_id, title, academic_year)
     SELECT $1, b.id, 'B''s course', '2026-27' FROM branch b WHERE b.tenant_id = $1 LIMIT 1 RETURNING id`,
    [b.tenantId],
  );
  const bCourse = course.rows[0].id;

  assert.deepEqual((await call('GET', 'creator/shorts', { bearer: b.accessToken })).body, []);
  assert.equal((await call('GET', `creator/shorts/${sa.id}`, { bearer: b.accessToken })).status, 404);
  assert.equal((await call('PATCH', `creator/shorts/${sa.id}`, { bearer: b.accessToken, body: { caption: 'x' } })).status, 404);
  assert.equal((await call('POST', `creator/shorts/${sa.id}/submit`, { bearer: b.accessToken })).status, 404);
  // A's short cannot point at B's course.
  assert.equal((await call('POST', 'creator/shorts', { bearer: a.accessToken, body: { caption: 'x', durationSeconds: 5, courseId: bCourse } })).status, 404);
  assert.equal((await call('PATCH', `creator/shorts/${sa.id}`, { bearer: a.accessToken, body: { courseId: bCourse } })).status, 404);
  await assert.rejects(owner.query('UPDATE creator_short SET course_id = $2 WHERE id = $1', [sa.id, bCourse]), /creator_short_course_same_tenant/);
});

test('a learner and a stranger have no door to shorts; the database keeps shorts in creator tenants', async () => {
  phones += 1;
  const phone = `+9198333${String(10000 + phones).slice(-5)}`;
  await call('POST', 'open/signup/otp', { body: { phone } });
  const learner = await call('POST', 'open/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName: 'Priya', adultConfirmed: true },
  });
  assert.equal(learner.status, 200);
  assert.equal((await call('GET', 'creator/shorts', { bearer: learner.body.accessToken })).status, 403);
  assert.equal((await call('POST', 'creator/shorts', { bearer: learner.body.accessToken, body: { caption: 'x', durationSeconds: 5 } })).status, 403);
  assert.equal((await call('GET', 'creator/shorts')).status, 401);

  const open = (await owner.query("SELECT t.id, b.id AS branch FROM tenant t JOIN branch b ON b.tenant_id = t.id WHERE t.kind = 'open'")).rows[0];
  const item = await owner.query(
    `INSERT INTO content_item (tenant_id, kind, title, duration_seconds) VALUES ($1, 'video', 'x', 5) RETURNING id`,
    [open.id],
  );
  await assert.rejects(
    owner.query('INSERT INTO creator_short (tenant_id, branch_id, content_item_id, caption) VALUES ($1, $2, $3, $4)', [open.id, open.branch, item.rows[0].id, 'x']),
    /creator/,
  );
  await assert.rejects(
    owner.query(
      `INSERT INTO market_short (tenant_id, branch_id, seller_tenant_id, seller_short_id, seller_name, caption, playback_id,
         duration_seconds, width, height, submitted_by_label)
       VALUES ($1, $2, $1, gen_random_uuid(), 'x', 'x', 'p', 30, 1920, 1080, 'x')`,
      [open.id, open.branch],
    ),
    /market_short_vertical/,
  );
});

test('two minutes is the limit: a 100-second vertical clip goes to review (S4-API-28)', async () => {
  const c = await creator();
  const s = await newShort(c, { durationSeconds: 100 });
  await film(c, s.id, { duration: 99.6 });
  const sent = await call('POST', `creator/shorts/${s.id}/submit`, { bearer: c.accessToken });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal((await owner.query('SELECT duration_seconds FROM market_short WHERE seller_short_id = $1', [s.id])).rows[0].duration_seconds, 100);
});
