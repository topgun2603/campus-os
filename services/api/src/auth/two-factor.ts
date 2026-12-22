import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';

/**
 * A second factor for the platform team (S4-PLT-46).
 *
 * A platform operator's account reaches every school, so a password or a Google
 * sign-in is only the first proof. After it the API answers 401 with
 * `reason: 'two_factor'` and a short-lived challenge, and the session starts
 * when an authenticator code (RFC 6238) or a one-use recovery code arrives.
 *
 * Built on node:crypto rather than a library: thirty lines of a published
 * standard, with its own published test vectors in the suite.
 */

/** The accounts this asks of. A vendor or creator in the platform tenant holds neither. */
export const PLATFORM_TEAM_ROLES = ['platform_operator', 'lms_operator'] as const;

export const CHALLENGE_MINUTES = 10;
export const CHALLENGE_MAX_ATTEMPTS = 5;
const STEP_SECONDS = 30;
const DIGITS = 6;
/** One step either way, for a phone whose clock is a little out. */
const WINDOW = 1;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text.toUpperCase().replace(/=+$/, '')) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error('not base32');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** The code for one 30-second step (RFC 4226 section 5.3). */
export function totpAt(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', secret).update(counter).digest();
  const offset = (hmac[hmac.length - 1] as number) & 0x0f;
  const number = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 10 ** DIGITS).padStart(DIGITS, '0');
}

/**
 * The step this code is good for, later than `after`, or null. `after` is what
 * stops a code seen over a shoulder being used a second time.
 */
export function matchingStep(secret: Buffer, code: string, after: number, now = Date.now()): number | null {
  const current = Math.floor(now / 1000 / STEP_SECONDS);
  const given = Buffer.from(code);
  for (let step = current - WINDOW; step <= current + WINDOW; step += 1) {
    if (step <= after) continue;
    const expected = Buffer.from(totpAt(secret, step));
    if (given.length === expected.length && timingSafeEqual(given, expected)) return step;
  }
  return null;
}

export function otpauthUrl(secret: string, account: string): string {
  const label = encodeURIComponent(`Realtime Schools:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=Realtime%20Schools&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

/** Off only outside production, and off by default only in the test suite, whose sign-ins are not about this. */
export function twoFactorEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env['NODE_ENV'] === 'production') return true;
  const asked = env['PLATFORM_TWO_FACTOR'];
  if (asked === 'on') return true;
  if (asked === 'off') return false;
  return env['NODE_ENV'] !== 'test';
}

function keyFrom(env: NodeJS.ProcessEnv): Buffer {
  const raw = env['TWO_FACTOR_KEY'];
  if (!raw) {
    // Refused rather than defaulted: a secret under a known key is no secret.
    if (env['NODE_ENV'] === 'production') {
      throw new HttpException('Two-factor sign-in is not set up.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    return createHash('sha256').update('campus-os development two-factor key').digest();
  }
  return createHash('sha256').update(raw).digest();
}

export function sealSecret(secret: Buffer, env: NodeJS.ProcessEnv = process.env): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(env), iv);
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString('base64')).join('.');
}

export function openSecret(sealed: string, env: NodeJS.ProcessEnv = process.env): Buffer {
  const [iv, tag, body] = sealed.split('.').map((part) => Buffer.from(part, 'base64'));
  if (!iv || !tag || !body) throw new Error('not a sealed secret');
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(env), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]);
}

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/** "4F7K-9QZ2-MW3C-8TXA": 80 random bits, so a fast hash is enough to keep it. */
export function newRecoveryCode(): string {
  return (base32Encode(randomBytes(10)).match(/.{4}/g) as string[]).join('-');
}

export const normaliseRecoveryCode = (code: string): string => code.toUpperCase().replace(/[^A-Z2-7]/g, '').replace(/(.{4})(?=.)/g, '$1-');

export type SignInMethod = 'otp' | 'password' | 'firebase';

export interface TwoFactorStep {
  readonly challenge: string;
  /** Nothing confirmed yet, so the next screen sets the app up first. */
  readonly stage: 'enrol' | 'enter';
}

/**
 * Inside the first proof's transaction: does this person owe a second, and if
 * so, the challenge for it. Null for everybody who does not.
 */
export async function twoFactorGate(
  client: PoolClient,
  audit: AuditRecorder,
  tenantId: string,
  userId: string,
  method: SignInMethod,
): Promise<TwoFactorStep | null> {
  if (!twoFactorEnforced()) return null;
  const { rows } = await client.query<{ owes: boolean; confirmed: boolean }>(
    `SELECT EXISTS (
              SELECT 1 FROM role_grant g
                JOIN role r ON r.id = g.role_id
                JOIN tenant t ON t.id = g.tenant_id AND t.kind = 'platform'
               WHERE g.user_id = $1 AND r.key = ANY($2::text[])
                 AND g.valid_from <= now() AND (g.valid_until IS NULL OR g.valid_until > now())
            ) AS owes,
            EXISTS (SELECT 1 FROM operator_two_factor f WHERE f.user_id = $1 AND f.confirmed_at IS NOT NULL) AS confirmed`,
    [userId, PLATFORM_TEAM_ROLES],
  );
  if (!rows[0]?.owes) return null;

  // The tenant leads the token, as a refresh token's does, so the next request
  // can find the right school before it has any context to query with.
  const challenge = `${tenantId}.${randomBytes(32).toString('base64url')}`;
  await client.query(
    `INSERT INTO two_factor_challenge (tenant_id, user_id, token_hash, method, expires_at)
     VALUES ($1, $2, $3, $4, now() + ($5::int || ' minutes')::interval)`,
    [tenantId, userId, hashToken(challenge), method, CHALLENGE_MINUTES],
  );
  audit({
    action: 'auth.two_factor_asked',
    entityType: 'app_user',
    entityId: userId,
    summary: `First proof by ${method}; a second factor is owed`,
  });
  return { challenge, stage: rows[0].confirmed ? 'enter' : 'enrol' };
}

/** The refusal that carries the next step. A client without this step reads it as a failed sign-in. */
export function twoFactorNeeded(step: TwoFactorStep): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    reason: 'two_factor',
    stage: step.stage,
    challenge: step.challenge,
    message: step.stage === 'enrol' ? 'Set up your authenticator app to finish signing in.' : 'Enter the code from your authenticator app.',
  });
}
