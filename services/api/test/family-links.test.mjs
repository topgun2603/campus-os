import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Linking an open learning family to their child's school (S3-API-10).
 *
 * The school issues a code for one student; a parent signed into open learning
 * enters it and consents; the parent is then a guardian of that child at the
 * school and, signing in there with the same phone, reaches that child through
 * the ordinary rules - and only that child. Most of what follows is the
 * refusals: a code works once, for one child, until it expires; a wrong, used
 * or other school's code reveals nothing and is rate limited; and after either
 * side unlinks, nothing at the school is reachable.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_links_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const NOT_VALID = 'That code is not valid.';
/** At Greenwood already, as the guardian of Diya, registered at admission. */
const REGISTERED_PARENT = '+919811100000';

let owner;
let app;
let base;
let LoggingOtpSender;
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

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  await school(auth, 'greenwood', 'greenwood-links', 'Greenwood Public', ['Aarav Sharma', 'Diya Sharma']);
  await school(auth, 'riverdale', 'riverdale-links', 'Riverdale High', ['Rohan Gupta']);

  // A parent Greenwood registered itself, guardian of Diya.
  const parentRole = (
    await owner.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'parent'", [id.greenwood])
  ).rows[0].id;
  const registered = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, phone, status)
     VALUES ($1, 'Anita Sharma', $2, 'active') RETURNING id`,
    [id.greenwood, REGISTERED_PARENT],
  );
  id.registered = registered.rows[0].id;
  await owner.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
     VALUES ($1, $2, $3, $4, '{"own_children": true}'::jsonb)`,
    [id.greenwood, id.registered, parentRole, id.greenwoodBranch],
  );
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary)
     VALUES ($1, $2, $3, 'Mother', true)`,
    [id.greenwood, id.diya, id.registered],
  );

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.greenwood = await passwordSignIn('greenwood-links', 'head@greenwood-links.example');
  token.riverdale = await passwordSignIn('riverdale-links', 'head@riverdale-links.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function school(auth, key, slug, name, children) {
  const tenant = (
    await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, name])
  ).rows[0].id;
  id[key] = tenant;
  const branch = (
    await owner.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
      [tenant],
    )
  ).rows[0].id;
  id[`${key}Branch`] = branch;

  const role = async (roleKey, level) => {
    const r = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenant, roleKey],
    );
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       VALUES ($1, $2, 'student_records', $3, NULL)`,
      [tenant, r.rows[0].id, level],
    );
    return r.rows[0].id;
  };
  const principal = await role('principal', 'W');
  await role('parent', 'R');

  const head = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status)
     VALUES ($1, 'The Head', $2, 'active') RETURNING id`,
    [tenant, `head@${slug}.example`],
  );
  await auth.setPassword(tenant, head.rows[0].id, PASSWORD);
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    tenant,
    head.rows[0].id,
    principal,
  ]);

  let n = 0;
  for (const full of children) {
    n += 1;
    const s = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenant, branch, `ADM-${n}`, full],
    );
    id[full.split(' ')[0].toLowerCase()] = s.rows[0].id;
  }
}

let addresses = 0;
const address = () => {
  addresses += 1;
  return `10.${Math.floor(addresses / 250)}.${addresses % 250}.1`;
};

const call = async (method, path, { bearer, body, ip } = {}) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': ip ?? address(),
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

async function passwordSignIn(slug, email) {
  const r = await call('POST', 'auth/password', { body: { tenantSlug: slug, email, password: PASSWORD } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

let phones = 0;
const freshPhone = () => {
  phones += 1;
  return `+9198220${String(10000 + phones).slice(-5)}`;
};

/** A parent signed up in open learning. */
async function family(phone = freshPhone(), name = `Parent ${phones}`) {
  const otp = await call('POST', 'open/signup/otp', { body: { phone } });
  assert.equal(otp.status, 202);
  const r = await call('POST', 'open/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName: name, adultConfirmed: true },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { phone, name, token: r.body.accessToken, familyId: r.body.familyId };
}

/** The same parent, signed in to a school by the ordinary OTP flow. */
async function schoolSignIn(slug, phone) {
  const otp = await call('POST', 'auth/otp/request', { body: { tenantSlug: slug, phone } });
  assert.equal(otp.status, 202);
  return call('POST', 'auth/otp/verify', {
    body: { tenantSlug: slug, phone, code: LoggingOtpSender.lastCodeFor(phone) },
  });
}

async function issue(studentId, bearer = token.greenwood, body = {}) {
  const r = await call('POST', `students/${studentId}/link-codes`, { bearer, body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

let linkVersion;
async function link(parent, slug, code, over = {}) {
  linkVersion ??= (await call('GET', 'open/consent-texts/school_link')).body.version;
  return call('POST', 'open/links', {
    bearer: parent.token,
    body: {
      schoolSlug: slug,
      code,
      relationship: 'Mother',
      consent: { textVersion: linkVersion, accepted: true },
      ...over,
    },
  });
}

const count = async (sql, params) => Number((await owner.query(sql, params)).rows[0].count);

// ------------------------------------------------------------- the feature

test('a code from the school links a family, and the parent then reaches that child', async () => {
  const parent = await family();
  const { code } = await issue(id.aarav);
  assert.match(code, /^[0-9A-Z]{5}-[0-9A-Z]{5}$/);

  const linked = await link(parent, 'greenwood-links', code);
  assert.equal(linked.status, 201, JSON.stringify(linked.body));
  assert.equal(linked.body.schoolName, 'Greenwood Public');
  assert.equal(linked.body.schoolSlug, 'greenwood-links');
  assert.equal(linked.body.studentName, 'Aarav Sharma');

  // The ordinary sign-in, at the school, with the same phone.
  const signedIn = await schoolSignIn('greenwood-links', parent.phone);
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  const bearer = signedIn.body.accessToken;

  assert.equal((await call('GET', `students/${id.aarav}`, { bearer })).status, 200);
  // Their own child, and not the one in the next row of the register.
  assert.equal((await call('GET', `students/${id.diya}`, { bearer })).status, 403);
  const roster = await call('GET', 'students', { bearer });
  assert.equal(roster.status, 200);
  assert.deepEqual(roster.body.items.map((s) => s.id), [id.aarav]);

  // Seen from both sides.
  const mine = await call('GET', 'open/links', { bearer: parent.token });
  assert.equal(mine.body.length, 1);
  const theirs = await call('GET', `students/${id.aarav}/family-links`, { bearer: token.greenwood });
  assert.ok(theirs.body.some((l) => l.familyLabel === parent.name && l.unlinkedAt === null));
});

test('linking is audited on both sides, and the code never is', async () => {
  const parent = await family();
  const { id: codeId, code } = await issue(id.aarav);
  assert.equal((await link(parent, 'greenwood-links', code)).status, 201);

  const school = await owner.query(
    `SELECT action, summary, after::text AS after FROM audit_event
      WHERE tenant_id = $1 AND occurred_at > now() - interval '1 minute'`,
    [id.greenwood],
  );
  const actions = school.rows.map((r) => r.action);
  for (const action of [
    'guardian_link_code.issued',
    'app_user.created',
    'student_guardian.created',
    'guardian_link.created',
  ]) {
    assert.ok(actions.includes(action), `${action} missing from the school's trail`);
  }
  for (const row of school.rows) {
    assert.ok(!`${row.summary} ${row.after}`.includes(code), 'the code itself reached the trail');
  }

  const open = await owner.query(
    'SELECT action FROM audit_event WHERE tenant_id = $1 AND actor_user_id = (SELECT owner_user_id FROM family WHERE id = $2)',
    [id.open, parent.familyId],
  );
  const openActions = open.rows.map((r) => r.action);
  assert.ok(openActions.includes('consent.given'));
  assert.ok(openActions.includes('family_link.created'));

  const consent = await owner.query(
    `SELECT c.purpose, c.subject_name FROM family_school_link l
       JOIN consent_record c ON c.id = l.consent_id WHERE l.family_id = $1`,
    [parent.familyId],
  );
  assert.equal(consent.rows[0].purpose, 'school_link');
  assert.equal(consent.rows[0].subject_name, 'Aarav Sharma');
  assert.ok(codeId);
});

