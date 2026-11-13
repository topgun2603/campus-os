import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A school is billed yearly, per term or monthly, in advance, on its own
 * billing year and terms (S4-PLT-69).
 *
 * What must hold:
 *
 * - a school's people cannot reach the billing profile routes; R reads, W sets;
 * - a profile is checked, insert-only, audited, and the same one twice is refused;
 * - a run bills each school the period its cycle opens: a yearly school the
 *   whole year, a school with no profile its calendar month, a term school
 *   from its own term dates; what is left of a period when the cycle changes;
 * - the amount is students x the yearly price x months / 12, plus GST;
 * - a trial covering the month still skips; a covered month is not billed again,
 *   and the database refuses two live period invoices that overlap;
 * - a school reads zero rows of profiles and invoices.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_billing_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PRICE = 89_900; // Rs 899 per student per year

let owner;
let appDb;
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
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.PLATFORM_STATE_CODE = '33';

  await seed();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.operator = await signIn('platform', 'ops@campusos.example');
  token.reader = await signIn('platform', 'reader@campusos.example');
  token.greenwood = await signIn('greenwood', 'head@greenwood.example');

  const plan = await call('POST', 'platform/plans', token.operator, {
    key: 'standard',
    name: 'Standard',
    monthlyPaise: 0,
    priceBasis: 'per_student_year',
    perStudentYearPaise: PRICE,
    products: ['school_erp'],
  });
  assert.equal(plan.status, 201, JSON.stringify(plan.body));
  id.plan = plan.body.id;
  for (const school of [id.greenwood, id.riverdale, id.maple]) {
    const put = await call('POST', `platform/tenants/${school}/plan`, token.operator, {
      planId: plan.body.id,
      reason: 'Signed up for Standard.',
    });
    assert.equal(put.status, 201, JSON.stringify(put.body));
  }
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

async function signIn(slug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function call(method, path, bearer, payload) {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function seed() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const tenant = async (slug, name, kind, state) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind, state_code) VALUES ($1, $2, $3, $4) RETURNING id', [slug, name, kind, state]))
      .rows[0].id;
  id.platform = await tenant('platform', 'Campus OS', 'platform', '33');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school', '33');
  id.riverdale = await tenant('riverdale', 'Riverdale High', 'school', '29');
  id.maple = await tenant('maple', 'Maple School', 'school', '33');
  await owner.query("UPDATE tenant SET trial_ends_at = '2099-01-01' WHERE id = $1", [id.maple]);

  const branch = async (tenantId) =>
    (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])).rows[0].id;
  id.platformBranch = await branch(id.platform);
  const branches = {};
  for (const school of ['greenwood', 'riverdale', 'maple']) branches[school] = await branch(id[school]);

  const person = async (tenantId, email, roleKey, modules) => {
    const u = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Someone', $2, 'active') RETURNING id",
      [tenantId, email],
    );
    await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
    const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, roleKey]);
    for (const [module, level] of modules) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [
        tenantId,
        r.rows[0].id,
        module,
        level,
      ]);
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [
      tenantId,
      u.rows[0].id,
      r.rows[0].id,
    ]);
  };
  await person(id.platform, 'ops@campusos.example', 'platform_operator', [['platform_tenants', 'A']]);
  await person(id.platform, 'reader@campusos.example', 'reader', [['platform_tenants', 'R']]);
  // A school head who even authors a platform cell for themselves.
  await person(id.greenwood, 'head@greenwood.example', 'principal', [['platform_tenants', 'A']]);

  // Greenwood has three pupils enrolled, Riverdale two (and one who left), Maple one.
  const pupils = [
    ['greenwood', 3, 'enrolled'],
    ['riverdale', 2, 'enrolled'],
    ['riverdale', 1, 'withdrawn'],
    ['maple', 1, 'enrolled'],
  ];
  let n = 0;
  for (const [school, count, status] of pupils) {
    for (let i = 0; i < count; i += 1) {
      n += 1;
      await owner.query(
        "INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status) VALUES ($1, $2, $3, 'A Pupil', $4)",
        [id[school], branches[school], `ADM-${n}`, status],
      );
    }
  }
}

const auditRows = async (action) =>
  (await owner.query('SELECT * FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at', [id.platform, action])).rows;
const invoicesOf = async (school) =>
  (
    await owner.query(
      `SELECT kind, period_start::text AS start, period_end::text AS end, months, students, paid_students, taxable_paise::int AS taxable,
              cgst_paise::int AS cgst, sgst_paise::int AS sgst, igst_paise::int AS igst, total_paise::int AS total, status, id
         FROM platform_invoice WHERE school_id = $1 ORDER BY period_start`,
      [school],
    )
  ).rows;
