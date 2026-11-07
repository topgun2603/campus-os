import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHmac, generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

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
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_shorts_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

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
    MUX_IMAGE_BASE_URL: fakeUrl,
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

  const bList = (await call('GET', 'creator/shorts', { bearer: b.accessToken })).body;
  assert.deepEqual([bList.items, bList.total], [[], 0]);

  // S4-PUB-23: A's own list, searched, filtered by state with counts, sorted, paged.
  const aList = await call('GET', 'creator/shorts', { bearer: a.accessToken });
  assert.equal(aList.status, 200);
  assert.ok(aList.body.items.some((x) => x.id === sa.id));
  const st = aList.body.items.find((x) => x.id === sa.id).state;
  assert.equal(aList.body.facets.state[st], aList.body.items.filter((x) => x.state === st).length);
  const byState = await call('GET', `creator/shorts?states=${st}&pageSize=1&sort=oldest`, { bearer: a.accessToken });
  assert.deepEqual([byState.body.pageSize, byState.body.items.every((x) => x.state === st)], [1, true]);
  assert.deepEqual(byState.body.facets, aList.body.facets, 'counts ignore the state filter');
  assert.equal((await call('GET', 'creator/shorts?q=zzzz-nothing', { bearer: a.accessToken })).body.total, 0);
  assert.equal((await call('GET', 'creator/shorts?states=gone', { bearer: a.accessToken })).status, 400);
  assert.equal((await call('GET', 'creator/shorts?sort=views', { bearer: a.accessToken })).status, 400);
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

// ------------------------------------------------ review, feed, playback, reports (S4-API-27)

const PASSWORD = 'a perfectly ordinary passphrase';
let platform;

/** The platform tenant once, with a moderator (A) and a reader (R) on market_moderation. */
async function platformPeople() {
  if (platform) return platform;
  const authMod = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), { send: () => Promise.resolve() });
  const tenant = (await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")).rows[0].id;
  const tokens = {};
  for (const [key, email, level] of [
    ['mod', 'mod@campusos.example', 'A'],
    ['read', 'read@campusos.example', 'R'],
  ]) {
    const u = await owner.query("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id", [tenant, key, email]);
    await auth.setPassword(tenant, u.rows[0].id, PASSWORD);
    const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenant, key]);
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, 'market_moderation', $3, NULL)",
      [tenant, r.rows[0].id, level],
    );
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [
      tenant,
      u.rows[0].id,
      r.rows[0].id,
    ]);
    const s = await call('POST', 'auth/password', { body: { tenantSlug: 'platform', email, password: PASSWORD } });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    tokens[key] = s.body.accessToken;
  }
  platform = tokens;
  return platform;
}

async function submitted(c, caption = 'A short for review') {
  const s = await newShort(c, { caption });
  await film(c, s.id);
  assert.equal((await call('POST', `creator/shorts/${s.id}/submit`, { bearer: c.accessToken })).status, 201);
  return { marketId: (await owner.query('SELECT id FROM market_short WHERE seller_short_id = $1', [s.id])).rows[0].id, shortId: s.id };
}

