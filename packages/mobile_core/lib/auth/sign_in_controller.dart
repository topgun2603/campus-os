import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../store.dart';
import 'auth_controller.dart';
import 'auth_gateway.dart';

/// The learning app's sign-up has no step of its own: it starts at [phone],
/// with one required 18+ confirmation on that form (S4-MOB-03, ADR-0020
/// section 4 as amended). A child never signs up, so there is no age step.
///
/// [password] is the other way past [school]: an email and password instead
/// of a phone and a code (S4-MOB-33), for a school login that has one.
enum SignInStep { school, phone, code, password }

/// The tenant a person with no school belongs to (S3-DAT-06).
const openTenantSlug = 'open-learning';

/// Everything sign-in can tell a person went wrong, in their terms.
enum SignInError {
  schoolInvalid,
  schoolUnknown,
  phoneInvalid,
  nameMissing,
  codeIncomplete,
  wrongCode,
  expired,
  tooManyAttempts,
  tooManyRequests,
  offline,

  /// The API refused an open sign-up without the 18+ confirmation (422).
  adultOnly,

  emailInvalid,
  passwordMissing,

  /// The API will not say which of address, password or lock it was.
  wrongPassword,
  unknown,
}

class SignInState {
  const SignInState({
    this.step = SignInStep.school,
    this.tenantSlug = '',
    this.phone = '',
    this.busy = false,
    this.error,
    this.codeExpiresAt,
    this.resendAt,
    this.attemptsLeft = SignInController.maxAttempts,
    this.open = false,
    this.fullName = '',
    this.adultConfirmed = false,
    this.returning = false,
    this.email = '',
  });

  final SignInStep step;
  final String tenantSlug;

  /// E.164, as sent.
  final String phone;

  /// A request is in flight: the screen's loading state.
  final bool busy;
  final SignInError? error;

  final DateTime? codeExpiresAt;

  /// When "Resend code" becomes available.
  final DateTime? resendAt;

  /// Tries left on the current code, counted here because the API answers
  /// every wrong, expired or burned code with the same 401 on purpose.
  final int attemptsLeft;

  /// Signing up to the open learning tenant rather than into a school: the
  /// learning app's sign-in, which asks for a name and an 18+ confirmation.
  final bool open;

  /// The adult signing up, as they typed it. Open sign-in only.
  final String fullName;

  /// "I am 18 or older; parents add their children after signing up", as
  /// ticked on the form. Open sign-in only; sent as the API's adultConfirmed.
  final bool adultConfirmed;

  /// Signing back in to an open account that already exists (S4-MOB-11):
  /// only a phone and its code, through the same OTP door a school uses, on
  /// the open learning tenant. Nothing is created and nothing is confirmed
  /// again - the name and the 18+ declaration were given at sign-up.
  final bool returning;

  /// The address on the password step, as typed, kept across a step back.
  /// The password is never kept.
  final String email;

  SignInState copyWith({
    SignInStep? step,
    String? tenantSlug,
    String? phone,
    bool? busy,
    SignInError? Function()? error,
    DateTime? codeExpiresAt,
    DateTime? resendAt,
    int? attemptsLeft,
    String? fullName,
    bool? adultConfirmed,
    String? email,
  }) => SignInState(
    step: step ?? this.step,
    tenantSlug: tenantSlug ?? this.tenantSlug,
    phone: phone ?? this.phone,
    busy: busy ?? this.busy,
    error: error != null ? error() : this.error,
    codeExpiresAt: codeExpiresAt ?? this.codeExpiresAt,
    resendAt: resendAt ?? this.resendAt,
    attemptsLeft: attemptsLeft ?? this.attemptsLeft,
    open: open,
    fullName: fullName ?? this.fullName,
    adultConfirmed: adultConfirmed ?? this.adultConfirmed,
    returning: returning,
    email: email ?? this.email,
  );
}

final signInControllerProvider =
    NotifierProvider.autoDispose<SignInController, SignInState>(
      SignInController.new,
    );

/// School, then phone, then code - or school, then email and password.
///
/// The API will not say whether a code was wrong, expired or burned - telling
/// a stranger which would help them - so the difference a person needs is
/// worked out here from what the phone already knows: when the code was sent,
/// how long it lasts, and how many tries have gone.
class SignInController extends Notifier<SignInState> {
  /// Matches OTP_MAX_ATTEMPTS in services/api/src/auth/otp.ts.
  static const maxAttempts = 5;

  /// How long before "Resend code" is offered. The API allows three codes per
  /// number per quarter hour, so a shorter wait spends them on impatience.
  static const resendAfter = Duration(seconds: 30);

  static final _slug = RegExp(r'^[a-z][a-z0-9-]{1,62}$');
  static final _indianMobile = RegExp(r'^[6-9][0-9]{9}$');
  static final _e164 = RegExp(r'^\+[1-9][0-9]{7,14}$');