const run = async (month) => {
  const r = await call('POST', 'platform/billing/run', token.operator, { month });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
};
const tally = ({ invoices, ...counts }) => counts;
const setProfile = (school, body, bearer = token.operator) =>
  call('PUT', `platform/billing/profiles/${school}`, bearer, { reason: 'Agreed at onboarding.', ...body });

// ------------------------------------------------------------- the refusals

test('a school head cannot read or set a billing profile, even holding a cell of that name', async () => {
  assert.equal((await call('GET', `platform/billing/profiles/${id.greenwood}`, token.greenwood)).status, 403);
  assert.equal((await setProfile(id.greenwood, { cycle: 'monthly', yearStart: '01-01' }, token.greenwood)).status, 403);
  assert.equal((await call('GET', `platform/billing/profiles/${id.greenwood}`, null)).status, 401);
});

test('R reads a profile and cannot set one; a school with none is billed monthly by calendar month', async () => {
  const read = await call('GET', `platform/billing/profiles/${id.greenwood}`, token.reader);
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.deepEqual(read.body, { schoolId: id.greenwood, current: null, history: [] });
  assert.equal((await setProfile(id.greenwood, { cycle: 'yearly', yearStart: '06-01' }, token.reader)).status, 403);
});

test('a profile is checked: the cycle, the month-day, and terms that start on the year start and move forward', async () => {
  const refused = [
    { cycle: 'weekly', yearStart: '06-01' },
    { cycle: 'yearly', yearStart: '06-30' },
    { cycle: 'yearly', yearStart: '6-1' },
    { cycle: 'term', yearStart: '06-01', termStarts: ['07-01', '10-01'] },
    { cycle: 'term', yearStart: '06-01', termStarts: ['06-01', '06-20', '02-01'] },
    { cycle: 'term', yearStart: '06-01', termStarts: ['06-01', '02-01', '10-01'] },
  ];
  for (const body of refused) assert.equal((await setProfile(id.greenwood, body)).status, 400, JSON.stringify(body));
  assert.equal((await setProfile(id.platform, { cycle: 'yearly', yearStart: '06-01' })).status, 404);
  assert.equal((await setProfile(randomUUID(), { cycle: 'yearly', yearStart: '06-01' })).status, 404);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM school_billing_profile')).rows[0].n, 0);
});

// ------------------------------------------------------------ the profiles

test('setting a profile is a new row, audited; three equal terms when none are given; the same again is refused', async () => {
  const set = await setProfile(id.greenwood, { cycle: 'yearly', yearStart: '06-01' });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.cycle, 'yearly');
  assert.deepEqual(set.body.termStarts, ['06-01', '10-01', '02-01']);

  const again = await setProfile(id.greenwood, { cycle: 'yearly', yearStart: '06-01' });
  assert.equal(again.status, 409);

  const audits = await auditRows('tenant.billing_profile_set');
  assert.equal(audits.length, 1);
  assert.equal(audits[0].entity_id, set.body.id);
  assert.equal(audits[0].after.cycle, 'yearly');
  assert.equal(audits[0].before.none, true);
});

test('the app role cannot edit or delete a profile: a change is a new row', async () => {
  await appDb.query('BEGIN');
  await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
  await assert.rejects(appDb.query("UPDATE school_billing_profile SET cycle = 'monthly'"), /permission denied/);
  await appDb.query('ROLLBACK');
  await appDb.query('BEGIN');
  await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
  await assert.rejects(appDb.query('DELETE FROM school_billing_profile'), /permission denied/);
  await appDb.query('ROLLBACK');
});

// --------------------------------------------------------------- the runs

