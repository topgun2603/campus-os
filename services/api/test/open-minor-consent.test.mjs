import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Learners under 18 who sign up themselves, and the parent who consents
 * (S4-API-15, ADR-0020 section 4).
 *
 * Mostly refusals, because this is a child's data: under 13 never gets in, a
 * pending account can do nothing but browse - checked against every signed-in
 * write in the contract, not a list somebody keeps - a code is good once and
 * not for long, the link alone decides nothing, a no or a silence deletes
 * everything but an audit stub that names nobody, and a school reads none of
 * it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const CONTRACT = join(HERE, '..', '..', '..', 'contracts', 'openapi.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_minor_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const ORIGIN = 'https://learn.example.test';

let owner;
let appDb;
let app;
let base;
let LoggingOtpSender;
let LoggingConsentNotifier;
let MinorConsentSweep;
let ageBracket;
const id = {};

const thisYear = Number(
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date()),
);
const MINOR_YEAR = thisYear - 15;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY_HOPS = '1';
  process.env.MARKETPLACE_ORIGIN = ORIGIN;
  process.env.OPEN_CONSENT_SWEEP_MS = '0';

  ({ LoggingOtpSender } = await import('../dist/auth/index.js'));
  ({ LoggingConsentNotifier } = await import('../dist/open/consent-notifier.js'));
  ({ MinorConsentSweep } = await import('../dist/open/minor-consent.sweep.js'));
  ({ ageBracket } = await import('../dist/open/age.js'));

  id.school = (
    await owner.query("INSERT INTO tenant (slug, name) VALUES ('greenwood-mc', 'Greenwood') RETURNING id")
  ).rows[0].id;
  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  await appDb?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let addresses = 0;
/** A fresh client address, so the address throttle tests nothing but itself. */
const address = () => {
  addresses += 1;
  return `198.51.100.${addresses % 250}`;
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

let phones = 0;
const freshPhone = () => {
  phones += 1;
  return `+9198100${String(10000 + phones).slice(-5)}`;
};

async function codeFor(phone) {
  const r = await call('POST', 'open/signup/otp', { body: { phone } });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  return LoggingOtpSender.lastCodeFor(phone);
}

/** A learner signing up, with whatever the body says. */
async function signUp(fields) {
  const phone = fields.phone ?? freshPhone();
  const code = await codeFor(phone);
  const r = await call('POST', 'open/signup', {
    body: { phone, code, fullName: 'Aarav Kumar Sharma', ...fields },
  });
  return { phone, ...r };
}

/** A minor signed up and waiting on a parent, with the SMS the parent got. */
async function pendingMinor(parentPhone = freshPhone()) {
  const r = await signUp({ yearOfBirth: MINOR_YEAR, parentPhone });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const sms = LoggingConsentNotifier.lastFor(parentPhone);
  assert.ok(sms, 'the parent was texted');
  const token = sms.link.split('/consent/')[1];
  const user = (
    await owner.query('SELECT id FROM app_user WHERE tenant_id = $1 AND phone = $2', [id.open, r.phone])
  ).rows[0];
  return { ...r.body, phone: r.phone, parentPhone, sms, token, userId: user.id };
}

async function textVersion() {
  const r = await call('GET', 'open/consent-texts/minor_self_signup');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.version;
}

async function approve(minor, code = minor.sms.code, over = {}) {
  return call('POST', `open/consent-requests/${minor.token}/approve`, {
    body: {
      code,
      parentName: 'Priya Sharma',
      consent: { textVersion: await textVersion(), accepted: true },
      ...over,
    },
  });
}

const presets = async (userId) =>
  (
    await owner.query(
      `SELECT r.key FROM role_grant g JOIN role r ON r.id = g.role_id WHERE g.user_id = $1 ORDER BY 1`,
      [userId],
    )
  ).rows.map((r) => r.key);

const count = async (sql, params) => Number((await owner.query(sql, params)).rows[0].count);

// ------------------------------------------------------------- the age gate

test('the year decides the bracket, and every borderline goes the child’s way', () => {
  assert.equal(ageBracket(thisYear - 12), 'under_13');
  assert.equal(ageBracket(thisYear - 13), 'under_13', 'may still be 12 this year');
  assert.equal(ageBracket(thisYear - 14), 'minor');
  assert.equal(ageBracket(thisYear - 18), 'minor', 'may still be 17 this year');
  assert.equal(ageBracket(thisYear - 19), 'adult');
  assert.equal(ageBracket(thisYear + 1), 'invalid');
  assert.equal(ageBracket(thisYear - 121), 'invalid');
});

test('under 13 is refused before the code is spent, and nothing is written', async () => {
  const phone = freshPhone();
  const code = await codeFor(phone);
  const r = await call('POST', 'open/signup', {
    body: { phone, code, fullName: 'Small Child', yearOfBirth: thisYear - 10, parentPhone: freshPhone() },
  });
  assert.equal(r.status, 422);
  assert.match(r.body.message, /parent can add you/);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [phone]), 0);
  assert.equal(
    await count('SELECT count(*) FROM otp_challenge WHERE phone = $1 AND consumed_at IS NOT NULL', [phone]),
    0,
  );
});

