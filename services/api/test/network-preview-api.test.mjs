import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A reviewer previews a course under network review (S3-API-53), against the
 * real application.
 *
 * What must never happen:
 *
 * - a preview of a course that is not under review: decided, withdrawn, or
 *   changed since it was offered;
 * - a preview that keeps playing after it ran out;
 * - anything of the school reached through it but that course's lessons and
 *   their media: no other course's lesson, no other school's, no token into
 *   the school, no support session;
 * - a preview the school cannot see in its own audit trail, with the reason -
 *   or a preview row written without its audit row;
 * - a preview decided by a role's name rather than a permission row;
 * - another tenant seeing a preview row.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_netprev_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const SELLER_GSTIN = '33AAATG0001A1ZZ';
const FILM = Buffer.from('not really an mp4, but bytes all the same');
const REASON = 'Reviewing the Quadratics masterclass, revision 1, for the network.';

let owner;
let app;
let base;
let storageDir;
const id = {};
const token = {};
const review = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  storageDir = await mkdtemp(join(tmpdir(), 'ais-netprev-'));
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY_HOPS = '1';
  process.env.STORAGE_DIR = storageDir;

  const authMod = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.seller = await school(auth, 'prev-seller', 'Greenwood Public');
  id.elsewhere = await school(auth, 'prev-elsewhere', 'Riverdale High');
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  // The cell decides, not the name. The operator role carries no cell here;
  // Ravi holds the cell through a second role, Nalini holds the operator role
  // alone, and Chitra holds the cell through a role of another name.
  id.operator = await person(auth, id.platform, 'Reviewer Ravi', 'ops@aischool.example', 'platform_operator');
  const reviewerRole = await role(id.platform, 'network_reviewer', [['network_review', 'R']]);
  await grant(id.platform, id.operator, reviewerRole);
  const named = await person(auth, id.platform, 'Named Nalini', 'named@aischool.example', null);
  const operatorRole = (
    await owner.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'platform_operator'", [id.platform])
  ).rows[0].id;
  await grant(id.platform, named, operatorRole);
  await person(auth, id.platform, 'Content Chitra', 'content@aischool.example', 'content_reviewer', [
    ['network_review', 'R'],
  ]);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.seller = await signIn('prev-seller', 'head@prev-seller.example');
  token.elsewhere = await signIn('prev-elsewhere', 'head@prev-elsewhere.example');
  token.operator = await signIn('platform', 'ops@aischool.example');
  token.named = await signIn('platform', 'named@aischool.example');
  token.content = await signIn('platform', 'content@aischool.example');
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

async function person(auth, tenantId, name, email, roleKey, cells = []) {
  const u = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
    [tenantId, name, email],
  );
  await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
  if (roleKey) await grant(tenantId, u.rows[0].id, await role(tenantId, roleKey, cells));
  return u.rows[0].id;
}

async function role(tenantId, roleKey, cells = []) {
  const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
    tenantId,
    roleKey,
  ]);
  for (const [module, level] of cells) {
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [tenantId, r.rows[0].id, module, level],
    );
  }
  return r.rows[0].id;
}

async function grant(tenantId, userId, roleId) {
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [tenantId, userId, roleId],
  );
}