test('June: Greenwood pays its whole year, Riverdale (no profile) its calendar month, Maple in trial is skipped', async () => {
  const result = await run('2027-06');
  assert.deepEqual(tally(result), { made: 2, alreadyBilled: 0, inTrial: 1, noPlan: 0, nothingDue: 0, notYet: 0, topUps: 0 });

  const [year] = await invoicesOf(id.greenwood);
  assert.equal(year.kind, 'period');
  assert.equal(year.start, '2027-06-01');
  assert.equal(year.end, '2028-05-31');
  assert.equal(year.months, 12);
  assert.equal(year.students, 3);
  assert.equal(year.paid_students, 3);
  assert.equal(year.taxable, 3 * PRICE);
  // In the platform's state: CGST and SGST.
  assert.equal(year.cgst + year.sgst, Math.round(3 * PRICE * 0.18));
  assert.equal(year.igst, 0);

  const [june] = await invoicesOf(id.riverdale);
  assert.deepEqual([june.start, june.end, june.months, june.students], ['2027-06-01', '2027-06-30', 1, 2]);
  assert.equal(june.taxable, Math.round((2 * PRICE) / 12));
  assert.equal(june.igst, Math.round(june.taxable * 0.18));
  assert.equal((await invoicesOf(id.maple)).length, 0);

  const list = await call('GET', 'platform/billing?from=2027-06-01&to=2027-06-30', token.reader);
  assert.equal(list.status, 200);
  const shown = list.body.invoices.find((i) => i.schoolId === id.greenwood);
  assert.deepEqual([shown.kind, shown.periodStart, shown.periodEnd, shown.months, shown.paidStudents], ['period', '2027-06-01', '2028-05-31', 12, 3]);

  const [audit] = await auditRows('billing.run');
  assert.equal(audit.after.made, 2);
  assert.deepEqual(
    audit.after.invoices.map((i) => [i.periodStart, i.periodEnd, i.months]).sort(),
    [['2027-06-01', '2027-06-30', 1], ['2027-06-01', '2028-05-31', 12]],
  );
});

test('running a month again bills nothing twice', async () => {
  assert.deepEqual(tally(await run('2027-06')), { made: 0, alreadyBilled: 2, inTrial: 1, noPlan: 0, nothingDue: 0, notYet: 0, topUps: 0 });
});

test('July: Greenwood is already paid for the year; Riverdale pays July', async () => {
  assert.deepEqual(tally(await run('2027-07')), { made: 1, alreadyBilled: 1, inTrial: 1, noPlan: 0, nothingDue: 0, notYet: 0, topUps: 0 });
  assert.equal((await invoicesOf(id.greenwood)).length, 1);
  assert.deepEqual((await invoicesOf(id.riverdale)).map((i) => i.start), ['2027-06-01', '2027-07-01']);
});

test('Riverdale moves to terms on its own dates: what is left of a term, then each term from its own start', async () => {
  const set = await setProfile(id.riverdale, { cycle: 'term', yearStart: '06-10', termStarts: ['06-10', '09-15', '01-05'] });
  assert.equal(set.status, 200, JSON.stringify(set.body));

  await run('2027-08');
  const aug = (await invoicesOf(id.riverdale)).at(-1);
  assert.deepEqual([aug.start, aug.end, aug.months], ['2027-08-01', '2027-09-14', 1]);
  assert.equal(aug.taxable, Math.round((2 * PRICE * 1) / 12));

  await run('2027-09');
  const term = (await invoicesOf(id.riverdale)).at(-1);
  assert.deepEqual([term.start, term.end, term.months], ['2027-09-15', '2028-01-04', 4]);
  assert.equal(term.taxable, Math.round((2 * PRICE * 4) / 12));

  const history = await call('GET', `platform/billing/profiles/${id.riverdale}`, token.reader);
  assert.equal(history.body.current.cycle, 'term');
  assert.deepEqual(history.body.current.termStarts, ['06-10', '09-15', '01-05']);
  assert.equal(history.body.history.length, 1);
});

test('a voided year is billed again for what is left of it, prorated', async () => {
  const [year] = await invoicesOf(id.greenwood);
  const voided = await call('POST', `platform/billing/${year.id}/void`, token.operator, { reason: 'Wrong student count.' });
  assert.equal(voided.status, 201, JSON.stringify(voided.body));

  await run('2027-10');
  const live = (await invoicesOf(id.greenwood)).filter((i) => i.status !== 'void');
  assert.equal(live.length, 1);
  assert.deepEqual([live[0].start, live[0].end, live[0].months], ['2027-10-01', '2028-05-31', 8]);
  assert.equal(live[0].taxable, Math.round((3 * PRICE * 8) / 12));
});

test('the database refuses a second live period invoice over days already billed', async () => {
  const [live] = (await invoicesOf(id.greenwood)).filter((i) => i.status !== 'void');
  await assert.rejects(
    owner.query(
      `INSERT INTO platform_invoice
         (tenant_id, branch_id, number, school_id, school_name, period_month, plan_name, price_basis, unit_paise,
          taxable_paise, total_paise, due_at, created_by_label, kind, period_start, period_end, months, paid_students)
       VALUES ($1, $2, 'CO-TEST-1', $3, 'Greenwood Public', '2027-12-01', 'Standard', 'per_student_year', 1, 1, 1, now(),
               'Test', 'period', '2027-12-01', '2027-12-31', 1, 3)`,
      [id.platform, id.platformBranch, id.greenwood],
    ),
    /platform_invoice_one_per_period/,
  );
  assert.ok(live);
});

// --------------------------------------------------------------- isolation

