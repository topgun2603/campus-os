import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHmac, generateKeyPairSync, randomUUID, verify } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Lesson video on Mux, over HTTP, against the real application. S3-OPS-01.
 *
 * No real Mux. The official SDK is pointed at a fake on localhost through
 * MUX_BASE_URL, and the stream host through MUX_STREAM_BASE_URL, so what is
 * exercised is the SDK as shipped - its request shapes, its webhook signature
 * check, its RS256 playback tokens - against answers we control.
 *
 * Four claims:
 *
 * **Nothing unsigned changes anything.** A webhook with no signature, a bad
 * one, one signed with another secret or one too old to be anything but a
 * replay is a 401 and leaves the row as it was. A genuine replay is answered
 * from the ledger and writes nothing twice.
 *
 * **The tenant comes from our ids.** An event is matched to a lesson by the
 * upload or asset id we stored; what the payload says about itself is never
 * read, and an id we do not hold is "unknown", not a guess.
 *
 * **A paid lesson plays only for somebody entitled to it**, with a token
 * that expires when the grant says.
 *
 * **Unconfigured is a 503, and only for video.**
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_video_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'test-webhook-secret-not-a-real-one';
const SIGNING_KEY_ID = 'test-signing-key-id';
const ORIGIN = 'https://lms-school.console.example';

// A throwaway RSA pair, made here, for this run only. Mux hands its signing
// key over as base64 of the PEM, so that is the shape the API is given.
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PRIVATE_PEM = keys.privateKey.export({ type: 'pkcs8', format: 'pem' });

let owner;
let app;
let base;
let storageDir;
let school;
let other;
let fake;
const token = {};

// ----------------------------------------------------------------- the fake

const mux = {
  uploads: [],
  deletedAssets: [],
  transcriptRequests: [],
  transcripts: new Map(),
  next: 0,
};

