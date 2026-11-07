import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A seller signs themselves up (S4-API-48). Mostly refusals: a public route
 * that writes into the platform tenant must give a stranger a vendor in KYC
 * draft and nothing else.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const PROJECT = 'vendor-signup-test';

const dbName = `campus_os_vsu_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const OPERATOR_PHONE = '+919800000001';
let owner;
let app;
let base;
let LoggingOtpSender;
let privateKey;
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
  process.env.TRUST_PROXY_HOPS = '1';
  process.env.FIREBASE_PROJECT_ID = PROJECT;
  process.env.AUTHZ_MATRIX = join(REPO, 'authz', 'default-matrix.json');
  process.env.PLATFORM_PRESET = join(REPO, 'authz', 'platform-preset.json');

  const { applyPlatformPreset, readPlatformPreset } = await import('../dist/authz/platform-preset.js');
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")
  ).rows[0].id;
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform')", [id.platform]);
  await owner.query('BEGIN');
  await applyPlatformPreset(owner, id.platform, readPlatformPreset());
  await owner.query('COMMIT');
  id.operator = (
    await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, phone, status) VALUES ($1, 'An Operator', 'ops@campusos.example', $2, 'active') RETURNING id",
      [id.platform, OPERATOR_PHONE],
    )
  ).rows[0].id;
  await owner.query(
    "INSERT INTO role_grant (tenant_id, user_id, role_id) SELECT $1, $2, id FROM role WHERE tenant_id = $1 AND key = 'platform_operator'",
    [id.platform, id.operator],
  );

  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  app.get(authMod.FirebaseVerifier, { strict: false }).keys = createLocalJWKSet({ keys: [jwk] });
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function call(method, path, body, accessToken) {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      // A fresh address each call: the route's limit by address is not what these test.
      'x-forwarded-for': `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const details = (businessName = 'Threadline Uniforms') => ({
  businessName,
  fullName: 'Asha Rao',
  categories: ['uniforms'],
  acceptTerms: true,
});

async function codeFor(phone) {
  const sent = await call('POST', 'vendor/sign-up/otp', { phone });
  assert.equal(sent.status, 202, JSON.stringify(sent.body));
  return LoggingOtpSender.lastCodeFor(phone);
}

async function byPhone(phone, businessName) {
  return call('POST', 'vendor/sign-up', { ...details(businessName), phone, code: await codeFor(phone) });
}

const firebaseToken = (claims) =>
  new SignJWT({ firebase: { sign_in_provider: 'google.com' }, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(`https://securetoken.google.com/${PROJECT}`)
    .setAudience(PROJECT)
    .setSubject(`uid-${randomUUID()}`)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(privateKey);

const count = async (sql, params = []) => Number((await owner.query(sql, params)).rows[0].count);

test('a phone code opens a vendor in KYC draft, audited, and signs the seller in', async () => {
  const made = await byPhone('+919811111111', 'Asha Uniforms');
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.created, true);

  const kyc = await call('GET', 'vendor/kyc', undefined, made.body.accessToken);
  assert.equal(kyc.status, 200, JSON.stringify(kyc.body));
  assert.equal(kyc.body.displayName, 'Asha Uniforms');
  assert.equal(kyc.body.kycState, 'draft');

  const { rows } = await owner.query("SELECT id FROM vendor WHERE display_name = 'Asha Uniforms'");
  assert.equal(rows.length, 1);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'vendor.signed_up' AND entity_id = $1", [rows[0].id]), 1);
  // The only role a stranger can be given.
  const roles = await owner.query(
    `SELECT r.key FROM role_grant g JOIN role r ON r.id = g.role_id
       JOIN app_user u ON u.id = g.user_id WHERE u.phone = '+919811111111'`,
  );
  assert.deepEqual(roles.rows.map((r) => r.key), ['vendor']);
});

test('signing up again signs in: one seller, one vendor, and nothing is overwritten', async () => {
  const phone = '+919811111112';
  assert.equal((await byPhone(phone, 'First Name')).body.created, true);
  const again = await byPhone(phone, 'Second Name');
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.equal(again.body.created, false);
  assert.equal(await count('SELECT count(*) FROM vendor WHERE contact_phone = $1', [phone]), 1);
  assert.equal(await count("SELECT count(*) FROM vendor WHERE display_name = 'Second Name'"), 0);
});

test('a wrong code opens nothing', async () => {
  const phone = '+919811111113';
  await codeFor(phone);
  const wrong = await call('POST', 'vendor/sign-up', { ...details('Nope'), phone, code: '000000' });
  assert.equal(wrong.status, 401);
  assert.equal(await count("SELECT count(*) FROM vendor WHERE display_name = 'Nope'"), 0);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [phone]), 0);
});

test('a code is spent once', async () => {
  const phone = '+919811111114';
  const code = await codeFor(phone);
  assert.equal((await call('POST', 'vendor/sign-up', { ...details('Once'), phone, code })).status, 201);
  assert.equal((await call('POST', 'vendor/sign-up', { ...details('Twice'), phone, code })).status, 401);
});