async function lessonRow(tenantId, branchId, classId, head, title, durationSeconds, kind = 'video') {
  const key = kind === 'video' ? `${tenantId}/content/${randomUUID()}` : null;
  if (key) {
    await mkdir(dirname(join(storageDir, key)), { recursive: true });
    await writeFile(join(storageDir, key), FILM);
    await writeFile(join(storageDir, `${key}.type`), 'video/mp4', 'utf8');
  }
  return (
    await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
          visibility, school_review_state, school_reviewed_by, school_reviewed_at, media_key, media_content_type)
       VALUES ($1, $2, $3, $4, $5, 'staff', $6, $7, 'premium', 'approved', $6, now(), $8, $9)
       RETURNING id`,
      [tenantId, branchId, kind, title, classId, head, durationSeconds, key, key ? 'video/mp4' : null],
    )
  ).rows[0].id;
}

/** A ready seller with a published course of two films and a page of notes, a film in no course, and a pupil. */
async function school(auth, slug, name) {
  const tenantId = (
    await owner.query("INSERT INTO tenant (slug, name, gstin, state_code) VALUES ($1, $2, $3, '33') RETURNING id", [
      slug,
      name,
      SELLER_GSTIN,
    ])
  ).rows[0].id;
  const branchId = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])
  ).rows[0].id;
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [tenantId, `acc_${slug.replaceAll('-', '_')}`],
  );
  await owner.query(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
     VALUES ($1, $2, 'taxable', app_financial_year(now()), 'TX')`,
    [tenantId, branchId],
  );
  const classId = (
    await owner.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
      [tenantId, branchId, YEAR],
    )
  ).rows[0].id;
  const head = await person(auth, tenantId, `Head of ${name}`, `head@${slug}.example`, 'principal', [
    ['smart_lms', 'A'],
    ['student_records', 'A'],
  ]);
  const first = await lessonRow(tenantId, branchId, classId, head, 'Quadratics', 600);
  const second = await lessonRow(tenantId, branchId, classId, head, 'Completing the square', 400);
  const notes = await lessonRow(tenantId, branchId, classId, head, 'Formula sheet', null, 'notes');
  const outside = await lessonRow(tenantId, branchId, classId, head, 'Not in this course', 300);
  const course = (
    await owner.query(
      `INSERT INTO course (tenant_id, branch_id, class_id, title, summary, academic_year, owner_user_id,
                           status, published_at)
       VALUES ($1, $2, $3, 'Quadratics masterclass', 'Every method, worked.', $4, $5, 'published', now())
       RETURNING id`,
      [tenantId, branchId, classId, YEAR, head],
    )
  ).rows[0].id;
  for (const [position, lesson] of [first, second, notes].entries()) {
    await owner.query(
      `INSERT INTO course_item (tenant_id, course_id, content_item_id, position, section_title)
       VALUES ($1, $2, $3, $4, 'Foundations')`,
      [tenantId, course, lesson, position + 1],
    );
  }
  // A second course, never offered: the preview must not reach it.
  const otherCourse = (
    await owner.query(
      `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year, owner_user_id, status, published_at)
       VALUES ($1, $2, $3, 'Unoffered course', $4, $5, 'published', now()) RETURNING id`,
      [tenantId, branchId, classId, YEAR, head],
    )
  ).rows[0].id;
  await owner.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position) VALUES ($1, $2, $3, 1)`,
    [tenantId, otherCourse, outside],
  );
  return { tenantId, branchId, head, first, second, notes, outside, course, otherCourse };
}

let ips = 0;
const call = async (who, method, path, payload) => {
  ips += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `10.9.${Math.floor(ips / 250)}.${ips % 250}`,
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
};
const get = (who, path) => call(who, 'GET', path);
const post = (who, path, body) => call(who, 'POST', path, body ?? {});
const put = (who, path, body) => call(who, 'PUT', path, body);

async function signIn(tenantSlug, email) {
  const r = await call(null, 'POST', 'auth/password', { tenantSlug, email, password: PASSWORD });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

const decodeGrant = (url) => {
  const grant = url.split('/').pop();
  return JSON.parse(Buffer.from(grant.slice(0, grant.lastIndexOf('.')), 'base64url').toString('utf8'));
};

const previews = async (tenantId) =>
  (await owner.query('SELECT count(*)::int AS n FROM network_review_preview WHERE tenant_id = $1', [tenantId])).rows[0]
    .n;
const opened = async (tenantId) =>
  (
    await owner.query(
      "SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'network_review.preview_opened'",
      [tenantId],
    )
  ).rows[0].n;

const previewPath = (reviewId) => `platform/network/reviews/${reviewId}/preview`;

// ================================================================ setup

test('both schools offer their course to the network, and it waits for review', async () => {
  for (const [who, school] of [
    ['seller', id.seller],
    ['elsewhere', id.elsewhere],
  ]) {
    const listed = await put(who, `learning/courses/${school.course}/listing`, {
      pricePaise: 49900,
      gstRateBp: 1800,
      hsnSac: '999293',
      creatorUserId: school.head,
      creatorShareBp: 5000,
    });
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    assert.equal((await post(who, `learning/courses/${school.course}/listing/network`)).status, 200);
  }
  const queue = await get('operator', 'platform/network/reviews');
  assert.equal(queue.status, 200, JSON.stringify(queue.body));
  review.seller = queue.body.find((r) => r.sellerName === 'Greenwood Public').id;
  review.elsewhere = queue.body.find((r) => r.sellerName === 'Riverdale High').id;
  assert.ok(review.seller && review.elsewhere);
});

// ========================================================= who may preview

test('a permission row decides, not a role name: the bare operator role is refused', async () => {
  const named = await post('named', previewPath(review.seller), { reason: REASON });
  assert.equal(named.status, 403, JSON.stringify(named.body));
  assert.equal((await get('named', previewPath(review.seller))).status, 403);
  assert.equal(await previews(id.seller.tenantId), 0);
});

test('a school user is refused, even the seller’s own head', async () => {
  assert.equal((await post('seller', previewPath(review.seller), { reason: REASON })).status, 403);
  assert.equal((await get('seller', `${previewPath(review.seller)}/lessons/${id.seller.first}/playback`)).status, 403);
  assert.equal((await call(null, 'POST', previewPath(review.seller), { reason: REASON })).status, 401);
});

test('a reason is a sentence, and an hour is the most', async () => {
  assert.equal((await post('operator', previewPath(review.seller), { reason: 'look' })).status, 400);
  assert.equal((await post('operator', previewPath(review.seller), { reason: REASON, minutes: 61 })).status, 400);
  assert.equal((await post('operator', previewPath(randomUUID()), { reason: REASON })).status, 404);
  assert.equal(await previews(id.seller.tenantId), 0);
});

// ================================================== audit in one transaction

test('if the school’s audit row cannot be written, no preview is recorded', async () => {
  await owner.query(`
    CREATE FUNCTION test_refuse_preview_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.action = 'network_review.preview_opened' THEN
        RAISE EXCEPTION 'audit refused for the test';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER test_refuse_preview_audit BEFORE INSERT ON audit_event
      FOR EACH ROW EXECUTE FUNCTION test_refuse_preview_audit();
  `);
  try {
    const r = await post('operator', previewPath(review.seller), { reason: REASON });
    assert.equal(r.status, 500, JSON.stringify(r.body));
    assert.equal(await previews(id.seller.tenantId), 0);
  } finally {
    await owner.query(`
      DROP TRIGGER test_refuse_preview_audit ON audit_event;
      DROP FUNCTION test_refuse_preview_audit();
    `);
  }
});

// ================================================================ preview

test('the reviewer previews the course: its lessons, recorded in the school’s trail with the reason', async () => {
  const r = await post('operator', previewPath(review.seller), { reason: REASON, minutes: 20 });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.reviewId, review.seller);
  assert.equal(r.body.courseId, id.seller.course);
  assert.equal(r.body.courseTitle, 'Quadratics masterclass');
  assert.equal(r.body.sellerName, 'Greenwood Public');
  assert.equal(r.body.revision, 1);
  assert.equal(r.body.reason, REASON);
  const minutes = (Date.parse(r.body.expiresAt) - Date.now()) / 60000;
  assert.ok(minutes > 19 && minutes <= 20, `expires in ${minutes} minutes`);
  assert.deepEqual(
    r.body.lessons.map((l) => [l.contentItemId, l.title, l.hasMedia, l.progress]),
    [
      [id.seller.first, 'Quadratics', true, null],
      [id.seller.second, 'Completing the square', true, null],
      [id.seller.notes, 'Formula sheet', false, null],
    ],
  );
  // A preview, not a door: no token into the school, no support session.
  assert.equal(r.body.accessToken, undefined);
  const grants = await owner.query('SELECT count(*)::int AS n FROM impersonation_grant WHERE tenant_id = $1', [
    id.seller.tenantId,
  ]);
  assert.equal(grants.rows[0].n, 0);
  id.preview = r.body.id;

  const { rows } = await owner.query(
    `SELECT a.actor_user_id, a.actor_label, a.reason, a.entity_type, a.entity_id, a.impersonated_by,
            a.impersonated_by_label, a.after, p.id AS preview_id
       FROM audit_event a
       JOIN network_review_preview p ON p.id = (a.after->>'previewId')::uuid AND p.tenant_id = a.tenant_id
      WHERE a.tenant_id = $1 AND a.action = 'network_review.preview_opened'`,
    [id.seller.tenantId],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].preview_id, id.preview);
  assert.equal(rows[0].reason, REASON);
  assert.equal(rows[0].entity_type, 'course');
  assert.equal(rows[0].entity_id, id.seller.course);
  assert.equal(rows[0].impersonated_by, id.operator);
  assert.equal(rows[0].impersonated_by_label, 'Reviewer Ravi (platform)');
  assert.equal(rows[0].after.revision, 1);
  assert.equal(rows[0].after.reviewId, review.seller);
});

test('a role of another name holding the cell may preview too', async () => {
  const r = await post('content', previewPath(review.seller), { reason: REASON });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await opened(id.seller.tenantId), 2);
});

test('the reviewer reads the preview again, and plays a lesson on the usual short grant', async () => {
  const again = await get('operator', previewPath(review.seller));
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.id, id.preview);
  assert.equal(again.body.lessons.length, 3);

  const grant = await get('operator', `${previewPath(review.seller)}/lessons/${id.seller.first}/playback`);
  assert.equal(grant.status, 200, JSON.stringify(grant.body));
  assert.ok(grant.body.expiresInSeconds <= 600);
  const claim = decodeGrant(grant.body.url);
  assert.equal(claim.t, id.seller.tenantId);
  assert.equal(claim.c, id.seller.first);
  assert.equal(claim.u, id.operator);
  // And it redeems: the bytes are the seller's film.
  const film = await fetch(`${base}${grant.body.url}`);
  assert.equal(film.status, 200);
  assert.deepEqual(Buffer.from(await film.arrayBuffer()), FILM);
  // Reading and playing writes nothing at the school.
  assert.equal(await opened(id.seller.tenantId), 2);

  const notes = await get('operator', `${previewPath(review.seller)}/lessons/${id.seller.notes}/playback`);
  assert.equal(notes.status, 404, 'a page of notes has nothing to play');
});

// ============================================== nothing else of the school

test('nothing outside the course: not another lesson, another course, or another school', async () => {
  const path = (lesson) => `${previewPath(review.seller)}/lessons/${lesson}/playback`;
  // In the school's library, and in another course of the school's.
  assert.equal((await get('operator', path(id.seller.outside))).status, 404);
  // Another school's lesson, named through this school's review.
  assert.equal((await get('operator', path(id.elsewhere.first))).status, 404);
  assert.equal((await get('operator', path(randomUUID()))).status, 404);
  // A preview of one school is not a preview of another.
  assert.equal((await get('operator', previewPath(review.elsewhere))).status, 410);
  assert.equal((await get('operator', `${previewPath(review.elsewhere)}/lessons/${id.elsewhere.first}/playback`)).status, 410);
});

test('the preview opens no school endpoint: the operator’s token is still the platform’s', async () => {
  // The school's own routes, with the operator's token: refused, or the
  // platform tenant's own empty answer - never the seller's rows.
  for (const path of [
    `learning/courses/${id.seller.course}`,
    `learning/courses/${id.seller.otherCourse}`,
    `learning/content/${id.seller.first}/playback`,
    'students',
    'audit',
  ]) {
    const r = await get('operator', path);
    assert.ok(r.status === 403 || r.status === 404, `${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
  }
});

