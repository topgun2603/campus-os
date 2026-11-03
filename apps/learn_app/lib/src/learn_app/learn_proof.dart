import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:ai_school_mobile_core/auth/auth_controller.dart';
import 'package:ai_school_mobile_core/auth/auth_gateway.dart';
import 'package:ai_school_mobile_core/auth/firebase_gateway.dart';
import 'package:ai_school_mobile_core/auth/firebase_prover.dart';
import 'package:ai_school_mobile_core/auth/sign_in_controller.dart'
    show SignInController, openTenantSlug;
import 'package:ai_school_mobile_core/store.dart';

/// Google and the email link in the Learn app (S4-MOB-24), beside the phone
/// code - the same API endpoints as the LMS portal (S4-PUB-26).
///
/// Firebase proves an email; the API says which learner account holds it.
/// A proved email with no account is offered sign-up with it (a name and the
/// one 18+ confirmation - children never sign up) or, from "I already have an
/// account", a phone code that adds the email to the phone's account.
///
/// This app is the learner's and the parent's. A teacher signs in to their
/// studio on the portal; here a teacher-only email is "no account".
enum ProofStep {
  /// Not in use: the phone form is on screen, with the two buttons over it.
  idle,
  email,
  emailSent,
  resolving,
  noAccount,
  finish,
  linkPhone,
  linkCode,
  linkedNot,
}

enum ProofError {
  closed,
  offline,
  unavailable,
  firebaseOff,
  busy,
  invalidEmail,
  wrongEmail,
  linkExpired,
  notALink,
  proof,
  disabled,
  nameMissing,
  phoneInvalid,
  wrongCode,
  adultOnly,
  failed,
}

class ProofState {
  const ProofState({
    this.step = ProofStep.idle,
    this.busy = false,
    this.error,
    this.proof,
    this.email = '',
    this.phone = '',
    this.returning = false,
    this.adultConfirmed = false,
    this.resendAt,
    this.googleBusy = false,
  });

  final ProofStep step;
  final bool busy;

  /// Only while the Google sheet is up: its own spinner, the rest still.
  final bool googleBusy;
  final ProofError? error;
  final Proof? proof;

  /// The address a link was asked for.
  final String email;

  /// The number a linking code went to, E.164.
  final String phone;

  /// Came from "I already have an account".
  final bool returning;
  final bool adultConfirmed;
  final DateTime? resendAt;

  ProofState copyWith({
    ProofStep? step,
    bool? busy,
    bool? googleBusy,
    ProofError? Function()? error,
    Proof? Function()? proof,
    String? email,
    String? phone,
    bool? adultConfirmed,
    DateTime? Function()? resendAt,
  }) => ProofState(
    step: step ?? this.step,
    busy: busy ?? this.busy,
    googleBusy: googleBusy ?? this.googleBusy,
    error: error != null ? error() : this.error,
    proof: proof != null ? proof() : this.proof,
    email: email ?? this.email,
    phone: phone ?? this.phone,
    returning: returning,
    adultConfirmed: adultConfirmed ?? this.adultConfirmed,
    resendAt: resendAt != null ? resendAt() : this.resendAt,
  );
}

final learnProofProvider =
    NotifierProvider.autoDispose<LearnProofController, ProofState>(
      LearnProofController.new,
    );

/// Whether the server offers Google and the email link (S4-PUB-26's
/// sign-in-methods). Asked once per screen.
final learnFirebaseOnProvider = FutureProvider.autoDispose<bool>(
  (ref) => ref.read(firebaseSignInGatewayProvider).firebaseOn(),
);

class LearnProofController extends Notifier<ProofState> {
  static const resendAfter = Duration(seconds: 30);

  FirebaseProver get _prover => ref.read(firebaseProverProvider);
  FirebaseSignInGateway get _api => ref.read(firebaseSignInGatewayProvider);

  @override
  ProofState build() => const ProofState();

  /// Starts over, remembering which form the person was on.
  void reset({bool returning = false}) =>
      state = ProofState(returning: returning);

