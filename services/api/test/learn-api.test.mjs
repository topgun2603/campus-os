import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * learn-api: the LMS as its own service, from the same codebase (S4-API-30,
 * ADR-0025).
 *
 * Three applications against one database, as a deployment mid-move would
 * have them:
 *
 *   learn    LearnAppModule - the LMS, the shared core, and nothing of the school
 *   moved    the school api with LMS_ON_LEARN_API=true - the LMS gone from it
 *   school   the school api as it ships today, flag unset - the LMS still on it
 *
 * They share signing keys, as two deployed services do, so one token is good
 * on all three: identity is the shared core. Most of what follows is
 * refusals - a school route that is not on learn-api, an LMS route that is no
 * longer on the school api, another creator's course that is not there.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_learnapi_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let LoggingOtpSender;
let lmsOnLearnApi;
const apps = {};
const base = {};
const id = {};
const token = {};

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
  process.env.TRUST_PROXY_HOPS = '1';
  delete process.env.LMS_ON_LEARN_API;

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  // One key pair for every service, as a deployment configures it.
  const keys = await authMod.TokensService.generatePem();
  process.env.AUTH_JWT_PRIVATE_KEY = keys.privateKey;
  process.env.AUTH_JWT_PUBLIC_KEY = keys.publicKey;

  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  const tenant = async (slug, kind) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $1, $2) RETURNING id', [slug, kind]))
      .rows[0].id;
  id.platform = await tenant('platform', 'platform');
  id.greenwood = await tenant('greenwood', 'school');

  const person = async (tenantId, email, roleKey, modules = []) => {
    const u = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $2, 'active') RETURNING id`,
      [tenantId, email],
    );
    await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
    const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      roleKey,
    ]);
    for (const [module, level] of modules) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
        tenantId,
        r.rows[0].id,
        module,
        level,
      ]);
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
      tenantId,
      u.rows[0].id,
      r.rows[0].id,
    ]);
  };
  await person(id.platform, 'ops@campusos.example', 'platform_operator', [
    ['market_moderation', 'R'],
    ['network_review', 'R'],
    ['creator_kyc', 'R'],
  ]);
  await person(id.greenwood, 'head@greenwood.example', 'principal', [
    ['student_records', 'R'],
    ['smart_lms', 'R'],
  ]);

  const { createApp } = await import('../dist/app.factory.js');
  const { AppModule } = await import('../dist/app.module.js');
  const { LearnAppModule } = await import('../dist/learn-app.module.js');
  ({ lmsOnLearnApi } = await import('../dist/surface.js'));

  const start = async (name, root) => {
    apps[name] = await createApp(undefined, root);
    await apps[name].listen(0, '127.0.0.1');
    base[name] = await apps[name].getUrl();
  };
  await start('learn', LearnAppModule);
  await start('moved', AppModule.register({ LMS_ON_LEARN_API: 'true' }));
  await start('school', AppModule.register({}));

  token.operator = await passwordSignIn('learn', 'platform', 'ops@campusos.example');
  token.principal = await passwordSignIn('school', 'greenwood', 'head@greenwood.example');
});

test.after(async () => {
  for (const app of Object.values(apps)) await app.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let addresses = 0;
async function call(service, method, path, { bearer, body, headers = {} } = {}) {
  addresses += 1;
  const response = await fetch(`${base[service]}/v1/${path}`, {
    method,
    headers: {
      // A fresh address per call, so the public routes' throttle never decides a test.
      'x-forwarded-for': `198.51.${Math.floor(addresses / 250)}.${addresses % 250}`,
      ...headers,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed };
}

async function passwordSignIn(service, slug, email) {
  const r = await call(service, 'POST', 'auth/password', { body: { tenantSlug: slug, email, password: PASSWORD } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

let phones = 0;
/** A creator signed up through whichever service is asked. */
async function signUpCreator(service, displayName = 'Maths with Meera') {
  phones += 1;
  const phone = `+9198333${String(10000 + phones).slice(-5)}`;
  const otp = await call(service, 'POST', 'creator/signup/otp', { body: { phone } });
  assert.equal(otp.status, 202, JSON.stringify(otp.body));
  const r = await call(service, 'POST', 'creator/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), displayName, legalName: 'Meera Krishnan', stateCode: '29' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const branch = (await owner.query('SELECT id FROM branch WHERE tenant_id = $1', [r.body.tenantId])).rows[0].id;
  return { tenantId: r.body.tenantId, branch, bearer: r.body.accessToken };
}

const audited = async (tenantId, action) =>
  Number(
    (await owner.query('SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = $2', [tenantId, action]))
      .rows[0].count,
  );

// ------------------------------------------------------------------ the flag

test('only true or 1 moves the LMS; anything else leaves it on the school api', () => {
  assert.equal(lmsOnLearnApi({ LMS_ON_LEARN_API: 'true' }), true);
  assert.equal(lmsOnLearnApi({ LMS_ON_LEARN_API: ' TRUE ' }), true);
  assert.equal(lmsOnLearnApi({ LMS_ON_LEARN_API: '1' }), true);
  for (const value of [undefined, '', 'false', '0', 'yes', 'on', 'ture']) {
    assert.equal(lmsOnLearnApi({ LMS_ON_LEARN_API: value }), false, `LMS_ON_LEARN_API=${value}`);
  }
});

// ------------------------------------------------------------ learn-api serves

test('learn-api answers its health check on its own', async () => {
  const response = await fetch(`${base.learn}/healthz`);
  assert.equal(response.status, 200);
});

test('the LMS answers on learn-api: catalogue, open learning and shorts, signed out', async () => {
  for (const path of ['market/categories', 'market/courses', 'market/shorts', 'open/consent-texts/child_account']) {
    const r = await call('learn', 'GET', path);
    assert.equal(r.status, 200, `${path}: ${JSON.stringify(r.body)}`);
  }
});

test('a creator signs up on learn-api, and it is audited in their tenant', async () => {
  const c = await signUpCreator('learn');
  assert.equal(await audited(c.tenantId, 'tenant.opened'), 1);
  assert.equal(await audited(c.tenantId, 'creator_profile.created'), 1);

  const me = await call('learn', 'GET', 'creator/me', { bearer: c.bearer });
  assert.equal(me.status, 200, JSON.stringify(me.body));
});

test('the platform desks over the LMS are on learn-api, and still need a platform operator', async () => {
  const c = await signUpCreator('learn', 'Physics with Priya');
  for (const path of ['platform/market/reviews', 'platform/network/reviews', 'platform/creators/kyc']) {
    const asOperator = await call('learn', 'GET', path, { bearer: token.operator });
    assert.equal(asOperator.status, 200, `${path}: ${JSON.stringify(asOperator.body)}`);
    const asCreator = await call('learn', 'GET', path, { bearer: c.bearer });
    assert.equal(asCreator.status, 403, `${path} as a creator: ${asCreator.status}`);
  }
});

test('the forced-upgrade gate runs on learn-api, and setting its floor there is audited', async () => {
  const set = await call('learn', 'PUT', 'platform/app-builds/learn', {
    bearer: token.operator,
    body: { minimumBuild: 20, storeUrl: 'https://play.google.com/store/apps/details?id=com.lurasoftwaresolutions.learn' },
  });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(await audited(id.platform, 'app_build_floor.platform_set'), 1);

  const old = await call('learn', 'GET', 'market/categories', { headers: { 'x-app-build': '5', 'x-app-flavor': 'learn' } });
  assert.equal(old.status, 426, JSON.stringify(old.body));
  const current = await call('learn', 'GET', 'market/categories', {
    headers: { 'x-app-build': '20', 'x-app-flavor': 'learn' },
  });
  assert.equal(current.status, 200);
});

// --------------------------------------------------- the school is not there

test('a school route does not exist on learn-api, even for a school principal', async () => {
  // The principal's token is good on learn-api - one identity - so a 404 here
  // is the route's absence, not a refused sign-in.
  const me = await call('learn', 'GET', 'auth/me', { bearer: token.principal });
  assert.equal(me.status, 200, JSON.stringify(me.body));

  for (const path of ['students', 'chat/channels', 'homework', 'sms/messages', 'learning/progress/streak', 'learning/store', 'students/x/family-links']) {
    const r = await call('learn', 'GET', path, { bearer: token.principal });
    assert.equal(r.status, 404, `${path} on learn-api: ${r.status}`);
    // And it is a real route: the school api answers it, refused or not.
    const onSchool = await call('school', 'GET', path, { bearer: token.principal });
    assert.notEqual(onSchool.status, 404, `${path} is not a school route either`);
  }
  const students = await call('school', 'GET', 'students', { bearer: token.principal });
  assert.equal(students.status, 200, JSON.stringify(students.body));
});

test('the payment and video webhooks stay with the school api', async () => {
  for (const path of ['public/payments/razorpay/webhook', 'public/video/mux/webhook']) {
    const r = await call('learn', 'POST', path, { body: {} });
    assert.equal(r.status, 404, `${path} on learn-api: ${r.status}`);
  }
});

test('learn-api still refuses a signed-out caller on a signed-in route', async () => {
  const r = await call('learn', 'GET', 'creator/me');
  assert.equal(r.status, 401);
  const forged = await call('learn', 'GET', 'creator/me', { bearer: 'not.a.token' });
  assert.equal(forged.status, 401);
});

// ------------------------------------------------ the school api, flag on

test('with LMS_ON_LEARN_API on, the LMS routes are gone from the school api', async () => {
  for (const [method, path, bearer] of [
    ['GET', 'market/categories'],
    ['GET', 'market/shorts'],
    ['GET', 'open/consent-texts/child_account'],
    ['POST', 'creator/signup/otp'],
    ['GET', 'open/links', 'operator'],
    ['GET', 'platform/market/reviews', 'operator'],
    ['GET', 'platform/network/reviews', 'operator'],
    ['GET', 'platform/creators/kyc', 'operator'],
  ]) {
    const r = await call('moved', method, path, {
      bearer: bearer ? token[bearer] : undefined,
      ...(method === 'POST' ? { body: { phone: '+919800000001' } } : {}),
    });
    assert.equal(r.status, 404, `${method} ${path} on the school api with the flag on: ${r.status}`);
  }
});

test('with the flag on, nothing that wrote was reached: no OTP was issued for the refused sign-up', async () => {
  const phone = '+919800000002';
  const r = await call('moved', 'POST', 'creator/signup/otp', { body: { phone } });
  assert.equal(r.status, 404);
  assert.equal(LoggingOtpSender.lastCodeFor(phone), undefined);
});

test('with the flag on, the school api keeps its own routes and the shared ones', async () => {
  const students = await call('moved', 'GET', 'students', { bearer: token.principal });
  assert.equal(students.status, 200, JSON.stringify(students.body));
  const courses = await call('moved', 'GET', 'learning/courses', { bearer: token.principal });
  assert.notEqual(courses.status, 404, JSON.stringify(courses.body));
  const health = await fetch(`${base.moved}/healthz`);
  assert.equal(health.status, 200);
});

test('with the flag unset, the school api still serves the LMS, so nothing breaks before the move', async () => {
  const r = await call('school', 'GET', 'market/categories');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = await signUpCreator('school', 'Chemistry with Chitra');
  const me = await call('school', 'GET', 'creator/me', { bearer: c.bearer });
  assert.equal(me.status, 200);
});

// ------------------------------------------------------------- one database

test('what a creator writes on learn-api the school api reads: one database', async () => {
  const onLearn = await signUpCreator('learn', 'Biology with Bina');
  const made = await call('learn', 'POST', 'learning/courses', {
    bearer: onLearn.bearer,
    body: { branchId: onLearn.branch, title: 'Cells in a week', academicYear: '2026-27' },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const seen = await call('school', 'GET', `learning/courses/${made.body.id}`, { bearer: onLearn.bearer });
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  assert.equal(seen.body.title, 'Cells in a week');
});

// ------------------------------------------------------------- tenancy holds

test("on learn-api, one creator cannot read or change another creator's course", async () => {
  const meera = await signUpCreator('learn', 'Algebra with Anu');
  const ravi = await signUpCreator('learn', 'Geometry with Ravi');
  const made = await call('learn', 'POST', 'learning/courses', {
    bearer: meera.bearer,
    body: { branchId: meera.branch, title: 'Anu private draft', academicYear: '2026-27' },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));

  const read = await call('learn', 'GET', `learning/courses/${made.body.id}`, { bearer: ravi.bearer });
  assert.equal(read.status, 404, JSON.stringify(read.body));

  const list = await call('learn', 'GET', 'learning/courses', { bearer: ravi.bearer });
  assert.equal(list.status, 200, JSON.stringify(list.body));
  const titles = JSON.stringify(list.body);
  assert.ok(!titles.includes('Anu private draft'), 'another creator’s course is listed');

  const patch = await call('learn', 'PATCH', `learning/courses/${made.body.id}`, {
    bearer: ravi.bearer,
    body: { title: 'taken over' },
  });
  assert.equal(patch.status, 404, JSON.stringify(patch.body));
  const stored = await owner.query('SELECT title FROM course WHERE id = $1', [made.body.id]);
  assert.equal(stored.rows[0].title, 'Anu private draft');
});
