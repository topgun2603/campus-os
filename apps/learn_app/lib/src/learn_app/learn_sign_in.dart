import 'dart:async';

import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/auth/sign_in_controller.dart';
import 'package:campus_os_mobile_core/auth/sign_in_screen.dart'
    show signInErrorText;
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/theme/learn_style.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'language_menu.dart';
import 'learn_arrival.dart';
import 'learn_proof.dart';
import 'learn_proof_views.dart';
import 'package:campus_os_mobile_core/learn_app/learn_kit.dart';
import 'package:campus_os_mobile_core/learn_app/learn_motion.dart';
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
  Duration get oneShotDuration => CosMobileMotion.enter * 2;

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

    final look = LearnStyle.of(context).look;
    final code = shown == SignInStep.code;
    final proof = ref.watch(learnProofProvider);
    final proving = proof.step != ProofStep.idle;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: learnSystemBars(),
      child: Scaffold(
        key: const Key('learn-sign-in'),
        backgroundColor: t.colorSurfaceCard,
        // Laid out as docs/design/learn-app-design-system.png draws it: the
        // mark and the name on white, "Welcome back", a Login / Sign up
        // switch, the step, and a green-and-yellow swell along the foot.
        body: Stack(
          fit: StackFit.expand,
          children: [
            if (!keyboard)
              Positioned(
                left: 0,
                right: 0,
                bottom: 0,
                height: 90 + learnBottomInset(context),
                child: const CustomPaint(painter: _Swell()),
              ),
            RiseIn(
              animation: motion,
              child: SingleChildScrollView(
                padding: EdgeInsets.fromLTRB(
                  CosMobileLayout.gutter + 4,
                  top + CosSpace.tight,
                  CosMobileLayout.gutter + 4,
                  MediaQuery.viewInsetsOf(context).bottom +
                      learnBottomInset(context) +
                      110,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        CosIconButton(
                          icon: Icons.arrow_back_rounded,
                          tooltip: l.learnBack,
                          onPressed: () => proving
                              ? ref.read(learnProofProvider.notifier).back()
                              : !code
                              ? context.go('/welcome')
                              : ref
                                    .read(signInControllerProvider.notifier)
                                    .back(),
                        ),
                        const Spacer(),
                        // Shrinks rather than pushing the row off a narrow
                        // phone at large text.
                        const Flexible(
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: AlignmentDirectional.centerEnd,
                            child: LanguageMenu(),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: CosSpace.tight),
                    Center(
                      child: AppIdentity.current.mark == null
                          ? Container(
                              width: 72,
                              height: 72,
                              decoration: BoxDecoration(
                                color: look.cta,
                                borderRadius: BorderRadius.circular(22),
                              ),
                              child: Icon(
                                Icons.eco_rounded,
                                color: look.onCta,
                                size: 40,
                              ),
                            )
                          : Image.asset(
                              AppIdentity.current.mark!,
                              width: 72,
                              height: 72,
                            ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      AppIdentity.current.title.toUpperCase(),
                      textAlign: TextAlign.center,
                      style: context
                          .scripted(CosMobileType.headline)
                          .copyWith(
                            color: t.colorAccentIndigo,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 1.5,
                          ),
                    ),
                    const SizedBox(height: CosSpace.loose),
                    // Google or the email link in progress (S4-MOB-24): its
                    // own steps in place of the phone form.
                    if (proving)
                      Swap(
                        child: KeyedSubtree(
                          key: ValueKey(proof.step),
                          child: const ProofPanel(),
                        ),
                      )
                    else ...[
                    Semantics(
                      header: true,
                      child: Text(
                        code
                            ? l.codeStepTitle
                            : widget.returning
                            ? l.authWelcomeBack
                            : l.learnSignUpTitle,
                        textAlign: TextAlign.center,
                        style: context
                            .scripted(CosMobileType.headline)
                            .copyWith(
                              color: t.colorTextPrimary,
                              fontWeight: FontWeight.w800,
                            ),
                      ),
                    ),
                    if (!code) ...[
                      const SizedBox(height: CosSpace.tight),
                      Text(
                        widget.returning ? l.learnSignInLead : l.authCreateLead,
                        textAlign: TextAlign.center,
                        style: CosMobileType.body.copyWith(
                          color: t.colorTextMuted,
                        ),
                      ),
                      const SizedBox(height: CosSpace.loose),
                      _Switch(returning: widget.returning),
                    ],
                    const SizedBox(height: CosSpace.loose),
                    if (!code) ProofWays(returning: widget.returning),
                    Swap(
                      child: KeyedSubtree(
                        key: ValueKey(shown),
                        child: code ? const _CodeStep() : const _PhoneStep(),
                      ),
                    ),
                    if (state.error != null) ...[
                      const SizedBox(height: CosSpace.base),
                      InlineNotice(
                        key: const Key('sign-in-error'),
                        message: signInErrorText(l, state.error!),
                        offline: state.error == SignInError.offline,
                      ),
                    ],
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Login / Sign up: a pill switch, the side in use filled forest green.
class _Switch extends StatelessWidget {
  const _Switch({required this.returning});

  final bool returning;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    Widget side(String label, bool on, String to, Key key) => Expanded(
      child: Semantics(
        button: true,
        selected: on,
        label: label,
        excludeSemantics: true,
        child: Pressable(
          key: key,
          button: false,
          borderRadius: BorderRadius.circular(24),
          onTap: on ? null : () => context.go(to),
          decoration: BoxDecoration(
            gradient: on
                ? LinearGradient(colors: [look.heroFrom, look.heroTo])
                : null,
            borderRadius: BorderRadius.circular(24),
          ),
          // At least a thumb tall, and taller when the words wrap.
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 44),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
              child: Center(
                child: Text(
                  label,
                  textAlign: TextAlign.center,
                  style: CosMobileType.body.copyWith(
                    color: on ? look.onHero : t.colorTextPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: t.colorSurfaceCard,
        borderRadius: BorderRadius.circular(28),
        border: Border.all(color: t.colorBorderHairline),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.05),
            blurRadius: 10,
            offset: const Offset(0, 3),
          ),
        ],
      ),
      child: Row(
        children: [
          side(
            l.authLogin,
            returning,
            '/sign-in?returning=1',
            const Key('sign-in-switch-login'),
          ),
          side(
            l.authSignUp,
            !returning,
            '/sign-in',
            const Key('sign-in-switch'),
          ),
        ],
      ),
    );
  }
}

/// The foot's swell: a yellow wave under a green one.
class _Swell extends CustomPainter {
  const _Swell();

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final yellow = Path()
      ..moveTo(0, h * 0.35)
      ..quadraticBezierTo(w * 0.35, h * 0.05, w, h * 0.3)
      ..lineTo(w, h)
      ..lineTo(0, h)
      ..close();
    canvas.drawPath(yellow, Paint()..color = const Color(0xFFFFC107));
    final green = Path()
      ..moveTo(0, h * 0.55)
      ..quadraticBezierTo(w * 0.55, h * 0.2, w, h * 0.5)
      ..lineTo(w, h)
      ..lineTo(0, h)
      ..close();
    canvas.drawPath(
      green,
      Paint()
        ..shader = const LinearGradient(
          colors: [Color(0xFF005B2A), Color(0xFF00A651)],
        ).createShader(Offset.zero & size),
    );
  }

  @override
  bool shouldRepaint(_Swell old) => false;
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
    final duration = context.reduceMotion ? Duration.zero : CosMotion.base;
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
          curve: CosMotion.ease,
          constraints: const BoxConstraints(
            minHeight: CosMobileLayout.touchTarget,
          ),
          padding: const EdgeInsets.all(CosSpace.base),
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
            reserve: 26 + CosSpace.base,
            trailingGap: 0,
            crossAxisAlignment: CrossAxisAlignment.start,
            leading: AnimatedContainer(
              duration: duration,
              curve: CosMotion.ease,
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
              style: CosMobileType.body.copyWith(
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
          const SizedBox(height: CosSpace.base),
        ],
        TextField(
          key: const Key('phone-field'),
          controller: _phone,
          enabled: !state.busy,
          keyboardType: TextInputType.phone,
          autofillHints: const [AutofillHints.telephoneNumber],
          textInputAction: TextInputAction.done,
          style: CosMobileType.body.copyWith(fontFeatures: tabularFigures),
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
          const SizedBox(height: CosSpace.base),
          _AdultConfirm(
            value: state.adultConfirmed,
            onChanged: state.busy
                ? null
                : ref.read(signInControllerProvider.notifier).confirmAdult,
          ),
        ],
        const SizedBox(height: CosSpace.loose),
        // Asleep until the confirmation is ticked: only adults sign up.
        CosButton(
          key: const Key('phone-send'),
          label: l.sendCode,
          busy: state.busy,
          size: CosButtonSize.large,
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
          style: CosMobileType.body.copyWith(color: t.colorTextMuted),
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
          textAlign: TextAlign.center,
          style: CosMobileType.headline.copyWith(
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
        const SizedBox(height: CosSpace.loose),
        CosButton(
          key: const Key('code-verify'),
          label: l.verifyAction,
          busy: state.busy,
          size: CosButtonSize.large,
          trailingIcon: Icons.arrow_forward_rounded,
          expand: true,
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