function startFakeMux() {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      const chunks = [];
      request.on('data', (c) => chunks.push(c));
      request.on('end', () => {
        const url = new URL(request.url, 'http://fake');
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
        const json = (status, payload) => {
          response.writeHead(status, { 'content-type': 'application/json' });
          response.end(JSON.stringify(payload));
        };

        if (request.method === 'POST' && url.pathname === '/video/v1/uploads') {
          mux.next += 1;
          const id = `upload-${mux.next}-${randomUUID()}`;
          mux.uploads.push({ id, body, authorization: request.headers.authorization });
          return json(201, {
            data: {
              id,
              url: `https://storage.fake-mux.example/upload/${id}`,
              timeout: 3600,
              status: 'waiting',
              cors_origin: body?.cors_origin,
              new_asset_settings: body?.new_asset_settings,
            },
          });
        }

        const asset = url.pathname.match(/^\/video\/v1\/assets\/([^/]+)$/);
        if (request.method === 'DELETE' && asset) {
          mux.deletedAssets.push(asset[1]);
          response.writeHead(204);
          return response.end();
        }

        const text = url.pathname.match(/^\/([^/]+)\/text\/([^/]+)\.txt$/);
        if (request.method === 'GET' && text) {
          mux.transcriptRequests.push({
            playbackId: text[1],
            trackId: text[2],
            token: url.searchParams.get('token'),
          });
          const transcript = mux.transcripts.get(text[2]);
          if (!transcript) {
            response.writeHead(404);
            return response.end();
          }
          response.writeHead(200, { 'content-type': 'text/plain' });
          return response.end(transcript);
        }

        json(404, { error: { type: 'not_found', messages: [url.pathname] } });
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// ------------------------------------------------------------------ set up

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  storageDir = await mkdtemp(join(tmpdir(), 'campus-os-video-'));
  fake = await startFakeMux();
  const fakeUrl = `http://127.0.0.1:${fake.address().port}`;

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.STORAGE_DIR = storageDir;
  process.env.MUX_TOKEN_ID = 'test-token-id';
  process.env.MUX_TOKEN_SECRET = 'test-token-secret';
  process.env.MUX_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.MUX_SIGNING_KEY_ID = SIGNING_KEY_ID;
  process.env.MUX_SIGNING_KEY_PRIVATE = Buffer.from(PRIVATE_PEM, 'utf8').toString('base64');
  process.env.MUX_BASE_URL = fakeUrl;
  process.env.MUX_STREAM_BASE_URL = fakeUrl;

  school = await buildSchool('video-school', 'Video School', 'video.example');
  other = await buildSchool('rival-video', 'Rival Video', 'rival-video.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'north', 'parent', 'stranger']) {
    token[who] = await signIn('video-school', `${who}@video.example`);
  }
  token.rival = await signIn('rival-video', 'principal@rival-video.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  await new Promise((resolve) => (fake ? fake.close(resolve) : resolve()));
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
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

const call = async (who, method, path, body) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      origin: ORIGIN,
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (who, path) => call(who, 'GET', path);
const post = (who, path, body) => call(who, 'POST', path, body);

/** A webhook signed the way Mux signs one: HMAC-SHA256 over `${t}.${body}`. */
async function webhook(event, { secret = WEBHOOK_SECRET, at, header, raw } = {}) {
  const body = raw ?? JSON.stringify(event);
  const t = at ?? Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  const response = await fetch(`${base}/v1/public/video/mux/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(header === null ? {} : { 'mux-signature': header ?? `t=${t},v1=${signature}` }),
    },
    body,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const muxEvent = (type, data) => ({
  type,
  id: randomUUID(),
  created_at: new Date().toISOString(),
  object: { type: type.split('.')[1], id: data.id },
  environment: { name: 'test', id: 'env' },
  data,
});

const uploadCreated = (uploadId, assetId) =>
  muxEvent('video.upload.asset_created', { id: uploadId, asset_id: assetId, status: 'asset_created' });
const assetReady = (assetId, uploadId, playbackId, duration = 842.4, extra = {}) =>
  muxEvent('video.asset.ready', {
    id: assetId,
    upload_id: uploadId,
    status: 'ready',
    duration,
    playback_ids: [{ id: playbackId, policy: 'signed' }],
    ...extra,
  });
const trackReady = (assetId, trackId, language = 'en') =>
  muxEvent('video.asset.track.ready', {
    id: trackId,
    asset_id: assetId,
    type: 'text',
    text_type: 'subtitles',
    text_source: 'generated_vod',
    language_code: language,
    status: 'ready',
  });

const videoRow = async (contentItemId) => {
  const { rows } = await owner.query(
    `SELECT upload_id, asset_id, playback_id, status, failure_reason, caption_language,
            transcript_track_id, transcript_text
       FROM content_video WHERE content_item_id = $1`,
    [contentItemId],
  );
  return rows[0];
};

const events = async (tenantId, action, entityId) => {
  const { rows } = await owner.query(
    `SELECT action, entity_id, actor_user_id, actor_label, summary, reason, after
       FROM audit_event
      WHERE tenant_id = $1 AND action = $2 AND ($3::uuid IS NULL OR entity_id = $3)
      ORDER BY occurred_at`,
    [tenantId, action, entityId ?? null],
  );
  return rows;
};

async function buildSchool(slug, name, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    slug,
    name,
  ]);
  const tenantId = t.rows[0].id;
  const branch = async (code) =>
    (
      await owner.query(
        'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
        [tenantId, code],
      )
    ).rows[0].id;
  const branchId = await branch('MAIN');
  const northId = await branch('NORTH');

  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId],
  );
  const classId = c.rows[0].id;
  const s = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [tenantId, classId],
  );
  const sectionId = s.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const user = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    teacher: await user('teacher'),
    north: await user('north'),
    parent: await user('parent'),
    // A parent with R on the library and no child enrolled in anything.
    stranger: await user('stranger'),
  };

  const asha = (
    await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, 'ADM-1', 'Asha', $3) RETURNING id`,
      [tenantId, branchId, sectionId],
    )
  ).rows[0].id;
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenantId, asha, people.parent],
  );

  const role = async (key, level) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       VALUES ($1, $2, 'smart_lms', $3, NULL)`,
      [tenantId, rows[0].id, level],
    );
    return rows[0].id;
  };
  const roles = {
    principal: await role('principal', 'A'),
    teacher: await role('class_teacher', 'W'),
    parent: await role('parent', 'R'),
  };
  const grant = (userId, roleId, branchScope, scope) =>
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, roleId, branchScope, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacher, roles.teacher, branchId, null);
  await grant(people.north, roles.teacher, northId, null);
  await grant(people.parent, roles.parent, null, { own_children: true });
  await grant(people.stranger, roles.parent, null, { own_children: true });

  return { tenantId, branchId, northId, classId, asha, people };
}

/** A video lesson straight into the table. Approved unless told otherwise. */
async function seedVideo(ctx, over = {}) {
  const row = {
    title: `Lesson ${randomUUID().slice(0, 8)}`,
    language: 'en',
    approved: true,
    visibility: 'school',
    branch_id: ctx.branchId,
    ...over,
  };
  const { rows } = await owner.query(
    `INSERT INTO content_item
       (tenant_id, branch_id, kind, title, language, visibility, author_user_id, duration_seconds,
        school_review_state, school_reviewed_by, school_reviewed_at)
     VALUES ($1, $2, 'video', $3, $4, $5, $6::uuid, 600,
             CASE WHEN $7::boolean THEN 'approved' ELSE 'pending' END,
             CASE WHEN $7::boolean THEN $6::uuid ELSE NULL END,
             CASE WHEN $7::boolean THEN now() ELSE NULL END)
     RETURNING id`,
    [ctx.tenantId, row.branch_id, row.title, row.language, row.visibility, ctx.people.principal, row.approved],
  );
  return rows[0].id;
}

/**
 * A lesson taken all the way to ready through the real endpoints, the way a
 * console and Mux would. Returns the ids Mux would have assigned.
 */
async function readyVideo(ctx, over = {}) {
  const id = await seedVideo(ctx, over);
  const created = await post('principal', `/v1/learning/content/${id}/video-upload`);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const uploadId = mux.uploads.at(-1).id;
  const assetId = `asset-${randomUUID()}`;
  const playbackId = `play-${randomUUID()}`;
  assert.equal((await webhook(assetReady(assetId, uploadId, playbackId))).body.status, 'applied');
  // The upload reset the review; approve it again for tests about playback.
  if (over.approved !== false) {
    await owner.query(
      `UPDATE content_item SET school_review_state = 'approved', school_reviewed_by = $2,
              school_reviewed_at = now() WHERE id = $1`,
      [id, ctx.people.principal],
    );
  }
  return { id, uploadId, assetId, playbackId };
}

function decodeJwt(jwt) {
  const [header, payload, signature] = jwt.split('.');
  return {
    header: JSON.parse(Buffer.from(header, 'base64url').toString('utf8')),
    payload: JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
    verified: verify(
      'RSA-SHA256',
      Buffer.from(`${header}.${payload}`),
      keys.publicKey,
      Buffer.from(signature, 'base64url'),
    ),
  };
}

// =============================================================== the upload

test('a teacher opens a direct upload: the browser sends the file to Mux, never to us', async () => {
  const id = await seedVideo(school);
  const before = mux.uploads.length;

  const { status, body } = await post('teacher', `/v1/learning/content/${id}/video-upload`);
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.contentItemId, id);
  assert.equal(body.status, 'awaiting_upload');
  assert.equal(body.captionLanguage, 'en');
  assert.match(body.uploadUrl, /^https:\/\/storage\.fake-mux\.example\/upload\//);
  assert.ok(Date.parse(body.expiresAt) > Date.now());

  assert.equal(mux.uploads.length, before + 1);
  const sent = mux.uploads.at(-1);
  // The SDK authenticated with the token pair, as basic auth.
  assert.equal(
    sent.authorization,
    `Basic ${Buffer.from('test-token-id:test-token-secret').toString('base64')}`,
  );
  assert.equal(sent.body.cors_origin, ORIGIN);
  // Signed only. A public playback id would be a link that never expires.
  assert.deepEqual(sent.body.new_asset_settings.playback_policies, ['signed']);
  assert.deepEqual(sent.body.new_asset_settings.inputs, [
    { generated_subtitles: [{ language_code: 'en', name: 'en (generated)' }] },
  ]);

  const row = await videoRow(id);
  assert.equal(row.status, 'awaiting_upload');
  assert.equal(row.upload_id, sent.id);

  const [event] = await events(school.tenantId, 'content.video_upload_created', id);
  assert.ok(event, 'opening an upload is audited');
  assert.equal(event.actor_user_id, school.people.teacher);

  // A new film is a new review: the approval was for a film nobody has seen.
  const item = await get('principal', `/v1/learning/content/${id}`);
  assert.equal(item.body.schoolReviewState, 'pending');
  assert.equal(item.body.video.status, 'awaiting_upload');
  assert.equal(item.body.hasMedia, false);
});

test('a Hindi lesson asks for no captions, because Mux does not generate Hindi', async () => {
  const id = await seedVideo(school, { language: 'hi' });
  const { status, body } = await post('teacher', `/v1/learning/content/${id}/video-upload`);
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.captionLanguage, null);
  assert.equal(mux.uploads.at(-1).body.new_asset_settings.inputs, undefined);
  assert.equal((await videoRow(id)).caption_language, null);
});

test('only somebody who may write to the library, at that campus, may upload', async () => {
  const id = await seedVideo(school);
  const before = mux.uploads.length;

  // R is reading, not writing.
  assert.equal((await post('parent', `/v1/learning/content/${id}/video-upload`)).status, 403);
  // W at another campus: the same answer as a lesson that does not exist.
  assert.equal((await post('north', `/v1/learning/content/${id}/video-upload`)).status, 404);
  // Another school entirely.
  assert.equal((await post('rival', `/v1/learning/content/${id}/video-upload`)).status, 404);

  assert.equal(mux.uploads.length, before, 'no refused request reached Mux');
  assert.equal(await videoRow(id), undefined);
});

test('a page of notes is not a video and is not sent to the video service', async () => {
  const { rows } = await owner.query(
    `INSERT INTO content_item (tenant_id, branch_id, kind, title)
     VALUES ($1, $2, 'notes', 'Chapter notes') RETURNING id`,
    [school.tenantId, school.branchId],
  );
  const { status } = await post('teacher', `/v1/learning/content/${rows[0].id}/video-upload`);
  assert.equal(status, 422);
});

// ========================================================= the signature

test('an unsigned, mis-signed, wrongly keyed or stale webhook is refused and changes nothing', async () => {
  const id = await seedVideo(school);
  await post('teacher', `/v1/learning/content/${id}/video-upload`);
  const uploadId = mux.uploads.at(-1).id;
  const event = assetReady(`asset-${randomUUID()}`, uploadId, `play-${randomUUID()}`);

  // No header at all.
  assert.equal((await webhook(event, { header: null })).status, 401);
  // A header that is not a signature.
  assert.equal((await webhook(event, { header: 't=1,v1=deadbeef' })).status, 401);
  // Signed with somebody else's secret.
  assert.equal((await webhook(event, { secret: 'not-the-secret' })).status, 401);
  // A genuine signature over a different body: the bytes were changed in flight.
  const t = Math.floor(Date.now() / 1000);
  const forged = createHmac('sha256', WEBHOOK_SECRET)
    .update(`${t}.${JSON.stringify({ ...event, type: 'video.asset.deleted' })}`)
    .digest('hex');
  assert.equal((await webhook(event, { header: `t=${t},v1=${forged}` })).status, 401);
  // Correctly signed ten minutes ago: a captured request, replayed.
  assert.equal((await webhook(event, { at: t - 600 })).status, 401);

  const row = await videoRow(id);
  assert.equal(row.status, 'awaiting_upload', 'nothing unsigned moved the lesson');
  assert.equal((await events(school.tenantId, 'content.video_ready', id)).length, 0);

  // And the same event, signed properly, is applied - so the refusals above
  // were about the signatures and not about the event.
  const good = await webhook(event);
  assert.equal(good.status, 200, JSON.stringify(good.body));
  assert.equal(good.body.status, 'applied');
  assert.equal((await videoRow(id)).status, 'ready');
});

test('a replayed webhook is answered from the ledger and audited once', async () => {
  const id = await seedVideo(school);
  await post('teacher', `/v1/learning/content/${id}/video-upload`);
  const uploadId = mux.uploads.at(-1).id;
  const event = uploadCreated(uploadId, `asset-${randomUUID()}`);

  const first = await webhook(event);
  assert.equal(first.body.status, 'applied');
  const again = await webhook(event);
  assert.equal(again.status, 200, 'a retry is answered 200, or Mux keeps retrying');
  assert.equal(again.body.status, 'duplicate');

  assert.equal((await events(school.tenantId, 'content.video_processing', id)).length, 1);
  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM video_webhook_event WHERE event_id = $1',
    [event.id],
  );
  assert.equal(rows[0].n, 1);
});

// ===================================================== finding the tenant

test('the tenant is resolved from our stored upload id, whatever the payload claims', async () => {
  const ours = await seedVideo(school);
  await post('teacher', `/v1/learning/content/${ours}/video-upload`);
  const uploadId = mux.uploads.at(-1).id;
  const theirs = await seedVideo(other);

  // passthrough names the rival school's lesson. It is never read.
  const event = assetReady(`asset-${randomUUID()}`, uploadId, `play-${randomUUID()}`, 300, {
    passthrough: theirs,
    meta: { external_id: other.tenantId },
  });
  assert.equal((await webhook(event)).body.status, 'applied');

  assert.equal((await videoRow(ours)).status, 'ready');
  assert.equal(await videoRow(theirs), undefined);
  const [ready] = await events(school.tenantId, 'content.video_ready', ours);
  assert.ok(ready);
  assert.equal(ready.actor_label, 'Mux webhook');
  assert.equal((await events(other.tenantId, 'content.video_ready')).length, 0);
});

test('an id we never issued is "unknown": answered, and applied to nobody', async () => {
  const before = await owner.query('SELECT count(*)::int AS n FROM audit_event');
  const event = assetReady(`asset-${randomUUID()}`, `upload-${randomUUID()}`, 'play-x');
  const { status, body } = await webhook(event);
  assert.equal(status, 200);
  assert.equal(body.status, 'unknown');
  const after = await owner.query('SELECT count(*)::int AS n FROM audit_event');
  assert.equal(after.rows[0].n, before.rows[0].n);
});

test('a signed event this service does not act on is ignored, not an error', async () => {
  const { status, body } = await webhook(muxEvent('video.asset.created', { id: 'asset-x' }));
  assert.equal(status, 200);
  assert.equal(body.status, 'ignored');
});

// ======================================================= the transitions

test('processing, ready and transcript stored: each a transition, each audited', async () => {
  const id = await seedVideo(school, { title: 'Quadratics · completing the square' });
  await post('teacher', `/v1/learning/content/${id}/video-upload`);
  const uploadId = mux.uploads.at(-1).id;
  const assetId = `asset-${randomUUID()}`;
  const playbackId = `play-${randomUUID()}`;
  const trackId = `track-${randomUUID()}`;

  assert.equal((await webhook(uploadCreated(uploadId, assetId))).body.status, 'applied');
  let row = await videoRow(id);
  assert.equal(row.status, 'processing');
  assert.equal(row.asset_id, assetId);
  assert.equal((await events(school.tenantId, 'content.video_processing', id)).length, 1);

  // A caption track before the asset is ready cannot be fetched yet: a
  // non-2xx so that Mux retries it, and nothing recorded meanwhile.
  mux.transcripts.set(trackId, 'today we complete the square on a quadratic discriminant');
  const early = await webhook(trackReady(assetId, trackId));
  assert.equal(early.status, 409);

  assert.equal((await webhook(assetReady(assetId, uploadId, playbackId, 842.4))).body.status, 'applied');
  row = await videoRow(id);
  assert.equal(row.status, 'ready');
  assert.equal(row.playback_id, playbackId);
  const item = await owner.query('SELECT duration_seconds FROM content_item WHERE id = $1', [id]);
  assert.equal(item.rows[0].duration_seconds, 843, "Mux's measured length, rounded up");
  const [ready] = await events(school.tenantId, 'content.video_ready', id);
  assert.equal(ready.after.durationSeconds, 843);

  // Now the transcript, fetched from the stream host with a signed token.
  const stored = await webhook(trackReady(assetId, trackId));
  assert.equal(stored.body.status, 'applied', JSON.stringify(stored.body));
  const fetched = mux.transcriptRequests.at(-1);
  assert.equal(fetched.playbackId, playbackId);
  assert.equal(fetched.trackId, trackId);
  assert.ok(decodeJwt(fetched.token).verified, 'the transcript was fetched with a signed token');

  row = await videoRow(id);
  assert.equal(row.transcript_track_id, trackId);
  assert.match(row.transcript_text, /discriminant/);
  const [transcribed] = await events(school.tenantId, 'content.transcript_stored', id);
  assert.ok(transcribed);
  assert.equal(transcribed.after.languageCode, 'en');
  assert.equal(transcribed.after.words, 9);
  assert.doesNotMatch(
    JSON.stringify(transcribed),
    /discriminant/,
    'the audit trail records the size of the transcript, never its text',
  );

  // And the library finds the lesson by a word said in it.
  await owner.query(
    `UPDATE content_item SET school_review_state = 'approved', school_reviewed_by = $2,
            school_reviewed_at = now() WHERE id = $1`,
    [id, school.people.principal],
  );
  const found = await get('parent', '/v1/learning/content?q=discriminant');
  assert.equal(found.status, 200);
  assert.deepEqual(found.body.items.map((i) => i.id), [id]);
  const detail = await get('parent', `/v1/learning/content/${id}`);
  assert.equal(detail.body.hasMedia, true);
  assert.equal(detail.body.video.status, 'ready');
  assert.equal(detail.body.video.hasTranscript, true);
});

test('an asset Mux could not process is marked failed with its reason, and audited', async () => {
  const id = await seedVideo(school);
  await post('teacher', `/v1/learning/content/${id}/video-upload`);
  const uploadId = mux.uploads.at(-1).id;
  const assetId = `asset-${randomUUID()}`;

  const failed = muxEvent('video.asset.errored', {
    id: assetId,
    upload_id: uploadId,
    status: 'errored',
    errors: { type: 'invalid_input', messages: ['The file does not contain a video track.'] },
  });
  assert.equal((await webhook(failed)).body.status, 'applied');

  const row = await videoRow(id);
  assert.equal(row.status, 'errored');
  assert.match(row.failure_reason, /does not contain a video track/);
  const [event] = await events(school.tenantId, 'content.video_failed', id);
  assert.match(event.reason, /invalid_input/);

  // A late "ready" for the same asset does not resurrect it.
  assert.equal(
    (await webhook(assetReady(assetId, uploadId, `play-${randomUUID()}`))).body.status,
    'ignored',
  );

  const detail = await get('teacher', `/v1/learning/content/${id}`);
  assert.equal(detail.body.video.status, 'errored');
  assert.match(detail.body.video.failureReason, /video track/);
  // The teacher is told why rather than handed a broken player.
  const playback = await get('principal', `/v1/learning/content/${id}/playback`);
  assert.equal(playback.status, 409);
  assert.match(playback.body.message, /could not be processed/);
});

test('an upload cancelled before a file arrived is failed too', async () => {
  const id = await seedVideo(school);
  await post('teacher', `/v1/learning/content/${id}/video-upload`);
  const uploadId = mux.uploads.at(-1).id;
  const cancelled = muxEvent('video.upload.cancelled', { id: uploadId, status: 'cancelled' });
  assert.equal((await webhook(cancelled)).body.status, 'applied');
  const row = await videoRow(id);
  assert.equal(row.status, 'errored');
  assert.match(row.failure_reason, /cancelled/);
  assert.equal((await events(school.tenantId, 'content.video_failed', id)).length, 1);
});

test('a webhook for a film since replaced is ignored, not applied to the new one', async () => {
  const id = await seedVideo(school);
  await post('teacher', `/v1/learning/content/${id}/video-upload`);
  const oldUpload = mux.uploads.at(-1).id;
  await post('teacher', `/v1/learning/content/${id}/video-upload`);

  // The old upload id is no longer ours: nothing resolves it.
  const late = await webhook(assetReady(`asset-${randomUUID()}`, oldUpload, 'play-old'));
  assert.equal(late.body.status, 'unknown');
  assert.equal((await videoRow(id)).status, 'awaiting_upload');
});

// ======================================================== signed playback

test('a ready lesson plays from a signed Mux token that expires with the grant', async () => {
  const { id, playbackId } = await readyVideo(school);

  const { status, body } = await get('parent', `/v1/learning/content/${id}/playback`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.provider, 'mux');
  assert.equal(body.playbackId, playbackId);
  assert.equal(body.contentType, 'application/x-mpegURL');
  assert.ok(body.url.endsWith(`/${playbackId}.m3u8?token=${body.playbackToken}`));
  assert.equal(body.expiresInSeconds, 600);

  const jwt = decodeJwt(body.playbackToken);
  assert.ok(jwt.verified, 'signed with the configured signing key');
  assert.equal(jwt.header.alg, 'RS256');
  assert.equal(jwt.payload.sub, playbackId);
  assert.equal(jwt.payload.aud, 'v');
  assert.equal(jwt.payload.kid, SIGNING_KEY_ID);
  const now = Math.floor(Date.now() / 1000);
  assert.ok(Math.abs(jwt.payload.exp - (now + 600)) <= 5, `exp ${jwt.payload.exp}, now ${now}`);
  assert.ok(Math.abs(Date.parse(body.expiresAt) / 1000 - jwt.payload.exp) <= 5);

  // The deployment's TTL is the token's TTL.
  process.env.LMS_PLAYBACK_TTL_SECONDS = '120';
  try {
    const short = await get('parent', `/v1/learning/content/${id}/playback`);
    const exp = decodeJwt(short.body.playbackToken).payload.exp;
    assert.ok(Math.abs(exp - (Math.floor(Date.now() / 1000) + 120)) <= 5);
    assert.equal(short.body.expiresInSeconds, 120);
  } finally {
    delete process.env.LMS_PLAYBACK_TTL_SECONDS;
  }
});

test('a lesson still processing is a 409, so the player says so instead of failing', async () => {
  const id = await seedVideo(school);
  await post('principal', `/v1/learning/content/${id}/video-upload`);
  const { status, body } = await get('principal', `/v1/learning/content/${id}/playback`);
  assert.equal(status, 409);
  assert.match(body.message, /still being processed/);
});

test('a lesson at one campus does not play for somebody who works at another', async () => {
  const { id } = await readyVideo(school);
  assert.equal((await get('north', `/v1/learning/content/${id}/playback`)).status, 404);
  assert.equal((await get('teacher', `/v1/learning/content/${id}/playback`)).status, 200);
});

test('a Premium lesson on Mux plays only for those entitled to it', async () => {
  const { id } = await readyVideo(school, { visibility: 'premium' });
  const play = async (who) => (await get(who, `/v1/learning/content/${id}/playback`)).status;

  // Listed, because it is approved - but not playable for a family that holds
  // no course with it in. 402, as for a file (S3-API-11): what is missing is
  // a purchase, and the player can say "buy this".
  assert.equal((await get('parent', `/v1/learning/content/${id}`)).status, 200);
  assert.equal(await play('parent'), 402);
  assert.equal(await play('stranger'), 402);

  // Somebody who works on the library watches what they review.
  assert.equal(await play('principal'), 200);
  assert.equal(await play('teacher'), 200);

  // Asha holds a live seat on a course containing it: her mother may watch.
  const course = (
    await owner.query(
      `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year, status, published_at)
       VALUES ($1, $2, $3, 'Premium crash pack', '2026-27', 'published', now()) RETURNING id`,
      [school.tenantId, school.branchId, school.classId],
    )
  ).rows[0].id;
  await owner.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 1)`,
    [school.tenantId, course, id],
  );
  // A seat as the payment webhook leaves one: the order is pending, which the
  // entitlement does not care about and which spares the invoice series.
  const listing = (
    await owner.query(
      `INSERT INTO course_listing
         (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
          creator_user_id, creator_share_bp, on_sale)
       VALUES ($1, $2, $3, 49900, 1800, '999293', $4, 7000, true) RETURNING id`,
      [school.tenantId, school.branchId, course, school.people.teacher],
    )
  ).rows[0].id;
  const order = (
    await owner.query(
      `INSERT INTO course_order
         (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, for_student_id, seats,
          unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac,
          creator_user_id, creator_share_bp, creator_paise, school_paise, idempotency_key)
       VALUES ($1, $2, $3, $4, 'student', $5, $6, 1, 49900, 49900, 1800, 8982, 58882, '999293',
               $7, 7000, 34930, 14970, $8)
       RETURNING id`,
      [
        school.tenantId,
        school.branchId,
        course,
        listing,
        school.people.parent,
        school.asha,
        school.people.teacher,
        randomUUID(),
      ],
    )
  ).rows[0].id;
  const seat = (
    await owner.query(
      `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, student_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [school.tenantId, school.branchId, course, order, school.asha],
    )
  ).rows[0].id;

  assert.equal(await play('parent'), 200);
  assert.equal(await play('stranger'), 402, 'another family is still not entitled');

  // A seat revoked, by a refund, plays nothing.
  await owner.query(
    `UPDATE course_entitlement SET status = 'revoked', revoked_at = now(), revoke_reason = 'refunded'
      WHERE id = $1`,
    [seat],
  );
  assert.equal(await play('parent'), 402);
});

test('a file attached afterwards replaces the hosted video, and the Mux asset is removed', async () => {
  const { id, assetId } = await readyVideo(school);
  const form = new FormData();
  form.append('media', new Blob([Buffer.from('not really an mp4')], { type: 'video/mp4' }), 'l.mp4');
  const response = await fetch(`${base}/v1/learning/content/${id}/media`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token.teacher}` },
    body: form,
  });
  assert.equal(response.status, 201, await response.text());

  assert.equal(await videoRow(id), undefined, 'one source of media per lesson');
  assert.ok(mux.deletedAssets.includes(assetId));
  const playback = await get('principal', `/v1/learning/content/${id}/playback`);
  assert.equal(playback.body.provider, 'file');
});