// ------------------------------------------------------------ one code, once

test('a code works once', async () => {
  const first = await family();
  const second = await family();
  const { code } = await issue(id.aarav);
  assert.equal((await link(first, 'greenwood-links', code)).status, 201);

  const reused = await link(second, 'greenwood-links', code);
  assert.equal(reused.status, 400);
  assert.equal(reused.body.message, NOT_VALID);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE tenant_id = $1 AND phone = $2', [id.greenwood, second.phone]), 0);
});

test('a code is for one child', async () => {
  const parent = await family();
  const { code } = await issue(id.diya);
  assert.equal((await link(parent, 'greenwood-links', code)).status, 201);
  const signedIn = await schoolSignIn('greenwood-links', parent.phone);
  const bearer = signedIn.body.accessToken;
  assert.equal((await call('GET', `students/${id.diya}`, { bearer })).status, 200);
  assert.equal((await call('GET', `students/${id.aarav}`, { bearer })).status, 403);
});

test('a code expires', async () => {
  const parent = await family();
  const issued = await issue(id.aarav, token.greenwood, { expiresInHours: 1 });
  await owner.query(
    `UPDATE guardian_link_code SET created_at = now() - interval '2 hours',
                                   expires_at = now() - interval '1 hour' WHERE id = $1`,
    [issued.id],
  );
  const r = await link(parent, 'greenwood-links', issued.code);
  assert.equal(r.status, 400);
  assert.equal(r.body.message, NOT_VALID);
});

