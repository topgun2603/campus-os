/**
 * Google and email-link sign-in, through Firebase (ADR-0030, S4-PUB-26) -
 * the LMS's own module, the same Firebase project, so a teacher who signs in
 * to both sites is one identity.
 *
 * Firebase proves who somebody is in the browser - a Google account they
 * chose, or an email whose link they opened - and hands back an ID token. That
 * token goes to this site's server and on to the API, which checks it with
 * Google's keys and decides which account it belongs to. Firebase's own
 * session is signed out at once: the API's is the only one kept.
 *
 * Firebase sends the email itself, so this site needs no email sender of its
 * own. The web config is the project's public one - it names the project and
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
  | 'wrongEmail' // not the address the link was sent to
  | 'expired' // the link was used already, or ran out
  | 'notALink' // this page was opened without a sign-in link
  | 'needEmail' // the link was opened on another device: Firebase needs the address again
  | 'failed'; // anything else

export interface Proof {
  idToken: string;
  email: string;
  /** The Google account's name, to fill in the sign-up form. */
  name: string;
  provider: 'google' | 'email';
}

export type ProofOutcome = { ok: true; proof: Proof } | { ok: false; reason: FirebaseFailure };

/** Firebase's error codes, as one of ours. Pure, so the tests reach it. */
export function failureOf(code: string | undefined, during: 'google' | 'send' | 'complete' = 'google'): FirebaseFailure {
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
      return during === 'complete' ? 'wrongEmail' : 'invalidEmail';
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code':
      return 'expired';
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
    return { ok: false, reason: failureOf(codeOf(e), 'google') };
  }
}

// -------------------------------------------------------------- email link

/** Where this browser remembers which address it asked a link for. */
export const PENDING_KEY = 'careers.emailLink';

export interface PendingLink {
  email: string;
  at: number;
  /** The 18+ box was ticked in this browser when the link was asked for. */
  adult?: true;
}

export function rememberPending(email: string, adult = false, store: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    store?.setItem(PENDING_KEY, JSON.stringify({ email: email.trim().toLowerCase(), at: Date.now(), ...(adult ? { adult: true } : {}) } satisfies PendingLink));
  } catch {
    // A private window: the landing page asks for the address instead.
  }
}

export function pendingEmail(store: Pick<Storage, 'getItem'> | null = safeStorage()): string | null {
  try {
    const raw = store?.getItem(PENDING_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<PendingLink>;
    return typeof data.email === 'string' && looksLikeEmail(data.email) ? data.email : null;
  } catch {
    return null;
  }
}

/** Whether this browser already took the 18+ confirmation when it asked for the link. */
export function pendingAdult(store: Pick<Storage, 'getItem'> | null = safeStorage()): boolean {
  try {
    const raw = store?.getItem(PENDING_KEY);
    return raw ? (JSON.parse(raw) as Partial<PendingLink>).adult === true : false;
  } catch {
    return false;
  }
}

export function forgetPending(store: Pick<Storage, 'removeItem'> | null = safeStorage()): void {
  try {
    store?.removeItem(PENDING_KEY);
  } catch {
    // Nothing to forget.
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The sign-in link Firebase emails. `continueUrl` is where it brings the
 * visitor back: this site's /sign-in/email, carrying what they came for.
 */
export async function sendEmailLink(email: string, continueUrl: string, adult = false): Promise<{ ok: true } | { ok: false; reason: FirebaseFailure }> {
  if (!looksLikeEmail(email)) return { ok: false, reason: 'invalidEmail' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'offline' };
  try {
    const { auth, authMod } = await firebase();
    await authMod.sendSignInLinkToEmail(auth, email.trim(), { url: continueUrl, handleCodeInApp: true });
    rememberPending(email, adult);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: failureOf(codeOf(e), 'send') };
  }
}

/**
 * Finishes an email link the visitor opened: `href` is this page's address.
 * Without `email`, the one this browser asked for; a link opened on another
 * device comes back `needEmail`, and the page asks for the address.
 */
export async function completeEmailLink(href: string, email?: string): Promise<ProofOutcome> {
  try {
    const { auth, authMod } = await firebase();
    if (!authMod.isSignInWithEmailLink(auth, href)) return { ok: false, reason: 'notALink' };
    const address = (email ?? pendingEmail() ?? '').trim();
    if (!address) return { ok: false, reason: 'needEmail' };
    if (!looksLikeEmail(address)) return { ok: false, reason: 'invalidEmail' };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'offline' };
    const result = await authMod.signInWithEmailLink(auth, address, href);
    const idToken = await result.user.getIdToken();
    await authMod.signOut(auth);
    forgetPending();
    return { ok: true, proof: { idToken, email: result.user.email ?? address, name: result.user.displayName ?? '', provider: 'email' } };
  } catch (e) {
    return { ok: false, reason: failureOf(codeOf(e), 'complete') };
  }
}

/** The link's way back: /sign-in/email with where the candidate was going. */
export function continueUrlFor(origin: string, next: string): string {
  const q = new URLSearchParams();
  if (next !== '/') q.set('next', next);
  const s = q.toString();
  return `${origin}/sign-in/email${s ? `?${s}` : ''}`;
}
