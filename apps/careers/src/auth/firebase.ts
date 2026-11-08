/**
 * Google and email-and-password sign-in, through Firebase (ADR-0030, S4-PUB-26,
 * S4-PUB-37: the owner swapped the email link for a password) -
 * the LMS's own module, the same Firebase project, so a teacher who signs in
 * to both sites is one identity.
 *
 * Firebase proves who somebody is in the browser - a Google account they
 * chose, or an email and password whose address they confirmed - and hands back an ID token. That
 * token goes to this site's server and on to the API, which checks it with
 * Google's keys and decides which account it belongs to. Firebase's own
 * session is signed out at once: the API's is the only one kept.
 *
 * Firebase sends the verification and reset emails itself, so this site needs
 * no email sender of its own. The web config is the project's public one - it names the project and
 * unlocks nothing - the same project the school console signs in with.
 *
 * Loaded only when somebody presses a button, so the pages do not pay for the
 * Firebase SDK up front. Nothing here throws: every outcome is a value the
 * page can draw.
 */
const CONFIG = {
  apiKey: 'AIzaSyAqXcORPPyEZ6dBAbLuk7o2uoejRSSGZ78',
  authDomain: 'campus-os-64417.firebaseapp.com',
  projectId: 'campus-os-64417',
  storageBucket: 'campus-os-64417.firebasestorage.app',
  messagingSenderId: '97453611252',
  appId: '1:97453611252:web:a028fe800c9b530fad26a1',
};

/** Why Firebase did not hand back a proof, in the page's terms. */
export type FirebaseFailure =
  | 'closed' // the Google window was closed before an account was chosen
  | 'blocked' // the browser blocked the Google window
  | 'offline' // no network on the way to Google
  | 'unavailable' // the provider is not switched on for this site, or this address is not authorised
  | 'busy' // Firebase is rate limiting this browser
  | 'invalidEmail' // not an email address
  | 'wrongPassword' // no account with that email and password
  | 'weakPassword' // Firebase wants a longer password
  | 'emailTaken' // an account already has this address: sign in, or use Google
  | 'unverified' // the address is not confirmed yet: a verification email went out
  | 'failed'; // anything else

export interface Proof {
  idToken: string;
  email: string;
  /** The Google account's name, to fill in the sign-up form. */
  name: string;
  provider: 'google' | 'password';
}

export type ProofOutcome = { ok: true; proof: Proof } | { ok: false; reason: FirebaseFailure };

/** Firebase's error codes, as one of ours. Pure, so the tests reach it. */
export function failureOf(code: string | undefined): FirebaseFailure {
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return 'closed';
    case 'auth/popup-blocked':
      return 'blocked';
    case 'auth/network-request-failed':
    case 'auth/internal-error-offline':
      return 'offline';
    case 'auth/operation-not-allowed':
    case 'auth/unauthorized-domain':
    case 'auth/unauthorized-continue-uri':
    case 'auth/invalid-continue-uri':
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
    case 'auth/configuration-not-found':
    case 'auth/admin-restricted-operation':
      return 'unavailable';
    case 'auth/too-many-requests':
    case 'auth/quota-exceeded':
      return 'busy';
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'invalidEmail';
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/missing-password':
      return 'wrongPassword';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'weakPassword';
    case 'auth/email-already-in-use':
      return 'emailTaken';
    default:
      return 'failed';
  }
}

/** A light check before Firebase is asked: something@something.something, no spaces. */
export const looksLikeEmail = (v: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim()) && v.trim().length <= 254;

async function firebase() {
  const [{ initializeApp, getApps }, authMod] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
  const app = getApps()[0] ?? initializeApp(CONFIG);
  const auth = authMod.getAuth(app);
  return { auth, authMod };
}

/**
 * Fetches the SDK ahead of a press. A browser lets a page open a window only
 * close to the click that asked for it; a cold SDK download between the two
 * can cost the Google window its permission.
 */
export function warmFirebase(): void {
  void firebase().catch(() => undefined);
}

const codeOf = (e: unknown): string | undefined => (e as { code?: string } | null)?.code;

/** Opens Google's account chooser. */
export async function proveWithGoogle(): Promise<ProofOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'offline' };
  try {
    const { auth, authMod } = await firebase();
    const provider = new authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await authMod.signInWithPopup(auth, provider);
    const idToken = await result.user.getIdToken();
    const email = result.user.email ?? '';
    const name = result.user.displayName ?? '';
    // The API's session is the one that counts; Firebase's is not kept.
    await authMod.signOut(auth);
    return { ok: true, proof: { idToken, email, name, provider: 'google' } };
  } catch (e) {
    return { ok: false, reason: failureOf(codeOf(e)) };
  }
}

