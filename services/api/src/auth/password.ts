import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { ScryptOptions } from 'node:crypto';

// Wrapped by hand rather than with promisify: scrypt is overloaded, and
// promisify resolves to the three-argument form that cannot take options.
function scryptAsync(
  secret: string,
  salt: Buffer,
  keyLength: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(secret, salt, keyLength, options, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

/**
 * scrypt, from node's own crypto module.
 *
 * argon2id is the usual first choice and is a defensible one. It is also a
 * native module that needs prebuilt binaries for every platform this is
 * developed and deployed on, and a password hash is the worst place to
 * discover a build problem. scrypt is memory-hard, accepted by OWASP for
 * password storage, and already here.
 *
 * The parameters are stored in the hash string rather than hardcoded in the
 * verifier, so they can be raised later: an old hash still verifies with the
 * settings it was made under, and is rewritten on the next successful sign-in.
 */
const PARAMS = {
  // 32 MiB and roughly 100ms on a small server. High enough to make offline
  // guessing expensive, low enough that a burst of staff signing in at 8am
  // does not become the bottleneck.
  N: 32768,
  r: 8,
  p: 1,
  keyLength: 32,
  saltLength: 16,
} as const;

// scrypt allocates about 128 * N * r bytes. Node's default limit is lower than
// that, so it has to be raised explicitly or the call fails.
const maxmem = 256 * PARAMS.N * PARAMS.r;

export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(PARAMS.saltLength);
  const derived = await scryptAsync(plain.normalize('NFKC'), salt, PARAMS.keyLength, {
    N: PARAMS.N,
    r: PARAMS.r,
    p: PARAMS.p,
    maxmem,
  });

  return [
    'scrypt',
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString('base64url'),
    derived.toString('base64url'),
  ].join('$');
}

/**
 * Always does the full derivation before comparing, and compares in constant
 * time. Returning early on a malformed hash or a length mismatch would leak,
 * through timing, which accounts exist.
 */
export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4] as string, 'base64url');
  const expected = Buffer.from(parts[5] as string, 'base64url');

  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;

  const derived = await scryptAsync(plain.normalize('NFKC'), salt, expected.length, {
    N,
    r,
    p,
    maxmem: 256 * N * r,
  });

  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/** True when a hash was made with weaker settings than we now use. */
export function needsRehash(stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return true;
  return Number(parts[1]) < PARAMS.N || Number(parts[2]) < PARAMS.r;
}

/**
 * A temporary password, shown once to whoever issued it (opening a school,
 * adding a platform team member, adding or resetting a school login). Twelve
 * characters a person can read aloud - no 0/O, 1/l/I - in three groups:
 * fourteen with the dashes, above the ten-character sign-in floor.
 */
export function temporaryPassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(12);
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

/** The sign-in floor (PasswordLoginDto): a password shorter than this could never be used. */
export const PASSWORD_MIN_LENGTH = 10;
