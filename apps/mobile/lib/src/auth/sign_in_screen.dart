import 'dart:async';

import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../locale.dart';
import '../theme/ais_tokens.dart';
import '../ui/kit.dart';
import 'sign_in_controller.dart';

/// Sign-in for all three apps: school, phone, one-time code.
///
/// The app's ink across the top with its mark and a line about what it is
/// for, the language switch where somebody who does not read English meets
/// it first, and one step at a time on a card below, with where they are in
/// three.
class SignInScreen extends ConsumerWidget {
  const SignInScreen({super.key, required this.flavor});

  final Flavor flavor;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(signInControllerProvider);
    final t = context.tokens;
    // The learning app's age steps never reach a school app's sign-in (it has
    // its own, lib/src/learn_app/learn_sign_in.dart); they read as the first.
    final step = switch (state.step) {
      SignInStep.school || SignInStep.age || SignInStep.minor => 1,
      SignInStep.phone => 2,
      SignInStep.code => 3,
    };

    return Scaffold(
      body: PaperStatusBar(
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            _Hero(flavor: flavor, step: step),
            AisContent(
              child: Padding(
                padding: const EdgeInsets.only(
                  top: AisSpace.loose,
                  bottom: AisSpace.section,
                ),
                child: AisCard(
                  padding: const EdgeInsets.all(AisMobileLayout.gutter),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Semantics(
                        header: true,
                        child: Text(switch (state.step) {
                          SignInStep.school ||
                          SignInStep.age ||
                          SignInStep.minor => l.schoolStepTitle,
                          SignInStep.phone => l.phoneStepTitle,
                          SignInStep.code => l.codeStepTitle,
                        }, style: context.style(AisMobileType.title)),
                      ),
                      const SizedBox(height: AisSpace.loose),
                      Swap(
                        child: KeyedSubtree(
                          key: ValueKey(state.step),
                          child: switch (state.step) {
                            SignInStep.school ||
                            SignInStep.age ||
                            SignInStep.minor => const _SchoolStep(),
                            SignInStep.phone => const _PhoneStep(),
                            SignInStep.code => const _CodeStep(),
                          },
                        ),
                      ),
                      if (state.error != null) ...[
                        const SizedBox(height: AisSpace.base),
                        InlineNotice(
                          message: signInErrorText(l, state.error!),
                          offline: state.error == SignInError.offline,
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.only(bottom: AisSpace.section),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(Icons.lock_rounded, size: 14, color: t.colorTextFaint),
                  const SizedBox(width: 6),
                  Text(
                    flavor.title,
                    style: context.style(
                      AisMobileType.caption,
                      t.colorTextFaint,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Hero extends ConsumerWidget {
  const _Hero({required this.flavor, required this.step});

  final Flavor flavor;
  final int step;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final top = MediaQuery.paddingOf(context).top;
    final tagline = switch (flavor) {
      Flavor.parent => l.taglineParent,
      Flavor.student => l.taglineStudent,
      Flavor.teacher => l.taglineTeacher,
      Flavor.learn => l.taglineLearn,
    };
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: aisSystemBars(context, onInk: true),
      child: Container(
        padding: EdgeInsets.fromLTRB(
          AisMobileLayout.gutter,
          top + AisSpace.base,
          AisSpace.base,
          AisSpace.section - 4,
        ),
        decoration: BoxDecoration(
          color: t.colorSurfaceInk,
          borderRadius: const BorderRadius.vertical(
            bottom: Radius.circular(AisMobileRadius.sheet),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const AppMark(size: 36, onInk: true),
                const SizedBox(width: AisSpace.base),
                Expanded(
                  child: Text(
                    flavor.title,
                    style: AisMobileType.label.copyWith(
                      color: t.colorTextOnInkSoft,
                    ),
                  ),
                ),
                TextButton(
                  key: const Key('language-toggle'),
                  style: TextButton.styleFrom(
                    foregroundColor: t.colorTextOnInk,
                    side: BorderSide(color: t.colorTextOnInkMuted),
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                  ),
                  onPressed: () => ref
                      .read(localeProvider.notifier)
                      .toggle(Localizations.localeOf(context)),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.translate_rounded, size: 18),
                      const SizedBox(width: 6),
                      Text(l.languageToggle),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: AisSpace.section),
            Padding(
              padding: const EdgeInsetsDirectional.only(end: AisSpace.tight),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(
                    header: true,
                    child: Text(
                      l.signInTitle,
                      style: context.style(
                        AisMobileType.display,
                        t.colorTextOnInk,
                      ),
                    ),
                  ),
                  const SizedBox(height: AisSpace.tight),
                  Text(
                    tagline,
                    style: AisMobileType.body.copyWith(
                      color: t.colorTextOnInkSoft,
                    ),
                  ),
                  const SizedBox(height: AisSpace.loose),
                  _StepDots(step: step, of: 3),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Three short bars on the ink: done, here, to come.
class _StepDots extends StatelessWidget {
  const _StepDots({required this.step, required this.of});

  final int step;
  final int of;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final duration = context.reduceMotion ? Duration.zero : AisMotion.slow;
    return Semantics(
      label: l.signInStep(step, of),
      excludeSemantics: true,
      child: Row(
        children: [
          for (var i = 1; i <= of; i++) ...[
            AnimatedContainer(
              duration: duration,
              curve: AisMotion.ease,
              width: i == step ? 28 : 12,
              height: 6,
              decoration: BoxDecoration(
                color: i <= step ? t.colorAccentLime : t.colorBorderOnInk,
                borderRadius: BorderRadius.circular(3),
              ),
            ),
            const SizedBox(width: 6),
          ],
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              l.signInStep(step, of),
              style: AisMobileType.caption.copyWith(
                color: t.colorTextOnInkMuted,
                fontWeight: AisWeight.semibold,
              ),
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
  Widget build(BuildContext context) => AisButton(
    key: buttonKey,
    label: label,
    busy: busy,
    onPressed: onPressed,
    size: AisButtonSize.large,
    trailingIcon: Icons.arrow_forward_rounded,
    expand: true,
  );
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
        const SizedBox(height: AisSpace.loose),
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
          style: AisMobileType.body.copyWith(fontFeatures: tabularFigures),
          decoration: InputDecoration(
            labelText: l.phoneLabel,
            prefixText: '+91 ',
            prefixIcon: const Icon(Icons.phone_iphone_rounded),
            helperText: l.phoneHelp,
            helperMaxLines: 2,
          ),
          onSubmitted: (_) => _submit(),
        ),
        const SizedBox(height: AisSpace.loose),
        _Submit(
          buttonKey: const Key('phone-send'),
          label: l.sendCode,
          busy: state.busy,
          onPressed: _submit,
        ),
        const SizedBox(height: AisSpace.tight),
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
          style: context.style(AisMobileType.body, t.colorTextSecondary),
        ),
        const SizedBox(height: AisSpace.base),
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
          style: AisMobileType.headline.copyWith(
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
        const SizedBox(height: AisSpace.loose),
        _Submit(
          buttonKey: const Key('code-verify'),
          label: l.verifyAction,
          busy: state.busy,
          onPressed: _submit,
        ),
        const SizedBox(height: AisSpace.tight),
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
