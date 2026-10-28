import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A creator edits their own profile (S4-PUB-09): display name, bio, subjects
 * and a photograph. What matters most is what is refused - another creator's
 * profile, a learner's token, a wrong file type, a blank name - and that every
 * change is audited and a replaced photograph leaves no orphan in the store.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_cprofile_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

// The smallest valid PNG: one transparent pixel.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

let owner;
let app;
let base;
let storageDir;
let LoggingOtpSender;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  storageDir = await mkdtemp(join(tmpdir(), 'creator-photo-'));
  process.env.STORAGE_DIR = storageDir;
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY_HOPS = '1';

  ({ LoggingOtpSender } = await import('../dist/auth/index.js'));
  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
});

let addresses = 0;
const call = async (method, path, { bearer, body, form } = {}) => {
  addresses += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `198.51.100.${addresses}`,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    ...(form ? { body: form } : {}),
  });
  const type = response.headers.get('content-type') ?? '';
  if (type.startsWith('image/')) {
    return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()), type };
  }
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

let phones = 0;
const freshPhone = () => {
  phones += 1;
  return `+9198222${String(10000 + phones).slice(-5)}`;
};

async function creator(displayName = 'Maths with Meera') {
  const phone = freshPhone();
  assert.equal((await call('POST', 'creator/signup/otp', { body: { phone } })).status, 202);
  const code = LoggingOtpSender.lastCodeFor(phone);
  const r = await call('POST', 'creator/signup', {
    body: { phone, code, displayName, legalName: 'Meera Krishnan', stateCode: '33' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

const photoForm = (bytes = PNG, type = 'image/png') => {
  const form = new FormData();
  form.append('photo', new Blob([bytes], { type }), 'me.png');
  return form;
};

const storedFiles = async (tenantId) => {
  try {
    return await readdir(join(storageDir, tenantId, 'creator-photo'), { recursive: true });
  } catch {
    return [];
  }
};

test('a new profile has no bio, no subjects and no photograph', async () => {
  const c = await creator();
  const me = await call('GET', 'creator/me', { bearer: c.accessToken });
  assert.equal(me.status, 200);
  assert.equal(me.body.bio, null);
  assert.deepEqual(me.body.subjects, []);
  assert.equal(me.body.photoUpdatedAt, null);
  assert.equal((await call('GET', 'creator/me/photo', { bearer: c.accessToken })).status, 404);
});

test('a creator changes their display name, bio and subjects, and it is audited', async () => {
  const c = await creator();
  const r = await call('PATCH', 'creator/me', {
    bearer: c.accessToken,
    body: {
      displayName: '  Physics with Meera ',
      bio: ' Twelve years teaching CBSE physics. ',
      subjects: ['Physics', ' physics ', '', 'Class 10  Science'],
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.displayName, 'Physics with Meera');
  assert.equal(r.body.bio, 'Twelve years teaching CBSE physics.');
  // Trimmed, blanks dropped, repeats folded without regard to case.
  assert.deepEqual(r.body.subjects, ['Physics', 'Class 10 Science']);
  // Not editable here: what KYC and bills of supply were made out from.
  assert.equal(r.body.legalName, 'Meera Krishnan');

  const audit = await owner.query(
    `SELECT before, after FROM audit_event WHERE tenant_id = $1 AND action = 'creator.profile_updated'`,
    [c.tenantId],
  );
  assert.equal(audit.rows.length, 1);
  assert.equal(audit.rows[0].before.displayName, 'Maths with Meera');
  assert.equal(audit.rows[0].after.displayName, 'Physics with Meera');
});

test('an absent field is left alone, and a blank bio clears it', async () => {
  const c = await creator();
  await call('PATCH', 'creator/me', { bearer: c.accessToken, body: { bio: 'Hello', subjects: ['Maths'] } });
  const r = await call('PATCH', 'creator/me', { bearer: c.accessToken, body: { bio: '   ' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.bio, null);
  assert.deepEqual(r.body.subjects, ['Maths']);
  assert.equal(r.body.displayName, 'Maths with Meera');
});

test('a blank name, an empty change and over-long fields are refused, and change nothing', async () => {
  const c = await creator();
  const cases = [
    { displayName: '   ' },
    {},
    { bio: 'x'.repeat(601) },
    { subjects: Array.from({ length: 9 }, (_, i) => `S${i}`) },
    { subjects: ['y'.repeat(41)] },
  ];
  for (const body of cases) {
    const r = await call('PATCH', 'creator/me', { bearer: c.accessToken, body });
    assert.equal(r.status, 400, `${JSON.stringify(body)} -> ${r.status}`);
  }
  const me = await call('GET', 'creator/me', { bearer: c.accessToken });
  assert.equal(me.body.displayName, 'Maths with Meera');
  const audits = await owner.query(
    `SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'creator.profile_updated'`,
    [c.tenantId],
  );
  assert.equal(audits.rows[0].n, 0);
});

test('a photograph is stored, served back, and replacing it removes the old file', async () => {
  const c = await creator();
  const first = await call('PUT', 'creator/me/photo', { bearer: c.accessToken, form: photoForm() });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.ok(first.body.photoUpdatedAt);

  const got = await call('GET', 'creator/me/photo', { bearer: c.accessToken });
  assert.equal(got.status, 200);
  assert.equal(got.type, 'image/png');
  assert.deepEqual(got.bytes, PNG);
  assert.ok((await storedFiles(c.tenantId)).length > 0);

  const before = (await owner.query('SELECT photo_key FROM creator_profile WHERE tenant_id = $1', [c.tenantId]))
    .rows[0].photo_key;
  const second = await call('PUT', 'creator/me/photo', { bearer: c.accessToken, form: photoForm() });
  assert.equal(second.status, 200);
  const after = (await owner.query('SELECT photo_key FROM creator_profile WHERE tenant_id = $1', [c.tenantId]))
    .rows[0].photo_key;
  assert.notEqual(after, before);
  assert.ok(after.startsWith(`${c.tenantId}/creator-photo/`));

  // Only the current photograph's file is left.
  const owners = await readdir(join(storageDir, c.tenantId, 'creator-photo'));
  // The local store keeps each object's type beside it, in a `.type` file.
  const files = (await readdir(join(storageDir, c.tenantId, 'creator-photo', owners[0]))).filter(
    (f) => !f.endsWith('.type'),
  );
  assert.equal(files.length, 1);
  assert.equal(`${c.tenantId}/creator-photo/${owners[0]}/${files[0]}`, after);

  const audits = await owner.query(
    `SELECT action FROM audit_event WHERE tenant_id = $1 AND action LIKE 'creator.photo_%' ORDER BY occurred_at`,
    [c.tenantId],
  );
  assert.deepEqual(audits.rows.map((a) => a.action), ['creator.photo_added', 'creator.photo_replaced']);
});

test('a file that is not a JPEG, PNG or WebP, or no file at all, is refused and stores nothing', async () => {
  const c = await creator();
  const pdf = await call('PUT', 'creator/me/photo', {
    bearer: c.accessToken,
    form: photoForm(Buffer.from('%PDF-1.4'), 'application/pdf'),
  });
  assert.equal(pdf.status, 415);
  const none = await call('PUT', 'creator/me/photo', { bearer: c.accessToken, form: new FormData() });
  assert.equal(none.status, 400);
  assert.deepEqual(await storedFiles(c.tenantId), []);
});

test('creator vs creator: one cannot read or change the other; a learner and a stranger cannot either', async () => {
  const a = await creator('Teacher A');
  const b = await creator('Teacher B');
  await call('PUT', 'creator/me/photo', { bearer: b.accessToken, form: photoForm() });
  await call('PATCH', 'creator/me', { bearer: a.accessToken, body: { bio: 'A only' } });

  // Each token reaches its own tenant's row and nothing else.
  const bMe = await call('GET', 'creator/me', { bearer: b.accessToken });
  assert.equal(bMe.body.bio, null);
  assert.equal(bMe.body.displayName, 'Teacher B');
  assert.equal((await call('GET', 'creator/me/photo', { bearer: a.accessToken })).status, 404);

  // An open-learning adult holds no creator_profile cell.
  const phone = freshPhone();
  await call('POST', 'open/signup/otp', { body: { phone } });
  const learner = await call('POST', 'open/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName: 'Priya', adultConfirmed: true },
  });
  assert.equal(learner.status, 200, JSON.stringify(learner.body));
  const bearer = learner.body.accessToken;
  assert.equal((await call('PATCH', 'creator/me', { bearer, body: { bio: 'x' } })).status, 403);
  assert.equal((await call('PUT', 'creator/me/photo', { bearer, form: photoForm() })).status, 403);
  assert.equal((await call('GET', 'creator/me/photo', { bearer })).status, 403);

  assert.equal((await call('PATCH', 'creator/me', { body: { bio: 'x' } })).status, 401);
  assert.equal((await call('GET', 'creator/me/photo')).status, 401);
});

// ------------------------------------------------- the public teacher page (S4-API-25)

/** Puts one course of this creator on the shelf, as an approved review would. */
async function listed(c, title = 'Quadratics made easy') {
  const open = (await owner.query("SELECT t.id, b.id AS branch FROM tenant t JOIN branch b ON b.tenant_id = t.id WHERE t.kind = 'open'")).rows[0];
  const review = await owner.query(
    `INSERT INTO network_review (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
       seller_course_id, revision, course_title, lesson_count, submitted_by_label, decision, decided_at,
       decided_by_label)
     VALUES ($1, $2, $3, 'Maths with Meera', $4, $5, 1, $6, 3, 'x', 'approved', now(), 'Ravi') RETURNING id`,
    [open.id, open.branch, c.tenantId, randomUUID(), randomUUID(), title],
  );
  const e = await owner.query(
    `INSERT INTO network_catalogue_entry
       (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id, seller_course_id, revision,
        review_id, title, lesson_count, price_paise, gst_rate_bp, status)
     VALUES ($1, $2, $3, 'Maths with Meera', $4, $5, 1, $6, $7, 3, 49900, 0, 'listed') RETURNING seller_slug`,
    [open.id, open.branch, c.tenantId, randomUUID(), randomUUID(), review.rows[0].id, title],
  );
  return e.rows[0].seller_slug;
}

test('a saved profile shows on the public teacher page, and a renamed creator is renamed on the shelf', async () => {
  const c = await creator();
  const slug = await listed(c);

  const before = await call('GET', `market/creators/${slug}`);
  assert.equal(before.status, 200);
  assert.equal(before.body.bio, null);
  assert.deepEqual(before.body.subjects, []);
  assert.equal(before.body.photoVersion, null);
  assert.equal((await call('GET', `market/creators/${slug}/photo`)).status, 404);

  await call('PATCH', 'creator/me', {
    bearer: c.accessToken,
    body: { displayName: 'Meera Teaches Maths', bio: 'Board exam specialist.', subjects: ['Algebra'] },
  });
  await call('PUT', 'creator/me/photo', { bearer: c.accessToken, form: photoForm() });

  const after = await call('GET', `market/creators/${slug}`);
  assert.equal(after.status, 200, JSON.stringify(after.body));
  assert.equal(after.body.name, 'Meera Teaches Maths');
  assert.equal(after.body.bio, 'Board exam specialist.');
  assert.deepEqual(after.body.subjects, ['Algebra']);
  assert.ok(after.body.photoVersion);
  // Nothing private comes along.
  const text = JSON.stringify(after.body);
  for (const secret of ['Meera Krishnan', c.tenantId, 'creator-photo', '+9198']) {
    assert.ok(!text.includes(secret), `public page leaks ${secret}`);
  }

  const photo = await call('GET', `market/creators/${slug}/photo`);
  assert.equal(photo.status, 200);
  assert.deepEqual(photo.bytes, PNG);

  const course = await call('GET', `market/courses?q=Quadratics`);
  assert.ok(course.body.items.some((i) => i.seller.name === 'Meera Teaches Maths'));

  const audit = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE action = 'market_seller_profile.published' AND after->>'sellerTenantId' = $1",
    [c.tenantId],
  );
  assert.ok(audit.rows[0].n >= 2);
});

test('a creator with nothing on the shelf has no public page and no public photo', async () => {
  const c = await creator();
  await call('PUT', 'creator/me/photo', { bearer: c.accessToken, form: photoForm() });
  // Copied, but with no course on sale there is no slug and so no public page or photograph.
  assert.equal((await call('GET', 'market/creators/no-such-teacher-abc123')).status, 404);
  assert.equal((await call('GET', 'market/creators/no-such-teacher-abc123/photo')).status, 404);
  assert.equal(
    (await owner.query('SELECT count(*)::int AS n FROM market_seller_profile WHERE seller_tenant_id = $1', [c.tenantId])).rows[0].n,
    1,
  );
});

test('the public copy cannot name another tenant\'s object, and the app cannot read it from a creator tenant', async () => {
  const a = await creator('Teacher A');
  const b = await creator('Teacher B');
  await call('PATCH', 'creator/me', { bearer: a.accessToken, body: { bio: 'A' } });
  await assert.rejects(
    owner.query(
      `UPDATE market_seller_profile SET photo_key = $2 || '/creator-photo/x/y', photo_content_type = 'image/png'
        WHERE seller_tenant_id = $1`,
      [a.tenantId, b.tenantId],
    ),
    /market_seller_profile_photo_owned/,
  );
  const { DatabaseService } = await import('../dist/database/index.js');
  const db = new DatabaseService();
  try {
    const seen = await db.withTenant(a.tenantId, async (client) =>
      (await client.query('SELECT 1 FROM market_seller_profile')).rows.length,
    );
    assert.equal(seen, 0);
  } finally {
    await db.onModuleDestroy();
  }
});