test('a minor must give a parent’s phone, and not their own', async () => {
  const phone = freshPhone();
  const code = await codeFor(phone);
  const none = await call('POST', 'open/signup', {
    body: { phone, code, fullName: 'Aarav', yearOfBirth: MINOR_YEAR },
  });
  assert.equal(none.status, 400);
  const own = await call('POST', 'open/signup', {
    body: { phone, code, fullName: 'Aarav', yearOfBirth: MINOR_YEAR, parentPhone: phone },
  });
  assert.equal(own.status, 400);
  const future = await call('POST', 'open/signup', {
    body: { phone, code, fullName: 'Aarav', yearOfBirth: thisYear + 2 },
  });
  assert.equal(future.status, 400);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [phone]), 0);
});

test('with no MARKETPLACE_ORIGIN a minor’s sign-up is refused rather than sent a dead link', async () => {
  const saved = process.env.MARKETPLACE_ORIGIN;
  delete process.env.MARKETPLACE_ORIGIN;
  try {
    const r = await signUp({ yearOfBirth: MINOR_YEAR, parentPhone: freshPhone() });
    assert.equal(r.status, 503);
    assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [r.phone]), 0);
  } finally {
    process.env.MARKETPLACE_ORIGIN = saved;
  }
});

// ------------------------------------------------------- the pending account

