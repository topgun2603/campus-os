import 'dart:async';

import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../campus/campus_brand.dart';
import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../language_picker.dart';
import '../locale.dart';
import '../theme/cos_tokens.dart';
import '../ui/kit.dart';
import 'sign_in_controller.dart';

/// Sign-in for all three apps: school, phone, one-time code.
///
/// Campus OS (owner, 2026-11-01): white, the app's own icon at the top with
/// "Sign in" and what the app is for, the language switch where somebody who
/// does not read English meets it first, one step at a time with where they
/// are in three, the button in the app's colour, and the app's waves along
/// the foot.
class SignInScreen extends ConsumerWidget {
  const SignInScreen({super.key, required this.flavor});

  final Flavor flavor;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(signInControllerProvider);
    final brand = CampusBrand.of(flavor);
    final media = MediaQuery.of(context);
    final step = switch (state.step) {
      SignInStep.school => 1,
      SignInStep.phone || SignInStep.password => 2,
      SignInStep.code => 3,
    };
    // A password is the last step: there is no code to come.
    final steps = state.step == SignInStep.password ? 2 : 3;
    final tagline = switch (flavor) {
      Flavor.parent => l.taglineParent,
      Flavor.student => l.taglineStudent,
      Flavor.teacher => l.taglineTeacher,
      Flavor.learn => l.taglineLearn,
    };

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark.copyWith(
        statusBarColor: Colors.transparent,
        systemNavigationBarColor: Colors.transparent,
        systemNavigationBarContrastEnforced: false,
      ),
      child: Scaffold(
        backgroundColor: Colors.white,
        body: Stack(
          children: [
            if (media.viewInsets.bottom == 0)
              Positioned(
                left: 0,
                right: 0,
                bottom: 0,
                height: 96 + media.viewPadding.bottom,
                child: CustomPaint(painter: CampusWave(brand: brand)),
              ),
            // Everything built, not only what is on screen: the error under
            // the form must exist whether or not it has been scrolled to.
            SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(
                24,
                media.padding.top + 12,
                24,
                media.viewInsets.bottom + media.viewPadding.bottom + 120,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      const Spacer(),
                      _LanguageToggle(brand: brand),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Center(
                    child: Container(
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(30),
                        boxShadow: [
                          BoxShadow(
                            color: brand.to.withValues(alpha: 0.3),
                            blurRadius: 24,
                            offset: const Offset(0, 10),
                          ),
                        ],
                      ),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(30),
                        child: Image.asset(
                          brand.icon,
                          width: 128,
                          height: 128,
                          excludeFromSemantics: true,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 24),
                  Semantics(
                    header: true,
                    child: Text(
                      l.signInTitle,
                      textAlign: TextAlign.center,
                      style: context
                          .style(CosMobileType.headline)
                          .copyWith(
                            color: CampusBrand.navy,
                            fontWeight: FontWeight.w800,
                          ),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    tagline,
                    textAlign: TextAlign.center,
                    style: CosMobileType.body.copyWith(
                      color: const Color(0xFF475569),
                    ),
                  ),
                  const SizedBox(height: 20),
                  _StepDots(step: step, of: steps, brand: brand),
                  const SizedBox(height: 24),
                  Semantics(
                    header: true,
                    child: Text(
                      switch (state.step) {
                        SignInStep.school => l.schoolStepTitle,
                        SignInStep.phone => l.phoneStepTitle,
                        SignInStep.code => l.codeStepTitle,
                        SignInStep.password => l.passwordStepTitle,
                      },
                      style: context
                          .style(CosMobileType.title)
                          .copyWith(
                            color: CampusBrand.navy,
                            fontWeight: FontWeight.w700,
                          ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Theme(
                    // The fields in the Campus OS shape: rounded, a hairline,
                    // the app's colour when focused.
                    data: Theme.of(context).copyWith(
                      inputDecorationTheme: Theme.of(context)
                          .inputDecorationTheme
                          .copyWith(
                            filled: true,
                            fillColor: Colors.white,
                            border: _field(const Color(0xFFE2E8F0)),
                            enabledBorder: _field(const Color(0xFFE2E8F0)),
                            focusedBorder: _field(brand.to, 2),
                          ),
                    ),
                    child: Swap(
                      child: KeyedSubtree(
                        key: ValueKey(state.step),
                        child: switch (state.step) {
                          SignInStep.school => const _SchoolStep(),
                          SignInStep.phone => const _PhoneStep(),
                          SignInStep.code => const _CodeStep(),
                          SignInStep.password => const _PasswordStep(),
                        },
                      ),
                    ),
                  ),
                  if (state.error != null) ...[
                    const SizedBox(height: CosSpace.base),
                    InlineNotice(
                      message: signInErrorText(l, state.error!),
                      offline: state.error == SignInError.offline,
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  static OutlineInputBorder _field(Color colour, [double width = 1.2]) =>
      OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: colour, width: width),
      );
}

/// The language switch, as a pill with a globe and the language on screen;
/// it opens the choice of three (S4-MOB-38).
class _LanguageToggle extends ConsumerWidget {
  const _LanguageToggle({required this.brand});

  final CampusBrand brand;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    return OutlinedButton(
      key: const Key('language-toggle'),
      style: OutlinedButton.styleFrom(
        foregroundColor: CampusBrand.navy,
        side: const BorderSide(color: Color(0xFFE2E8F0)),
        shape: const StadiumBorder(),
        padding: const EdgeInsets.symmetric(horizontal: 14),
      ),
      onPressed: () => pickLanguage(context, ref),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.language_rounded, size: 18),
          const SizedBox(width: 6),
          Text(
            languageName(Localizations.localeOf(context).languageCode),
            semanticsLabel:
                '${l.youLanguage}: '
                '${languageName(Localizations.localeOf(context).languageCode)}',
          ),
          const Icon(Icons.arrow_drop_down_rounded, size: 20),
        ],
      ),
    );
  }
}

/// Three short bars in the app's colour: done, here, to come.
class _StepDots extends StatelessWidget {
  const _StepDots({required this.step, required this.of, required this.brand});

  final int step;
  final int of;
  final CampusBrand brand;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final duration = context.reduceMotion ? Duration.zero : CosMotion.slow;
    return Semantics(
      label: l.signInStep(step, of),
      excludeSemantics: true,
      child: Column(
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              for (var i = 1; i <= of; i++)
                AnimatedContainer(
                  duration: duration,
                  curve: CosMotion.ease,
                  margin: const EdgeInsets.symmetric(horizontal: 3),
                  width: i == step ? 28 : 12,
                  height: 6,
                  decoration: BoxDecoration(
                    color: i <= step ? brand.to : const Color(0xFFE2E8F0),
                    borderRadius: BorderRadius.circular(3),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            l.signInStep(step, of),
            style: CosMobileType.caption.copyWith(
              color: const Color(0xFF64748B),
              fontWeight: CosWeight.semibold,
            ),
          ),
        ],
      ),
    );
  }
}

String signInErrorText(AppLocalizations l, SignInError error) =>
    switch (error) {
      SignInError.schoolInvalid => l.errSchoolInvalid,
      SignInError.schoolUnknown => l.errSchoolUnknown,
      SignInError.phoneInvalid => l.errPhoneInvalid,
      SignInError.nameMissing => l.errNameMissing,
      SignInError.codeIncomplete => l.errCodeIncomplete,
      SignInError.wrongCode => l.errWrongCode,
      SignInError.expired => l.errExpired,
      SignInError.tooManyAttempts => l.errTooManyAttempts,
      SignInError.tooManyRequests => l.errTooManyRequests,
      SignInError.offline => l.errOffline,
      SignInError.adultOnly => l.errAdultOnly,
      SignInError.emailInvalid => l.errEmailInvalid,
      SignInError.passwordMissing => l.errPasswordMissing,
      SignInError.wrongPassword => l.errWrongPassword,
      SignInError.unknown => l.errUnknown,
    };

/// The primary button, with the loading state drawn inside it.
class _Submit extends StatelessWidget {
  const _Submit({
    required this.buttonKey,
    required this.label,
    required this.busy,
    required this.onPressed,
  });

  final Key buttonKey;
  final String label;
  final bool busy;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final flavor = context
        .findAncestorWidgetOfExactType<SignInScreen>()
        ?.flavor;
    final brand = CampusBrand.of(flavor ?? Flavor.parent);
    return Semantics(
      key: buttonKey,
      button: true,
      enabled: !busy,
      label: label,
      excludeSemantics: true,
      onTap: busy ? null : onPressed,
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: brand.gradient,
          borderRadius: BorderRadius.circular(28),
          boxShadow: [
            BoxShadow(
              color: brand.to.withValues(alpha: 0.35),
              blurRadius: 16,
              offset: const Offset(0, 6),
            ),
          ],
        ),
        child: Material(
          type: MaterialType.transparency,
          borderRadius: BorderRadius.circular(28),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: busy ? null : onPressed,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 52),
              child: Center(
                child: busy
                    ? const SizedBox.square(
                        key: Key('busy'),
                        dimension: 20,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.4,
                          color: Colors.white,
                        ),
                      )
                    : Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Flexible(
                            child: Text(
                              label,
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          const Icon(
                            Icons.arrow_forward_rounded,
                            color: Colors.white,
                            size: 20,
                          ),
                        ],
                      ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _SchoolStep extends ConsumerStatefulWidget {
  const _SchoolStep();

  @override
  ConsumerState<_SchoolStep> createState() => _SchoolStepState();
}

class _SchoolStepState extends ConsumerState<_SchoolStep> {
  late final _controller = TextEditingController(
    text: ref.read(signInControllerProvider).tenantSlug,
  );

  @override
  void initState() {
    super.initState();
    if (_controller.text.isEmpty) {
      ref.read(signInControllerProvider.notifier).lastSchool().then((slug) {
        if (mounted && slug != null && _controller.text.isEmpty) {
          _controller.text = slug;
        }
      });
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() => ref
      .read(signInControllerProvider.notifier)
      .chooseSchool(_controller.text);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(signInControllerProvider);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          key: const Key('school-field'),
          controller: _controller,
          enabled: !state.busy,
          autocorrect: false,
          textInputAction: TextInputAction.next,
          keyboardType: TextInputType.url,
          decoration: InputDecoration(
            labelText: l.schoolLabel,
            hintText: l.schoolHint,
            helperText: l.schoolHelp,
            helperMaxLines: 3,
            prefixIcon: const Icon(Icons.school_rounded),
          ),
          onSubmitted: (_) => _submit(),
        ),
        const SizedBox(height: CosSpace.loose),
        _Submit(
          buttonKey: const Key('school-continue'),
          label: l.continueAction,
          busy: state.busy,
          onPressed: _submit,
        ),
      ],
    );
  }
}

class _PhoneStep extends ConsumerStatefulWidget {
  const _PhoneStep();

  @override
  ConsumerState<_PhoneStep> createState() => _PhoneStepState();
}

/// Keeps the phone field to the number after the "+91 " it already shows.
///
/// Seen on the phone (S3-MOB-18): autofill and paste bring the whole
/// "+919876543210", and the field read "+91 +919876543210". What is sent was
/// right all along ([SignInController.normalisePhone]); this is what is
/// shown. A leading +91, 91 or 0 on a longer number is dropped, and anything
/// that is not a digit.
class LocalMobileFormatter extends TextInputFormatter {
  const LocalMobileFormatter();

  static String local(String raw) {
    var d = raw.replaceAll(RegExp(r'[^0-9+]'), '');
    if (d.startsWith('+91')) d = d.substring(3);
    d = d.replaceAll('+', '');
    if (d.length > 10 && d.startsWith('91')) d = d.substring(2);
    if (d.length > 10 && d.startsWith('0')) d = d.substring(1);
    return d;
  }

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final text = local(newValue.text);
    if (text == newValue.text) return newValue;
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }
}

class _PhoneStepState extends ConsumerState<_PhoneStep> {
  late final _controller = TextEditingController(
    text: _local(ref.read(signInControllerProvider).phone),
  );

  /// The ten digits a person typed, back from the E.164 that was sent.
  static String _local(String e164) =>
      e164.startsWith('+91') ? e164.substring(3) : e164;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() =>
      ref.read(signInControllerProvider.notifier).requestCode(_controller.text);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(signInControllerProvider);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          key: const Key('phone-field'),
          controller: _controller,
          enabled: !state.busy,
          keyboardType: TextInputType.phone,
          autofillHints: const [AutofillHints.telephoneNumber],
          inputFormatters: const [LocalMobileFormatter()],
          textInputAction: TextInputAction.done,
          style: CosMobileType.body.copyWith(fontFeatures: tabularFigures),
          decoration: InputDecoration(
            labelText: l.phoneLabel,
            prefixText: '+91 ',
            prefixIcon: const Icon(Icons.phone_iphone_rounded),
            helperText: l.phoneHelp,
            helperMaxLines: 2,
          ),
          onSubmitted: (_) => _submit(),
        ),
        const SizedBox(height: CosSpace.loose),
        _Submit(
          buttonKey: const Key('phone-send'),
          label: l.sendCode,
          busy: state.busy,
          onPressed: _submit,
        ),
        const SizedBox(height: CosSpace.tight),
        if (!state.open)
          TextButton(
            key: const Key('use-password'),
            onPressed: state.busy
                ? null
                : () => ref
                      .read(signInControllerProvider.notifier)
                      .usePassword(true),
            child: Text(l.usePasswordInstead),
          ),
        TextButton(
          key: const Key('change-school'),
          onPressed: state.busy
              ? null
              : ref.read(signInControllerProvider.notifier).back,
          child: Text('${l.changeSchool} (${state.tenantSlug})'),
        ),
      ],
    );
  }
}