async function adult() {
  phones += 1;
  const phone = `+9198333${String(10000 + phones).slice(-5)}`;
  await call('POST', 'open/signup/otp', { body: { phone } });
  const r = await call('POST', 'open/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName: 'Priya', adultConfirmed: true },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

test('pending shorts are not on the feed; approved ones are, newest first, and play with a token', async () => {
  const p = await platformPeople();
  const c = await creator('Feed Teacher');
  const first = (await submitted(c, 'First short')).marketId;
  const second = (await submitted(c, 'Second short')).marketId;

  let feed = await call('GET', 'market/shorts');
  assert.equal(feed.status, 200);
  assert.ok(!feed.body.items.some((i) => [first, second].includes(i.id)));
  assert.equal((await call('GET', `market/shorts/${first}/playback`)).status, 404);

  const queue = await call('GET', 'platform/market/shorts', { bearer: p.read });
  assert.ok(queue.body.some((q) => q.id === first && q.status === 'pending' && q.sellerName === 'Feed Teacher'));
  const watch = await call('GET', `platform/market/shorts/${first}/playback`, { bearer: p.read });
  assert.equal(watch.status, 200, JSON.stringify(watch.body));
  assert.match(watch.body.url, /token=/);

  for (const id of [first, second]) {
    const ok = await call('POST', `platform/market/shorts/${id}/approve`, { bearer: p.mod });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.status, 'listed');
  }
  feed = await call('GET', 'market/shorts');
  const mine = feed.body.items.filter((i) => [first, second].includes(i.id)).map((i) => i.caption);
  assert.deepEqual(mine, ['Second short', 'First short']);
  const item = feed.body.items.find((i) => i.id === first);
  assert.equal(item.seller.name, 'Feed Teacher');
  assert.ok(item.height > item.width);
  // Nothing private: no tenant id, no playback id.
  assert.ok(!JSON.stringify(feed.body).includes(c.tenantId));
  assert.ok(!('playbackId' in item));

  const play = await call('GET', `market/shorts/${first}/playback`);
  assert.equal(play.status, 200);
  assert.match(play.body.url, /token=/);

  const studio = await call('GET', 'creator/shorts', { bearer: c.accessToken });
  assert.equal(studio.body.items.find((s) => s.caption === 'First short').state, 'live');
});

test('a rejected short tells its creator why; a reader cannot decide; a creator cannot reach the queue', async () => {
  const p = await platformPeople();
  const c = await creator('Rejected Teacher');
  const { marketId: id } = await submitted(c, 'Too blurry');
  assert.equal((await call('POST', `platform/market/shorts/${id}/approve`, { bearer: p.read })).status, 403);
  assert.equal((await call('GET', 'platform/market/shorts', { bearer: c.accessToken })).status, 403);
  assert.equal((await call('POST', `platform/market/shorts/${id}/reject`, { bearer: p.mod, body: { reason: 'no' } })).status, 400);

  const no = await call('POST', `platform/market/shorts/${id}/reject`, { bearer: p.mod, body: { reason: 'The board is unreadable.' } });
  assert.equal(no.body.status, 'rejected');
  assert.equal((await call('POST', `platform/market/shorts/${id}/approve`, { bearer: p.mod })).status, 409);
  const studio = (await call('GET', 'creator/shorts', { bearer: c.accessToken })).body.items.find((s) => s.caption === 'Too blurry');
  assert.equal(studio.state, 'rejected');
  assert.equal(studio.reviewNote, 'The board is unreadable.');
  const audits = await owner.query("SELECT action FROM audit_event WHERE action IN ('market_short.rejected', 'short.rejected')");
  assert.ok(audits.rows.length >= 2);
});

test('an adult reports a live short once; delisting takes it off the feed, stops playback and closes reports', async () => {
  const p = await platformPeople();
  const c = await creator('Reported Teacher');
  const { marketId: id } = await submitted(c, 'Reported short');
  await call('POST', `platform/market/shorts/${id}/approve`, { bearer: p.mod });

  const priya = await adult();
  assert.equal((await call('POST', `open/shorts/${id}/reports`, { bearer: priya, body: { reason: 'misleading' } })).status, 201);
  assert.equal((await call('POST', `open/shorts/${id}/reports`, { bearer: priya, body: { reason: 'spam' } })).status, 409);
  assert.equal((await call('POST', `open/shorts/${id}/reports`, { body: { reason: 'spam' } })).status, 401);
  assert.equal((await call('POST', `open/shorts/${id}/reports`, { bearer: c.accessToken, body: { reason: 'spam' } })).status, 403);
  const listed = (await call('GET', 'platform/market/shorts?status=listed', { bearer: p.read })).body.find((q) => q.id === id);
  assert.equal(listed.openReports, 1);

  const off = await call('POST', `platform/market/shorts/${id}/delist`, {
    bearer: p.mod,
    body: { reason: 'Misleading claims about results.' },
  });
  assert.equal(off.body.status, 'delisted');
  assert.equal(off.body.openReports, 0);
  assert.ok(!(await call('GET', 'market/shorts')).body.items.some((i) => i.id === id));
  assert.equal((await call('GET', `market/shorts/${id}/playback`)).status, 404);
  assert.equal((await call('POST', `open/shorts/${id}/reports`, { bearer: priya, body: { reason: 'spam' } })).status, 404);
  const studio = (await call('GET', 'creator/shorts', { bearer: c.accessToken })).body.items.find((s) => s.caption === 'Reported short');
  assert.equal(studio.state, 'delisted');
});

test('a like is one per account: set twice is one, cleared twice is none, and only real changes are audited (S4-API-36)', async () => {
  const p = await platformPeople();
  const c = await creator('Liked Teacher');
  const { marketId: id } = await submitted(c, 'Liked short');
  await call('POST', `platform/market/shorts/${id}/approve`, { bearer: p.mod });
  const likesOf = async () => (await call('GET', 'market/shorts')).body.items.find((i) => i.id === id).likeCount;
  assert.equal(await likesOf(), 0);

  const priya = await adult();
  const arun = await adult();
  const on = await call('PUT', `open/shorts/${id}/like`, { bearer: priya });
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.deepEqual(on.body, { liked: true, likeCount: 1 });
  // A replayed tap: the same answer, no second row, no second audit.
  assert.deepEqual((await call('PUT', `open/shorts/${id}/like`, { bearer: priya })).body, { liked: true, likeCount: 1 });
  assert.deepEqual((await call('PUT', `open/shorts/${id}/like`, { bearer: arun })).body, { liked: true, likeCount: 2 });
  assert.equal(await likesOf(), 2);

  const asked = await call('GET', `open/shorts/liked?ids=${id},${randomUUID()}`, { bearer: priya });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  assert.deepEqual(asked.body.liked, [id]);
  assert.equal((await call('GET', 'open/shorts/liked?ids=not-a-uuid', { bearer: priya })).status, 400);

  assert.deepEqual((await call('DELETE', `open/shorts/${id}/like`, { bearer: priya })).body, { liked: false, likeCount: 1 });
  assert.deepEqual((await call('DELETE', `open/shorts/${id}/like`, { bearer: priya })).body, { liked: false, likeCount: 1 });
  assert.deepEqual((await call('GET', `open/shorts/liked?ids=${id}`, { bearer: priya })).body.liked, []);

  const audits = await owner.query(
    "SELECT action FROM audit_event WHERE entity_id = $1 AND action IN ('market_short.liked', 'market_short.unliked') ORDER BY occurred_at",
    [id],
  );
  assert.deepEqual(audits.rows.map((r) => r.action), ['market_short.liked', 'market_short.liked', 'market_short.unliked']);

  // No account, no like; a creator holds no open cell; who liked is never on the feed.
  assert.equal((await call('PUT', `open/shorts/${id}/like`)).status, 401);
  assert.equal((await call('PUT', `open/shorts/${id}/like`, { bearer: c.accessToken })).status, 403);
  assert.equal((await call('PUT', `open/shorts/${randomUUID()}/like`, { bearer: priya })).status, 404);
  const feedItem = (await call('GET', 'market/shorts')).body.items.find((i) => i.id === id);
  assert.deepEqual(Object.keys(feedItem).filter((k) => /like/i.test(k)), ['likeCount']);

  // Off the feed: no new likes, but an old one can still be cleared.
  await call('POST', `platform/market/shorts/${id}/delist`, { bearer: p.mod, body: { reason: 'Taken down for the test.' } });
  assert.equal((await call('PUT', `open/shorts/${id}/like`, { bearer: priya })).status, 404);
  assert.deepEqual((await call('DELETE', `open/shorts/${id}/like`, { bearer: arun })).body, { liked: false, likeCount: 0 });
});

test('likes live in the open tenant only: another tenant reads none of them (S4-API-36)', async () => {
  const p = await platformPeople();
  const c = await creator('Tenant Teacher');
  const { marketId: id } = await submitted(c, 'Isolated short');
  await call('POST', `platform/market/shorts/${id}/approve`, { bearer: p.mod });
  assert.equal((await call('PUT', `open/shorts/${id}/like`, { bearer: await adult() })).status, 200);
  const openTenant = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;

  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  const seen = async (tenantId) => {
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const { rows } = await app.query('SELECT count(*)::int AS n FROM market_short_like WHERE short_id = $1', [id]);
    await app.query('ROLLBACK');
    return rows[0].n;
  };
  try {
    assert.equal(await seen(openTenant), 1, 'the open tenant reads its like');
    assert.equal(await seen(c.tenantId), 0, 'the creator tenant reads none');
  } finally {
    await app.end();
  }
});

test('withdrawing a live short takes it off the feed at once', async () => {
  const p = await platformPeople();
  const c = await creator('Withdrawing Teacher');
  const { marketId: id, shortId } = await submitted(c, 'Soon withdrawn');
  await call('POST', `platform/market/shorts/${id}/approve`, { bearer: p.mod });
  assert.ok((await call('GET', 'market/shorts')).body.items.some((i) => i.id === id));
  await call('POST', `creator/shorts/${shortId}/withdraw`, { bearer: c.accessToken });
  assert.ok(!(await call('GET', 'market/shorts')).body.items.some((i) => i.id === id));
  assert.equal((await call('GET', `market/shorts/${id}/playback`)).status, 404);
});

test('the feed refuses a forged cursor', async () => {
  assert.equal((await call('GET', 'market/shorts?cursor=not-a-cursor')).status, 400);
});

// ----------------------------------------------------------- thumbnails (S4-API-29)

// The smallest valid PNG: one transparent pixel.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** A raw request: the redirect is not followed, and an image comes back as bytes. */
async function raw(method, path, { bearer, form } = {}) {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    redirect: 'manual',
    headers: { origin: ORIGIN, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    ...(form ? { body: form } : {}),
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  return { status: response.status, location: response.headers.get('location'), type: response.headers.get('content-type'), bytes };
}

const coverForm = (bytes = PNG, type = 'image/png') => {
  const form = new FormData();
  form.append('cover', new Blob([bytes], { type }), 'cover.png');
  return form;
};

/** The claims of the signed token in a redirect to the provider's image host. */
function tokenClaims(location) {
  const token = new URL(location).searchParams.get('token');
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}

test('a thumbnail is a signed frame at 1 s until another time is picked; the time is inside the token', async () => {
  const c = await creator('Thumb Teacher');
  const s = await newShort(c);
  assert.equal((await raw('GET', `creator/shorts/${s.id}/thumbnail`, { bearer: c.accessToken })).status, 404, 'no frame before the clip is processed');
  await film(c, s.id, { duration: 30 });

  let t = await raw('GET', `creator/shorts/${s.id}/thumbnail`, { bearer: c.accessToken });
  assert.equal(t.status, 302);
  assert.match(t.location, /\/play-[^/]+\/thumbnail\.jpg\?token=/);
  assert.equal(tokenClaims(t.location).aud, 't');
  assert.equal(tokenClaims(t.location).time, '1');

  const picked = await call('PATCH', `creator/shorts/${s.id}`, { bearer: c.accessToken, body: { thumbnailSeconds: 12.5 } });
  assert.equal(picked.status, 200, JSON.stringify(picked.body));
  assert.equal(picked.body.thumbnailSeconds, 12.5);
  t = await raw('GET', `creator/shorts/${s.id}/thumbnail`, { bearer: c.accessToken });
  assert.equal(tokenClaims(t.location).time, '12.5');
  assert.equal((await call('PATCH', `creator/shorts/${s.id}`, { bearer: c.accessToken, body: { thumbnailSeconds: 45 } })).status, 422);
});

test('an uploaded cover replaces the frame, changes the version, and only an image is taken', async () => {
  const c = await creator('Cover Teacher');
  const s = await newShort(c);
  await film(c, s.id);
  const before = (await call('GET', `creator/shorts/${s.id}`, { bearer: c.accessToken })).body.thumbnailVersion;

  assert.equal((await raw('PUT', `creator/shorts/${s.id}/cover`, { bearer: c.accessToken, form: coverForm(Buffer.from('%PDF'), 'application/pdf') })).status, 415);
  const set = await raw('PUT', `creator/shorts/${s.id}/cover`, { bearer: c.accessToken, form: coverForm() });
  assert.equal(set.status, 200);
  const after = await call('GET', `creator/shorts/${s.id}`, { bearer: c.accessToken });
  assert.equal(after.body.hasCover, true);
  assert.notEqual(after.body.thumbnailVersion, before);

  const t = await raw('GET', `creator/shorts/${s.id}/thumbnail`, { bearer: c.accessToken });
  assert.equal(t.status, 200);
  assert.equal(t.type, 'image/png');
  assert.deepEqual(t.bytes, PNG);

  const gone = await call('DELETE', `creator/shorts/${s.id}/cover`, { bearer: c.accessToken });
  assert.equal(gone.body.hasCover, false);
  assert.equal((await raw('GET', `creator/shorts/${s.id}/thumbnail`, { bearer: c.accessToken })).status, 302);
  assert.equal((await call('DELETE', `creator/shorts/${s.id}/cover`, { bearer: c.accessToken })).status, 404);
});

test('the thumbnail is locked in review, travels to the feed, and is public only while listed', async () => {
  const p = await platformPeople();
  const c = await creator('Feed Thumb Teacher');
  const s = await newShort(c, { caption: 'With a cover' });
  await film(c, s.id);
  await raw('PUT', `creator/shorts/${s.id}/cover`, { bearer: c.accessToken, form: coverForm() });
  await call('POST', `creator/shorts/${s.id}/submit`, { bearer: c.accessToken });
  const id = (await owner.query('SELECT id FROM market_short WHERE seller_short_id = $1', [s.id])).rows[0].id;

  assert.equal((await raw('PUT', `creator/shorts/${s.id}/cover`, { bearer: c.accessToken, form: coverForm() })).status, 409);
  assert.equal((await call('PATCH', `creator/shorts/${s.id}`, { bearer: c.accessToken, body: { thumbnailSeconds: 2 } })).status, 409);

  assert.equal((await raw('GET', `market/shorts/${id}/thumbnail`)).status, 404, 'not public while pending');
  const review = await raw('GET', `platform/market/shorts/${id}/thumbnail`, { bearer: p.read });
  assert.equal(review.status, 200);
  assert.deepEqual(review.bytes, PNG);

  await call('POST', `platform/market/shorts/${id}/approve`, { bearer: p.mod });
  const item = (await call('GET', 'market/shorts')).body.items.find((i) => i.id === id);
  assert.ok(item.thumbnailVersion.startsWith('c'));
  const pub = await raw('GET', `market/shorts/${id}/thumbnail?v=${item.thumbnailVersion}`);
  assert.equal(pub.status, 200);
  assert.deepEqual(pub.bytes, PNG);

  await call('POST', `creator/shorts/${s.id}/withdraw`, { bearer: c.accessToken });
  assert.equal((await raw('GET', `market/shorts/${id}/thumbnail`)).status, 404);
});

test('a public copy cannot point its cover at another tenant’s object', async () => {
  const a = await creator('Owner A');
  const b = await creator('Owner B');
  const s = await newShort(a);
  await film(a, s.id);
  await call('POST', `creator/shorts/${s.id}/submit`, { bearer: a.accessToken });
  await assert.rejects(
    owner.query(
      `UPDATE market_short SET cover_key = $2 || '/short-cover/x/y', cover_content_type = 'image/png' WHERE seller_short_id = $1`,
      [s.id, b.tenantId],
    ),
    /market_short_cover_owned/,
  );
});
