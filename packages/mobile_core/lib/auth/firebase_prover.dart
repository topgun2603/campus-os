import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../push/firebase_push_client.dart' show FirebaseDefines;

/// Why Firebase handed back no proof, in the screen's terms (S4-MOB-24).
enum ProofFailure {
  /// The Google sheet was closed before an account was chosen.
  closed,

  /// No network on the way to Google.
  offline,

  /// Google or the email link is not switched on for this app in Firebase,
  /// or this build has no Firebase at all.
  unavailable,

  /// Firebase is rate limiting this phone.
  busy,

  /// Not an email address.
  invalidEmail,

  /// Not the address the link was sent to.
  wrongEmail,

  /// The link was used already, or ran out.
  expired,

  /// What was pasted is not a sign-in link.
  notALink,

  /// Anything else.
  failed,
}

/// What Firebase proved: an ID token for a verified email.
typedef Proof = ({String idToken, String email, String name, String provider});

/// A proof, or why there is none.
sealed class ProofOutcome {
  const ProofOutcome();
}

final class Proved extends ProofOutcome {
  const Proved(this.proof);
  final Proof proof;
}

final class NotProved extends ProofOutcome {
  const NotProved(this.reason);
  final ProofFailure reason;
}

/// Firebase's error codes as one of ours. Pure, so a test reaches it.
ProofFailure proofFailureOf(String? code, {bool completing = false}) =>
    switch (code) {
      'web-context-canceled' ||
      'canceled' ||
      'popup-closed-by-user' ||
      'user-cancelled' ||
      'web-context-already-presented' => ProofFailure.closed,
      'network-request-failed' => ProofFailure.offline,
      'operation-not-allowed' ||
      'unauthorized-domain' ||
      'invalid-api-key' ||
      'app-not-authorized' ||
      'configuration-not-found' ||
      'unauthorized-continue-uri' ||
      'invalid-continue-uri' ||
      'missing-android-pkg-name' => ProofFailure.unavailable,
      'too-many-requests' || 'quota-exceeded' => ProofFailure.busy,
      'invalid-email' || 'missing-email' =>
        completing ? ProofFailure.wrongEmail : ProofFailure.invalidEmail,
      'invalid-action-code' || 'expired-action-code' => ProofFailure.expired,
      _ => ProofFailure.failed,
    };

/// A light check before Firebase is asked.
bool looksLikeEmail(String v) {
  final s = v.trim();
  return s.length <= 254 && RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(s);
}

/// Google and the email link (ADR-0030, S4-MOB-24), behind an interface a
/// test can fake. Firebase proves who somebody is; the API decides which
/// account that is. Firebase's own session is signed out at once.
abstract interface class FirebaseProver {
  /// False when this build has no Firebase: the screen offers the phone only.
  bool get available;

  /// Whether the email link can be offered: Firebase, and a portal for the
  /// link to come back to.
  bool get emailLinkAvailable;

  Future<ProofOutcome> google();

  /// Asks Firebase to email a sign-in link to [email].
  Future<ProofFailure?> sendEmailLink(String email);

  /// Finishes [link] - opened from the email, or pasted - for [email].
  Future<ProofOutcome> completeEmailLink(String link, String email);
}

/// No Firebase in this build: nothing to prove with.
class NoFirebaseProver implements FirebaseProver {
  const NoFirebaseProver();

  @override
  bool get available => false;

  @override
  bool get emailLinkAvailable => false;

  @override
  Future<ProofOutcome> google() async =>
      const NotProved(ProofFailure.unavailable);

  @override
  Future<ProofFailure?> sendEmailLink(String email) async =>
      ProofFailure.unavailable;

  @override
  Future<ProofOutcome> completeEmailLink(String link, String email) async =>
      const NotProved(ProofFailure.unavailable);
}

/// The real one, over firebase_auth. Google opens in a secure browser tab
/// (signInWithProvider); no Google Sign-In SDK is needed.
class FirebaseAuthProver implements FirebaseProver {
  FirebaseAuthProver({required this.continueUrl, required this.packageName});

