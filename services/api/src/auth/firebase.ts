import { Injectable } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify } from 'jose';

/**
 * Firebase sign-in, verified without Firebase's server SDK (ADR-0030).
 *
 * A Firebase ID token is a JWT signed by Google. Checking it needs Google's
 * public keys, the project id and the clock - no service account, nothing
 * secret on this side. What it proves is what Firebase checked: a phone it
 * texted a code to, an email whose link was opened, a Google account.
 */
export interface FirebaseIdentity {
  /** Firebase's own user id. */
  uid: string;
  /** E.164, when Firebase verified a phone. */
  phone: string | null;
  /** Lower-cased, and only when the provider says it was verified. */
  email: string | null;
  /** 'phone', 'password', 'google.com', 'emailLink' ... */
  provider: string;
}

const GOOGLE_KEYS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

/** The Firebase project this API trusts, or null when Firebase is not set up. */
export function firebaseProject(env: NodeJS.ProcessEnv = process.env): string | null {
  return env['FIREBASE_PROJECT_ID']?.trim() || null;
}

/**
 * The identity in [idToken], or null for a token that is forged, expired, for
 * another project, or proves nothing this API can match a person by.
 */
export async function verifyFirebaseToken(
  idToken: string,
  projectId: string,
  keys: Parameters<typeof jwtVerify>[1] = GOOGLE_KEYS,
): Promise<FirebaseIdentity | null> {
  try {
    const { payload } = await jwtVerify(idToken, keys, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
    });
    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    if (!uid) return null;
    const firebase = (payload['firebase'] ?? {}) as { sign_in_provider?: string };
    const phone = typeof payload['phone_number'] === 'string' ? payload['phone_number'] : null;
    // An unverified email proves only that somebody typed it.
    const email =
      typeof payload['email'] === 'string' && payload['email_verified'] === true
        ? payload['email'].trim().toLowerCase()
        : null;
    if (!phone && !email) return null;
    return { uid, phone, email, provider: firebase.sign_in_provider ?? 'unknown' };
  } catch {
    return null;
  }
}

/** What became of a token: who it proves, or why it proves nobody. */
export type FirebaseCheck =
  | { kind: 'ok'; who: FirebaseIdentity }
  /** No FIREBASE_PROJECT_ID: this deployment has not switched Firebase on. */
  | { kind: 'off' }
  /** Forged, expired, another project's, or carrying nothing verified. */
  | { kind: 'invalid' };

/**
 * The marketplace's Firebase check (S4-PUB-26), as a provider so a test can
 * stand its own keys in for Google's and run the real routes.
 */
@Injectable()
export class FirebaseVerifier {
  /** Google's public keys. Replaced only by tests, in-process. */
  keys: Parameters<typeof jwtVerify>[1] = GOOGLE_KEYS;

  /** Whether this deployment trusts a Firebase project at all. */
  enabled(): boolean {
    return firebaseProject() !== null;
  }

  async check(idToken: string): Promise<FirebaseCheck> {
    const project = firebaseProject();
    if (!project) return { kind: 'off' };
    const who = await verifyFirebaseToken(idToken, project, this.keys);
    return who ? { kind: 'ok', who } : { kind: 'invalid' };
  }
}