/// Email and password, for a school login that has a password (S4-MOB-33).
class _PasswordStep extends ConsumerStatefulWidget {
  const _PasswordStep();

  @override
  ConsumerState<_PasswordStep> createState() => _PasswordStepState();
}

class _PasswordStepState extends ConsumerState<_PasswordStep> {
  late final _email = TextEditingController(
    text: ref.read(signInControllerProvider).email,
  );
  final _password = TextEditingController();
  bool _shown = false;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _submit() => ref
      .read(signInControllerProvider.notifier)
      .signInWithPassword(_email.text, _password.text);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(signInControllerProvider);
    final controller = ref.read(signInControllerProvider.notifier);
    return AutofillGroup(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(
            key: const Key('email-field'),
            controller: _email,
            enabled: !state.busy,
            autocorrect: false,
            keyboardType: TextInputType.emailAddress,
            autofillHints: const [AutofillHints.email, AutofillHints.username],
            textInputAction: TextInputAction.next,
            decoration: InputDecoration(
              labelText: l.emailLabel,
              prefixIcon: const Icon(Icons.alternate_email_rounded),
            ),
          ),
          const SizedBox(height: CosSpace.base),
          TextField(
            key: const Key('password-field'),
            controller: _password,
            enabled: !state.busy,
            obscureText: !_shown,
            autocorrect: false,
            enableSuggestions: false,
            autofillHints: const [AutofillHints.password],
            textInputAction: TextInputAction.done,
            decoration: InputDecoration(
              labelText: l.passwordLabel,
              prefixIcon: const Icon(Icons.lock_rounded),
              helperText: l.passwordHelp,
              helperMaxLines: 3,
              suffixIcon: IconButton(
                key: const Key('password-show'),
                tooltip: _shown ? l.hidePassword : l.showPassword,
                icon: Icon(
                  _shown
                      ? Icons.visibility_off_rounded
                      : Icons.visibility_rounded,
                ),
                onPressed: () => setState(() => _shown = !_shown),
              ),
            ),
            onSubmitted: (_) => _submit(),
          ),
          const SizedBox(height: CosSpace.loose),
          _Submit(
            buttonKey: const Key('password-sign-in'),
            label: l.verifyAction,
            busy: state.busy,
            onPressed: _submit,
          ),
          const SizedBox(height: CosSpace.tight),
          TextButton(
            key: const Key('use-phone'),
            onPressed: state.busy ? null : () => controller.usePassword(false),
            child: Text(l.usePhoneInstead),
          ),
          TextButton(
            key: const Key('change-school'),
            onPressed: state.busy ? null : controller.back,
            child: Text('${l.changeSchool} (${state.tenantSlug})'),
          ),
        ],
      ),
    );
  }
}

