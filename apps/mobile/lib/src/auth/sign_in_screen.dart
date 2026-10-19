import 'dart:async';

import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../locale.dart';
import '../theme/ais_tokens.dart';
import '../widgets/state_panel.dart';
import 'sign_in_controller.dart';

/// Sign-in for all three apps: school, phone, one-time code.
class SignInScreen extends ConsumerWidget {
  const SignInScreen({super.key, required this.flavor});

  final Flavor flavor;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(signInControllerProvider);
    final text = Theme.of(context).textTheme;
    final t = AisTokens.of(context);

    return Scaffold(
      appBar: AppBar(
        title: Text(flavor.title),
        actions: [
          TextButton(
            key: const Key('language-toggle'),
            onPressed: () => ref
                .read(localeProvider.notifier)
                .toggle(Localizations.localeOf(context)),
            child: Text(l.languageToggle),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(AisSpace.loose),
          children: [
            Text(l.signInTitle, style: text.headlineMedium),
            const SizedBox(height: AisSpace.tight),
            Text(switch (state.step) {
              SignInStep.school => l.schoolStepTitle,
              SignInStep.phone => l.phoneStepTitle,
              SignInStep.code => l.codeStepTitle,
            }, style: text.titleMedium?.copyWith(color: t.colorTextSecondary)),
            const SizedBox(height: AisSpace.loose),
            switch (state.step) {
              SignInStep.school => const _SchoolStep(),
              SignInStep.phone => const _PhoneStep(),
              SignInStep.code => const _CodeStep(),
            },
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
    );
  }
}

String signInErrorText(AppLocalizations l, SignInError error) =>
    switch (error) {
      SignInError.schoolInvalid => l.errSchoolInvalid,
      SignInError.schoolUnknown => l.errSchoolUnknown,
      SignInError.phoneInvalid => l.errPhoneInvalid,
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
  Widget build(BuildContext context) {
    return SizedBox(
      height: AisLayout.touchTarget,
      child: FilledButton(
        key: buttonKey,
        onPressed: busy ? null : onPressed,
        child: busy
            ? SizedBox.square(
                key: const Key('busy'),
                dimension: AisSpace.loose,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: AisTokens.of(context).colorTextMuted,
                ),
              )
            : Text(label),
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
          textInputAction: TextInputAction.done,
          decoration: InputDecoration(
            labelText: l.phoneLabel,
            prefixText: '+91 ',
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
    final text = Theme.of(context).textTheme;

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
        Text(l.codeSentTo(state.phone), style: text.bodyMedium),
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
          decoration: InputDecoration(
            labelText: l.codeLabel,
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
    );
  }
}
