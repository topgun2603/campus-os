/**
 * Google sign-in through Firebase (ADR-0030, owner 2026-11-01).
 *
 * Firebase proves the Google account; the API decides whether that account's
 * verified email belongs to this school and, if so, starts a session of its
 * own (POST /v1/auth/firebase). The web config below is the project's public
 * one - it names the project, it unlocks nothing - so it lives in the code.
 * Loaded only when somebody presses the button, so the sign-in page does not
 * pay for Firebase up front.
 */
const CONFIG = {
  apiKey: 'AIzaSyAqXcORPPyEZ6dBAbLuk7o2uoejRSSGZ78',
  authDomain: 'campus-os-64417.firebaseapp.com',
  projectId: 'campus-os-64417',
  storageBucket: 'campus-os-64417.firebasestorage.app',
  messagingSenderId: '97453611252',
  appId: '1:97453611252:web:a028fe800c9b530fad26a1',
};

/** Opens Google's account chooser and returns the Firebase ID token, or null if it was closed. */
export async function googleIdToken(): Promise<string | null> {
  const [{ initializeApp, getApps }, { getAuth, GoogleAuthProvider, signInWithPopup, signOut }] =
    await Promise.all([import('firebase/app'), import('firebase/auth')]);
  const app = getApps()[0] ?? initializeApp(CONFIG);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const result = await signInWithPopup(auth, provider);
    const token = await result.user.getIdToken();
    // The API's session is the one that counts; Firebase's is not kept.
    await signOut(auth);
    return token;
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return null;
    throw e;
  }
}