test('a school reads zero rows of billing profiles and invoices, even its own', async () => {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
    assert.equal((await appDb.query('SELECT count(*)::int AS n FROM school_billing_profile')).rows[0].n, 0);
    assert.equal((await appDb.query('SELECT count(*)::int AS n FROM platform_invoice')).rows[0].n, 0);
  } finally {
    await appDb.query('ROLLBACK');
  }
  // And cannot write one into its own tenant.
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
    const branch = (await owner.query('SELECT id FROM branch WHERE tenant_id = $1', [id.greenwood])).rows[0].id;
    await assert.rejects(
      appDb.query(
        `INSERT INTO school_billing_profile (tenant_id, branch_id, school_id, cycle, year_start, term_starts, reason, set_by, set_by_label)
         VALUES ($1, $2, $1, 'yearly', '06-01', ARRAY['06-01','10-01','02-01'], 'Mine.', $1, 'Me')`,
        [id.greenwood, branch],
      ),
    );
  } finally {
    await appDb.query('ROLLBACK');
  }
});

// ------------------------------------------- the scheduled pass (S4-PLT-70)

/*
 * Two schools joined later, so the runs above count without them: Oak, billed
 * yearly from June with ten pupils, and Elm, billed monthly on the 15th.
 */
const { BillingService } = await import('../dist/platform/billing.js');
const pupils = {};
async function school(slug, name, count) {
  id[slug] = (await owner.query("INSERT INTO tenant (slug, name, kind, state_code) VALUES ($1, $2, 'school', '33') RETURNING id", [slug, name])).rows[0].id;
  id[`${slug}Branch`] = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id[slug]])).rows[0].id;
  pupils[slug] = [];
  for (let i = 0; i < count; i += 1) await enrol(slug);
  const put = await call('POST', `platform/tenants/${id[slug]}/plan`, token.operator, { planId: id.plan, reason: 'Signed up for Standard.' });
  assert.equal(put.status, 201, JSON.stringify(put.body));
}
async function enrol(slug) {
  const { rows } = await owner.query(
    "INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status) VALUES ($1, $2, $3, 'A Pupil', 'enrolled') RETURNING id",
    [id[slug], id[`${slug}Branch`], `${slug}-${pupils[slug].length + 1}`],
  );
  pupils[slug].push(rows[0].id);
}
const setStatus = (pupil, status) => owner.query('UPDATE student SET status = $2 WHERE id = $1', [pupil, status]);
const automatic = (day) => app.get(BillingService).automatic(day);

test('the scheduled pass bills a yearly school its year on the day it starts, as the automatic biller, once', async () => {
  await school('oak', 'Oak Academy', 10);
  assert.equal((await setProfile(id.oak, { cycle: 'yearly', yearStart: '06-01' })).status, 200);
  await school('elm', 'Elm School', 4);
  assert.equal((await setProfile(id.elm, { cycle: 'monthly', yearStart: '06-15' })).status, 200);

  const first = await automatic('2028-06-01');
  assert.ok(first.inTrial >= 1, 'Maple, in trial, is still skipped');
  const [year] = await invoicesOf(id.oak);
  assert.deepEqual([year.kind, year.start, year.end, year.months, year.students], ['period', '2028-06-01', '2029-05-31', 12, 10]);
  assert.equal(year.taxable, 10 * PRICE);
  const made = (await owner.query('SELECT created_by_label FROM platform_invoice WHERE id = $1', [year.id])).rows[0];
  assert.equal(made.created_by_label, 'Billing (automatic)');

  await automatic('2028-06-01');
  await automatic('2028-06-02');
  assert.equal((await invoicesOf(id.oak)).length, 1);
});

test('a period starting later in the month waits for its day, and a missed day catches up once', async () => {
  const early = await automatic('2028-07-03');
  assert.ok(early.notYet >= 1);
  assert.equal((await invoicesOf(id.elm)).filter((i) => i.start >= '2028-07-01').length, 0);

  // The API was down on the 15th.
  await automatic('2028-07-20');
  await automatic('2028-07-21');
  const july = (await invoicesOf(id.elm)).filter((i) => i.start >= '2028-07-01');
  assert.deepEqual(july.map((i) => [i.start, i.end, i.months, i.students]), [['2028-07-15', '2028-08-14', 1, 4]]);
});