test('a wrong code reveals nothing, and writes nothing at the school', async () => {
  const parent = await family();
  const wrong = await link(parent, 'greenwood-links', 'ZZZZZ-ZZZZZ');
  const nonsense = await link(parent, 'greenwood-links', 'hello');
  const noSchool = await link(parent, 'no-such-school', 'ZZZZZ-ZZZZZ');
  const open = await link(parent, 'open-learning', 'ZZZZZ-ZZZZZ');
  for (const r of [wrong, nonsense, noSchool, open]) {
    assert.equal(r.status, 400);
    assert.deepEqual(r.body.message, NOT_VALID);
  }
  assert.equal(await count('SELECT count(*) FROM app_user WHERE tenant_id = $1 AND phone = $2', [id.greenwood, parent.phone]), 0);
  // Recorded where the caller is, for whoever investigates.
  assert.equal(
    await count(
      `SELECT count(*) FROM audit_event
        WHERE tenant_id = $1 AND action = 'family_link.failed'
          AND entity_id = $2`,
      [id.open, parent.familyId],
    ),
    4,
  );
});

test('another school’s code does not work here', async () => {
  const parent = await family();
  const { code } = await issue(id.rohan, token.riverdale);
  const r = await link(parent, 'greenwood-links', code);
  assert.equal(r.status, 400);
  assert.equal(r.body.message, NOT_VALID);
  // And it was not spent by trying: at its own school it still works.
  assert.equal((await link(parent, 'riverdale-links', code)).status, 201);
});

test('a code issued for one phone does not work for another', async () => {
  const intended = await family();
  const other = await family();
  const { code } = await issue(id.aarav, token.greenwood, { forPhone: intended.phone });
  assert.equal((await link(other, 'greenwood-links', code)).status, 400);
  assert.equal((await link(intended, 'greenwood-links', code)).status, 201);
});

test('wrong codes are rate limited per family, whatever address they come from', async () => {
  const parent = await family();
  const statuses = [];
  for (let i = 0; i < 5; i += 1) statuses.push((await link(parent, 'greenwood-links', 'ZZZZZ-ZZZZZ')).status);
  assert.deepEqual(statuses, [400, 400, 400, 400, 400]);

  // Even a good code is refused now: the limit is not something a lucky
  // guess gets through.
  const issued = await issue(id.aarav);
  const limited = await link(parent, 'greenwood-links', issued.code);
  assert.equal(limited.status, 429);
  assert.equal(
    await count('SELECT count(*) FROM guardian_link_code WHERE id = $1 AND consumed_at IS NULL', [issued.id]),
    1,
    'a refused attempt spent the code',
  );
});