test('the terms, the categories and exactly one proof are required', async () => {
  const phone = '+919811111115';
  const code = await codeFor(phone);
  for (const body of [
    { ...details(), phone, code, acceptTerms: false },
    { ...details(), phone, code, categories: [] },
    { ...details(), phone, code, categories: ['weapons'] },
    { ...details(), businessName: '   ', phone, code },
    { ...details() },
    { ...details(), phone, code, firebaseIdToken: 'x' },
  ]) {
    assert.equal((await call('POST', 'vendor/sign-up', body)).status, 400, JSON.stringify(body));
  }
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [phone]), 0);
});

test('an operator cannot open a shop, and gets no vendor role for trying', async () => {
  const refused = await byPhone(OPERATOR_PHONE, 'Inside Job');
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.equal(refused.body.reason, 'account_taken');
  assert.equal(await count("SELECT count(*) FROM vendor WHERE display_name = 'Inside Job'"), 0);
  assert.equal(await count('SELECT count(*) FROM vendor_user WHERE user_id = $1', [id.operator]), 0);
  assert.equal(
    await count("SELECT count(*) FROM role_grant g JOIN role r ON r.id = g.role_id WHERE g.user_id = $1 AND r.key = 'vendor'", [id.operator]),
    0,
  );
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'vendor.sign_up_refused' AND entity_id = $1", [id.operator]), 1);
});

test('a seller whose link was revoked cannot come back by signing up', async () => {
  const phone = '+919811111116';
  assert.equal((await byPhone(phone, 'Revoked Shop')).status, 201);
  await owner.query('UPDATE vendor_user SET revoked_at = now() WHERE user_id = (SELECT id FROM app_user WHERE phone = $1)', [phone]);
  const back = await byPhone(phone, 'Back Again');
  assert.equal(back.status, 409, JSON.stringify(back.body));
  assert.equal(await count("SELECT count(*) FROM vendor WHERE display_name = 'Back Again'"), 0);
});

test('a closed account stays closed', async () => {
  const phone = '+919811111117';
  assert.equal((await byPhone(phone, 'Closed Shop')).status, 201);
  await owner.query("UPDATE app_user SET status = 'disabled' WHERE phone = $1", [phone]);
  const back = await byPhone(phone, 'Closed Again');
  assert.equal(back.status, 403, JSON.stringify(back.body));
  assert.equal(back.body.reason, 'disabled');
});

test('a verified Google email signs up; an unverified one is refused', async () => {
  const made = await call('POST', 'vendor/sign-up', {
    ...details('Google Shop'),
    firebaseIdToken: await firebaseToken({ email: 'Seller@Shop.example', email_verified: true }),
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(await count("SELECT count(*) FROM app_user WHERE email = 'seller@shop.example'"), 1);

  const unverified = await call('POST', 'vendor/sign-up', {
    ...details('Unverified Shop'),
    firebaseIdToken: await firebaseToken({ email: 'typed@shop.example', email_verified: false }),
  });
  assert.equal(unverified.status, 401, JSON.stringify(unverified.body));
  assert.equal(unverified.body.reason, 'firebase_token');
  assert.equal(await count("SELECT count(*) FROM vendor WHERE display_name = 'Unverified Shop'"), 0);
});

test('an operator cannot get in by proving their email either', async () => {
  const refused = await call('POST', 'vendor/sign-up', {
    ...details('Inside Email'),
    firebaseIdToken: await firebaseToken({ email: 'ops@campusos.example', email_verified: true }),
  });
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
});

test('a proof naming two people matches neither', async () => {
  const phone = '+919811111118';
  assert.equal((await byPhone(phone, 'Phone Person')).status, 201);
  await call('POST', 'vendor/sign-up', {
    ...details('Email Person'),
    firebaseIdToken: await firebaseToken({ email: 'email.person@shop.example', email_verified: true }),
  });
  const both = await call('POST', 'vendor/sign-up', {
    ...details('Merged'),
    firebaseIdToken: await firebaseToken({ email: 'email.person@shop.example', email_verified: true, phone_number: phone }),
  });
  assert.equal(both.status, 409, JSON.stringify(both.body));
  assert.equal(await count("SELECT count(*) FROM vendor WHERE display_name = 'Merged'"), 0);
});

test('a new seller reads only their own vendor, and holds nothing of the platform', async () => {
  const a = await byPhone('+919811111119', 'Shop A');
  const b = await byPhone('+919811111120', 'Shop B');
  assert.equal((await call('GET', 'vendor/kyc', undefined, a.body.accessToken)).body.displayName, 'Shop A');
  assert.equal((await call('GET', 'vendor/kyc', undefined, b.body.accessToken)).body.displayName, 'Shop B');
  const sku = await owner.query(
    `INSERT INTO vendor_sku (tenant_id, branch_id, vendor_id, sku_code, name, category, hsn, unit_price_paise, gst_rate_bp)
     SELECT v.tenant_id, v.branch_id, v.id, 'A-1', 'A shirt', 'uniforms', '6205', 50000, 500 FROM vendor v WHERE v.display_name = 'Shop A'
     RETURNING id`,
  );
  const skuId = sku.rows[0].id;
  assert.equal((await call('GET', `vendor/skus/${skuId}`, undefined, a.body.accessToken)).status, 200);
  assert.equal((await call('GET', `vendor/skus/${skuId}`, undefined, b.body.accessToken)).status, 404);
  // No operator route opens for a seller.
  assert.equal((await call('GET', 'platform/vendors', undefined, a.body.accessToken)).status, 403);
});