test('students added in August are topped up on 1 September for the ten months left; a leaver and a returner change nothing', async () => {
  await enrol('oak');
  await enrol('oak');
  await automatic('2028-08-10'); // 12 counted
  await setStatus(pupils.oak[0], 'withdrawn');
  await automatic('2028-08-20'); // 11: the day is lower, August's peak is not
  await setStatus(pupils.oak[0], 'enrolled');
  await automatic('2028-08-25'); // 12 again: the same pupil, not a thirteenth
  assert.equal((await invoicesOf(id.oak)).length, 1, 'nothing is billed mid-month');

  const result = await automatic('2028-09-01');
  assert.ok(result.topUps >= 1);
  const [year, top] = await invoicesOf(id.oak);
  assert.deepEqual([top.kind, top.start, top.end, top.months, top.students, top.paid_students], ['top_up', '2028-08-01', '2029-05-31', 10, 2, 12]);
  assert.equal(top.taxable, Math.round((2 * PRICE * 10) / 12));
  assert.equal(top.cgst + top.sgst, Math.round(top.taxable * 0.18));
  const link = (await owner.query('SELECT period_invoice_id FROM platform_invoice WHERE id = $1', [top.id])).rows[0].period_invoice_id;
  assert.equal(link, year.id);
});

test('passes run again or side by side bill the top-up once; a withdrawal never brings money back', async () => {
  await Promise.all([automatic('2028-09-02'), automatic('2028-09-02'), automatic('2028-09-03')]);
  assert.equal((await invoicesOf(id.oak)).filter((i) => i.kind === 'top_up').length, 1);
  await assert.rejects(
    owner.query(
      `INSERT INTO platform_invoice
         (tenant_id, branch_id, number, school_id, school_name, period_month, plan_name, price_basis, unit_paise,
          taxable_paise, total_paise, due_at, created_by_label, kind, period_start, period_end, months, paid_students, period_invoice_id)
       SELECT tenant_id, branch_id, 'CO-TEST-2', school_id, school_name, period_month, plan_name, price_basis, unit_paise,
              1, 1, now(), 'Test', 'top_up', period_start, period_end, months, 13, period_invoice_id
         FROM platform_invoice WHERE school_id = $1 AND kind = 'top_up'`,
      [id.oak],
    ),
    /platform_invoice_one_top_up_a_month/,
  );

  // Three leave in September: no credit, no negative invoice.
  for (const pupil of pupils.oak.slice(0, 3)) await setStatus(pupil, 'withdrawn');
  await automatic('2028-09-15');
  await automatic('2028-10-01');
  const all = await invoicesOf(id.oak);
  assert.equal(all.length, 2);
  assert.ok(all.every((i) => i.taxable > 0));
});

test('a dry run says what the run would make, and makes and audits nothing', async () => {
  const invoices = (await owner.query('SELECT count(*)::int AS n FROM platform_invoice')).rows[0].n;
  const audits = (await auditRows('billing.run')).length;
  const dry = await call('POST', 'platform/billing/run', token.operator, { month: '2029-06', dryRun: true });
  assert.equal(dry.status, 201, JSON.stringify(dry.body));
  const oak = dry.body.invoices.find((i) => i.schoolId === id.oak);
  assert.deepEqual([oak.kind, oak.periodStart, oak.periodEnd, oak.months, oak.students], ['period', '2029-06-01', '2030-05-31', 12, 9]);
  assert.equal(oak.taxablePaise, 9 * PRICE);
  assert.equal(dry.body.made, dry.body.invoices.filter((i) => i.kind === 'period').length);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM platform_invoice')).rows[0].n, invoices);
  assert.equal((await auditRows('billing.run')).length, audits);
  assert.equal((await call('POST', 'platform/billing/run', token.reader, { month: '2029-06', dryRun: true })).status, 403);
});

test('the scheduled pass is audited when it changed something, with what it made; the day counts are kept', async () => {
  const rows = await auditRows('billing.automatic');
  assert.ok(rows.length >= 3);
  const september = rows.find((r) => r.after.day === '2028-09-01');
  assert.ok(september.after.topUps >= 1);
  assert.ok(september.after.invoices.some((i) => i.kind === 'top_up' && i.schoolId === id.oak && i.students === 2));
  const days = (
    await owner.query(
      "SELECT day::text AS day, students FROM platform_school_student_day WHERE school_id = $1 AND day BETWEEN '2028-08-01' AND '2028-08-31' ORDER BY day",
      [id.oak],
    )
  ).rows;
  assert.deepEqual(days.map((d) => [d.day, d.students]), [['2028-08-10', 12], ['2028-08-20', 11], ['2028-08-25', 12]]);
});

test('a school reads zero rows of the daily counts', async () => {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.oak]);
    assert.equal((await appDb.query('SELECT count(*)::int AS n FROM platform_school_student_day')).rows[0].n, 0);
  } finally {
    await appDb.query('ROLLBACK');
  }
});