test('cross-tenant: a preview row is seen by its school alone', async () => {
  const appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();
  try {
    const count = async (tenantId) => {
      await appDb.query('BEGIN');
      await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      const { rows } = await appDb.query('SELECT count(*)::int AS n FROM network_review_preview');
      await appDb.query('COMMIT');
      return rows[0].n;
    };
    assert.equal(await count(id.seller.tenantId), 2);
    assert.equal(await count(id.elsewhere.tenantId), 0);
    assert.equal(await count(id.open), 0);
    assert.equal(await count(id.platform), 0);

    // Nor can the app role write one into another school, or change one.
    const listingId = (
      await owner.query('SELECT listing_id FROM network_review_preview WHERE id = $1', [id.preview])
    ).rows[0].listing_id;
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.elsewhere.tenantId]);
    await assert.rejects(
      appDb.query(
        `INSERT INTO network_review_preview
           (tenant_id, branch_id, listing_id, course_id, review_id, revision, operator_user_id,
            operator_label, reason, expires_at)
         VALUES ($1, $2, $3, $4, $5, 1, $6, 'x', 'a reason', now() + interval '5 minutes')`,
        [id.seller.tenantId, id.seller.branchId, listingId, id.seller.course, review.seller, id.operator],
      ),
      // The tenant-kind trigger runs before the policy's check, and cannot
      // see the other school's tenant row either. Refused both ways.
      /row-level security|belong in a tenant of kind school, not an unknown one/,
    );
    await appDb.query('ROLLBACK');
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.seller.tenantId]);
    await assert.rejects(appDb.query("UPDATE network_review_preview SET expires_at = now() + interval '1 day'"), /permission denied/);
    await appDb.query('ROLLBACK');
  } finally {
    await appDb.end();
  }
});

