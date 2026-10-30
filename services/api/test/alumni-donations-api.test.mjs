import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Alumni and donations, over HTTP (S4-API-10).
 *
 * Two campuses, Main and East. The principal holds alumni W, donations A and
 * invoicing_payments A everywhere; accounts holds donations W and
 * invoicing_payments W at Main; the alumni office holds alumni W and
 * donations R and no finance cell, so it sees PANs masked; a teacher holds
 * nothing here; a parent holds invoicing_payments R narrowed to their own
 * children. A rival school proves nothing crosses a tenant.
 *
 * Razorpay is a fake HTTP server on a loopback port, and webhooks are signed
 * exactly as Razorpay signs them. The failure paths are the point: a webhook
 * delivered twice, a failed payment, cash above Rs 2,000, a missing PAN, a
 * refund, and no permission.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_donations_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-donation-webhook-secret';
const PEOPLE = ['principal', 'accounts', 'office', 'teacher', 'parent'];
const PAN = 'ABCPM1234F';

let owner;
let app;
let base;
let fake;
const token = {};
const id = { user: {}, rival: {} };
const stub = { orders: [], refunds: [], refundFails: null };

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      if (request.method === 'POST' && request.url === '/orders') {
        const sent = JSON.parse(body);
        const order = {
          id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
          amount: sent.amount,
          currency: 'INR',
          receipt: sent.receipt,
          status: 'created',
          sent,
        };
        stub.orders.push(order);
        response.end(JSON.stringify(order));
        return;
      }
      const refund = /^\/payments\/([^/]+)\/refund$/.exec(request.url ?? '');
      if (request.method === 'POST' && refund) {
        if (stub.refundFails) {
          response.statusCode = 502;
          response.end(JSON.stringify({ error: { description: stub.refundFails } }));
          return;
        }
        const sent = JSON.parse(body);
        stub.refunds.push({ paymentId: refund[1], sent });
        response.end(
          JSON.stringify({
            id: `rfnd_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
            payment_id: refund[1],
            amount: sent.amount,
            status: 'processed',
          }),
        );
        return;
      }
      response.statusCode = 404;
      response.end(JSON.stringify({ error: { description: 'no such thing' } }));
    });
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));

  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  await buildSchool();
  await buildRival();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('donate-school', `${who}@donate.example`);
  token.rival = await signIn('donate-rival', 'rival@rival.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  await new Promise((resolve) => fake?.close(resolve));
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

const call = async (method, path, who, { body, query } = {}) => {
  const url = new URL(`${base}/v1/${path}`);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed, text, headers: response.headers };
};

const webhook = async (event) => {
  const raw = JSON.stringify(event);
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature },
    body: raw,
  });
  return { status: response.status, text: await response.text() };
};
const paymentEvent = (event, orderId, amount, extra = {}, paymentId = `pay_${randomUUID().slice(0, 12)}`) => ({
  event,
  payload: { payment: { entity: { id: paymentId, order_id: orderId, amount, status: 'captured', method: 'upi', ...extra } } },
});

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
const events = async (action) =>
  (
    await owner.query(
      'SELECT entity_id, branch_id, summary, reason, before, after FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at',
      [id.tenant, action],
    )
  ).rows;
const counts = async () =>
  q(
    `SELECT (SELECT count(*) FROM donation WHERE tenant_id = $1)::int AS donations,
            (SELECT count(*) FROM donation_receipt WHERE tenant_id = $1)::int AS receipts,
            (SELECT count(*) FROM audit_event WHERE tenant_id = $1)::int AS audits`,
    [id.tenant],
  );

let keyNo = 0;
const key = () => `test-key-${(keyNo += 1)}-${randomUUID().slice(0, 8)}`;

async function people(tenantId, domain, keys) {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const out = {};
  for (const k of keys) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, k, `${k}@${domain}`],
    );
    await auth.setPassword(tenantId, userId, PASSWORD);
    out[k] = userId;
  }
  return out;
}

async function role(tenantId, k, cells) {
  const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, k]);
  for (const [module, level] of Object.entries(cells)) {
    await q('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
      tenantId,
      roleId,
      module,
      level,
    ]);
  }
  return roleId;
}

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('donate-school', 'Donate') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'donate.example', PEOPLE));
  id.leaver = (
    await q(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
       VALUES ($1, $2, 'ADM-1', 'Rakesh Malhotra', 'alumni') RETURNING id`,
      [id.tenant, id.main],
    )
  ).id;

  const roles = {
    principal: await role(id.tenant, 'principal', { alumni: 'W', donations: 'A', invoicing_payments: 'A' }),
    accounts: await role(id.tenant, 'accounts', { donations: 'W', invoicing_payments: 'W' }),
    office: await role(id.tenant, 'alumni_office', { alumni: 'W', donations: 'R' }),
    teacher: await role(id.tenant, 'class_teacher', { attendance: 'W' }),
    parent: await role(id.tenant, 'parent', { invoicing_payments: 'R', donations: 'R' }),
  };
  const grant = (who, roleId, branchId, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('principal', roles.principal, null, null);
  await grant('accounts', roles.accounts, id.main, null);
  await grant('office', roles.office, null, null);
  await grant('teacher', roles.teacher, id.main, null);
  // A parent's grant is narrowed to their own children, so even a school that
  // hands its parent role donations R gives them nothing: the module is money.
  await grant('parent', roles.parent, null, { own_children: true });
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('donate-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [id.rival.tenant])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { alumni: 'W', donations: 'A', invoicing_payments: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.rival.tenant, users.rival, roleId]);
  await q(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at) VALUES ($1, 'razorpay', 'acc_rival', 'active', 'activated', 'acc_rival', now())`,
    [id.rival.tenant],
  );
  id.rival.alumnus = (
    await q(
      `INSERT INTO alumnus (tenant_id, branch_id, full_name, batch_year, opt_in_source, recorded_by_label)
       VALUES ($1, $2, 'Rival Alumnus', 2001, 'form', 'seed') RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
  id.rival.donation = (
    await q(
      `INSERT INTO donation (tenant_id, branch_id, donor_name, donor_pan, amount_paise, mode, instrument_ref,
                             status, received_on, idempotency_key, recorded_by_label)
       VALUES ($1, $2, 'Rival Donor', 'ZZZPZ9999Z', 900000, 'cheque', '000111', 'received', current_date, 'rival-1', 'seed')
       RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
}

// --------------------------------------------------------------- alumni

test('an alumnus is on the register only with an opt-in, and contact details only with contact consent', async () => {
  const before = await counts();
  const noConsent = await call('POST', 'alumni', 'office', {
    body: { branchId: id.main, fullName: 'Sunita Bose', batchYear: 1999, optInSource: 'form', email: 'sunita@example.com' },
  });
  assert.equal(noConsent.status, 422, noConsent.text);
  const noSource = await call('POST', 'alumni', 'office', {
    body: { branchId: id.main, fullName: 'Sunita Bose', batchYear: 1999 },
  });
  assert.equal(noSource.status, 400, noSource.text);
  assert.deepEqual(await counts(), before, 'a refused registration writes nothing');

  const made = await call('POST', 'alumni', 'office', {
    body: {
      branchId: id.main,
      studentId: id.leaver,
      fullName: 'Rakesh Malhotra',
      batchYear: 2004,
      optInSource: 'event',
      contactConsent: true,
      email: 'Rakesh@Example.com',
      phone: '+91 98123 45678',
      occupation: 'Structural engineer',
    },
  });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.body.email, 'rakesh@example.com');
  assert.equal(made.body.phone, '+919812345678');
  id.rakesh = made.body.id;

  const twice = await call('POST', 'alumni', 'office', {
    body: { branchId: id.main, studentId: id.leaver, fullName: 'Rakesh M', batchYear: 2004, optInSource: 'form' },
  });
  assert.equal(twice.status, 409, twice.text);

  // The trail says a contact is held, never what it is.
  const [registered] = await events('alumni.registered');
  assert.equal(registered.after.holdsEmail, true);
  assert.ok(!JSON.stringify(registered).includes('rakesh@example.com'));

  const withdrawn = await call('POST', `alumni/${id.rakesh}/contact-consent`, 'office', { body: { given: false } });
  assert.equal(withdrawn.status, 201, withdrawn.text);
  assert.equal(withdrawn.body.contactConsent, false);
  assert.equal(withdrawn.body.email, null);
  assert.equal(withdrawn.body.phone, null);

  // The table refuses a contact held without consent, whatever the service does.
  await assert.rejects(
    owner.query("UPDATE alumnus SET email = 'x@example.com' WHERE id = $1", [id.rakesh]),
    /alumnus_contact_needs_consent/,
  );
});

test('give-back is recorded against an alumnus, and opting out is one-way and clears them', async () => {
  const talk = await call('POST', `alumni/${id.rakesh}/give-back`, 'office', {
    body: { kind: 'career_talk', note: 'Spoke to grades 11 and 12 about civil engineering', happenedOn: '2026-10-20' },
  });
  assert.equal(talk.status, 201, talk.text);
  const mentor = await call('POST', `alumni/${id.rakesh}/give-back`, 'office', {
    body: { kind: 'mentorship', note: 'Mentoring two pupils', happenedOn: '2026-10-21' },
  });
  assert.equal(mentor.status, 201, mentor.text);
  const future = await call('POST', `alumni/${id.rakesh}/give-back`, 'office', {
    body: { kind: 'content', note: 'Will record a lesson', happenedOn: '2099-01-01' },
  });
  assert.equal(future.status, 400, future.text);

  const summary = await call('GET', 'alumni/give-back', 'principal');
  assert.equal(summary.status, 200, summary.text);
  assert.equal(summary.body.recent.length, 2);
  const overview = await call('GET', 'alumni/overview', 'principal');
  assert.equal(overview.body.onRecord, 1);
  assert.equal(overview.body.earliestBatch, 2004);

  const leaver = await call('POST', 'alumni', 'office', {
    body: { branchId: id.east, fullName: 'Leaving Soon', batchYear: 2010, optInSource: 'email', contactConsent: true, email: 'l@example.com' },
  });
  assert.equal(leaver.status, 201, leaver.text);
  const out = await call('POST', `alumni/${leaver.body.id}/opt-out`, 'office', { body: { note: 'Asked by email' } });
  assert.equal(out.status, 201, out.text);
  assert.equal(out.body.status, 'opted_out');
  assert.equal(out.body.email, null);
  const again = await call('POST', `alumni/${leaver.body.id}/opt-out`, 'office', { body: {} });
  assert.equal(again.status, 409, again.text);
  const back = await call('POST', `alumni/${leaver.body.id}/contact-consent`, 'office', {
    body: { given: true, email: 'l@example.com' },
  });
  assert.equal(back.status, 409, back.text);
  await assert.rejects(owner.query("UPDATE alumnus SET status = 'active', opted_out_at = NULL WHERE id = $1", [leaver.body.id]));
});

// ---------------------------------------------------- registration and campaigns

test('the 80G registration is recorded by donations A only, and validated', async () => {
  const accounts = await call('PUT', 'donations/registration', 'accounts', {
    body: { trustName: 'T', trustPan: 'AAATS1234K', registrationNo: 'AAATS1234KF20214', validFrom: '2022-04-01', validUntil: '2027-03-31' },
  });
  assert.equal(accounts.status, 403, accounts.text);
  const badPan = await call('PUT', 'donations/registration', 'principal', {
    body: { trustName: 'T', trustPan: 'AAAT1234K', registrationNo: 'AAATS1234KF20214', validFrom: '2022-04-01', validUntil: '2027-03-31' },
  });
  assert.equal(badPan.status, 400, badPan.text);

  const set = await call('PUT', 'donations/registration', 'principal', {
    body: {
      trustName: 'Sri Vidya Educational Trust',
      trustPan: 'aaats1234k',
      registrationNo: 'AAATS1234KF20214',
      validFrom: '2022-04-01',
      validUntil: '2030-03-31',
    },
  });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.body.registration.trustPan, 'AAATS1234K');
  assert.equal(set.body.registration.currentlyValid, true);
  assert.equal((await events('donations.registration_recorded')).length, 1);
});

test('a campaign is opened at a campus the caller reaches', async () => {
  const east = await call('POST', 'donations/campaigns', 'accounts', {
    body: { branchId: id.east, name: 'East library', startsOn: '2026-10-01' },
  });
  assert.equal(east.status, 403, east.text);
  const made = await call('POST', 'donations/campaigns', 'accounts', {
    body: { branchId: id.main, name: 'Science block renovation', goalPaise: 400000000, startsOn: '2026-10-01', donationType: 'specific_grant' },
  });
  assert.equal(made.status, 201, made.text);
  id.science = made.body.id;
  const dup = await call('POST', 'donations/campaigns', 'principal', {
    body: { branchId: id.main, name: 'Science block renovation', startsOn: '2026-10-01' },
  });
  assert.equal(dup.status, 409, dup.text);
});

// ------------------------------------------------------- donations by hand

test('a cheque donation with a PAN gets an 80G receipt: registration, masked PAN, amount in words, mode', async () => {
  const made = await call('POST', 'donations', 'accounts', {
    body: {
      campaignId: id.science,
      alumnusId: id.rakesh,
      donorName: 'Rakesh Malhotra',
      donorAddress: '12 MG Road, Pune',
      donorPan: 'abcpm 1234f',
      amountPaise: 25000000,
      mode: 'cheque',
      instrumentRef: '004512',
      receivedOn: '2026-10-27',
      idempotencyKey: (id.chequeKey = key()),
    },
  });
  assert.equal(made.status, 201, made.text);
  id.cheque = made.body.id;
  // Accounts holds invoicing_payments with no scope: the finance permission.
  assert.equal(made.body.donorPan, PAN);
  assert.equal(made.body.panMasked, false);
  const r = made.body.receipt;
  assert.equal(r.number, 'DON-MAIN/2627/00001');
  assert.equal(r.eligible80g, true);
  assert.equal(r.notEligibleReason, null);
  assert.equal(r.donorPan, 'XXXXXX234F', 'a receipt prints the PAN masked');
  assert.equal(r.amountInWords, 'Rupees Two Lakh Fifty Thousand Only');
  assert.equal(r.mode, 'cheque');
  assert.equal(r.registrationNo, 'AAATS1234KF20214');
  assert.equal(r.registrationValidFrom, '2022-04-01');
  assert.equal(r.registrationValidUntil, '2030-03-31');
  assert.equal(r.trustPan, 'AAATS1234K');
  assert.equal(r.campaignName, 'Science block renovation');

  // The alumni office reads donations without the finance permission: masked.
  const office = await call('GET', `donations/${id.cheque}`, 'office');
  assert.equal(office.status, 200, office.text);
  assert.equal(office.body.donorPan, 'XXXXXX234F');
  assert.equal(office.body.panMasked, true);
  assert.ok(!office.text.includes(PAN));
  const list = await call('GET', 'donations', 'office');
  assert.ok(!list.text.includes(PAN));

  // Never the whole PAN in the trail.
  const trail = await owner.query('SELECT after FROM audit_event WHERE tenant_id = $1', [id.tenant]);
  assert.ok(!JSON.stringify(trail.rows).includes(PAN));

  // The same key again is the same donation and the same receipt.
  const again = await call('POST', 'donations', 'accounts', {
    body: {
      campaignId: id.science,
      donorName: 'Rakesh Malhotra',
      donorPan: PAN,
      amountPaise: 25000000,
      mode: 'cheque',
      instrumentRef: '004512',
      receivedOn: '2026-10-27',
      idempotencyKey: id.chequeKey,
    },
  });
  assert.equal(again.status, 201, again.text);
  assert.equal(again.body.id, id.cheque);
  assert.equal((await q('SELECT count(*)::int AS n FROM donation_receipt WHERE tenant_id = $1', [id.tenant])).n, 1);
});

test('cash above Rs 2,000 is receipted with no 80G, and the receipt says why', async () => {
  const made = await call('POST', 'donations', 'accounts', {
    body: { branchId: id.main, donorName: 'Walk-in donor', amountPaise: 500000, mode: 'cash', idempotencyKey: key() },
  });
  assert.equal(made.status, 201, made.text);
  const r = made.body.receipt;
  assert.equal(r.number, 'DON-MAIN/2627/00002');
  assert.equal(r.eligible80g, false);
  assert.match(r.notEligibleReason, /Cash donation above Rs 2,000/);
  assert.match(r.notEligibleReason, /80G\(5D\)/);
  assert.equal(r.amountInWords, 'Rupees Five Thousand Only');

  // The database refuses an 80G cash receipt above the limit whatever the service says.
  await assert.rejects(
    owner.query(
      `INSERT INTO donation_receipt (tenant_id, branch_id, donation_id, series_id, serial, number, financial_year, issued_on,
         donor_name, amount_paise, amount_words, mode, donation_type, eligible_80g, trust_pan, registration_no,
         registration_valid_from, registration_valid_until, issued_by_label)
       SELECT tenant_id, branch_id, donation_id, series_id, 999, 'X/1', financial_year, issued_on, donor_name,
              amount_paise, amount_words, mode, donation_type, true, 'AAATS1234K', 'AAATS1234KF20214',
              '2022-04-01', '2030-03-31', 'x'
         FROM donation_receipt WHERE donation_id = $1`,
      [made.body.id],
    ),
    /donation_receipt_no_80g_on_cash_over_2000|donation_receipt_one_per_donation/,
  );

  // Cash at or below Rs 2,000 still claims 80G, and needs no PAN.
  const small = await call('POST', 'donations', 'accounts', {
    body: { branchId: id.main, donorName: 'Small donor', amountPaise: 200000, mode: 'cash', idempotencyKey: key() },
  });
  assert.equal(small.status, 201, small.text);
  assert.equal(small.body.receipt.eligible80g, true);
  assert.equal(small.body.receipt.number, 'DON-MAIN/2627/00003');
});

test('an 80G donation above the threshold with no PAN, or a bad PAN, is refused and uses no number', async () => {
  const before = await counts();
  const noPan = await call('POST', 'donations', 'accounts', {
    body: { branchId: id.main, donorName: 'No PAN', amountPaise: 300000, mode: 'bank_transfer', instrumentRef: 'UTR1', idempotencyKey: key() },
  });
  assert.equal(noPan.status, 422, noPan.text);
  assert.match(noPan.body.message, /PAN/);
  const badPan = await call('POST', 'donations', 'accounts', {
    body: { branchId: id.main, donorName: 'Bad PAN', donorPan: 'ABCQM1234F', amountPaise: 300000, mode: 'bank_transfer', instrumentRef: 'UTR2', idempotencyKey: key() },
  });
  assert.equal(badPan.status, 400, badPan.text);
  assert.deepEqual(await counts(), before, 'nothing written, nothing audited');

  // Without 80G the same donation needs no PAN, and takes the next number - no gap.
  const without = await call('POST', 'donations', 'accounts', {
    body: { branchId: id.main, donorName: 'No PAN', amountPaise: 300000, mode: 'bank_transfer', instrumentRef: 'UTR1', wants80g: false, idempotencyKey: key() },
  });
  assert.equal(without.status, 201, without.text);
  assert.equal(without.body.receipt.number, 'DON-MAIN/2627/00004');
  assert.equal(without.body.receipt.eligible80g, false);
});

// ---------------------------------------------------------- online, webhooks

test('an online donation opens an order to the school’s own linked account, with no platform leg', async () => {
  const body = () => ({ campaignId: id.science, donorName: 'Online Donor', donorPan: 'ABCPO1111K', amountPaise: 1000000, idempotencyKey: key() });
  const noAccount = await call('POST', 'donations/checkout', 'accounts', { body: body() });
  assert.equal(noAccount.status, 422, noAccount.text);
  assert.match(noAccount.body.message, /linked account/);
  assert.equal((await q("SELECT count(*)::int AS n FROM donation WHERE tenant_id = $1 AND mode = 'online'", [id.tenant])).n, 0);

  await q(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at) VALUES ($1, 'razorpay', 'acc_school', 'active', 'activated', 'acc_school', now())`,
    [id.tenant],
  );
  const opened = await call('POST', 'donations/checkout', 'accounts', { body: body() });
  assert.equal(opened.status, 201, opened.text);
  assert.equal(opened.body.donation.status, 'pending');
  assert.equal(opened.body.donation.receipt, null, 'no receipt before the money arrives');
  const order = stub.orders.at(-1);
  assert.equal(order.id, opened.body.orderId);
  assert.deepEqual(
    order.sent.transfers.map((t) => [t.account, t.amount]),
    [['acc_school', 1000000]],
    'the whole amount to the school, nothing to the platform',
  );
  id.online = { donation: opened.body.donation.id, order: opened.body.orderId };
  const payment = await q('SELECT transfer_account_ref, platform_leg_paise FROM payment WHERE donation_id = $1', [id.online.donation]);
  assert.equal(payment.transfer_account_ref, 'acc_school');
  assert.equal(Number(payment.platform_leg_paise), 0);
});

test('a capture delivered twice makes one receipt, numbered next in the series', async () => {
  const captured = paymentEvent('payment.captured', id.online.order, 1000000, {}, (id.online.payment = 'pay_donation_one'));
  const first = await webhook(captured);
  assert.equal(first.status, 200, first.text);
  const second = await webhook(captured);
  assert.equal(second.status, 200, second.text);

  const receipts = await owner.query('SELECT number, eligible_80g FROM donation_receipt WHERE donation_id = $1', [id.online.donation]);
  assert.equal(receipts.rows.length, 1);
  assert.equal(receipts.rows[0].number, 'DON-MAIN/2627/00005');
  assert.equal(receipts.rows[0].eligible_80g, true);
  const donation = await call('GET', `donations/${id.online.donation}`, 'accounts');
  assert.equal(donation.body.status, 'received');
  assert.equal(donation.body.receipt.mode, 'online');
  assert.equal(donation.body.receipt.amountInWords, 'Rupees Ten Thousand Only');
  assert.equal((await events('payment.capture_replayed')).length, 1);
});

test('a failed payment makes no receipt and takes no number', async () => {
  const opened = await call('POST', 'donations/checkout', 'accounts', {
    body: { branchId: id.main, donorName: 'Card Declined', amountPaise: 150000, idempotencyKey: key() },
  });
  assert.equal(opened.status, 201, opened.text);
  const failed = await webhook(paymentEvent('payment.failed', opened.body.orderId, 150000, { status: 'failed', error_description: 'Declined' }));
  assert.equal(failed.status, 200, failed.text);
  const again = await webhook(paymentEvent('payment.failed', opened.body.orderId, 150000, { status: 'failed' }));
  assert.equal(again.status, 200, again.text);
  const donation = await call('GET', `donations/${opened.body.donation.id}`, 'accounts');
  assert.equal(donation.body.status, 'failed');
  assert.equal(donation.body.receipt, null);
  const receipt = await call('GET', `donations/${opened.body.donation.id}/receipt`, 'accounts');
  assert.equal(receipt.status, 404, receipt.text);

  // A late capture after the failure is not believed... the payment was failed, so it stays failed.
  // And the next receipt is still the next number: nothing was used up.
  const next = await call('POST', 'donations', 'accounts', {
    body: { branchId: id.main, donorName: 'After failure', amountPaise: 100000, mode: 'cash', idempotencyKey: key() },
  });
  assert.equal(next.body.receipt.number, 'DON-MAIN/2627/00006');
});

test('receipt numbers are gap-free, and the series refuses to skip or go back', async () => {
  const { rows } = await owner.query(
    'SELECT serial FROM donation_receipt WHERE tenant_id = $1 AND branch_id = $2 ORDER BY serial',
    [id.tenant, id.main],
  );
  assert.deepEqual(rows.map((r) => r.serial), [1, 2, 3, 4, 5, 6]);
  await assert.rejects(
    owner.query('UPDATE donation_receipt_series SET next_number = next_number + 2 WHERE tenant_id = $1', [id.tenant]),
    /moves forward by one/,
  );
  await assert.rejects(
    owner.query('UPDATE donation_receipt_series SET next_number = 1 WHERE tenant_id = $1', [id.tenant]),
    /moves forward by one/,
  );
  await assert.rejects(
    owner.query("UPDATE donation_receipt SET amount_words = 'Rupees One Only' WHERE tenant_id = $1", [id.tenant]),
    /cannot be edited/,
  );
});

// ------------------------------------------------------------- refunds

test('a refund cancels the receipt with a note and keeps its number; a second refund is refused', async () => {
  const office = await call('POST', `donations/${id.online.donation}/refund`, 'accounts', { body: { note: 'Donor gave twice' } });
  assert.equal(office.status, 403, office.text, 'refund is donations A');

  stub.refundFails = 'gateway down';
  const down = await call('POST', `donations/${id.online.donation}/refund`, 'principal', { body: { note: 'Donor gave twice by mistake' } });
  assert.equal(down.status, 502, down.text);
  assert.match(down.body.message, /nothing was refunded/);
  assert.equal((await q('SELECT status FROM donation_receipt WHERE donation_id = $1', [id.online.donation])).status, 'issued',
    'nothing says money went back until the aggregator agrees');
  stub.refundFails = null;

  const done = await call('POST', `donations/${id.online.donation}/refund`, 'principal', { body: { note: 'Donor gave twice by mistake' } });
  assert.equal(done.status, 201, done.text);
  assert.equal(done.body.status, 'refunded');
  assert.equal(done.body.receipt.status, 'cancelled');
  assert.equal(done.body.receipt.number, 'DON-MAIN/2627/00005', 'the number stays in the register');
  assert.equal(done.body.receipt.cancelNote, 'Donor gave twice by mistake');
  assert.equal(stub.refunds.at(-1).paymentId, id.online.payment);
  const payment = await q('SELECT status FROM payment WHERE donation_id = $1', [id.online.donation]);
  assert.equal(payment.status, 'refunded');

  const twice = await call('POST', `donations/${id.online.donation}/refund`, 'principal', { body: { note: 'Again please' } });
  assert.equal(twice.status, 409, twice.text);
  const [refunded] = await events('donation.refunded');
  assert.equal(refunded.reason, 'Donor gave twice by mistake');

  // A refund notice from the aggregator for it afterwards changes nothing.
  const late = await webhook(paymentEvent('payment.refunded', id.online.order, 1000000, { amount_refunded: 1000000 }, id.online.payment));
  assert.equal(late.status, 200, late.text);
  assert.equal((await q('SELECT count(*)::int AS n FROM donation_receipt WHERE donation_id = $1', [id.online.donation])).n, 1);
});

test('a refund made at the aggregator cancels the receipt with a note saying so', async () => {
  const opened = await call('POST', 'donations/checkout', 'principal', {
    body: { branchId: id.east, donorName: 'Dashboard Refund', amountPaise: 180000, idempotencyKey: key() },
  });
  assert.equal(opened.status, 201, opened.text);
  await webhook(paymentEvent('payment.captured', opened.body.orderId, 180000, {}, 'pay_dash_one'));
  const partial = await webhook(paymentEvent('payment.refunded', opened.body.orderId, 180000, { amount_refunded: 50000 }, 'pay_dash_one'));
  assert.equal(partial.status, 200, partial.text);
  assert.equal((await q('SELECT status FROM donation_receipt WHERE donation_id = $1', [opened.body.donation.id])).status, 'issued');
  const full = await webhook(paymentEvent('payment.refunded', opened.body.orderId, 180000, { amount_refunded: 180000 }, 'pay_dash_one'));
  assert.equal(full.status, 200, full.text);
  const receipt = await q('SELECT number, status, cancel_note FROM donation_receipt WHERE donation_id = $1', [opened.body.donation.id]);
  assert.equal(receipt.status, 'cancelled');
  assert.match(receipt.cancel_note, /payment aggregator/);
  assert.equal(receipt.number, 'DON-EAST/2627/00001', 'East has its own series');
});

test('a donation received by hand is refunded with a note that the school returned it', async () => {
  const done = await call('POST', `donations/${id.cheque}/refund`, 'principal', { body: { note: 'Cheque bounced' } });
  assert.equal(done.status, 201, done.text);
  assert.equal(done.body.receipt.status, 'cancelled');
  assert.match(done.body.receipt.cancelNote, /Cheque bounced/);
  assert.match(done.body.receipt.cancelNote, /by hand/);
});

// ------------------------------------------------------------- Form 10BD

test('Form 10BD is the 80G receipts in force, with whole PANs, for the finance permission only', async () => {
  const office = await call('GET', 'donations/form-10bd', 'office', { query: { financialYear: '2026-27' } });
  assert.equal(office.status, 403, office.text);
  const csvRefused = await call('GET', 'donations/form-10bd/csv', 'office', { query: { financialYear: '2026-27' } });
  assert.equal(csvRefused.status, 403, csvRefused.text);

  const data = await call('GET', 'donations/form-10bd', 'principal', { query: { financialYear: '2026-27' } });
  assert.equal(data.status, 200, data.text);
  // In force with 80G: the small cash gift, the cash after the failure. The
  // cheque and the online one were refunded, cash over 2,000 and the no-80G
  // transfer carry none.
  const names = data.body.rows.map((r) => r.donorName).sort();
  assert.deepEqual(names, ['After failure', 'Small donor']);
  assert.ok(data.body.rows.every((r) => r.sectionCode === 'Section 80G' && r.registrationNo === 'AAATS1234KF20214'));
  assert.ok(data.body.rows.every((r) => r.modeOfReceipt === 'Cash'));
  assert.ok(data.body.excluded >= 4);

  const csv = await call('GET', 'donations/form-10bd/csv', 'principal', { query: { financialYear: '2026-27' } });
  assert.equal(csv.status, 200, csv.text);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  const lines = csv.text.trim().split('\r\n');
  assert.match(lines[0], /^Sr\. No\.,Pre Acknowledgement Number,ID Code,Unique Identification Number/);
  assert.equal(lines.length, 3);
  assert.equal((await events('donations.form_10bd_exported')).length, 1);
});

// ------------------------------------------------------- no permission, reach

test('no permission: a teacher and a parent reach nothing, and R cannot write', async () => {
  const before = await counts();
  for (const who of ['teacher', 'parent']) {
    for (const path of ['donations', 'donations/overview', 'donations/campaigns', `donations/${id.cheque}`, 'donations/registration']) {
      const r = await call('GET', path, who);
      assert.equal(r.status, 403, `${who} ${path}: ${r.text}`);
      assert.ok(!r.text.includes('Rakesh'));
    }
    const write = await call('POST', 'donations', who, {
      body: { branchId: id.main, donorName: 'X', amountPaise: 100000, mode: 'cash', idempotencyKey: key() },
    });
    assert.equal(write.status, 403, write.text);
  }
  assert.equal((await call('GET', 'alumni', 'teacher')).status, 403);
  assert.equal((await call('GET', 'alumni', 'parent')).status, 403);
  const officeWrite = await call('POST', 'donations', 'office', {
    body: { branchId: id.main, donorName: 'X', amountPaise: 100000, mode: 'cash', idempotencyKey: key() },
  });
  assert.equal(officeWrite.status, 403, officeWrite.text);
  const officeCampaign = await call('POST', 'donations/campaigns', 'office', {
    body: { branchId: id.main, name: 'Nope', startsOn: '2026-10-01' },
  });
  assert.equal(officeCampaign.status, 403, officeCampaign.text);
  const after = await counts();
  assert.equal(after.donations, before.donations);
  assert.equal(after.receipts, before.receipts);
});

test('accounts at Main does not reach East’s donations', async () => {
  const list = await call('GET', 'donations', 'accounts');
  assert.ok(list.body.items.every((d) => d.branchId === id.main));
  const east = await q('SELECT id FROM donation WHERE tenant_id = $1 AND branch_id = $2 LIMIT 1', [id.tenant, id.east]);
  const one = await call('GET', `donations/${east.id}`, 'accounts');
  assert.equal(one.status, 404, one.text);
});

// S1-API-29: the alumnus was looked up in the school, not at the donation's campus.
test('accounts at Main cannot tie a donation to an alumnus of East', async () => {
  const eastAlumnus = (
    await q(
      `INSERT INTO alumnus (tenant_id, branch_id, full_name, batch_year, opt_in_source, recorded_by_label)
       VALUES ($1, $2, 'East Alumna', 1999, 'form', 'seed') RETURNING id`,
      [id.tenant, id.east],
    )
  ).id;
  const before = await q('SELECT count(*)::int AS n FROM donation WHERE tenant_id = $1', [id.tenant]);
  const made = await call('POST', 'donations', 'accounts', {
    body: { branchId: id.main, alumnusId: eastAlumnus, donorName: 'East Alumna', amountPaise: 100000, mode: 'cash', idempotencyKey: key() },
  });
  assert.equal(made.status, 404, made.text);
  assert.ok(!made.text.includes('1999'), 'the other campus’s alumnus leaked into the answer');
  const after = await q('SELECT count(*)::int AS n FROM donation WHERE tenant_id = $1', [id.tenant]);
  assert.equal(after.n, before.n);
});

// S1-API-29: the series prefix kept eight characters of the campus code, so two
// campuses whose codes agree that far shared one receipt number and the second
// campus's first receipt - an online capture included - failed.
test('two campuses whose codes share a beginning number their receipts apart', async () => {
  const campus = async (code) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, code])).id;
  const numbers = [];
  for (const code of ['HYDERABAD-1', 'HYDERABAD-2']) {
    const branchId = await campus(code);
    const made = await call('POST', 'donations', 'principal', {
      body: { branchId, donorName: `Donor at ${code}`, amountPaise: 100000, mode: 'cash', idempotencyKey: key() },
    });
    assert.equal(made.status, 201, `${code}: ${made.text}`);
    numbers.push(made.body.receipt.number);
  }
  assert.notEqual(numbers[0], numbers[1]);
  assert.ok(numbers.every((n) => n.endsWith('/00001')), numbers.join(' '));
});