// -------------------------------------------------------- email and password

/** Firebase's own floor is six; this site asks for eight. */
export const PASSWORD_MIN = 8;

export const passwordProblem = (password: string): 'weakPassword' | null => (password.length < PASSWORD_MIN ? 'weakPassword' : null);

const offline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

type Auth = Awaited<ReturnType<typeof firebase>>;

/**
 * The verification email, bringing them back to `continueUrl`. A site address
 * Firebase has not been told of yet is refused as a continue URL; the email
 * then goes without one, and still confirms the address.
 */
async function sendVerification({ authMod }: Auth, user: import('firebase/auth').User, continueUrl: string): Promise<void> {
  try {
    await authMod.sendEmailVerification(user, { url: continueUrl });
  } catch (e) {
    if (codeOf(e) !== 'auth/unauthorized-continue-uri' && codeOf(e) !== 'auth/invalid-continue-uri') throw e;
    await authMod.sendEmailVerification(user);
  }
}

/**
 * Signs in with an email and password. An address that is not confirmed yet
 * comes back `unverified`, with a fresh verification email on its way: the API
 * takes an email only once Firebase has verified it.
 */
export async function proveWithPassword(email: string, password: string, continueUrl: string): Promise<ProofOutcome> {
  if (!looksLikeEmail(email)) return { ok: false, reason: 'invalidEmail' };
  if (!password) return { ok: false, reason: 'wrongPassword' };
  if (offline()) return { ok: false, reason: 'offline' };
  try {
    const fb = await firebase();
    const result = await fb.authMod.signInWithEmailAndPassword(fb.auth, email.trim(), password);
    if (!result.user.emailVerified) {
      await sendVerification(fb, result.user, continueUrl).catch(() => undefined);
      await fb.authMod.signOut(fb.auth);
      return { ok: false, reason: 'unverified' };
    }
    const idToken = await result.user.getIdToken();
    await fb.authMod.signOut(fb.auth);
    return { ok: true, proof: { idToken, email: result.user.email ?? email.trim(), name: result.user.displayName ?? '', provider: 'password' } };
  } catch (e) {
    return { ok: false, reason: failureOf(codeOf(e)) };
  }
}

/**
 * Makes the account and sends the verification email. Nobody is signed in
 * here: they confirm the address, come back and sign in with the password.
 */
export async function createWithPassword(email: string, password: string, continueUrl: string): Promise<{ ok: true } | { ok: false; reason: FirebaseFailure }> {
  if (!looksLikeEmail(email)) return { ok: false, reason: 'invalidEmail' };
  const weak = passwordProblem(password);
  if (weak) return { ok: false, reason: weak };
  if (offline()) return { ok: false, reason: 'offline' };
  try {
    const fb = await firebase();
    const result = await fb.authMod.createUserWithEmailAndPassword(fb.auth, email.trim(), password);
    await sendVerification(fb, result.user, continueUrl);
    await fb.authMod.signOut(fb.auth);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: failureOf(codeOf(e)) };
  }
}

/**
 * Firebase's reset email. It says nothing about whether the address has an
 * account, so neither does the page: an unknown address reads as sent.
 */
export async function sendPasswordReset(email: string, continueUrl: string): Promise<{ ok: true } | { ok: false; reason: FirebaseFailure }> {
  if (!looksLikeEmail(email)) return { ok: false, reason: 'invalidEmail' };
  if (offline()) return { ok: false, reason: 'offline' };
  try {
    const { auth, authMod } = await firebase();
    try {
      await authMod.sendPasswordResetEmail(auth, email.trim(), { url: continueUrl });
    } catch (e) {
      if (codeOf(e) !== 'auth/unauthorized-continue-uri' && codeOf(e) !== 'auth/invalid-continue-uri') throw e;
      await authMod.sendPasswordResetEmail(auth, email.trim());
    }
    return { ok: true };
  } catch (e) {
    const reason = failureOf(codeOf(e));
    return reason === 'wrongPassword' ? { ok: true } : { ok: false, reason };
  }
}

/** Where the verification and reset emails bring them back: sign-in, carrying what they came for. */
export function continueUrlFor(origin: string, next: string): string {
  const q = new URLSearchParams();
  if (next !== '/') q.set('next', next);
  const s = q.toString();
  return `${origin}/sign-in${s ? `?${s}` : ''}`;
}