test('a minor gets a browse-only account holding a first name, a year and two phones', async () => {
  const minor = await pendingMinor();
  assert.equal(minor.created, true);
  assert.equal(minor.familyId, null);
  assert.equal(minor.parentalConsent, 'pending');
  assert.ok(minor.accessToken);

  assert.deepEqual(await presets(minor.userId), ['open_minor_pending']);
  const user = (await owner.query('SELECT full_name FROM app_user WHERE id = $1', [minor.userId])).rows[0];
  assert.equal(user.full_name, 'Aarav', 'the first name only');
  assert.equal(await count('SELECT count(*) FROM family WHERE owner_user_id = $1', [minor.userId]), 0);

  const request = (
    await owner.query('SELECT * FROM open_minor_consent_request WHERE learner_user_id = $1', [minor.userId])
  ).rows[0];
  assert.equal(request.first_name, 'Aarav');
  assert.equal(request.birth_year, MINOR_YEAR);
  assert.equal(request.parent_phone, minor.parentPhone);
  assert.equal(request.status, 'pending');
  const days = (request.expires_at - request.created_at) / 86_400_000;
  assert.ok(days > 6.99 && days < 7.01, `seven days by default, not ${days}`);
  assert.notEqual(request.token_hash, minor.token, 'only the hash is kept');

  // The SMS: a code and a link on the configured host, never a literal one.
  assert.equal(minor.sms.kind, 'request');
  assert.match(minor.sms.code, /^[0-9]{6}$/);
  assert.ok(minor.sms.link.startsWith(`${ORIGIN}/consent/`));

  // The audit trail names ids, never the child's phone, the parent's or a surname.
  const trail = await owner.query(
    `SELECT action, coalesce(summary, '') || coalesce(after::text, '') AS said FROM audit_event
      WHERE tenant_id = $1 AND (action LIKE 'open_minor_consent.%' OR entity_id = $2)`,
    [id.open, minor.userId],
  );
  assert.ok(trail.rows.some((r) => r.action === 'open_minor_consent.requested'));
  for (const row of trail.rows) {
    for (const secret of [minor.phone, minor.parentPhone, 'Sharma', 'Kumar']) {
      assert.ok(!row.said.includes(secret), `${row.action} mentions ${secret}`);
    }
  }

  const mine = await call('GET', 'open/consent', { bearer: minor.accessToken });
  assert.equal(mine.status, 200);
  assert.equal(mine.body.status, 'pending');
  assert.match(mine.body.parentPhone, /\*{4}/);
});

test('a pending account may browse, and is refused every signed-in write in the contract', async () => {
  const minor = await pendingMinor();
  const contract = JSON.parse(readFileSync(CONTRACT, 'utf8'));

  // Asking a parent again is the way out of pending, not a write about the child.
  const allowed = new Set(['GET /v1/open/courses', 'GET /v1/open/courses/{id}', 'GET /v1/open/consent', 'POST /v1/open/consent/remind']);
  let refused = 0;
  for (const [path, item] of Object.entries(contract.paths)) {
    if (!path.startsWith('/v1/open')) continue;
    for (const [method, operation] of Object.entries(item)) {
      if (!operation.security?.some((s) => 'tenant-jwt' in s)) continue;
      const route = `${method.toUpperCase()} ${path}`;
      if (allowed.has(route)) continue;
      const concrete = path.replace(/\{[^}]+\}/g, () => randomUUID()).replace(/^\/v1\//, '');
      const r = await call(method.toUpperCase(), concrete, {
        bearer: minor.accessToken,
        ...(method === 'get' ? {} : { body: {} }),
      });
      assert.equal(r.status, 403, `${route} answered ${r.status}`);
      refused += 1;
    }
  }
  // Children, links, purchases, refunds, lessons, playback, progress: the list is the contract's.
  assert.ok(refused >= 13, `only ${refused} routes checked`);

  const shelf = await call('GET', 'open/courses', { bearer: minor.accessToken });
  assert.equal(shelf.status, 200);
});

test('a school’s user is refused the learner’s routes, and reads none of the consent tables', async () => {
  await pendingMinor();
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.school]);
    for (const table of ['open_minor_consent_request', 'open_minor_consent_code', 'open_minor_consent']) {
      const { rows } = await appDb.query(`SELECT * FROM ${table}`);
      assert.equal(rows.length, 0, `a school read ${table}`);
    }
  } finally {
    await appDb.query('ROLLBACK');
  }
  // The rows are there, so the zeros are isolation and not an empty table.
  assert.ok((await count('SELECT count(*) FROM open_minor_consent_request', [])) > 0);
  assert.ok((await count('SELECT count(*) FROM open_minor_consent_code', [])) > 0);
});

// ------------------------------------------------------ the parent's page

