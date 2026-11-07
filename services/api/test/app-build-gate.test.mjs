import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The forced-upgrade gate (S3-MOB-09, DEC-04), over HTTP.
 *
 * A phone sends X-App-Build and X-App-Flavor on every request. Below the
 * floor - the platform's, or a school's stricter one - every route answers
 * 426 with the store link. At or above it, and for anything that sends no
 * build at all (the console), nothing changes.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_gate_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const STORE = 'https://play.google.com/store/apps/details?id=com.lurasoftwaresolutions.parent&hl=en_IN';

let owner;
let app;
let base;
const token = {};
const id = {};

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

  await build();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.operator = await signIn('platform', 'ops@campusos.example');
  token.principal = await signIn('greenwood', 'head@greenwood.example');
  token.otherPrincipal = await signIn('riverdale', 'head@riverdale.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

/** A phone's headers. */
const phone = (build, flavor = 'parent') => ({ 'x-app-build': String(build), 'x-app-flavor': flavor });

async function call(method, path, { bearer, headers = {}, payload } = {}) {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...headers,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

const signInCall = (slug, email, headers) =>
  call('POST', 'auth/password', {
    headers,
    payload: { tenantSlug: slug, email, password: PASSWORD },
  });

async function signIn(slug, email) {
  const { status, body } = await signInCall(slug, email);
  assert.equal(status, 200, JSON.stringify(body));
  return body.accessToken;
}

async function build() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const tenant = async (slug, kind) => {
    const { rows } = await owner.query(
      'INSERT INTO tenant (slug, name, kind) VALUES ($1, $1, $2) RETURNING id',
      [slug, kind],
    );
    return rows[0].id;
  };
  id.platform = await tenant('platform', 'platform');
  id.greenwood = await tenant('greenwood', 'school');
  id.riverdale = await tenant('riverdale', 'school');

  const person = async (tenantId, email, roleKey, modules = []) => {
    const u = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $2, 'active') RETURNING id`,
      [tenantId, email],
    );
    await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
    const r = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, roleKey],
    );
    for (const [module, level] of modules) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)`,
        [tenantId, r.rows[0].id, module, level],
      );
    }
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)',
      [tenantId, u.rows[0].id, r.rows[0].id],
    );
  };

  await person(id.platform, 'ops@campusos.example', 'platform_operator');
  await person(id.greenwood, 'head@greenwood.example', 'principal', [['roles_audit', 'W']]);
  await person(id.riverdale, 'head@riverdale.example', 'principal', [['roles_audit', 'W']]);
}

// --------------------------------------------------------------- no floor

test('with no floor set, every build is served', async () => {
  const { status } = await call('GET', 'auth/me', { bearer: token.principal, headers: phone(1) });
  assert.equal(status, 200);
});

test('a malformed build header is an error, not a pass', async () => {
  const garbage = await call('GET', 'auth/me', {
    bearer: token.principal,
    headers: { 'x-app-build': 'v1.2', 'x-app-flavor': 'parent' },
  });
  assert.equal(garbage.status, 400, JSON.stringify(garbage.body));

  const noFlavor = await call('GET', 'auth/me', {
    bearer: token.principal,
    headers: { 'x-app-build': '12' },
  });
  assert.equal(noFlavor.status, 400, JSON.stringify(noFlavor.body));
  assert.match(noFlavor.body.message, /x-app-flavor/);
});

// --------------------------------------------------------- platform floor

test('a school cannot set the platform floor', async () => {
  const { status } = await call('PUT', 'platform/app-builds/parent', {
    bearer: token.principal,
    payload: { minimumBuild: 999 },
  });
  assert.equal(status, 403);
});

test('the store link must be https', async () => {
  const { status } = await call('PUT', 'platform/app-builds/parent', {
    bearer: token.operator,
    payload: { minimumBuild: 20, storeUrl: 'http://example.com/app' },
  });
  assert.equal(status, 400);
});

test('the platform sets a floor, and it is audited', async () => {
  const { status, body } = await call('PUT', 'platform/app-builds/parent', {
    bearer: token.operator,
    payload: { minimumBuild: 20, storeUrl: STORE },
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.effectiveMinimumBuild, 20);
  assert.equal(body.storeUrl, STORE);

  const { rows } = await owner.query(
    `SELECT after FROM audit_event WHERE tenant_id = $1 AND action = 'app_build_floor.platform_set'`,
    [id.platform],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].after.minimumBuild, 20);
});

test('below the floor, any route answers 426 with the store link - sign-in included', async () => {
  // No token at all: the gate answers before authentication, because "sign in
  // again" is a loop an old build cannot get out of.
  const signin = await signInCall('greenwood', 'head@greenwood.example', phone(19));
  assert.equal(signin.status, 426, JSON.stringify(signin.body));
  assert.equal(signin.body.minimumBuild, 20);
  assert.equal(signin.body.currentBuild, 19);
  assert.equal(signin.body.flavor, 'parent');
  assert.equal(signin.body.storeUrl, STORE);
  assert.equal(signin.headers.get('cache-control'), 'no-store');

  const me = await call('GET', 'auth/me', { bearer: token.principal, headers: phone(19) });
  assert.equal(me.status, 426);

  // Even a route that would otherwise be a 401.
  const unauthenticated = await call('GET', 'auth/me', { headers: phone(3) });
  assert.equal(unauthenticated.status, 426);
});

