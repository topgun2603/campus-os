import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * The signed playback URL, on its own, with no database and no application.
 *
 * This file exists because the grant is the one credential in the product that
 * is not a session token, and every property that makes it safe is arithmetic
 * rather than a query: the signature covers the tenant and the object, the
 * expiry is inside the signed part, and a key naming another school is refused
 * even when the signature is perfect. Those are cheap to assert here and
 * expensive to assert through HTTP, and a unit test that runs in nine
 * milliseconds is one somebody will actually run while changing this.
 *
 * The HTTP behaviour - 404 for every refusal, 206 for a range - is in
 * learning-api.test.mjs against the real routes.
 */
const {
  byteRange,
  playbackTtlSeconds,
  readPlaybackGrant,
  signPlaybackGrant,
  DEFAULT_PLAYBACK_TTL_SECONDS,
  PlaybackNotConfiguredError,
  playbackSecret,
} = await import('../dist/learning/index.js');

const SECRET = 'a perfectly ordinary signing key';
const TENANT = '0199bd5c-1111-7000-8000-000000000001';
const OTHER = '0199bd5c-2222-7000-8000-000000000002';
const ITEM = '0199bd5c-3333-7000-8000-000000000003';
const KEY = `${TENANT}/lms-content/${ITEM}/0199bd5c-4444-7000-8000-000000000004`;

const claim = (over = {}) => ({
  tenantId: TENANT,
  contentItemId: ITEM,
  mediaKey: KEY,
  issuedTo: '0199bd5c-5555-7000-8000-000000000005',
  expiresAt: Math.floor(Date.now() / 1000) + 600,
  ...over,
});

// ------------------------------------------------------------- round trip

test('a grant signed by us reads back as what we signed', () => {
  const given = claim();
  const read = readPlaybackGrant(signPlaybackGrant(given, SECRET), SECRET);
  assert.ok(read.claim, JSON.stringify(read));
  assert.deepEqual(read.claim, given);
});