class _CodeStep extends ConsumerStatefulWidget {
  const _CodeStep();

  @override
  ConsumerState<_CodeStep> createState() => _CodeStepState();
}

class _CodeStepState extends ConsumerState<_CodeStep> {
  final _controller = TextEditingController();
  Timer? _ticker;

  @override
  void initState() {
    super.initState();
    // Redraws the resend countdown. Only while this step is on screen.
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _ticker?.cancel();
    _controller.dispose();
    super.dispose();
  }

  void _submit() =>
      ref.read(signInControllerProvider.notifier).verify(_controller.text);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(signInControllerProvider);
    final controller = ref.read(signInControllerProvider.notifier);
    final t = context.tokens;

    final resendAt = state.resendAt;
    final wait = resendAt == null
        ? 0
        : (resendAt.difference(clock.now()).inMilliseconds / 1000).ceil();
    final canResend = wait <= 0 && !state.busy;
    final showAttempts =
        state.attemptsLeft < SignInController.maxAttempts &&
        state.attemptsLeft > 0;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          l.codeSentTo(state.phone),
          style: context.style(CosMobileType.body, t.colorTextSecondary),
        ),
        const SizedBox(height: CosSpace.base),
        TextField(
          key: const Key('code-field'),
          controller: _controller,
          enabled: !state.busy,
          autofocus: true,
          keyboardType: TextInputType.number,
          autofillHints: const [AutofillHints.oneTimeCode],
          inputFormatters: [
            FilteringTextInputFormatter.digitsOnly,
            LengthLimitingTextInputFormatter(6),
          ],
          // The code is read digit by digit off an SMS: wide and even.
          style: CosMobileType.headline.copyWith(
            letterSpacing: 8,
            fontFeatures: tabularFigures,
            color: t.colorTextPrimary,
          ),
          decoration: InputDecoration(
            labelText: l.codeLabel,
            prefixIcon: const Icon(Icons.sms_rounded),
            helperText: showAttempts
                ? l.attemptsLeft(state.attemptsLeft)
                : null,
          ),
          onSubmitted: (_) => _submit(),
        ),
        const SizedBox(height: CosSpace.loose),
        _Submit(
          buttonKey: const Key('code-verify'),
          label: l.verifyAction,
          busy: state.busy,
          onPressed: _submit,
        ),
        const SizedBox(height: CosSpace.tight),
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          children: [
            TextButton(
              key: const Key('code-resend'),
              onPressed: canResend
                  ? () {
                      _controller.clear();
                      controller.resend();
                    }
                  : null,
              child: Text(wait > 0 ? l.resendIn(wait) : l.resendNow),
            ),
            TextButton(
              key: const Key('change-number'),
              onPressed: state.busy ? null : controller.back,
              child: Text(l.changeNumber),
            ),
          ],
        ),
      ],
    );
  }
}
