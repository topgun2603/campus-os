import { Injectable, Logger } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify, importPKCS8, importSPKI, generateKeyPair, exportPKCS8, exportSPKI } from 'jose';
import type { JWTPayload, KeyLike } from 'jose';

export const ISSUER = 'ai-school';
export const AUDIENCE = 'ai-school-api';

/**
 * Short, because revocation of an access token is refusing to refresh it.
 *
 * Thirty minutes since S4-WEB-31 (owner, 2026-10-31), up from fifteen. One
 * number, in seconds, because it was once written twice - '15m' here and
 * `15 * 60` in the sign-in response - and the two could have disagreed.
 */
export const ACCESS_TOKEN_SECONDS = 30 * 60;
export const ACCESS_TOKEN_TTL = `${ACCESS_TOKEN_SECONDS}s`;
/** Long, because a parent should not be signed out between terms. */
export const REFRESH_TOKEN_DAYS = 60;

/**
 * The claims this service puts in a token. Separate from JWTPayload because
 * that carries an index signature, which makes Omit<..., keyof JWTPayload>
 * remove every property rather than only the registered ones.
 */
export interface AccessTokenClaimsInput {
  /** The user. */
  sub: string;
  /** The school. Every request is scoped to it; nothing else may widen that. */
  tid: string;
  /** The session, so one device can be signed out without touching the others. */
  sid: string;
  /** Display name, so the console has something to render without a round trip. */
  name: string;
  /**
   * Branch scope. '*' means every branch of the school - a trustee or a group
   * principal - and an array means only those campuses. Derived from role_grant
   * at sign-in, which is what makes it a claim rather than a lookup per request.
   */
  branches: '*' | string[];
  /**
   * Role keys held at sign-in. Supplied to OpenFGA as contextual tuples on
   * every permission check, which is why who-holds-what never has to be copied
   * out of role_grant into a second system.
   *
   * Goes stale between sign-ins, bounded by the fifteen minute token life. A
   * revoked role therefore takes at most that long to take effect, which is the
   * trade for not querying role_grant on every request.
   */
  roles: string[];
  /**
   * Present only on a support session: a platform operator acting
   * inside a school.
   *
   * `by` and `label` are the operator, and they end up on every audit
   * event this token writes. `grant` is the row that permits it, and
   * it is checked on every request rather than trusted - which is the
   * whole reason the grant is a row and not simply these claims. A
   * token that carried its own authority could not be withdrawn.
   */
  imp?: { by: string; label: string; grant: string; mode?: 'user' | undefined } | undefined;
}

/** What comes back from verification: our claims plus iss, aud, exp and friends. */
export type AccessTokenClaims = JWTPayload & AccessTokenClaimsInput;

/**
 * EdDSA (Ed25519), not HS256.
 *
 * The FastAPI AI gateway will eventually need to verify these tokens, and with
 * a shared secret every verifier is also a forger. Asymmetric signing means a
 * service that only needs to read gets only the public key. It is a few lines
 * now and a breaking change to every issued token later.
 */
@Injectable()
export class TokensService {
  private readonly logger = new Logger(TokensService.name);
  private keys: Promise<{ privateKey: KeyLike; publicKey: KeyLike }> | undefined;

  private async getKeys(): Promise<{ privateKey: KeyLike; publicKey: KeyLike }> {
    this.keys ??= this.loadKeys();
    return this.keys;
  }

  private async loadKeys(): Promise<{ privateKey: KeyLike; publicKey: KeyLike }> {
    const priv = process.env['AUTH_JWT_PRIVATE_KEY'];
    const pub = process.env['AUTH_JWT_PUBLIC_KEY'];

    if (priv && pub) {
      return {
        privateKey: await importPKCS8(priv, 'EdDSA'),
        publicKey: await importSPKI(pub, 'EdDSA'),
      };
    }

    if (process.env['NODE_ENV'] === 'production') {
      // Generating a key here would mean every deploy silently signs out every
      // user, and every replica issues tokens the others reject.
      throw new Error('AUTH_JWT_PRIVATE_KEY and AUTH_JWT_PUBLIC_KEY are required in production.');
    }

    const pair = await generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true });
    this.logger.warn(
      'No signing key configured; generated an ephemeral one. Tokens will not survive a restart. ' +
        'Run `pnpm auth:keygen` and put the result in .env to keep sessions across restarts.',
    );
    return { privateKey: pair.privateKey, publicKey: pair.publicKey };
  }

  async signAccessToken(claims: AccessTokenClaimsInput): Promise<string> {
    const { privateKey } = await this.getKeys();
    return new SignJWT({ ...claims })
      .setProtectedHeader({ alg: 'EdDSA' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject(claims.sub)
      .setIssuedAt()
      .setExpirationTime(ACCESS_TOKEN_TTL)
      .sign(privateKey);
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    const { publicKey } = await this.getKeys();
    // Issuer and audience are checked here, not by the caller. A token this
    // service issued for something else must not be accepted as an API token.
    const { payload } = await jwtVerify(token, publicKey, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['EdDSA'],
    });
    return payload as AccessTokenClaims;
  }

  /**
   * Refresh tokens are opaque random bytes, not JWTs.
   *
   * There is nothing to read in one - it is looked up in auth_session - and a
   * JWT would only add a signature to verify and claims that could go stale
   * against the row that actually decides whether the session is still valid.
   */
  createRefreshToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: hashRefreshToken(token) };
  }

  /** For a keygen script, so a developer can pin keys across restarts. */
  static async generatePem(): Promise<{ privateKey: string; publicKey: string }> {
    const pair = await generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true });
    return {
      privateKey: await exportPKCS8(pair.privateKey),
      publicKey: await exportSPKI(pair.publicKey),
    };
  }
}

/**
 * SHA-256, deliberately, where passwords get scrypt.
 *
 * A refresh token is 256 bits of randomness, so there is nothing to guess and
 * a slow hash buys nothing - it would only make every refresh cost 100ms. What
 * matters is that the database stores a hash, so a leaked backup is not a set
 * of live sessions.
 */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}