test('the grant is one URL-safe path segment, because a <video src> is one string', () => {
  const grant = signPlaybackGrant(claim(), SECRET);
  // base64url plus the one separator. A '/' or a '+' in here would be a path
  // that no longer matches the route, and a '=' would need escaping.
  assert.match(grant, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(encodeURIComponent(grant), grant);
});

// ---------------------------------------------------------------- forgery

test('a tampered payload is refused, so a grant cannot be edited into another lesson', () => {
  const grant = signPlaybackGrant(claim(), SECRET);
  const [payload, signature] = grant.split('.');

  // Decode, swap the object key for another school's, re-encode - exactly what
  // somebody with one valid link would try.
  const wire = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  wire.k = `${OTHER}/lms-content/${ITEM}/aaaa`;
  wire.t = OTHER;
  const forged = `${Buffer.from(JSON.stringify(wire), 'utf8').toString('base64url')}.${signature}`;

  assert.deepEqual(readPlaybackGrant(forged, SECRET), { refused: 'signature' });
});

test('a grant signed with another key is refused', () => {
  const grant = signPlaybackGrant(claim(), 'somebody else’s key');
  assert.deepEqual(readPlaybackGrant(grant, SECRET), { refused: 'signature' });
});

test('a signature of the wrong length is refused rather than throwing', () => {
  // timingSafeEqual throws on a length mismatch, which is why the length is
  // checked first. Without that this would be a 500 instead of a 404.
  const [payload] = signPlaybackGrant(claim(), SECRET).split('.');
  assert.deepEqual(readPlaybackGrant(`${payload}.AAAA`, SECRET), { refused: 'signature' });
});

test('something that is not a grant at all is refused rather than throwing', () => {
  for (const nonsense of ['', '.', 'nodot', 'trailing.', '.leading']) {
    const read = readPlaybackGrant(nonsense, SECRET);
    assert.ok(read.refused, `${JSON.stringify(nonsense)} produced ${JSON.stringify(read)}`);
  }
});

// ----------------------------------------------------------------- expiry

test('an expired grant is refused, and the expiry is inside the signed part', () => {
  const grant = signPlaybackGrant(
    claim({ expiresAt: Math.floor(Date.now() / 1000) - 1 }),
    SECRET,
  );
  assert.deepEqual(readPlaybackGrant(grant, SECRET), { refused: 'expired' });
});

test('an expiry cannot be pushed out without breaking the signature', () => {
  const grant = signPlaybackGrant(claim({ expiresAt: 1 }), SECRET);
  const [payload, signature] = grant.split('.');
  const wire = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  wire.e = Math.floor(Date.now() / 1000) + 86_400;
  const extended = `${Buffer.from(JSON.stringify(wire), 'utf8').toString('base64url')}.${signature}`;

  // Not 'expired' - the signature fails first, which is the order that matters:
  // an unverified payload is just a string somebody sent us.
  assert.deepEqual(readPlaybackGrant(extended, SECRET), { refused: 'signature' });
});

test('a grant good at the moment it was minted is refused a second after it lapses', () => {
  const expiresAt = Math.floor(Date.now() / 1000) + 10;
  const grant = signPlaybackGrant(claim({ expiresAt }), SECRET);

  assert.ok(readPlaybackGrant(grant, SECRET, new Date(expiresAt * 1000 - 1000)).claim);
  assert.deepEqual(readPlaybackGrant(grant, SECRET, new Date(expiresAt * 1000 + 1000)), {
    refused: 'expired',
  });
});

// ------------------------------------------------------ the tenant invariant

test('a correctly signed grant whose key names another school is still refused', () => {
  /*
   * The one refusal that is not about an attacker.
   *
   * This is a bug in our own minting code - a handler that put one school's id
   * beside another school's object and signed the pair quite correctly. The
   * signature cannot catch it, because we signed it. A cross-tenant read is the
   * one failure worth a redundant check, and the check is a string split.
   */
  const grant = signPlaybackGrant(
    claim({ mediaKey: `${OTHER}/lms-content/${ITEM}/aaaa` }),
    SECRET,
  );
  assert.deepEqual(readPlaybackGrant(grant, SECRET), { refused: 'key' });
});

test('a key with no tenant prefix at all is refused', () => {
  const grant = signPlaybackGrant(claim({ mediaKey: 'lms-content/whatever' }), SECRET);
  assert.deepEqual(readPlaybackGrant(grant, SECRET), { refused: 'key' });
});

// --------------------------------------------------------------- the secret

test('production refuses to sign without a configured key', () => {
  assert.throws(
    () => playbackSecret({ NODE_ENV: 'production' }),
    PlaybackNotConfiguredError,
    'A signing key that falls back to a constant in the source is not a signing key.',
  );
  assert.equal(playbackSecret({ NODE_ENV: 'production', LMS_PLAYBACK_SECRET: 'x' }), 'x');
});

test('outside production a development key is used, and it is the same one every time', () => {
  // Per-process randomness was the first version: links then stop working
  // across a restart, which behind two instances is a steady trickle of 403s.
  assert.equal(playbackSecret({ NODE_ENV: 'test' }), playbackSecret({ NODE_ENV: 'test' }));
});

// ------------------------------------------------------------------- the TTL

test('the lifetime defaults to ten minutes and is capped at an hour', () => {
  assert.equal(playbackTtlSeconds({}), DEFAULT_PLAYBACK_TTL_SECONDS);
  assert.equal(playbackTtlSeconds({ LMS_PLAYBACK_TTL_SECONDS: '60' }), 60);
  // A link that outlived the permission that minted it by a day is the whole
  // risk of a signed URL, so the ceiling is not the caller's to raise.
  assert.equal(playbackTtlSeconds({ LMS_PLAYBACK_TTL_SECONDS: '86400' }), 3600);
  // Nonsense falls back rather than producing a grant that expires in NaN.
  assert.equal(playbackTtlSeconds({ LMS_PLAYBACK_TTL_SECONDS: 'soon' }), 600);
  assert.equal(playbackTtlSeconds({ LMS_PLAYBACK_TTL_SECONDS: '0' }), 600);
});

// ------------------------------------------------------------------- ranges

test('the range forms a media element actually sends are parsed', () => {
  assert.equal(byteRange(undefined, 1000), null);
  assert.deepEqual(byteRange('bytes=0-499', 1000), { start: 0, end: 499 });
  // Open-ended: "from here to the end", which is what a player sends after a
  // seek.
  assert.deepEqual(byteRange('bytes=500-', 1000), { start: 500, end: 999 });
  // Suffix: the trailing metadata of an MP4, which some players read before
  // they will play anything.
  assert.deepEqual(byteRange('bytes=-200', 1000), { start: 800, end: 999 });
  // Past the end is clamped rather than refused: a player guessing at the tail
  // of a file is not an error.
  assert.deepEqual(byteRange('bytes=900-5000', 1000), { start: 900, end: 999 });
});

test('a range that cannot be satisfied says so, rather than serving the wrong bytes', () => {
  assert.equal(byteRange('bytes=1000-', 1000), 'unsatisfiable');
  assert.equal(byteRange('bytes=500-400', 1000), 'unsatisfiable');
  assert.equal(byteRange('bytes=-0', 1000), 'unsatisfiable');
});

test('a range header we do not understand becomes the whole object, not an error', () => {
  // A multipart range, or a unit we do not serve. 200 with everything is a
  // correct reply to a range we decline to honour; a 416 would stop playback.
  assert.equal(byteRange('bytes=0-10,20-30', 1000), null);
  assert.equal(byteRange('frames=1-2', 1000), null);
  assert.equal(byteRange('bytes=', 1000), null);
});

// ------------------------------------------------------- the signature, as written

test('every single-character change to the signature is refused (S3-API-07)', () => {
  /*
   * Unpadded base64url gives a 32-byte HMAC 43 characters, and the last one
   * carries two bits no byte uses: 'A' and 'B' there decode to the same bytes.
   * The verifier used to decode both sides before comparing, so a grant whose
   * last character had been swapped within such a pair was accepted - which
   * is why the API test that tampers the last character failed about one run
   * in sixteen.
   */
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const grant = signPlaybackGrant(claim({ expiresAt: claim().expiresAt + attempt }), SECRET);
    const dot = grant.lastIndexOf('.');
    const signature = grant.slice(dot + 1);
    const last = signature.length - 1;
    for (const c of ALPHABET) {
      if (c === signature[last]) continue;
      const tampered = `${grant.slice(0, dot + 1)}${signature.slice(0, last)}${c}`;
      const read = readPlaybackGrant(tampered, SECRET);
      assert.deepEqual(read, { refused: 'signature' }, `last character ${signature[last]} -> ${c} was accepted`);
    }
  }
});
