import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/auth/firebase_prover.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/theme/learn_style.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'learn_proof.dart';

/// The words for a [ProofError].
String proofErrorText(AppLocalizations l, ProofError e, String email) =>
    switch (e) {
      ProofError.closed => l.proofGoogleClosed,
      ProofError.offline => l.proofOffline,
      ProofError.unavailable => l.proofUnavailable,
      ProofError.firebaseOff => l.proofWaysOff,
      ProofError.busy => l.proofBusy,
      ProofError.invalidEmail => l.proofEmailInvalid,
      ProofError.wrongEmail => l.proofWrongEmail,
      ProofError.linkExpired => l.proofLinkExpired,
      ProofError.notALink => l.proofNotALink,
      ProofError.proof => l.proofExpired,
      ProofError.disabled => l.proofDisabled,
      ProofError.nameMissing => l.errNameMissing,
      ProofError.phoneInvalid => l.errPhoneInvalid,
      ProofError.wrongCode => l.errWrongCode,
      ProofError.adultOnly => l.errAdultOnly,
      ProofError.failed => l.proofFailed,
    };

/// A notice for [e]: quiet for a closed Google sheet or a switched-off way.
Widget proofNotice(BuildContext context, ProofError e, String email) {
  final l = AppLocalizations.of(context);
  final quiet =
      e == ProofError.closed ||
      e == ProofError.unavailable ||
      e == ProofError.firebaseOff;
  return InlineNotice(
    key: const Key('proof-error'),
    message: proofErrorText(l, e, email),
    offline: e == ProofError.offline,
    tone: quiet ? CosTone.info : null,
  );
}

/// Continue with Google, Continue with email, then "or use your mobile
/// number" over the phone form. With Firebase off on the server or in this
/// build, a note in their place: the phone works as always.
class ProofWays extends ConsumerWidget {
  const ProofWays({super.key, required this.returning});

  final bool returning;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final prover = ref.watch(firebaseProverProvider);
    // The server is asked only when this build could use the answer.
    final serverOn =
        !prover.available || (ref.watch(learnFirebaseOnProvider).value ?? true);
    final state = ref.watch(learnProofProvider);
    final controller = ref.read(learnProofProvider.notifier);
    final on = prover.available && serverOn;

    final divider = Padding(
      padding: const EdgeInsets.symmetric(vertical: CosSpace.base),
      // The words take what they need, up to most of the row, and wrap
      // rather than push the rules off a narrow phone at large text.
      child: LayoutBuilder(
        builder: (context, box) => Row(
          children: [
            Expanded(child: Divider(color: t.colorBorderHairline)),
            ConstrainedBox(
              constraints: BoxConstraints(maxWidth: box.maxWidth * 0.75),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: CosSpace.tight,
                ),
                child: Text(
                  l.proofOrPhone,
                  textAlign: TextAlign.center,
                  style: CosMobileType.caption.copyWith(
                    color: t.colorTextMuted,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
            Expanded(child: Divider(color: t.colorBorderHairline)),
          ],
        ),
      ),
    );

    if (!on) {
      return Column(
        key: const Key('proof-ways-off'),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InlineNotice(message: l.proofWaysOff, tone: CosTone.info),
          const SizedBox(height: CosSpace.base),
        ],
      );
    }
    return Column(
      key: const Key('proof-ways'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _WayButton(
          key: const Key('proof-google'),
          label: state.googleBusy ? l.proofOpeningGoogle : l.proofGoogle,
          leading: const SizedBox.square(
            dimension: 22,
            child: CustomPaint(painter: GoogleMarkPainter()),
          ),
          busy: state.googleBusy,
          onPressed: state.busy
              ? null
              : () => controller.google(returning: returning),
        ),
        if (prover.emailLinkAvailable) ...[
          const SizedBox(height: CosSpace.tight),
          _WayButton(
            key: const Key('proof-email'),
            label: l.proofEmail,
            leading: Icon(
              Icons.mail_outline_rounded,
              size: 22,
              color: t.colorAccentIndigo,
            ),
            onPressed: state.busy || state.googleBusy
                ? null
                : () => controller.startEmail(returning: returning),
          ),
        ],
        if (state.error != null && state.step == ProofStep.idle) ...[
          const SizedBox(height: CosSpace.base),
          proofNotice(context, state.error!, state.email),
        ],
        divider,
      ],
    );
  }
}