  static ProofError _of(ProofFailure f) => switch (f) {
    ProofFailure.closed => ProofError.closed,
    ProofFailure.offline => ProofError.offline,
    ProofFailure.unavailable => ProofError.unavailable,
    ProofFailure.busy => ProofError.busy,
    ProofFailure.invalidEmail => ProofError.invalidEmail,
    ProofFailure.wrongEmail => ProofError.wrongEmail,
    ProofFailure.expired => ProofError.linkExpired,
    ProofFailure.notALink => ProofError.notALink,
    ProofFailure.failed => ProofError.failed,
  };

  static ProofError _refused(ProofRefusal r) => switch (r) {
    ProofRefusal.firebaseOff => ProofError.firebaseOff,
    ProofRefusal.proof => ProofError.proof,
    ProofRefusal.disabled => ProofError.disabled,
    ProofRefusal.noAccount => ProofError.failed,
  };

  static ProofError _failure(AuthFailure f) => switch (f.kind) {
    AuthFailureKind.offline => ProofError.offline,
    AuthFailureKind.throttled => ProofError.busy,
    _ => ProofError.failed,
  };

  Future<void> google({required bool returning}) async {
    if (state.busy || state.googleBusy) return;
    state = ProofState(returning: returning, googleBusy: true);
    final outcome = await _prover.google();
    if (!ref.mounted) return;
    switch (outcome) {
      case NotProved(:final reason):
        state = state.copyWith(googleBusy: false, error: () => _of(reason));
      case Proved(:final proof):
        state = state.copyWith(googleBusy: false);
        await _resolve(proof);
    }
  }

  void startEmail({required bool returning}) => state = ProofState(
    step: ProofStep.email,
    returning: returning,
    email: state.email,
  );

  Future<void> sendLink(String raw) async {
    final email = raw.trim().toLowerCase();
    if (!looksLikeEmail(email)) {
      state = state.copyWith(error: () => ProofError.invalidEmail);
      return;
    }
    state = state.copyWith(busy: true, error: () => null, email: email);
    final failed = await _prover.sendEmailLink(email);
    if (!ref.mounted) return;
    if (failed != null) {
      state = state.copyWith(busy: false, error: () => _of(failed));
      return;
    }
    state = state.copyWith(
      step: ProofStep.emailSent,
      busy: false,
      resendAt: () => clock.now().add(resendAfter),
    );
  }

  Future<void> resendLink() async {
    final at = state.resendAt;
    if (state.busy || (at != null && clock.now().isBefore(at))) return;
    await sendLink(state.email);
  }

  /// A link copied from the email, pasted into the app.
  Future<void> completeLink(String link) async {
    if (state.busy) return;
    if (link.trim().isEmpty) {
      state = state.copyWith(error: () => ProofError.notALink);
      return;
    }
    state = state.copyWith(busy: true, error: () => null);
    final outcome = await _prover.completeEmailLink(link, state.email);
    if (!ref.mounted) return;
    switch (outcome) {
      case NotProved(:final reason):
        state = state.copyWith(busy: false, error: () => _of(reason));
      case Proved(:final proof):
        state = state.copyWith(busy: false);
        await _resolve(proof);
    }
  }

  Future<void> _resolve(Proof proof) async {
    state = state.copyWith(
      step: ProofStep.resolving,
      busy: true,
      proof: () => proof,
      error: () => null,
    );
    try {
      final pair = await _api.signIn(proof.idToken);
      await _signedIn(pair);
    } on ProofRefused catch (r) {
      if (!ref.mounted) return;
      if (r.reason == ProofRefusal.noAccount) {
        state = state.copyWith(
          busy: false,
          step: state.returning ? ProofStep.noAccount : ProofStep.finish,
        );
      } else {
        state = state.copyWith(
          busy: false,
          step: ProofStep.idle,
          error: () => _refused(r.reason),
        );
      }
    } on AuthFailure catch (f) {
      if (!ref.mounted) return;
      state = state.copyWith(
        busy: false,
        step: ProofStep.idle,
        error: () => _failure(f),
      );
    }
  }

  void toFinish() =>
      state = state.copyWith(step: ProofStep.finish, error: () => null);

  void toLinkPhone() =>
      state = state.copyWith(step: ProofStep.linkPhone, error: () => null);

  void confirmAdult(bool v) => state = state.copyWith(
    adultConfirmed: v,
    error: () => state.error == ProofError.adultOnly ? null : state.error,
  );