test('the database refuses a preview longer than an hour', async () => {
  await assert.rejects(
    owner.query(
      `INSERT INTO network_review_preview
         (tenant_id, branch_id, listing_id, course_id, review_id, revision, operator_user_id, operator_label,
          reason, expires_at)
       SELECT tenant_id, branch_id, listing_id, course_id, review_id, revision, operator_user_id, operator_label,
              reason, now() + interval '2 hours'
         FROM network_review_preview WHERE id = $1`,
      [id.preview],
    ),
    /network_review_preview_time_boxed/,
  );
});

// ================================================================ refusals

test('an expired preview plays nothing, and says so', async () => {
  await owner.query(
    `UPDATE network_review_preview
        SET started_at = now() - interval '2 hours', expires_at = now() - interval '90 minutes'
      WHERE tenant_id = $1 AND operator_user_id = $2`,
    [id.seller.tenantId, id.operator],
  );
  const lessons = await get('operator', previewPath(review.seller));
  assert.equal(lessons.status, 410, JSON.stringify(lessons.body));
  const play = await get('operator', `${previewPath(review.seller)}/lessons/${id.seller.first}/playback`);
  assert.equal(play.status, 410, JSON.stringify(play.body));

  // Opening it again is a new preview, with a new row the school reads.
  const again = await post('operator', previewPath(review.seller), { reason: REASON });
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.notEqual(again.body.id, id.preview);
  assert.equal(await opened(id.seller.tenantId), 3);
});