/// Every step after a button is pressed: the email, the inbox, the account
/// the proof found or did not, finishing a new account, adding the email to
/// a phone's account.
class ProofPanel extends ConsumerStatefulWidget {
  const ProofPanel({super.key});

  @override
  ConsumerState<ProofPanel> createState() => _ProofPanelState();
}

class _ProofPanelState extends ConsumerState<ProofPanel> {
  final _email = TextEditingController();
  final _link = TextEditingController();
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _code = TextEditingController();
  bool _named = false;

  @override
  void dispose() {
    for (final c in [_email, _link, _name, _phone, _code]) {
      c.dispose();
    }
    super.dispose();
  }

  Widget _title(String text, {String? lead}) {
    final t = context.tokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(
          header: true,
          child: Text(
            text,
            textAlign: TextAlign.center,
            style: context
                .scripted(CosMobileType.headline)
                .copyWith(color: t.colorTextPrimary, fontWeight: FontWeight.w800),
          ),
        ),
        if (lead != null) ...[
          const SizedBox(height: CosSpace.tight),
          Text(
            lead,
            textAlign: TextAlign.center,
            style: CosMobileType.body.copyWith(color: t.colorTextMuted),
          ),
        ],
        const SizedBox(height: CosSpace.loose),
      ],
    );
  }

  Widget _chip(Proof proof) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    return Container(
      key: const Key('proof-chip'),
      margin: const EdgeInsets.only(bottom: CosSpace.base),
      padding: const EdgeInsets.all(CosSpace.tight),
      decoration: BoxDecoration(
        color: look.mint,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: t.colorBorderHairline),
      ),
      child: Row(
        children: [
          CircleAvatar(
            radius: 18,
            backgroundColor: t.colorAccentIndigo,
            child: Text(
              (proof.name.isNotEmpty ? proof.name : proof.email)
                  .characters
                  .first
                  .toUpperCase(),
              style: TextStyle(color: t.colorTextOnAccent, fontWeight: FontWeight.w800),
            ),
          ),
          const SizedBox(width: CosSpace.tight),
          Expanded(
            child: Text(
              l.proofContinuingAs(proof.email),
              style: CosMobileType.body.copyWith(
                color: look.mintInk,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final state = ref.watch(learnProofProvider);
    final c = ref.read(learnProofProvider.notifier);
    final error = state.error == null
        ? null
        : Padding(
            padding: const EdgeInsets.only(top: CosSpace.base),
            child: proofNotice(context, state.error!, state.email),
          );
    final back = Align(
      alignment: AlignmentDirectional.centerStart,
      child: TextButton.icon(
        key: const Key('proof-back'),
        onPressed: state.busy ? null : c.back,
        icon: const Icon(Icons.arrow_back_rounded),
        label: Text(l.proofTryAnotherWay),
      ),
    );

    switch (state.step) {
      case ProofStep.idle:
        return const SizedBox.shrink();
      case ProofStep.email:
        if (_email.text.isEmpty && state.email.isNotEmpty) _email.text = state.email;
        return Column(
          key: const Key('proof-email-step'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            back,
            _title(l.proofEmailTitle, lead: l.proofEmailLead),
            TextField(
              key: const Key('proof-email-field'),
              controller: _email,
              enabled: !state.busy,
              keyboardType: TextInputType.emailAddress,
              autofillHints: const [AutofillHints.email],
              textInputAction: TextInputAction.done,
              decoration: InputDecoration(
                labelText: l.proofEmailLabel,
                prefixIcon: const Icon(Icons.mail_outline_rounded),
              ),
              onSubmitted: (_) => c.sendLink(_email.text),
            ),
            ?error,
            const SizedBox(height: CosSpace.loose),
            CosButton(
              key: const Key('proof-send-link'),
              label: l.proofSendLink,
              busy: state.busy,
              size: CosButtonSize.large,
              trailingIcon: Icons.arrow_forward_rounded,
              expand: true,
              onPressed: () => c.sendLink(_email.text),
            ),
          ],
        );
      case ProofStep.emailSent:
        final wait = state.resendAt == null
            ? 0
            : (state.resendAt!.difference(clock.now()).inMilliseconds / 1000).ceil();
        return Column(
          key: const Key('proof-sent-step'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Icon(Icons.mark_email_read_rounded, size: 48, color: t.colorAccentIndigo),
            const SizedBox(height: CosSpace.tight),
            _title(l.proofSentTitle, lead: l.proofSentLead(state.email)),
            Text(l.proofSentHow, style: CosMobileType.body.copyWith(color: t.colorTextPrimary)),
            const SizedBox(height: CosSpace.base),
            TextField(
              key: const Key('proof-link-field'),
              controller: _link,
              enabled: !state.busy,
              keyboardType: TextInputType.url,
              decoration: InputDecoration(
                labelText: l.proofPasteLabel,
                prefixIcon: const Icon(Icons.link_rounded),
                suffixIcon: IconButton(
                  tooltip: l.proofPasteLabel,
                  icon: const Icon(Icons.content_paste_rounded),
                  onPressed: () async {
                    final data = await Clipboard.getData(Clipboard.kTextPlain);
                    if (data?.text != null) _link.text = data!.text!;
                  },
                ),
              ),
              onSubmitted: (_) => c.completeLink(_link.text),
            ),
            ?error,
            const SizedBox(height: CosSpace.loose),
            CosButton(
              key: const Key('proof-paste-link'),
              label: l.proofPasteAction,
              busy: state.busy,
              size: CosButtonSize.large,
              trailingIcon: Icons.arrow_forward_rounded,
              expand: true,
              onPressed: () => c.completeLink(_link.text),
            ),
            const SizedBox(height: CosSpace.tight),
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              children: [
                TextButton(
                  key: const Key('proof-resend-link'),
                  onPressed: wait > 0 || state.busy ? null : c.resendLink,
                  child: Text(wait > 0 ? l.proofResendIn(wait) : l.proofResendLink),
                ),
                TextButton(
                  key: const Key('proof-other-email'),
                  onPressed: state.busy ? null : c.back,
                  child: Text(l.proofOtherEmail),
                ),
              ],
            ),
          ],
        );
      case ProofStep.resolving:
        return Column(
          key: const Key('proof-resolving'),
          children: [
            const SizedBox(height: CosSpace.loose),
            const CircularProgressIndicator(),
            const SizedBox(height: CosSpace.base),
            Text(l.proofSigningIn, style: CosMobileType.body.copyWith(color: t.colorTextMuted)),
          ],
        );
      case ProofStep.noAccount:
        final proof = state.proof!;
        Widget choice(Key key, IconData icon, String title, String? body, VoidCallback onTap) =>
            Padding(
              padding: const EdgeInsets.only(bottom: CosSpace.tight),
              child: Material(
                color: t.colorSurfaceCard,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(18),
                  side: BorderSide(color: t.colorBorderStrong),
                ),
                child: ListTile(
                  key: key,
                  contentPadding: const EdgeInsets.symmetric(horizontal: CosSpace.base, vertical: 4),
                  leading: Icon(icon, color: t.colorAccentIndigo),
                  title: Text(title, style: CosMobileType.body.copyWith(fontWeight: FontWeight.w700)),
                  subtitle: body == null ? null : Text(body),
                  trailing: const Icon(Icons.chevron_right_rounded),
                  onTap: onTap,
                ),
              ),
            );
        return Column(
          key: const Key('proof-no-account'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            back,
            _title(l.proofNoAccountTitle, lead: l.proofNoAccountLead(proof.email)),
            choice(const Key('proof-create'), Icons.person_add_alt_rounded, l.proofCreate, null, c.toFinish),
            choice(
              const Key('proof-joined-with-phone'),
              Icons.phone_iphone_rounded,
              l.proofJoinedWithPhone,
              l.proofJoinedWithPhoneLead,
              c.toLinkPhone,
            ),
          ],
        );
      case ProofStep.finish:
        final proof = state.proof!;
        if (!_named) {
          _named = true;
          _name.text = proof.name;
        }
        return Column(
          key: const Key('proof-finish'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            back,
            _title(l.proofFinishTitle, lead: l.proofFinishLead),
            _chip(proof),
            TextField(
              key: const Key('proof-name-field'),
              controller: _name,
              enabled: !state.busy,
              textCapitalization: TextCapitalization.words,
              autofillHints: const [AutofillHints.name],
              decoration: InputDecoration(
                labelText: l.nameLabel,
                prefixIcon: const Icon(Icons.person_rounded),
              ),
            ),
            const SizedBox(height: CosSpace.base),
            CheckboxListTile(
              key: const Key('proof-adult'),
              value: state.adultConfirmed,
              onChanged: state.busy ? null : (v) => c.confirmAdult(v ?? false),
              controlAffinity: ListTileControlAffinity.leading,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
                side: BorderSide(color: t.colorBorderStrong),
              ),
              title: Text(l.adultConfirm, style: CosMobileType.body.copyWith(fontWeight: FontWeight.w600)),
            ),
            ?error,
            const SizedBox(height: CosSpace.loose),
            // Asleep until the confirmation is ticked: only adults sign up.
            CosButton(
              key: const Key('proof-create-account'),
              label: l.proofCreateAction,
              busy: state.busy,
              size: CosButtonSize.large,
              trailingIcon: Icons.arrow_forward_rounded,
              expand: true,
              onPressed: state.adultConfirmed ? () => c.create(_name.text) : null,
            ),
          ],
        );
      case ProofStep.linkPhone:
        return Column(
          key: const Key('proof-link-phone'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            back,
            _title(l.proofLinkTitle, lead: l.proofLinkLead(state.proof!.email)),
            TextField(
              key: const Key('proof-phone-field'),
              controller: _phone,
              enabled: !state.busy,
              keyboardType: TextInputType.phone,
              autofillHints: const [AutofillHints.telephoneNumber],
              decoration: InputDecoration(
                labelText: l.phoneLabel,
                prefixText: '+91 ',
                prefixIcon: const Icon(Icons.phone_iphone_rounded),
              ),
              onSubmitted: (_) => c.requestLinkCode(_phone.text),
            ),
            ?error,
            const SizedBox(height: CosSpace.loose),
            CosButton(
              key: const Key('proof-link-send'),
              label: l.sendCode,
              busy: state.busy,
              size: CosButtonSize.large,
              trailingIcon: Icons.arrow_forward_rounded,
              expand: true,
              onPressed: () => c.requestLinkCode(_phone.text),
            ),
          ],
        );
      case ProofStep.linkCode:
        return Column(
          key: const Key('proof-link-code'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            back,
            _title(l.codeStepTitle, lead: l.codeSentTo(state.phone)),
            TextField(
              key: const Key('proof-code-field'),
              controller: _code,
              enabled: !state.busy,
              autofocus: true,
              keyboardType: TextInputType.number,
              autofillHints: const [AutofillHints.oneTimeCode],
              inputFormatters: [
                FilteringTextInputFormatter.digitsOnly,
                LengthLimitingTextInputFormatter(6),
              ],
              textAlign: TextAlign.center,
              style: CosMobileType.headline.copyWith(letterSpacing: 10),
              decoration: InputDecoration(labelText: l.codeLabel),
              onSubmitted: (_) => c.verifyLinkCode(_code.text),
            ),
            ?error,
            const SizedBox(height: CosSpace.loose),
            CosButton(
              key: const Key('proof-link-verify'),
              label: l.verifyAction,
              busy: state.busy,
              size: CosButtonSize.large,
              trailingIcon: Icons.arrow_forward_rounded,
              expand: true,
              onPressed: () => c.verifyLinkCode(_code.text),
            ),
          ],
        );
      case ProofStep.linkedNot:
        return Column(
          key: const Key('proof-linked-not'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            InlineNotice(message: l.proofLinkedNot(state.proof!.email), tone: CosTone.info),
            const SizedBox(height: CosSpace.loose),
            CosButton(
              key: const Key('proof-carry-on'),
              label: l.learnContinue,
              size: CosButtonSize.large,
              trailingIcon: Icons.arrow_forward_rounded,
              expand: true,
              onPressed: c.carryOn,
            ),
          ],
        );
    }
  }
}