// ========================================================== unconfigured

test('without Mux keys, video answers 503 and the rest of the API carries on', async () => {
  const { id } = await readyVideo(school);
  const fileItem = await seedVideo(school);
  const form = new FormData();
  form.append('media', new Blob([Buffer.from('bytes')], { type: 'video/mp4' }), 'l.mp4');
  await fetch(`${base}/v1/learning/content/${fileItem}/media`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token.teacher}` },
    body: form,
  });

  const saved = process.env.MUX_SIGNING_KEY_PRIVATE;
  delete process.env.MUX_SIGNING_KEY_PRIVATE;
  try {
    const upload = await post('teacher', `/v1/learning/content/${id}/video-upload`);
    assert.equal(upload.status, 503);
    assert.match(upload.body.message, /Video is not configured: MUX_SIGNING_KEY_PRIVATE/);
    assert.doesNotMatch(JSON.stringify(upload.body), /BEGIN|test-token-secret/);

    assert.equal((await webhook(uploadCreated('upload-x', 'asset-x'))).status, 503);
    assert.equal((await get('parent', `/v1/learning/content/${id}/playback`)).status, 503);

    // Everything else is untouched: the library, and a lesson in our own store.
    assert.equal((await get('parent', '/v1/learning/content')).status, 200);
    const local = await get('principal', `/v1/learning/content/${fileItem}/playback`);
    assert.equal(local.status, 200, JSON.stringify(local.body));
    assert.equal(local.body.provider, 'file');
    assert.equal((await fetch(`${base}${local.body.url}`)).status, 200);
  } finally {
    process.env.MUX_SIGNING_KEY_PRIVATE = saved;
  }
});

// =========================================================== cross-tenant

test("another school's video rows and webhook ledger are zero rows, not a refusal", async () => {
  const { id } = await readyVideo(school);

  assert.equal((await get('rival', `/v1/learning/content/${id}`)).status, 404);
  assert.equal((await get('rival', `/v1/learning/content/${id}/playback`)).status, 404);

  const asApp = new pg.Client({ connectionString: appUrl.toString() });
  await asApp.connect();
  try {
    await asApp.query('BEGIN');
    await asApp.query("SELECT set_config('app.tenant_id', $1, true)", [other.tenantId]);
    const videos = await asApp.query('SELECT count(*)::int AS n FROM content_video');
    const ledger = await asApp.query('SELECT count(*)::int AS n FROM video_webhook_event');
    assert.equal(videos.rows[0].n, 0);
    assert.equal(ledger.rows[0].n, 0);
    await asApp.query('ROLLBACK');

    // And with no tenant at all, nothing.
    await asApp.query('BEGIN');
    const none = await asApp.query('SELECT count(*)::int AS n FROM content_video');
    assert.equal(none.rows[0].n, 0);
    await asApp.query('ROLLBACK');
  } finally {
    await asApp.end();
  }

  // The owner sees ours, so the zero above was isolation and not emptiness.
  const all = await owner.query('SELECT count(*)::int AS n FROM content_video WHERE tenant_id = $1', [
    school.tenantId,
  ]);
  assert.ok(all.rows[0].n > 0);
});