test('a course the school withdrew cannot be previewed, even through a live preview', async () => {
  const live = await post('operator', previewPath(review.elsewhere), { reason: REASON });
  assert.equal(live.status, 201, JSON.stringify(live.body));
  const withdrawn = await post('elsewhere', `learning/courses/${id.elsewhere.course}/listing/network/withdraw`);
  assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.body));

  assert.equal((await get('operator', previewPath(review.elsewhere))).status, 409);
  assert.equal((await get('operator', `${previewPath(review.elsewhere)}/lessons/${id.elsewhere.first}/playback`)).status, 409);
  const before = await previews(id.elsewhere.tenantId);
  assert.equal((await post('operator', previewPath(review.elsewhere), { reason: REASON })).status, 409);
  assert.equal(await previews(id.elsewhere.tenantId), before);
});

test('a course changed since it was offered cannot be previewed', async () => {
  // A lesson's title changes: the listing moves to changed by trigger.
  await owner.query("UPDATE content_item SET title = 'Quadratics, revised' WHERE id = $1", [id.seller.first]);
  assert.equal((await get('operator', previewPath(review.seller))).status, 409);
  assert.equal((await get('operator', `${previewPath(review.seller)}/lessons/${id.seller.first}/playback`)).status, 409);
  assert.equal((await post('operator', previewPath(review.seller), { reason: REASON })).status, 409);
});

test('a decided review is not under review: no preview of it', async () => {
  // The school offers the changed course again; we approve the new revision.
  assert.equal((await post('seller', `learning/courses/${id.seller.course}/listing/network`)).status, 200);
  const queue = (await get('operator', 'platform/network/reviews')).body;
  const fresh = queue.find((r) => r.sellerName === 'Greenwood Public');
  assert.ok(fresh.revision > 1);

  const live = await post('operator', previewPath(fresh.id), { reason: REASON });
  assert.equal(live.status, 201, JSON.stringify(live.body));
  assert.equal(live.body.revision, fresh.revision);
  assert.equal(live.body.lessons[0].title, 'Quadratics, revised');

  assert.equal((await post('operator', `platform/network/reviews/${fresh.id}/approve`, {})).status, 200);
  const before = await previews(id.seller.tenantId);
  assert.equal((await post('operator', previewPath(fresh.id), { reason: REASON })).status, 409);
  assert.equal((await get('operator', previewPath(fresh.id))).status, 409);
  assert.equal((await get('operator', `${previewPath(fresh.id)}/lessons/${id.seller.first}/playback`)).status, 409);
  assert.equal(await previews(id.seller.tenantId), before);
  // The superseded first review is not under review either.
  assert.equal((await post('operator', previewPath(review.seller), { reason: REASON })).status, 409);
});