/// One way in: a white pill with its mark, as wide as the form.
class _WayButton extends StatelessWidget {
  const _WayButton({
    super.key,
    required this.label,
    required this.leading,
    required this.onPressed,
    this.busy = false,
  });

  final String label;
  final Widget leading;
  final VoidCallback? onPressed;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final height = LearnStyle.maybeOf(context)?.shape.button ?? 56.0;
    final enabled = onPressed != null && !busy;
    return Semantics(
      button: true,
      enabled: enabled,
      label: label,
      excludeSemantics: true,
      child: Opacity(
        opacity: onPressed == null && !busy ? 0.55 : 1,
        child: Pressable(
          button: false,
          onTap: enabled ? onPressed : null,
          borderRadius: BorderRadius.circular(height),
          decoration: ShapeDecoration(
            color: t.colorSurfaceCard,
            shape: StadiumBorder(side: BorderSide(color: t.colorBorderStrong)),
          ),
          child: Container(
            constraints: BoxConstraints(minHeight: height),
            padding: const EdgeInsets.symmetric(
              horizontal: CosMobileLayout.gutter,
              vertical: 6,
            ),
            alignment: Alignment.center,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (busy)
                  const SizedBox.square(
                    dimension: 20,
                    child: CircularProgressIndicator(strokeWidth: 2.5),
                  )
                else
                  leading,
                const SizedBox(width: CosSpace.tight + 2),
                Flexible(
                  child: Text(
                    label,
                    textAlign: TextAlign.center,
                    style: CosMobileType.subtitle.copyWith(
                      color: t.colorTextPrimary,
                      fontWeight: FontWeight.w700,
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

/// Google's four-colour G, as its sign-in guidelines ask a "Continue with
/// Google" button to carry: drawn, so no image asset is needed.
class GoogleMarkPainter extends CustomPainter {
  const GoogleMarkPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.shortestSide;
    final stroke = s * 0.2;
    final rect = Rect.fromCircle(
      center: Offset(size.width / 2, size.height / 2),
      radius: (s - stroke) / 2,
    );
    Paint arc(Color c) => Paint()
      ..color = c
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke;
    const deg = 3.14159265 / 180;
    // Angles clockwise from three o'clock.
    canvas.drawArc(rect, -40 * deg, -100 * deg, false, arc(const Color(0xFFEA4335)));
    canvas.drawArc(rect, -140 * deg, -90 * deg, false, arc(const Color(0xFFFBBC05)));
    canvas.drawArc(rect, 130 * deg, -90 * deg, false, arc(const Color(0xFF34A853)));
    canvas.drawArc(rect, 40 * deg, -40 * deg, false, arc(const Color(0xFF4285F4)));
    // The bar.
    canvas.drawRect(
      Rect.fromLTWH(
        size.width / 2,
        size.height / 2 - stroke / 2,
        rect.width / 2 + stroke / 2,
        stroke,
      ),
      Paint()..color = const Color(0xFF4285F4),
    );
  }

  @override
  bool shouldRepaint(GoogleMarkPainter old) => false;
}
