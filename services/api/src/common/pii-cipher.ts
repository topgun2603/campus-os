import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';

/**
 * Personal identifiers encrypted at rest, with a key the database never sees
 * (S4-API-100). A pupil's Aadhaar is the first user; the next field that needs
 * it should use this rather than a cipher of its own.
 *
 * **The algorithm.** AES-256-GCM from node:crypto: a random 12-byte IV per
 * value, never reused, and GCM's 16-byte tag, which makes a ciphertext that
 * was altered - or opened with the wrong key - refuse to open rather than
 * open to garbage.
 *
 * **What a value is bound to.** The caller's additional authenticated data
 * (AAD): for Aadhaar "student.aadhaar", the tenant and the pupil's id. Not
 * secret and not stored; it has to be given again to open the value, so a
 * ciphertext copied onto another pupil's row, or into another school, does
 * not decrypt - somebody with write access to the table cannot move a number
 * from one child to another without the API noticing.
 *
 * **The key ring.** CAMPUS_OS_PII_KEYS, from the environment and never from
 * the database or the repository:
 *
 *     CAMPUS_OS_PII_KEYS="v2:<base64 32 bytes>,v1:<base64 32 bytes>"
 *
 * The FIRST key encrypts; every key listed decrypts. Each stored value starts
 * with the id of the key that sealed it ("v1:..."), so rotating is: generate a
 * key, put it first, deploy. Old values keep reading under the old key, new
 * writes use the new one, and the old key may be dropped from the list only
 * once nothing sealed under it remains (see docs/deployment.md).
 *
 * A key is 32 random bytes, base64 - not a passphrase hashed into one. A
 * string that is not exactly that is refused, so a typo cannot quietly become
 * a weak key.
 *
 * **When the key is missing.** Production refuses to start (serve.ts). Off
 * production, the first value that has to be sealed or opened fails with a
 * 503 that names the variable; a record with nothing sealed on it reads as
 * ever, and so does a masked reader, who is never given the decrypted value.
 * There is no development fallback key on purpose: a value sealed under a
 * key written in this file is not sealed.
 */

export const PII_KEYS_ENV = 'CAMPUS_OS_PII_KEYS';

const KEY_ID = /^[a-z0-9]{1,16}$/;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface PiiKeyRing {
  /** The id the next value is sealed under. */
  readonly current: string;
  readonly keys: ReadonlyMap<string, Buffer>;
}

/** The key ring is not configured: a 503, because nothing the caller sent was wrong. */
export class PiiKeyMissingError extends ServiceUnavailableException {
  constructor() {
    super(
      `Personal identifiers cannot be read or saved: ${PII_KEYS_ENV} is not set. ` +
        'Generate a key with: node -e "console.log(\'v1:\' + require(\'node:crypto\').randomBytes(32).toString(\'base64\'))"' +
        ` and set ${PII_KEYS_ENV} to it.`,
    );
    this.name = 'PiiKeyMissingError';
  }
}

/**
 * A sealed value that did not open: altered, moved to another row, or sealed
 * under a key no longer in the ring. Never carries the value or the key.
 */
export class PiiUnreadableError extends InternalServerErrorException {
  constructor(reason: string) {
    super(`A stored personal identifier could not be decrypted: ${reason}.`);
    this.name = 'PiiUnreadableError';
  }
}

let cached: { raw: string; ring: PiiKeyRing } | undefined;

/**
 * The key ring from the environment, parsed once per distinct value.
 *
 * Throws PiiKeyMissingError when unset, and a plain Error naming the problem
 * (never the key) when it is malformed.
 */
export function piiKeyRing(env: NodeJS.ProcessEnv = process.env): PiiKeyRing {
  const raw = env[PII_KEYS_ENV]?.trim();
  if (!raw) throw new PiiKeyMissingError();
  if (cached?.raw === raw) return cached.ring;

  const keys = new Map<string, Buffer>();
  let current: string | undefined;
  for (const entry of raw.split(',').map((part) => part.trim()).filter(Boolean)) {
    const colon = entry.indexOf(':');
    const id = colon > 0 ? entry.slice(0, colon) : '';
    const encoded = colon > 0 ? entry.slice(colon + 1) : '';
    if (!KEY_ID.test(id)) {
      throw new Error(`${PII_KEYS_ENV}: each key is "<id>:<base64>", with an id of 1-16 lowercase letters or digits.`);
    }
    if (keys.has(id)) throw new Error(`${PII_KEYS_ENV}: the key id "${id}" is listed twice.`);
    const key = Buffer.from(encoded, 'base64');
    // Re-encoding catches what Buffer.from quietly skips: stray characters.
    if (key.length !== 32 || key.toString('base64') !== encoded) {
      throw new Error(`${PII_KEYS_ENV}: the key "${id}" is not 32 bytes of base64.`);
    }
    keys.set(id, key);
    current ??= id;
  }
  if (!current) throw new PiiKeyMissingError();

  const ring = { current, keys };
  cached = { raw, ring };
  return ring;
}

/** `<key id>:<base64 of IV, tag and ciphertext>`. */
export function sealPii(plaintext: string, aad: string, env: NodeJS.ProcessEnv = process.env): string {
  const ring = piiKeyRing(env);
  const key = ring.keys.get(ring.current) as Buffer;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return `${ring.current}:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')}`;
}

/** The key id a sealed value names, or null when it is not one. */
export function sealedKeyId(sealed: string): string | null {
  const colon = sealed.indexOf(':');
  const id = colon > 0 ? sealed.slice(0, colon) : '';
  return KEY_ID.test(id) ? id : null;
}

export function openPii(sealed: string, aad: string, env: NodeJS.ProcessEnv = process.env): string {
  const ring = piiKeyRing(env);
  const id = sealedKeyId(sealed);
  if (!id) throw new PiiUnreadableError('it is not a sealed value');
  const key = ring.keys.get(id);
  if (!key) throw new PiiUnreadableError(`it was sealed under key "${id}", which is not in ${PII_KEYS_ENV}`);

  const packed = Buffer.from(sealed.slice(id.length + 1), 'base64');
  if (packed.length <= IV_BYTES + TAG_BYTES) throw new PiiUnreadableError('it is too short to be a sealed value');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, packed.subarray(0, IV_BYTES));
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(packed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(packed.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
  } catch {
    // GCM's tag did not match: altered, moved from another row, or sealed
    // under a different key that happens to share the id.
    throw new PiiUnreadableError('it does not belong to this record, or was altered');
  }
}
