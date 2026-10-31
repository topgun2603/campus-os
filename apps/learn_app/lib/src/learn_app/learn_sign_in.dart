import 'dart:async';

import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:ai_school_mobile_core/auth/sign_in_controller.dart';
import 'package:ai_school_mobile_core/auth/sign_in_screen.dart'
    show signInErrorText;
import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/theme/learn_style.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'language_menu.dart';
import 'learn_arrival.dart';
import 'package:ai_school_mobile_core/learn_app/learn_kit.dart';
import 'package:ai_school_mobile_core/learn_app/learn_motion.dart';
import '../white_label.dart';

/// Sign-up for the learning app (S3-MOB-20), in its own layout: the green
/// gradient and the drawn scene across the top, a rounded mint sheet that
/// rises below it, one step on it at a time. The steps and the rules are the
/// same controller's as the school apps' sign-in - a name, a phone and the
/// one 18+ confirmation, then a code - and only the look is the learning
/// app's. There is no age question and no child's path (S4-MOB-03, ADR-0020
/// section 4 as amended): a parent signs up and adds their children after.
///
/// [returning] is the way back in for an account that exists (S4-MOB-11):
/// "Welcome back", a phone and its code, and nothing else to fill. Each form
/// links to the other, so a person on the wrong one is one tap from the right.
class LearnSignInScreen extends ConsumerStatefulWidget {
  const LearnSignInScreen({super.key, this.returning = false});

  final bool returning;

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
    // told: this app starts at its own form, not at "which school".
    Future.microtask(() {
      if (mounted) {
        ref
            .read(signInControllerProvider.notifier)
            .beginOpen(returning: widget.returning);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final state = ref.watch(signInControllerProvider);
    // The first frame, before the controller has been told: never a flash of
    // a school's step.
    final shown = state.open && state.step == SignInStep.code
        ? SignInStep.code
        : SignInStep.phone;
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
                        tooltip: l.learnBack,
                        onInk: true,
                        onPressed: () => shown == SignInStep.phone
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
                          top: Radius.circular(
                            AppIdentity.current.brand.shape!.sheet,
                          ),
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
                            _Dots(step: shown == SignInStep.code ? 2 : 1),
                            const SizedBox(height: AisSpace.loose),
                            Semantics(
                              header: true,
                              child: Text(
                                shown == SignInStep.code
                                    ? l.codeStepTitle
                                    : widget.returning
                                    ? l.learnSignInTitle
                                    : l.learnSignUpTitle,
                                style: AisMobileType.headline.copyWith(
                                  color: t.colorTextPrimary,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                            if (widget.returning &&
                                shown == SignInStep.phone) ...[
                              const SizedBox(height: AisSpace.tight),
                              Text(
                                l.learnSignInLead,
                                style: AisMobileType.body.copyWith(
                                  color: t.colorTextMuted,
                                ),
                              ),
                            ],
                            const SizedBox(height: AisSpace.loose),
                            Swap(
                              child: KeyedSubtree(
                                key: ValueKey(shown),
                                child: shown == SignInStep.code
                                    ? const _CodeStep()
                                    : const _PhoneStep(),
                              ),
                            ),
                            if (state.error != null) ...[
                              const SizedBox(height: AisSpace.base),
                              InlineNotice(
                                key: const Key('sign-in-error'),
                                message: signInErrorText(l, state.error!),
                                offline: state.error == SignInError.offline,
                              ),
                            ],
                            if (shown == SignInStep.phone) ...[
                              const SizedBox(height: AisSpace.base),
                              Center(
                                child: TextButton(
                                  key: const Key('sign-in-switch'),
                                  onPressed: () => context.go(
                                    widget.returning
                                        ? '/sign-in'
                                        : '/sign-in?returning=1',
                                  ),
                                  child: Text(
                                    widget.returning
                                        ? l.learnNoAccount
                                        : l.learnHaveAccount,
                                    textAlign: TextAlign.center,
                                    style: AisMobileType.body.copyWith(
                                      color: t.colorAccentIndigo,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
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

/// Two dots: the form, then the code.
class _Dots extends StatelessWidget {
  const _Dots({required this.step});

  final int step;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Semantics(
      label: l.signInStep(step, 2),
      excludeSemantics: true,
      child: Row(
        children: [
          for (var i = 1; i <= 2; i++) ...[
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

/// The form's one required confirmation (ADR-0020 section 4, as amended):
/// only adults sign up, and a parent adds their children afterwards. The
/// whole card is the switch; it turns mint with a green tick once confirmed.
class _AdultConfirm extends StatelessWidget {
  const _AdultConfirm({required this.value, required this.onChanged});

  final bool value;
  final ValueChanged<bool>? onChanged;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final radius = BorderRadius.circular(LearnStyle.of(context).shape.card);
    final duration = context.reduceMotion ? Duration.zero : AisMotion.base;
    final enabled = onChanged != null;
    return Semantics(
      key: const Key('adult-confirm'),
      checked: value,
      enabled: enabled,
      label: l.adultConfirm,
      excludeSemantics: true,
      onTap: enabled ? () => onChanged!(!value) : null,
      child: Pressable(
        button: false,
        onTap: enabled ? () => onChanged!(!value) : null,
        borderRadius: radius,
        child: AnimatedContainer(
          duration: duration,
          curve: AisMotion.ease,
          constraints: const BoxConstraints(
            minHeight: AisMobileLayout.touchTarget,
          ),
          padding: const EdgeInsets.all(AisSpace.base),
          decoration: BoxDecoration(
            color: value ? look.mint : t.colorSurfaceCard,
            borderRadius: radius,
            border: Border.all(
              color: value ? t.colorAccentIndigo : t.colorBorderStrong,
              width: 1.5,
            ),
          ),
          // The tick goes above the words once they would be squeezed beside
          // it: Tamil at 320 dp and 200% text would break inside its words.
          child: LearnFlexRow(
            reserve: 26 + AisSpace.base,
            trailingGap: 0,
            crossAxisAlignment: CrossAxisAlignment.start,
            leading: AnimatedContainer(
              duration: duration,
              curve: AisMotion.ease,
              width: 26,
              height: 26,
              decoration: BoxDecoration(
                color: value ? t.colorAccentIndigo : t.colorSurfaceCard,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(
                  color: value ? t.colorAccentIndigo : t.colorBorderStrong,
                  width: 2,
                ),
              ),
              child: value
                  ? Icon(
                      Icons.check_rounded,
                      size: 18,
                      color: t.colorTextOnAccent,
                    )
                  : null,
            ),
            body: Text(
              l.adultConfirm,
              style: AisMobileType.body.copyWith(
                color: value ? look.mintInk : t.colorTextPrimary,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ),
      ),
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
    // Coming back: the number is the whole form.
    final returning = state.returning;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!returning) ...[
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
        ],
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
            helperText: returning ? null : l.phoneHelpOpen,
            helperMaxLines: 2,
          ),
          onSubmitted: (_) => _submit(),
        ),
        if (!returning) ...[
          const SizedBox(height: AisSpace.base),
          _AdultConfirm(
            value: state.adultConfirmed,
            onChanged: state.busy
                ? null
                : ref.read(signInControllerProvider.notifier).confirmAdult,
          ),
        ],
        const SizedBox(height: AisSpace.loose),
        // Asleep until the confirmation is ticked: only adults sign up.
        AisButton(
          key: const Key('phone-send'),
          label: l.sendCode,
          busy: state.busy,
          size: AisButtonSize.large,
          trailingIcon: Icons.arrow_forward_rounded,
          expand: true,
          onPressed: returning || state.adultConfirmed ? _submit : null,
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
