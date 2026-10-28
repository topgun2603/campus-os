import 'dart:async';

import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../auth/sign_in_controller.dart';
import '../auth/sign_in_screen.dart' show signInErrorText;
import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import '../theme/learn_style.dart';
import '../ui/kit.dart';
import 'language_menu.dart';
import 'learn_arrival.dart';
import 'learn_kit.dart';
import 'learn_motion.dart';

/// Sign-up for the learning app (S3-MOB-20), in its own layout: the green
/// gradient and the drawn scene across the top, a rounded mint sheet that
/// rises below it, one question on it at a time. The steps and the rules are the same
/// controller's as the school apps' sign-in - an age question, a name and a
/// phone, a code - and only the look is the learning app's.
class LearnSignInScreen extends ConsumerStatefulWidget {
  const LearnSignInScreen({super.key});

  @override
  ConsumerState<LearnSignInScreen> createState() => _LearnSignInScreenState();
}

class _LearnSignInScreenState extends ConsumerState<LearnSignInScreen>
    with SingleTickerProviderStateMixin, LearnOneShot<LearnSignInScreen> {
  @override
  Duration get oneShotDuration => AisMobileMotion.enter * 2;

  @override
  void initState() {
    super.initState();
    // After the first build has watched the controller, so it is alive to be
    // told: this app starts at the age question, not at "which school".
    Future.microtask(() {
      if (mounted) ref.read(signInControllerProvider.notifier).beginOpen();
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final state = ref.watch(signInControllerProvider);
    // The first frame, before the controller has been told: never a flash of
    // a school's step.
    final shown = state.open ? state.step : SignInStep.age;
    final top = MediaQuery.paddingOf(context).top;
    final keyboard = MediaQuery.viewInsetsOf(context).bottom > 0;

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        key: const Key('learn-sign-in'),
        body: DecoratedBox(
          decoration: learnHero(context),
          child: HeroRings(
            child: Column(
              children: [
                Padding(
                  padding: EdgeInsets.fromLTRB(
                    AisSpace.tight,
                    top + AisSpace.tight,
                    AisSpace.base,
                    0,
                  ),
                  child: Row(
                    children: [
                      AisIconButton(
                        icon: Icons.arrow_back_rounded,
                        tooltip: l.minorBack,
                        onInk: true,
                        onPressed: () => shown == SignInStep.age
                            ? context.go('/welcome')
                            : ref
                                  .read(signInControllerProvider.notifier)
                                  .back(),
                      ),
                      const Spacer(),
                      const LanguageMenu(onInk: true),
                    ],
                  ),
                ),
                if (!keyboard)
                  const Padding(
                    padding: EdgeInsets.only(bottom: AisSpace.base),
                    child: LearnScene(size: 150),
                  ),
                Expanded(
                  child: RiseIn(
                    animation: motion,
                    child: Container(
                      width: double.infinity,
                      decoration: BoxDecoration(
                        color: t.colorSurfacePaper,
                        borderRadius: BorderRadius.vertical(
                          top: Radius.circular(AisBrands.learn.shape!.sheet),
                        ),
                      ),
                      child: SingleChildScrollView(
                        padding: EdgeInsets.fromLTRB(
                          AisMobileLayout.gutter + 4,
                          AisSpace.section,
                          AisMobileLayout.gutter + 4,
                          MediaQuery.viewInsetsOf(context).bottom +
                              MediaQuery.paddingOf(context).bottom +
                              AisSpace.section,
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            _Dots(
                              step: switch (shown) {
                                SignInStep.phone => 2,
                                SignInStep.code => 3,
                                _ => 1,
                              },
                            ),
                            const SizedBox(height: AisSpace.loose),
                            Semantics(
                              header: true,
                              child: Text(
                                switch (shown) {
                                  SignInStep.phone => l.phoneStepTitle,
                                  SignInStep.code => l.codeStepTitle,
                                  SignInStep.minor => l.minorStepTitle,
                                  _ => l.ageStepTitle,
                                },
                                style: AisMobileType.headline.copyWith(
                                  color: t.colorTextPrimary,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                            const SizedBox(height: AisSpace.loose),
                            Swap(
                              child: KeyedSubtree(
                                key: ValueKey(shown),
                                child: switch (shown) {
                                  SignInStep.phone => const _PhoneStep(),
                                  SignInStep.code => const _CodeStep(),
                                  SignInStep.minor => const _MinorStep(),
                                  _ => const _AgeStep(),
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
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Three dots: done, here, to come.
class _Dots extends StatelessWidget {
  const _Dots({required this.step});

  final int step;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Semantics(
      label: l.signInStep(step, 3),
      excludeSemantics: true,
      child: Row(
        children: [
          for (var i = 1; i <= 3; i++) ...[
            AnimatedContainer(
              duration: context.reduceMotion ? Duration.zero : AisMotion.slow,
              curve: AisMotion.ease,
              width: i == step ? 32 : 10,
              height: 10,
              decoration: BoxDecoration(
                color: i <= step ? t.colorAccentIndigo : t.colorBorderStrong,
                borderRadius: BorderRadius.circular(5),
              ),
            ),
            const SizedBox(width: 6),
          ],
        ],
      ),
    );
  }
}

/// One big tappable answer: an icon on a tint, a title, a line under it.
class _Choice extends StatelessWidget {
  const _Choice({
    required this.buttonKey,
    required this.icon,
    required this.title,
    required this.onTap,
    this.warm = false,
  });

  final Key buttonKey;
  final IconData icon;
  final String title;
  final VoidCallback onTap;
  final bool warm;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    return AisCard(
      key: buttonKey,
      onTap: onTap,
      semanticLabel: title,
      padding: const EdgeInsets.all(AisMobileLayout.cardPadding),
      child: Row(
        children: [
          LearnIconDisc(icon: icon, warm: warm),
          const SizedBox(width: AisSpace.base),
          Expanded(
            child: Text(
              title,
              style: context
                  .scripted(AisMobileType.subtitle)
                  .copyWith(
                    color: t.colorTextPrimary,
                    fontWeight: FontWeight.w700,
                  ),
            ),
          ),
          const SizedBox(width: AisSpace.tight),
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(color: look.cta, shape: BoxShape.circle),
            child: Icon(
              Icons.arrow_forward_rounded,
              size: 20,
              color: look.onCta,
            ),
          ),
        ],
      ),
    );
  }
}

class _AgeStep extends ConsumerWidget {
  const _AgeStep();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final controller = ref.read(signInControllerProvider.notifier);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          l.ageStepBody,
          style: AisMobileType.body.copyWith(color: t.colorTextMuted),
        ),
        const SizedBox(height: AisSpace.loose),
        Appear(
          child: _Choice(
            buttonKey: const Key('age-adult'),
            icon: Icons.person_rounded,
            title: l.ageAdult,
            onTap: () => controller.chooseAge(adult: true),
          ),
        ),
        const SizedBox(height: AisSpace.base),
        Appear(
          index: 2,
          child: _Choice(
            buttonKey: const Key('age-minor'),
            icon: Icons.child_care_rounded,
            title: l.ageMinor,
            warm: true,
            onTap: () => controller.chooseAge(adult: false),
          ),
        ),
      ],
    );
  }
}

class _MinorStep extends ConsumerWidget {
  const _MinorStep();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // A grown-up and a child, side by side: the picture says who to ask
        // before the sentence does.
        const Center(
          child: PopIn(child: AisIllustration(AisIllustrationKind.family)),
        ),
        const SizedBox(height: AisSpace.base),
        AisCard(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const LearnIconDisc(
                icon: Icons.family_restroom_rounded,
                size: 44,
                warm: true,
              ),
              const SizedBox(width: AisSpace.base),
              Expanded(
                child: Text(
                  l.minorStepBody,
                  style: AisMobileType.body.copyWith(
                    color: t.colorTextSecondary,
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: AisSpace.loose),
        AisButton(
          key: const Key('minor-back'),
          label: l.minorBack,
          variant: AisButtonVariant.tonal,
          size: AisButtonSize.large,
          expand: true,
          onPressed: ref.read(signInControllerProvider.notifier).back,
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
  late final _phone = TextEditingController(
    text: _local(ref.read(signInControllerProvider).phone),
  );
  late final _name = TextEditingController(
    text: ref.read(signInControllerProvider).fullName,
  );

  static String _local(String e164) =>
      e164.startsWith('+91') ? e164.substring(3) : e164;

  @override
  void dispose() {
    _phone.dispose();
    _name.dispose();
    super.dispose();
  }

  void _submit() => ref
      .read(signInControllerProvider.notifier)
      .requestCode(_phone.text, name: _name.text);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(signInControllerProvider);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          key: const Key('name-field'),
          controller: _name,
          enabled: !state.busy,
          textCapitalization: TextCapitalization.words,
          autofillHints: const [AutofillHints.name],
          textInputAction: TextInputAction.next,
          decoration: InputDecoration(
            labelText: l.nameLabel,
            prefixIcon: const Icon(Icons.person_rounded),
          ),
        ),
        const SizedBox(height: AisSpace.base),
        TextField(
          key: const Key('phone-field'),
          controller: _phone,
          enabled: !state.busy,
          keyboardType: TextInputType.phone,
          autofillHints: const [AutofillHints.telephoneNumber],
          textInputAction: TextInputAction.done,
          style: AisMobileType.body.copyWith(fontFeatures: tabularFigures),
          decoration: InputDecoration(
            labelText: l.phoneLabel,
            prefixText: '+91 ',
            prefixIcon: const Icon(Icons.phone_iphone_rounded),
            helperText: l.phoneHelpOpen,
            helperMaxLines: 2,
          ),
          onSubmitted: (_) => _submit(),
        ),
        const SizedBox(height: AisSpace.loose),
        AisButton(
          key: const Key('phone-send'),
          label: l.sendCode,
          busy: state.busy,
          size: AisButtonSize.large,
          trailingIcon: Icons.arrow_forward_rounded,
          expand: true,
          onPressed: _submit,
        ),
        const SizedBox(height: AisSpace.tight),
        TextButton(
          key: const Key('change-school'),
          onPressed: state.busy
              ? null
              : ref.read(signInControllerProvider.notifier).back,
          child: Text(l.changeAge),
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
    // Redraws the resend countdown, only while this step is on screen.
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

  Future<void> _submit() async {
    // Read before the await: a code that works signs the learner in, and the
    // router replaces this screen before verify returns.
    final arrival = ref.read(learnArrivalProvider.notifier);
    final ok = await ref
        .read(signInControllerProvider.notifier)
        .verify(_controller.text);
    if (ok) arrival.celebrate();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final state = ref.watch(signInControllerProvider);
    final controller = ref.read(signInControllerProvider.notifier);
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
          style: AisMobileType.body.copyWith(color: t.colorTextMuted),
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
          textAlign: TextAlign.center,
          style: AisMobileType.headline.copyWith(
            letterSpacing: 10,
            fontFeatures: tabularFigures,
            color: t.colorTextPrimary,
            fontWeight: FontWeight.w800,
          ),
          decoration: InputDecoration(
            labelText: l.codeLabel,
            helperText: showAttempts
                ? l.attemptsLeft(state.attemptsLeft)
                : null,
          ),
          onSubmitted: (_) => _submit(),
        ),
        const SizedBox(height: AisSpace.loose),
        AisButton(
          key: const Key('code-verify'),
          label: l.verifyAction,
          busy: state.busy,
          size: AisButtonSize.large,
          trailingIcon: Icons.arrow_forward_rounded,
          expand: true,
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