  /// Where the email link leads back to: the portal's /sign-in/email, which
  /// finishes sign-in in a browser when the phone does not hand the link to
  /// the app.
  final String continueUrl;

  /// The Android package the link may open.
  final String packageName;

  /// Firebase, started on first use from the build's defines.
  static Future<FirebaseAuth?> _auth() async {
    if (!FirebaseDefines.configured) return null;
    try {
      if (Firebase.apps.isEmpty) {
        await Firebase.initializeApp(
          options: const FirebaseOptions(
            apiKey: FirebaseDefines.apiKey,
            appId: FirebaseDefines.appId,
            messagingSenderId: FirebaseDefines.senderId,
            projectId: FirebaseDefines.projectId,
          ),
        );
      }
      return FirebaseAuth.instance;
    } on Object {
      return null;
    }
  }

  @override
  bool get available => FirebaseDefines.configured;

  @override
  bool get emailLinkAvailable => available && continueUrl.isNotEmpty;

  Future<ProofOutcome> _proof(FirebaseAuth auth, UserCredential cred,
      String provider, [String? email]) async {
    final user = cred.user;
    final token = await user?.getIdToken();
    await auth.signOut();
    if (user == null || token == null) {
      return const NotProved(ProofFailure.failed);
    }
    return Proved((
      idToken: token,
      email: user.email ?? email ?? '',
      name: user.displayName ?? '',
      provider: provider,
    ));
  }

  @override
  Future<ProofOutcome> google() async {
    final auth = await _auth();
    if (auth == null) return const NotProved(ProofFailure.unavailable);
    try {
      final provider = GoogleAuthProvider()
        ..setCustomParameters({'prompt': 'select_account'});
      return await _proof(auth, await auth.signInWithProvider(provider), 'google');
    } on FirebaseAuthException catch (e) {
      return NotProved(proofFailureOf(e.code));
    } on Object {
      return const NotProved(ProofFailure.failed);
    }
  }

  @override
  Future<ProofFailure?> sendEmailLink(String email) async {
    if (!looksLikeEmail(email)) return ProofFailure.invalidEmail;
    if (continueUrl.isEmpty) return ProofFailure.unavailable;
    final auth = await _auth();
    if (auth == null) return ProofFailure.unavailable;
    try {
      await auth.sendSignInLinkToEmail(
        email: email.trim(),
        actionCodeSettings: ActionCodeSettings(
          url: continueUrl,
          handleCodeInApp: true,
          androidPackageName: packageName,
          androidInstallApp: false,
        ),
      );
      return null;
    } on FirebaseAuthException catch (e) {
      return proofFailureOf(e.code);
    } on Object {
      return ProofFailure.failed;
    }
  }

  @override
  Future<ProofOutcome> completeEmailLink(String link, String email) async {
    final auth = await _auth();
    if (auth == null) return const NotProved(ProofFailure.unavailable);
    if (!auth.isSignInWithEmailLink(link.trim())) {
      return const NotProved(ProofFailure.notALink);
    }
    if (!looksLikeEmail(email)) {
      return const NotProved(ProofFailure.invalidEmail);
    }
    try {
      final cred = await auth.signInWithEmailLink(
        email: email.trim(),
        emailLink: link.trim(),
      );
      return await _proof(auth, cred, 'email', email.trim().toLowerCase());
    } on FirebaseAuthException catch (e) {
      return NotProved(proofFailureOf(e.code, completing: true));
    } on Object {
      return const NotProved(ProofFailure.failed);
    }
  }
}

/// Where the email link comes back to: the LMS portal (MARKETPLACE_ORIGIN),
/// from the build's define. Without it the app does not offer the email link:
/// a link with nowhere to land would strand whoever tapped it.
const _portal = String.fromEnvironment('LEARN_PORTAL_URL');

final firebaseProverProvider = Provider<FirebaseProver>(
  (ref) => FirebaseDefines.configured
      ? FirebaseAuthProver(
          continueUrl: _portal.isEmpty ? '' : '$_portal/sign-in/email?intent=sign-in',
          packageName: 'com.lurasoftwaresolutions.learn',
        )
      : const NoFirebaseProver(),
);