test('and linking is rate limited by address', async () => {
  const { ENQUIRY_LIMIT } = await import('../dist/admissions/enquiry-limit.js');
  const ip = address();
  const statuses = [];
  for (let i = 0; i <= ENQUIRY_LIMIT; i += 1) {
    const parent = await family();
    linkVersion ??= (await call('GET', 'open/consent-texts/school_link')).body.version;
    const r = await call('POST', 'open/links', {
      ip,
      bearer: parent.token,
      body: {
        schoolSlug: 'greenwood-links',
        code: 'ZZZZZ-ZZZZZ',
        relationship: 'Father',
        consent: { textVersion: linkVersion, accepted: true },
      },
    });
    statuses.push(r.status);
  }
  assert.equal(statuses.at(-1), 429, statuses.join(','));
});

// ------------------------------------------------------------------ consent

test('no consent, or a stale one, links nothing and spends no code', async () => {
  const parent = await family();
  const { code } = await issue(id.aarav);
  const missing = await call('POST', 'open/links', {
    bearer: parent.token,
    body: { schoolSlug: 'greenwood-links', code, relationship: 'Mother' },
  });
  assert.equal(missing.status, 400);
  const stale = await link(parent, 'greenwood-links', code, {
    consent: { textVersion: '2025-01-v1', accepted: true },
  });
  assert.equal(stale.status, 409);
  assert.equal((await link(parent, 'greenwood-links', code)).status, 201);
});

// ------------------------------------------------------------ who may issue

test('only someone who may write the student’s record may issue a code for them', async () => {
  // Another school's head, about this school's child.
  assert.equal((await call('POST', `students/${id.aarav}/link-codes`, { bearer: token.riverdale, body: {} })).status, 403);
  // An open learning family.
  const parent = await family();
  assert.equal((await call('POST', `students/${id.aarav}/link-codes`, { bearer: parent.token, body: {} })).status, 403);
  // A linked parent, who reads the record and may not write it.
  const { code } = await issue(id.aarav);
  await link(parent, 'greenwood-links', code);
  const signedIn = await schoolSignIn('greenwood-links', parent.phone);
  assert.equal(
    (await call('POST', `students/${id.aarav}/link-codes`, { bearer: signedIn.body.accessToken, body: {} })).status,
    403,
  );
});

// ---------------------------------------------------------------- unlinking

test('after the family unlinks, nothing at the school is reachable', async () => {
  const parent = await family();
  const { code } = await issue(id.aarav);
  const linked = await link(parent, 'greenwood-links', code);
  const signedIn = await schoolSignIn('greenwood-links', parent.phone);
  const bearer = signedIn.body.accessToken;
  assert.equal((await call('GET', `students/${id.aarav}`, { bearer })).status, 200);

  const r = await call('POST', `open/links/${linked.body.id}/unlink`, {
    bearer: parent.token,
    body: { reason: 'Changed schools.' },
  });
  assert.equal(r.status, 204);

  // The access token is still unexpired; the grant behind it is not there.
  assert.equal((await call('GET', `students/${id.aarav}`, { bearer })).status, 403);
  const roster = await call('GET', 'students', { bearer });
  assert.equal(roster.status, 403);
  // And the session it came from is over.
  const refreshed = await call('POST', 'auth/refresh', { body: { refreshToken: signedIn.body.refreshToken } });
  assert.equal(refreshed.status, 401);

  const mine = await call('GET', 'open/links', { bearer: parent.token });
  assert.equal(mine.body[0].unlinkedBySide, 'family');
  const theirs = await call('GET', `students/${id.aarav}/family-links`, { bearer: token.greenwood });
  const row = theirs.body.find((l) => l.familyLabel === parent.name);
  assert.equal(row.unlinkedBySide, 'family');
  assert.ok(row.unlinkedAt);

  // Ending it again is harmless.
  assert.equal(
    (await call('POST', `open/links/${linked.body.id}/unlink`, { bearer: parent.token, body: {} })).status,
    204,
  );
});