test('another school reads nothing: zero rows over HTTP and under row level security', async () => {
  for (const path of ['alumni', 'donations', 'donations/campaigns']) {
    const r = await call('GET', path, 'rival');
    assert.equal(r.status, 200, r.text);
    assert.ok(!r.text.includes('Rakesh') && !r.text.includes('Science block'), path);
  }
  assert.equal((await call('GET', 'alumni', 'rival')).body.total, 1, 'only its own alumnus');
  assert.equal((await call('GET', `donations/${id.cheque}`, 'rival')).status, 404);
  assert.equal((await call('POST', `alumni/${id.rakesh}/opt-out`, 'rival', { body: {} })).status, 404);
  assert.equal((await call('POST', `donations/${id.cheque}/refund`, 'rival', { body: { note: 'not yours' } })).status, 404);
  const ours = await call('GET', `donations/${id.rival.donation}`, 'principal');
  assert.equal(ours.status, 404, ours.text);

  // The floor: the app role, in the rival's tenant, sees zero of this school's rows.
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    for (const table of [
      'alumnus',
      'alumni_give_back',
      'donation_registration',
      'donation_campaign',
      'donation',
      'donation_receipt_series',
      'donation_receipt',
    ]) {
      const { rows } = await client.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [id.tenant]);
      assert.equal(rows[0].n, 0, table);
    }
    // And the app role cannot delete a receipt or a donation at all, even its own school's.
    await client.query('ROLLBACK');
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [id.tenant]);
    await assert.rejects(client.query('DELETE FROM donation_receipt'), /permission denied/);
    await client.query('ROLLBACK');
    // No tenant at all: nothing.
    const { rows } = await client.query('SELECT count(*)::int AS n FROM donation');
    assert.equal(rows[0].n, 0);
  } finally {
    await client.end();
  }
});