  AuthGateway get _gateway => ref.read(authGatewayProvider);

  @override
  SignInState build() => const SignInState();

  /// The school last signed in to on this phone, to fill the field.
  Future<String?> lastSchool() =>
      ref.read(keyValueStoreProvider).read(StoreKeys.lastSchool);

  /// Starts the learning app's sign-in: no school to name, straight to the
  /// form.
  ///
  /// [returning] is the "I already have an account" path: a phone and a
  /// code, and no form.
  void beginOpen({bool returning = false}) {
    state = SignInState(
      step: SignInStep.phone,
      tenantSlug: openTenantSlug,
      open: true,
      returning: returning,
    );
  }

  /// The form's one required confirmation (ADR-0020 section 4, as amended):
  /// only adults sign up, and a parent adds their children afterwards. A
  /// declaration, not proof; the API records it with its text version.
  void confirmAdult(bool confirmed) {
    state = state.copyWith(
      adultConfirmed: confirmed,
      error: () => state.error == SignInError.adultOnly ? null : state.error,
    );
  }

  /// An Indian mobile as E.164, or null for something that is not one.
  ///
  /// Ten digits is what people type; +91 and a leading 0 are what they paste.
  static String? normalisePhone(String raw) {
    final trimmed = raw.replaceAll(RegExp(r'[\s()-]'), '');
    if (_e164.hasMatch(trimmed)) {
      return trimmed.startsWith('+91') &&
              !_indianMobile.hasMatch(trimmed.substring(3))
          ? null
          : trimmed;
    }
    var digits = trimmed;
    if (digits.startsWith('0')) digits = digits.substring(1);
    if (digits.length == 12 && digits.startsWith('91')) {
      digits = digits.substring(2);
    }
    return _indianMobile.hasMatch(digits) ? '+91$digits' : null;
  }

  Future<void> chooseSchool(String raw) async {
    final slug = raw.trim().toLowerCase();
    if (!_slug.hasMatch(slug)) {
      state = state.copyWith(error: () => SignInError.schoolInvalid);
      return;
    }
    state = state.copyWith(
      step: SignInStep.phone,
      tenantSlug: slug,
      error: () => null,
    );
    await ref.read(keyValueStoreProvider).write(StoreKeys.lastSchool, slug);
  }

  Future<void> requestCode(String raw, {String name = ''}) async {
    final phone = normalisePhone(raw);
    if (phone == null) {
      state = state.copyWith(error: () => SignInError.phoneInvalid);
      return;
    }
    if (state.open && !state.returning && name.trim().isEmpty) {
      state = state.copyWith(error: () => SignInError.nameMissing);
      return;
    }
    // The button is disabled until it is ticked; this is the floor under it.
    if (state.open && !state.returning && !state.adultConfirmed) return;
    if (state.open && !state.returning) {
      state = state.copyWith(fullName: name.trim());
    }
    await _send(phone);
  }

  Future<void> resend() async {
    final at = state.resendAt;
    if (state.busy || (at != null && clock.now().isBefore(at))) return;
    await _send(state.phone);
  }

  Future<void> _send(String phone) async {
    state = state.copyWith(busy: true, error: () => null);
    try {
      final seconds = state.open && !state.returning
          ? await _gateway.requestOpenCode(phone: phone)
          : await _gateway.requestOtp(
              tenantSlug: state.tenantSlug,
              phone: phone,
            );
      final now = clock.now();
      state = SignInState(
        step: SignInStep.code,
        tenantSlug: state.tenantSlug,
        phone: phone,
        open: state.open,
        fullName: state.fullName,
        adultConfirmed: state.adultConfirmed,
        returning: state.returning,
        email: state.email,
        codeExpiresAt: now.add(Duration(seconds: seconds)),
        resendAt: now.add(resendAfter),
      );
    } on AuthFailure catch (failure) {
      state = state.copyWith(
        busy: false,
        error: () => switch (failure.kind) {
          AuthFailureKind.offline => SignInError.offline,
          AuthFailureKind.throttled => SignInError.tooManyRequests,
          // An unknown school is the only thing a school's code request
          // refuses. The open door has no school to be unknown: it refuses
          // a number it cannot text.
          AuthFailureKind.rejected =>
            state.open ? SignInError.phoneInvalid : SignInError.schoolUnknown,
          _ => SignInError.unknown,
        },
      );
    }
  }

