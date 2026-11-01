import test from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';

/*
 * Firebase sign-in (ADR-0030): what a Firebase ID token must be before the
 * API believes it. Signed here with a key of our own standing in for Google's,
 * so the test needs no network and no Firebase project.
 */
const { verifyFirebaseToken, firebaseProject } = await import('../dist/auth/firebase.js');

const PROJECT = 'campus-os-test';
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
const keys = createLocalJWKSet({ keys: [jwk] });

async function token(claims = {}, { project = PROJECT, expiresIn = '1h', key = privateKey } = {}) {
  return new SignJWT({ firebase: { sign_in_provider: 'phone' }, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(`https://securetoken.google.com/${project}`)
    .setAudience(project)
    .setSubject('firebase-uid-1')
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key);
}

test('a phone Firebase verified is the identity', async () => {
  const who = await verifyFirebaseToken(await token({ phone_number: '+919000200097' }), PROJECT, keys);
  assert.deepEqual(who, { uid: 'firebase-uid-1', phone: '+919000200097', email: null, provider: 'phone' });
});

test('a verified Google email is the identity, lower-cased', async () => {
  const who = await verifyFirebaseToken(
    await token({ email: 'Priya.Rao@Greenwood.example', email_verified: true, firebase: { sign_in_provider: 'google.com' } }),
    PROJECT,
    keys,
  );
  assert.equal(who.email, 'priya.rao@greenwood.example');
  assert.equal(who.provider, 'google.com');
});

test('an unverified email proves nothing', async () => {
  assert.equal(await verifyFirebaseToken(await token({ email: 'a@b.example', email_verified: false }), PROJECT, keys), null);
});

test('another project, an expired token or a forged signature is refused', async () => {
  assert.equal(await verifyFirebaseToken(await token({ phone_number: '+91900' }, { project: 'someone-else' }), PROJECT, keys), null);
  assert.equal(await verifyFirebaseToken(await token({ phone_number: '+91900' }, { expiresIn: '-1m' }), PROJECT, keys), null);
  const { privateKey: stranger } = await generateKeyPair('RS256');
  assert.equal(await verifyFirebaseToken(await token({ phone_number: '+91900' }, { key: stranger }), PROJECT, keys), null);
  assert.equal(await verifyFirebaseToken('not.a.token', PROJECT, keys), null);
});

test('Firebase is off until a project is named', () => {
  assert.equal(firebaseProject({}), null);
  assert.equal(firebaseProject({ FIREBASE_PROJECT_ID: ' campus-os-64417 ' }), 'campus-os-64417');
});