test('at or above the floor, the request goes through as before', async () => {
  for (const build of [20, 21, 4000]) {
    const { status } = await call('GET', 'auth/me', { bearer: token.principal, headers: phone(build) });
    assert.equal(status, 200, `build ${build}`);
  }
  const signin = await signInCall('greenwood', 'head@greenwood.example', phone(20));
  assert.equal(signin.status, 200);
});

test('a floor is per app: the teacher app is not held to the parent app’s', async () => {
  const { status } = await call('GET', 'auth/me', {
    bearer: token.principal,
    headers: phone(1, 'teacher'),
  });
  assert.equal(status, 200);
});

test('the console sends no build and is never gated', async () => {
  const me = await call('GET', 'auth/me', { bearer: token.principal });
  assert.equal(me.status, 200);
  const signin = await signInCall('greenwood', 'head@greenwood.example');
  assert.equal(signin.status, 200);
  const anonymous = await call('GET', 'auth/me');
  assert.equal(anonymous.status, 401);
});

// ----------------------------------------------------------- school floor

test('a school may be stricter, for its own phones only', async () => {
  const set = await call('PUT', 'app-builds/parent', {
    bearer: token.principal,
    payload: { minimumBuild: 30 },
  });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.effectiveMinimumBuild, 30);

  const mine = await call('GET', 'auth/me', { bearer: token.principal, headers: phone(25) });
  assert.equal(mine.status, 426, JSON.stringify(mine.body));
  assert.equal(mine.body.minimumBuild, 30);
  // The store link is still the platform's.
  assert.equal(mine.body.storeUrl, STORE);

  // Another school's phones are held to the platform's floor and nothing else.
  const theirs = await call('GET', 'auth/me', { bearer: token.otherPrincipal, headers: phone(25) });
  assert.equal(theirs.status, 200);

  const { rows } = await owner.query(
    `SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'app_build_floor.school_set'`,
    [id.greenwood],
  );
  assert.equal(rows[0].n, 1);
});

test('a school cannot loosen the platform’s floor', async () => {
  const set = await call('PUT', 'app-builds/parent', {
    bearer: token.otherPrincipal,
    payload: { minimumBuild: 5 },
  });
  assert.equal(set.status, 200);
  assert.equal(set.body.minimumBuild, 5);
  assert.equal(set.body.effectiveMinimumBuild, 20);

  const old = await call('GET', 'auth/me', { bearer: token.otherPrincipal, headers: phone(10) });
  assert.equal(old.status, 426);
  assert.equal(old.body.minimumBuild, 20);
});

test('a school lists its own floors, beside what its phones are held to', async () => {
  const { status, body } = await call('GET', 'app-builds', { bearer: token.principal });
  assert.equal(status, 200, JSON.stringify(body));
  const parent = body.items.find((i) => i.flavor === 'parent');
  assert.deepEqual(
    { own: parent.minimumBuild, effective: parent.effectiveMinimumBuild },
    { own: 30, effective: 30 },
  );
  const student = body.items.find((i) => i.flavor === 'student');
  assert.equal(student.effectiveMinimumBuild, null);
  // Nobody set one, so the Play listing for the application id.
  assert.equal(student.storeUrl, 'https://play.google.com/store/apps/details?id=com.lurasoftwaresolutions.student');
});

test('one school’s floor rows are invisible to another', async () => {
  const { body } = await call('GET', 'app-builds', { bearer: token.otherPrincipal });
  assert.equal(body.items.find((i) => i.flavor === 'parent').minimumBuild, 5);
});

// ------------------------------------------------------ the learning app

test('the learning app is a known app, and with no floor every build is served', async () => {
  // It was refused outright: x-app-flavor named an app the gate had not heard
  // of, so every request - sign-up first - answered 400 (S3-API-39).
  const { status } = await call('GET', 'auth/me', {
    bearer: token.principal,
    headers: phone(1, 'learn'),
  });
  assert.equal(status, 200);
});

test('a flavor nobody ships is still refused', async () => {
  const { status, body } = await call('GET', 'auth/me', {
    bearer: token.principal,
    headers: phone(1, 'principal'),
  });
  assert.equal(status, 400, JSON.stringify(body));
  assert.match(body.message, /learn/);
});

test('the learning app has a floor of its own, and its own Play listing', async () => {
  const set = await call('PUT', 'platform/app-builds/learn', {
    bearer: token.operator,
    payload: { minimumBuild: 7 },
  });
  assert.equal(set.status, 200, JSON.stringify(set.body));

  const old = await call('GET', 'auth/me', { bearer: token.principal, headers: phone(6, 'learn') });
  assert.equal(old.status, 426, JSON.stringify(old.body));
  assert.equal(old.body.flavor, 'learn');
  assert.equal(old.body.storeUrl, 'https://play.google.com/store/apps/details?id=com.lurasoftwaresolutions.learn');

  const current = await call('GET', 'auth/me', { bearer: token.principal, headers: phone(7, 'learn') });
  assert.equal(current.status, 200);

  // Its floor does not hold the others, and theirs does not hold it.
  const student = await call('GET', 'auth/me', { bearer: token.principal, headers: phone(1, 'student') });
  assert.equal(student.status, 200);
});

test('a school lists the learning app beside the other three', async () => {
  const { body } = await call('GET', 'app-builds', { bearer: token.principal });
  assert.deepEqual(body.items.map((i) => i.flavor).sort(), ['learn', 'parent', 'student', 'teacher']);
});