  /// Sign-up with the proved email: a name and the one 18+ confirmation.
  Future<bool> create(String fullName) async {
    final proof = state.proof;
    if (proof == null || state.busy) return false;
    if (fullName.trim().isEmpty) {
      state = state.copyWith(error: () => ProofError.nameMissing);
      return false;
    }
    // The button sleeps until it is ticked; this is the floor under it.
    if (!state.adultConfirmed) {
      state = state.copyWith(error: () => ProofError.adultOnly);
      return false;
    }
    state = state.copyWith(busy: true, error: () => null);
    try {
      final r = await _api.signUp(
        idToken: proof.idToken,
        fullName: fullName.trim(),
        adultConfirmed: state.adultConfirmed,
      );
      if (r.created) {
        // As the phone sign-up: the first home points the new parent to
        // "Add your child".
        await ref
            .read(keyValueStoreProvider)
            .write(StoreKeys.learnFirstRun, 'add-child');
      }
      await _signedIn(r.pair);
      return true;
    } on AdultOnlyRefusal {
      state = state.copyWith(busy: false, error: () => ProofError.adultOnly);
    } on ProofRefused catch (r) {
      state = state.copyWith(busy: false, error: () => _refused(r.reason));
    } on AuthFailure catch (f) {
      state = state.copyWith(busy: false, error: () => _failure(f));
    }
    return false;
  }

  /// The phone half of adding the email to an existing account.
  Future<void> requestLinkCode(String raw) async {
    final phone = SignInController.normalisePhone(raw);
    if (phone == null) {
      state = state.copyWith(error: () => ProofError.phoneInvalid);
      return;
    }
    state = state.copyWith(busy: true, error: () => null);
    try {
      await ref
          .read(authGatewayProvider)
          .requestOtp(tenantSlug: openTenantSlug, phone: phone);
      state = state.copyWith(
        busy: false,
        step: ProofStep.linkCode,
        phone: phone,
        resendAt: () => clock.now().add(resendAfter),
      );
    } on AuthFailure catch (f) {
      state = state.copyWith(
        busy: false,
        error: () => f.kind == AuthFailureKind.rejected
            ? ProofError.phoneInvalid
            : _failure(f),
      );
    }
  }

  Future<void> verifyLinkCode(String raw) async {
    final proof = state.proof;
    final code = raw.replaceAll(RegExp(r'\s'), '');
    if (proof == null || state.busy) return;
    if (!RegExp(r'^[0-9]{6}$').hasMatch(code)) {
      state = state.copyWith(error: () => ProofError.wrongCode);
      return;
    }
    state = state.copyWith(busy: true, error: () => null);
    try {
      final r = await _api.signInAddingEmail(
        phone: state.phone,
        code: code,
        idToken: proof.idToken,
      );
      await ref
          .read(keyValueStoreProvider)
          .write(StoreKeys.learnPhone, state.phone);
      if (r.linkedEmail == null) {
        // Said before the session lands and the router moves on.
        if (ref.mounted) {
          state = state.copyWith(busy: false, step: ProofStep.linkedNot);
        }
        _pending = r.pair;
        return;
      }
      await _signedIn(r.pair);
    } on ProofRefused catch (r) {
      state = state.copyWith(busy: false, error: () => _refused(r.reason));
    } on AuthFailure catch (f) {
      state = state.copyWith(
        busy: false,
        error: () => f.kind == AuthFailureKind.rejected
            ? ProofError.wrongCode
            : _failure(f),
      );
    }
  }

  TokenPair? _pending;

  /// "Carry on" after an email that could not be added.
  Future<void> carryOn() async {
    final pair = _pending;
    if (pair != null) await _signedIn(pair);
  }

  Future<void> _signedIn(TokenPair pair) async {
    await ref
        .read(authControllerProvider.notifier)
        .signedIn(openTenantSlug, pair);
    if (ref.mounted) state = state.copyWith(busy: false);
  }

  /// One step back.
  void back() => state = switch (state.step) {
    ProofStep.emailSent => state.copyWith(
      step: ProofStep.email,
      error: () => null,
    ),
    ProofStep.linkCode => state.copyWith(
      step: ProofStep.linkPhone,
      error: () => null,
    ),
    ProofStep.linkPhone => state.copyWith(
      step: ProofStep.noAccount,
      error: () => null,
    ),
    _ => ProofState(returning: state.returning),
  };
}