test('after the school unlinks, nothing is reachable either, and the family sees why', async () => {
  const parent = await family();
  const { code } = await issue(id.aarav);
  await link(parent, 'greenwood-links', code);
  const signedIn = await schoolSignIn('greenwood-links', parent.phone);
  const bearer = signedIn.body.accessToken;

  const links = await call('GET', `students/${id.aarav}/family-links`, { bearer: token.greenwood });
  const live = links.body.find((l) => l.unlinkedAt === null && l.familyLabel === parent.name);
  const ended = await call('POST', `students/${id.aarav}/family-links/${live.id}/unlink`, {
    bearer: token.greenwood,
    body: { reason: 'Court order on file.' },
  });
  assert.equal(ended.status, 204);

  assert.equal((await call('GET', `students/${id.aarav}`, { bearer })).status, 403);
  const mine = await call('GET', 'open/links', { bearer: parent.token });
  assert.equal(mine.body[0].unlinkedBySide, 'school');

  // The family ending it afterwards finds nothing left to end, and says so quietly.
  assert.equal(
    (await call('POST', `open/links/${mine.body[0].id}/unlink`, { bearer: parent.token, body: {} })).status,
    204,
  );
  // And the school cannot end it twice.
  assert.equal(
    (await call('POST', `students/${id.aarav}/family-links/${live.id}/unlink`, { bearer: token.greenwood, body: {} })).status,
    404,
  );
});

test('a school cannot end another school’s link, and a family cannot end another family’s', async () => {
  const parent = await family();
  const other = await family();
  const { code } = await issue(id.aarav);
  const linked = await link(parent, 'greenwood-links', code);
  const links = await call('GET', `students/${id.aarav}/family-links`, { bearer: token.greenwood });
  const live = links.body.find((l) => l.unlinkedAt === null);

  assert.equal(
    (await call('POST', `students/${id.aarav}/family-links/${live.id}/unlink`, { bearer: token.riverdale, body: {} })).status,
    403,
  );
  assert.equal(
    (await call('POST', `open/links/${linked.body.id}/unlink`, { bearer: other.token, body: {} })).status,
    404,
  );
});

// --------------------------------------------------------- one person, once

test('a parent the school already has is reused, not duplicated, and keeps what the school gave them', async () => {
  const parent = await family(REGISTERED_PARENT, 'Anita Sharma');
  const { code } = await issue(id.aarav);
  const linked = await link(parent, 'greenwood-links', code);
  assert.equal(linked.status, 201);

  assert.equal(
    await count('SELECT count(*) FROM app_user WHERE tenant_id = $1 AND phone = $2', [id.greenwood, REGISTERED_PARENT]),
    1,
  );
  const link1 = await owner.query('SELECT user_id FROM guardian_link WHERE id = (SELECT school_link_id FROM family_school_link WHERE id = $1)', [linked.body.id]);
  assert.equal(link1.rows[0].user_id, id.registered);

  const signedIn = await schoolSignIn('greenwood-links', REGISTERED_PARENT);
  const bearer = signedIn.body.accessToken;
  assert.equal((await call('GET', `students/${id.aarav}`, { bearer })).status, 200);
  assert.equal((await call('GET', `students/${id.diya}`, { bearer })).status, 200);

  // Unlinking takes away what the link added - Aarav - and not the child the
  // school registered them for.
  await call('POST', `open/links/${linked.body.id}/unlink`, { bearer: parent.token, body: {} });
  assert.equal((await call('GET', `students/${id.aarav}`, { bearer })).status, 403);
  assert.equal((await call('GET', `students/${id.diya}`, { bearer })).status, 200);
});

test('two children at one campus share a grant, and unlinking one keeps the other reachable', async () => {
  const parent = await family();
  assert.equal((await link(parent, 'greenwood-links', (await issue(id.aarav)).code)).status, 201);
  const second = await link(parent, 'greenwood-links', (await issue(id.diya)).code);
  assert.equal(second.status, 201);

  const mine = await call('GET', 'open/links', { bearer: parent.token });
  const aaravLink = mine.body.find((l) => l.studentName === 'Aarav Sharma');
  await call('POST', `open/links/${aaravLink.id}/unlink`, { bearer: parent.token, body: {} });

  const signedIn = await schoolSignIn('greenwood-links', parent.phone);
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  const bearer = signedIn.body.accessToken;
  assert.equal((await call('GET', `students/${id.aarav}`, { bearer })).status, 403);
  assert.equal((await call('GET', `students/${id.diya}`, { bearer })).status, 200);
});