  /// True once signed in; the router does the rest.
  Future<bool> verify(String raw) async {
    final code = raw.replaceAll(RegExp(r'\s'), '');
    if (state.busy) return false;
    if (!RegExp(r'^[0-9]{6}$').hasMatch(code)) {
      state = state.copyWith(error: () => SignInError.codeIncomplete);
      return false;
    }
    // Neither of these can succeed, so neither spends a try finding out.
    if (state.attemptsLeft <= 0) {
      state = state.copyWith(error: () => SignInError.tooManyAttempts);
      return false;
    }
    if (_expired) {
      state = state.copyWith(error: () => SignInError.expired);
      return false;
    }

    state = state.copyWith(busy: true, error: () => null);
    try {
      final pair = state.open && !state.returning
          ? await _gateway.signUpOpen(
              phone: state.phone,
              code: code,
              fullName: state.fullName,
              adultConfirmed: state.adultConfirmed,
            )
          : await _gateway.verifyOtp(
              tenantSlug: state.tenantSlug,
              phone: state.phone,
              code: code,
            );
      // Before the session lands, so the first home already sees it: the
      // first-run card points the new parent to "Add your child" until they
      // add one or say "not now" (S4-MOB-03). The person's, so sign-out
      // removes it.
      if (state.open && !state.returning) {
        await ref
            .read(keyValueStoreProvider)
            .write(StoreKeys.learnFirstRun, 'add-child');
      }
      await ref
          .read(authControllerProvider.notifier)
          .signedIn(state.tenantSlug, pair);
      // The learning app shows the number on the You tab; the API does not
      // say it back (S3-MOB-21). The person's, so sign-out removes it.
      if (ref.mounted && state.open) {
        await ref
            .read(keyValueStoreProvider)
            .write(StoreKeys.learnPhone, state.phone);
      }
      if (ref.mounted) state = state.copyWith(busy: false);
      return true;
    } on AdultOnlyRefusal {
      // Refused before the code was spent: no try is used up.
      state = state.copyWith(busy: false, error: () => SignInError.adultOnly);
      return false;
    } on AuthFailure catch (failure) {
      if (failure.kind != AuthFailureKind.rejected) {
        state = state.copyWith(
          busy: false,
          error: () => failure.kind == AuthFailureKind.offline
              ? SignInError.offline
              : failure.kind == AuthFailureKind.throttled
              ? SignInError.tooManyAttempts
              : SignInError.unknown,
        );
        return false;
      }
      final left = state.attemptsLeft - 1;
      state = state.copyWith(
        busy: false,
        attemptsLeft: left,
        error: () => _expired
            ? SignInError.expired
            : left <= 0
            ? SignInError.tooManyAttempts
            : SignInError.wrongCode,
      );
      return false;
    }
  }

  /// From the phone step to email and password, or back. A school's sign-in
  /// only: the learning app's open tenant has no passwords.
  void usePassword(bool password) {
    if (state.open) return;
    state = state.copyWith(
      step: password ? SignInStep.password : SignInStep.phone,
      busy: false,
      error: () => null,
    );
  }

  /// True once signed in; the router does the rest.
  ///
  /// No tries are counted here, unlike a code: the API locks the login for a
  /// quarter hour after ten wrong passwords, and will not say that it has.
  Future<bool> signInWithPassword(String rawEmail, String password) async {
    if (state.busy || state.open) return false;
    final email = rawEmail.trim().toLowerCase();
    state = state.copyWith(email: email);
    if (!_email.hasMatch(email)) {
      state = state.copyWith(error: () => SignInError.emailInvalid);
      return false;
    }
    if (password.isEmpty) {
      state = state.copyWith(error: () => SignInError.passwordMissing);
      return false;
    }

    state = state.copyWith(busy: true, error: () => null);
    try {
      final pair = await _gateway.signInWithPassword(
        tenantSlug: state.tenantSlug,
        email: email,
        password: password,
      );
      await ref
          .read(authControllerProvider.notifier)
          .signedIn(state.tenantSlug, pair);
      if (ref.mounted) state = state.copyWith(busy: false);
      return true;
    } on AuthFailure catch (failure) {
      state = state.copyWith(
        busy: false,
        error: () => switch (failure.kind) {
          AuthFailureKind.offline => SignInError.offline,
          AuthFailureKind.rejected ||
          AuthFailureKind.throttled => SignInError.wrongPassword,
          _ => SignInError.unknown,
        },
      );
      return false;
    }
  }

  /// Something with one @ and a dot after it. The API checks it properly;
  /// this only saves a round trip on a slip.
  static final _email = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

  bool get _expired {
    final at = state.codeExpiresAt;
    return at != null && !clock.now().isBefore(at);
  }

  /// One step back, keeping what was typed.
  void back() {
    state = state.copyWith(
      step: switch (state.step) {
        SignInStep.code => SignInStep.phone,
        // The learning app has no school to go back to.
        _ when state.open => SignInStep.phone,
        _ => SignInStep.school,
      },
      busy: false,
      error: () => null,
    );
  }
}