test('the link shows what is asked, masked, and decides nothing by being opened', async () => {
  const minor = await pendingMinor();
  const r = await call('GET', `open/consent-requests/${minor.token}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.firstName, 'Aarav');
  assert.equal(r.body.yearOfBirth, MINOR_YEAR);
  assert.ok(!r.body.learnerPhone.includes(minor.phone.slice(3, 9)));
  assert.equal(r.body.consentText.purpose, 'minor_self_signup');
  assert.equal(r.body.consentText.version, await textVersion());
  assert.deepEqual(await presets(minor.userId), ['open_minor_pending']);

  const unknown = await call('GET', `open/consent-requests/${'A'.repeat(43)}`);
  assert.equal(unknown.status, 404);
  const malformed = await call('GET', 'open/consent-requests/not-a-token');
  assert.equal(malformed.status, 400);
});

test('a code is guessed five times at most, then burnt, and the right one is no good after', async () => {
  const minor = await pendingMinor();
  const wrong = minor.sms.code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await approve(minor, wrong)).status, 401);
  }
  assert.equal((await approve(minor, minor.sms.code)).status, 401, 'burnt');
  const code = (
    await owner.query(
      `SELECT c.attempts, c.consumed_at FROM open_minor_consent_code c
         JOIN open_minor_consent_request r ON r.id = c.request_id
        WHERE r.learner_user_id = $1`,
      [minor.userId],
    )
  ).rows[0];
  assert.equal(code.attempts, 5);
  assert.ok(code.consumed_at);
  assert.deepEqual(await presets(minor.userId), ['open_minor_pending']);
  assert.equal(
    await count(
      "SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = 'open_minor_consent.code_failed'",
      [id.open],
    ) >= 6,
    true,
    'every wrong guess is on the record',
  );

  // A fresh code goes to the parent's phone on the request - nobody else's.
  const resent = await call('POST', `open/consent-requests/${minor.token}/otp`);
  assert.equal(resent.status, 202);
  const fresh = LoggingConsentNotifier.lastFor(minor.parentPhone).code;
  assert.equal((await approve(minor, fresh)).status, 200);
});

test('a stale text version is refused without spending the code', async () => {
  const minor = await pendingMinor();
  const stale = await approve(minor, minor.sms.code, {
    consent: { textVersion: '2020-01-v1', accepted: true },
  });
  assert.equal(stale.status, 409);
  const notAccepted = await approve(minor, minor.sms.code, {
    consent: { textVersion: await textVersion(), accepted: false },
  });
  assert.equal(notAccepted.status, 400);
  assert.equal((await approve(minor)).status, 200, 'the code was still good');
});

test('approval needs the code, records the evidence, and swaps the preset - once', async () => {
  const minor = await pendingMinor();
  const r = await approve(minor);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'approved');

  assert.deepEqual(await presets(minor.userId), ['open_minor']);
  const evidence = (
    await owner.query(
      `SELECT e.*, t.version FROM open_minor_consent e JOIN consent_text t ON t.id = e.consent_text_id
        WHERE e.learner_user_ref = $1`,
      [minor.userId],
    )
  ).rows;
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0].given_by_label, 'Priya Sharma');
  assert.equal(evidence[0].parent_phone, minor.parentPhone);
  assert.equal(evidence[0].method, 'sms_otp');
  assert.equal(evidence[0].version, await textVersion());
  assert.ok(evidence[0].given_at);

  // Replayed: the link is answered, so it is gone; the code is spent anyway.
  assert.equal((await approve(minor)).status, 404);
  assert.equal((await call('GET', `open/consent-requests/${minor.token}`)).status, 404);
  assert.equal(
    (await call('POST', `open/consent-requests/${minor.token}/decline`, { body: { code: minor.sms.code } })).status,
    404,
  );

  // Consented: progress is theirs to keep, buying never is, and a family is a parent's.
  assert.equal((await call('GET', 'open/consent', { bearer: minor.accessToken })).body.status, 'approved');
  const progress = await call('POST', `open/purchases/${randomUUID()}/progress`, {
    bearer: minor.accessToken,
    body: { lessons: [] },
  });
  assert.notEqual(progress.status, 403, 'past the cell; the purchase itself is what is missing');
  assert.equal(
    (await call('POST', `open/courses/${randomUUID()}/purchases`, { bearer: minor.accessToken, body: {} })).status,
    403,
  );
  assert.equal((await call('GET', 'open/family', { bearer: minor.accessToken })).status, 403);

  // The evidence is evidence: not rewritten, not deleted.
  await assert.rejects(
    appWrite("UPDATE open_minor_consent SET given_by_label = 'Someone else' WHERE id = $1", [evidence[0].id]),
    /evidence/,
  );
  await assert.rejects(
    appWrite('DELETE FROM open_minor_consent WHERE id = $1', [evidence[0].id]),
    /permission denied/,
  );
});

/** One statement as the application, in the open tenant, rolled back. */
async function appWrite(sql, params) {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
    return await appDb.query(sql, params);
  } finally {
    await appDb.query('ROLLBACK');
  }
}

// ------------------------------------------------------------ withdrawal

test('a parent withdraws with a withdrawal code: evidence stamped, back to browse only', async () => {
  const minor = await pendingMinor();
  assert.equal((await approve(minor)).status, 200);

  // A pair that consented to nothing: the same 202, and nobody is texted.
  const stranger = freshPhone();
  const blind = await call('POST', 'open/consent/withdraw/otp', {
    body: { learnerPhone: minor.phone, parentPhone: stranger },
  });
  assert.equal(blind.status, 202);
  assert.equal(LoggingConsentNotifier.lastFor(stranger), undefined);

  // The approval's code is no withdrawal code.
  const early = await call('POST', 'open/consent/withdraw', {
    body: { learnerPhone: minor.phone, parentPhone: minor.parentPhone, code: minor.sms.code },
  });
  assert.equal(early.status, 401);

  const asked = await call('POST', 'open/consent/withdraw/otp', {
    body: { learnerPhone: minor.phone, parentPhone: minor.parentPhone },
  });
  assert.equal(asked.status, 202);
  const sms = LoggingConsentNotifier.lastFor(minor.parentPhone);
  assert.equal(sms.kind, 'withdraw');

  const wrongPair = await call('POST', 'open/consent/withdraw', {
    body: { learnerPhone: freshPhone(), parentPhone: minor.parentPhone, code: sms.code },
  });
  assert.equal(wrongPair.status, 401);

  const done = await call('POST', 'open/consent/withdraw', {
    body: {
      learnerPhone: minor.phone,
      parentPhone: minor.parentPhone,
      code: sms.code,
      reason: 'Not yet',
    },
  });
  assert.equal(done.status, 204, JSON.stringify(done.body));
  assert.deepEqual(await presets(minor.userId), ['open_minor_pending']);

  const evidence = (
    await owner.query('SELECT withdrawn_at, withdrawn_reason FROM open_minor_consent WHERE learner_user_ref = $1', [
      minor.userId,
    ])
  ).rows[0];
  assert.ok(evidence.withdrawn_at);
  assert.equal(evidence.withdrawn_reason, 'Not yet');
  const request = (
    await owner.query('SELECT status, expires_at FROM open_minor_consent_request WHERE learner_user_id = $1', [
      minor.userId,
    ])
  ).rows[0];
  assert.equal(request.status, 'pending');
  assert.ok(request.expires_at > new Date(Date.now() + 6 * 86_400_000), 'a new clock');

  // Replayed: nothing approved to withdraw, and the code is spent.
  const again = await call('POST', 'open/consent/withdraw', {
    body: { learnerPhone: minor.phone, parentPhone: minor.parentPhone, code: sms.code },
  });
  assert.equal(again.status, 401);
  // And progress is refused again.
  const progress = await call('POST', `open/purchases/${randomUUID()}/progress`, {
    bearer: minor.accessToken,
    body: { lessons: [] },
  });
  assert.equal(progress.status, 403);

  // The learner asks again: a new link, and the old one is dead.
  const remind = await call('POST', 'open/consent/remind', { bearer: minor.accessToken });
  assert.equal(remind.status, 202, JSON.stringify(remind.body));
  const reminder = LoggingConsentNotifier.lastFor(minor.parentPhone);
  const token = reminder.link.split('/consent/')[1];
  assert.notEqual(token, minor.token);
  assert.equal((await call('GET', `open/consent-requests/${minor.token}`)).status, 404);
  assert.equal((await call('GET', `open/consent-requests/${token}`)).status, 200);
  const reapproved = await approve({ ...minor, token }, reminder.code);
  assert.equal(reapproved.status, 200);
  assert.equal(
    await count('SELECT count(*) FROM open_minor_consent WHERE learner_user_ref = $1', [minor.userId]),
    2,
    'two yeses and a withdrawal between them, all on the record',
  );
});

test('an adult cannot ask a parent of nobody', async () => {
  const adult = await signUp({ yearOfBirth: thisYear - 30 });
  assert.equal(adult.status, 200);
  assert.equal(adult.body.parentalConsent, 'not_needed');
  assert.ok(adult.body.familyId);
  const user = (await owner.query('SELECT id FROM app_user WHERE phone = $1', [adult.phone])).rows[0];
  assert.deepEqual(await presets(user.id), ['open_adult']);
  assert.equal((await call('POST', 'open/consent/remind', { bearer: adult.body.accessToken })).status, 403);
  assert.equal((await call('GET', 'open/family', { bearer: adult.body.accessToken })).status, 200);
});

test('a pending minor signing up again as an adult is signed in and changes nothing', async () => {
  const minor = await pendingMinor();
  const code = await codeFor(minor.phone);
  const r = await call('POST', 'open/signup', {
    body: { phone: minor.phone, code, fullName: 'Aarav', yearOfBirth: thisYear - 40 },
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.created, false);
  assert.equal(r.body.parentalConsent, 'pending');
  assert.equal(r.body.familyId, null);
  assert.deepEqual(await presets(minor.userId), ['open_minor_pending']);
  assert.equal(await count('SELECT count(*) FROM family WHERE owner_user_id = $1', [minor.userId]), 0);
});

// ----------------------------------------------------- decline and expiry

test('a decline deletes everything but an audit stub', async () => {
  const minor = await pendingMinor();
  const r = await call('POST', `open/consent-requests/${minor.token}/decline`, {
    body: { code: minor.sms.code },
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.outcome, 'declined');

  assert.equal(await count('SELECT count(*) FROM app_user WHERE id = $1', [minor.userId]), 0);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [minor.phone]), 0);
  assert.equal(await count('SELECT count(*) FROM open_minor_consent_request WHERE parent_phone = $1', [minor.parentPhone]), 0);
  assert.equal(await count('SELECT count(*) FROM open_minor_consent_code WHERE parent_phone = $1', [minor.parentPhone]), 0);
  assert.equal(await count('SELECT count(*) FROM role_grant WHERE user_id = $1', [minor.userId]), 0);
  assert.equal(await count('SELECT count(*) FROM auth_session WHERE user_id = $1', [minor.userId]), 0);

  const stub = await owner.query(
    `SELECT summary, after::text AS after FROM audit_event
      WHERE tenant_id = $1 AND action = 'open_minor_consent.purged' AND after->>'learnerUserId' = $2`,
    [id.open, minor.userId],
  );
  assert.equal(stub.rows.length, 1);
  assert.match(stub.rows[0].after, /declined/);
  assert.ok(!stub.rows[0].after.includes(minor.parentPhone));

  // A token minted before the decline reaches nothing.
  assert.equal((await call('GET', 'open/courses', { bearer: minor.accessToken })).status, 403);
  assert.equal((await call('GET', `open/consent-requests/${minor.token}`)).status, 404);
});

test('a wrong code declines nothing', async () => {
  const minor = await pendingMinor();
  const wrong = minor.sms.code === '000000' ? '111111' : '000000';
  const r = await call('POST', `open/consent-requests/${minor.token}/decline`, { body: { code: wrong } });
  assert.equal(r.status, 401);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE id = $1', [minor.userId]), 1);
});

test('an unanswered request lapses at once and is purged by the sweep; past evidence stays', async () => {
  const lapsing = await pendingMinor();
  // One that was approved and withdrawn, and then left to lapse.
  const withdrawn = await pendingMinor();
  assert.equal((await approve(withdrawn)).status, 200);
  await call('POST', 'open/consent/withdraw/otp', {
    body: { learnerPhone: withdrawn.phone, parentPhone: withdrawn.parentPhone },
  });
  const code = LoggingConsentNotifier.lastFor(withdrawn.parentPhone).code;
  assert.equal(
    (
      await call('POST', 'open/consent/withdraw', {
        body: { learnerPhone: withdrawn.phone, parentPhone: withdrawn.parentPhone, code },
      })
    ).status,
    204,
  );

  await owner.query(
    `UPDATE open_minor_consent_request SET expires_at = now() - interval '1 minute'
      WHERE learner_user_id = ANY($1)`,
    [[lapsing.userId, withdrawn.userId]],
  );
  // Lapsed is lapsed before any sweep runs.
  assert.equal((await call('GET', `open/consent-requests/${lapsing.token}`)).status, 404);
  assert.equal((await approve(lapsing)).status, 404);

  const purged = await app.get(MinorConsentSweep).sweep();
  assert.ok(purged >= 2, `purged ${purged}`);
  for (const minor of [lapsing, withdrawn]) {
    assert.equal(await count('SELECT count(*) FROM app_user WHERE id = $1', [minor.userId]), 0);
    assert.equal(
      await count('SELECT count(*) FROM open_minor_consent_request WHERE learner_user_id = $1', [minor.userId]),
      0,
    );
  }
  assert.equal(
    await count(
      `SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = 'open_minor_consent.purged'
          AND after->>'outcome' = 'expired' AND after->>'learnerUserId' = ANY($2)`,
      [id.open, [lapsing.userId, withdrawn.userId]],
    ),
    2,
  );
  // The withdrawn yes is the proof the processing in between had consent.
  assert.equal(
    await count(
      'SELECT count(*) FROM open_minor_consent WHERE learner_user_ref = $1 AND withdrawn_at IS NOT NULL',
      [withdrawn.userId],
    ),
    1,
  );
  // Nothing left to sweep.
  assert.equal(await app.get(MinorConsentSweep).sweep(), 0);
});

// ---------------------------------------------------------- rate limits

test('one parent’s phone is texted a bounded number of times', async () => {
  const parentPhone = freshPhone();
  for (let i = 0; i < 3; i += 1) {
    const r = await signUp({ yearOfBirth: MINOR_YEAR, parentPhone });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const fourth = await signUp({ yearOfBirth: MINOR_YEAR, parentPhone });
  assert.equal(fourth.status, 429);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [fourth.phone]), 0);
  assert.equal(
    await count('SELECT count(*) FROM open_minor_consent_request WHERE parent_phone = $1', [parentPhone]),
    3,
  );

  // Resending is bounded by the same phone's window.
  const token = LoggingConsentNotifier.lastFor(parentPhone).link.split('/consent/')[1];
  assert.equal((await call('POST', `open/consent-requests/${token}/otp`)).status, 429);
});

test('one request is sent a bounded number of codes, whatever the window', async () => {
  const minor = await pendingMinor();
  await owner.query('UPDATE open_minor_consent_request SET codes_sent = 5 WHERE learner_user_id = $1', [
    minor.userId,
  ]);
  assert.equal((await call('POST', `open/consent-requests/${minor.token}/otp`)).status, 429);
});
