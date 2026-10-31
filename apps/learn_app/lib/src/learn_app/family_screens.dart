import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/learn/learn_failure.dart';
import 'package:ai_school_mobile_core/learn/learn_widgets.dart';
import 'package:ai_school_mobile_core/sync/outbox.dart' show newIdempotencyKey;
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'consent_block.dart';
import 'package:ai_school_mobile_core/learn_app/learn_kit.dart';
import 'learn_page.dart';
import 'package:ai_school_mobile_core/learn_app/learner_switch.dart';
import 'package:ai_school_mobile_core/learn_app/open_gateway.dart';
import 'package:ai_school_mobile_core/learn_app/open_models.dart';
import 'open_providers.dart';

/// The family (S3-MOB-21): the children a parent added, each with the
/// consent they were added under, a way to add another, and a way to
/// withdraw consent - which removes the child's profile.
class FamilyScreen extends ConsumerWidget {
  const FamilyScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final family = ref.watch(openFamilyProvider);
    return LearnPage(
      title: l.learnFamilyTitle,
      subtitle: l.learnFamilyBody,
      onRefresh: () =>
          ref.refresh(openFamilyProvider.future).then((_) {}, onError: (_) {}),
      bottom: family.hasValue
          ? AisButton(
              key: const Key('add-child'),
              label: l.learnAddChild,
              icon: Icons.person_add_alt_1_rounded,
              size: AisButtonSize.large,
              expand: true,
              onPressed: () => context.push('/you/family/add'),
            )
          : null,
      children: switch (family) {
        AsyncData(:final value) when value.children.isEmpty => [
          StatePanel(
            state: ScreenState.empty,
            title: l.learnFamilyEmptyTitle,
            message: l.learnFamilyEmptyBody,
            illustration: AisIllustrationKind.family,
          ),
        ],
        AsyncData(:final value) => [
          for (var i = 0; i < value.children.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: AisSpace.base),
              child: Appear(
                index: i,
                child: _ChildCard(child: value.children[i]),
              ),
            ),
        ],
        AsyncError(:final error) => [
          LearnFailurePanel(
            error: error,
            errorTitle: l.learnFamilyErrorTitle,
            offlineBody: l.learnOfflineBody,
            onRetry: () => ref.invalidate(openFamilyProvider),
          ),
        ],
        _ => const [LearnListSkeleton(rows: 2)],
      },
    );
  }
}

class _ChildCard extends ConsumerStatefulWidget {
  const _ChildCard({required this.child});

  final OpenChild child;

  @override
  ConsumerState<_ChildCard> createState() => _ChildCardState();
}

class _ChildCardState extends ConsumerState<_ChildCard> {
  bool _busy = false;
  LearnFailure? _failure;

  Future<void> _withdraw() async {
    final l = AppLocalizations.of(context);
    final child = widget.child;
    final sure = await confirmLearn(
      context,
      title: l.learnWithdrawTitle(child.firstName),
      body: l.learnWithdrawBody(child.firstName),
      confirm: l.learnWithdrawConfirm,
    );
    if (!sure || !mounted) return;
    setState(() {
      _busy = true;
      _failure = null;
    });
    try {
      await ref.read(openGatewayProvider).withdrawConsent(child.id);
    } on LearnFailure catch (failure) {
      if (!mounted) return;
      // Already gone on another phone: the list catching up is the answer.
      if (failure.kind != LearnFailureKind.notFound) {
        setState(() {
          _busy = false;
          _failure = failure;
        });
        return;
      }
    }
    if (!mounted) return;
    // Learning as the child just removed? Back to the parent.
    if (ref.read(chosenLearnerProvider) == child.id) {
      await ref.read(chosenLearnerProvider.notifier).choose(null);
    }
    ref.invalidate(openFamilyProvider);
    if (mounted) showAisToast(context, l.learnWithdrawn(child.firstName));
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final child = widget.child;
    return AisCard(
      key: Key('child-${child.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const LearnIconDisc(icon: Icons.child_care_rounded, size: 48),
              const SizedBox(width: AisSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      child.fullName,
                      style: context
                          .scripted(AisMobileType.subtitle)
                          .copyWith(
                            color: t.colorTextPrimary,
                            fontWeight: FontWeight.w800,
                          ),
                    ),
                    if (child.gradeLabel != null)
                      Text(
                        child.gradeLabel!,
                        style: AisMobileType.caption.copyWith(
                          color: t.colorTextMuted,
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: AisSpace.base),
          Text(
            l.learnConsentGiven(
              learnDate(context, child.consentGivenAt),
              child.consentVersion,
            ),
            style: AisMobileType.caption.copyWith(color: t.colorTextSecondary),
          ),
          if (_failure != null) ...[
            const SizedBox(height: AisSpace.tight),
            InlineNotice(
              key: const Key('withdraw-failed'),
              offline: _failure!.kind == LearnFailureKind.offline,
              message: _failure!.kind == LearnFailureKind.offline
                  ? l.learnNotSentOffline
                  : l.errUnknown,
            ),
          ],
          const SizedBox(height: AisSpace.base),
          // The next step after adding a child (S4-MOB-03): learn as them, so
          // the store buys for them, and go and find a course.
          AisButton(
            key: Key('find-course-${child.id}'),
            label: l.learnFindCourseFor(child.firstName),
            icon: Icons.search_rounded,
            expand: true,
            onPressed: () async {
              await ref.read(chosenLearnerProvider.notifier).choose(child.id);
              if (context.mounted) context.go('/?tab=explore');
            },
          ),
          const SizedBox(height: AisSpace.tight),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: AisButton(
              key: Key('withdraw-${child.id}'),
              label: l.learnWithdrawAction,
              icon: Icons.person_remove_rounded,
              variant: AisButtonVariant.tonal,
              busy: _busy,
              onPressed: _withdraw,
            ),
          ),
        ],
      ),
    );
  }
}

/// Adds a child, with the parent's consent to the current text.
///
/// The idempotency key is made once, when the form opens, and sent again on
/// every retry: a request that reached the server but whose answer was lost
/// gives back the child it already made rather than a second one. A refusal
/// because the text changed (409) wrote nothing, so the form shows the new
/// text, clears the box, and takes a fresh key for the fresh consent.
class AddChildScreen extends ConsumerStatefulWidget {
  const AddChildScreen({super.key});

  @override
  ConsumerState<AddChildScreen> createState() => _AddChildScreenState();
}

class _AddChildScreenState extends ConsumerState<AddChildScreen> {
  final _name = TextEditingController();
  final _grade = TextEditingController();
  DateTime? _born;
  bool _agreed = false;
  bool _busy = false;
  String? _message;
  bool _offline = false;
  String _key = newIdempotencyKey();

  @override
  void dispose() {
    _name.dispose();
    _grade.dispose();
    super.dispose();
  }

  bool get _ready =>
      _name.text.trim().isNotEmpty &&
      _agreed &&
      ref.read(consentTextProvider(ConsentPurpose.childAccount)).hasValue;

  Future<void> _pickBirthday() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _born ?? DateTime(now.year - 10, now.month, now.day),
      firstDate: DateTime(now.year - 19),
      lastDate: now,
    );
    if (picked != null && mounted) setState(() => _born = picked);
  }

  static String _iso(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-'
      '${d.month.toString().padLeft(2, '0')}-'
      '${d.day.toString().padLeft(2, '0')}';

  Future<void> _submit() async {
    final l = AppLocalizations.of(context);
    final text = ref
        .read(consentTextProvider(ConsentPurpose.childAccount))
        .value;
    if (text == null || !_ready || _busy) return;
    setState(() {
      _busy = true;
      _message = null;
      _offline = false;
    });
    final grade = _grade.text.trim();
    try {
      final child = await ref
          .read(openGatewayProvider)
          .addChild(
            fullName: _name.text.trim(),
            gradeLabel: grade.isEmpty ? null : grade,
            dateOfBirth: _born == null ? null : _iso(_born!),
            consentVersion: text.version,
            idempotencyKey: _key,
          );
      if (!mounted) return;
      ref.invalidate(openFamilyProvider);
      // A child is in: the home's first-run pointer has done its job.
      await dismissLearnFirstRun(ref);
      if (!mounted) return;
      showAisToast(context, l.learnChildAdded(child.firstName));
      context.pop();
    } on LearnFailure catch (failure) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _offline = failure.kind == LearnFailureKind.offline;
        _message = switch (failure.kind) {
          LearnFailureKind.offline => l.learnNotSentOffline,
          LearnFailureKind.consentChanged => l.learnConsentChanged,
          _ => l.errUnknown,
        };
        if (failure.kind == LearnFailureKind.consentChanged) {
          _agreed = false;
          _key = newIdempotencyKey();
          ref.invalidate(consentTextProvider(ConsentPurpose.childAccount));
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    // Rebuild when the text arrives, so the button can wake.
    ref.watch(consentTextProvider(ConsentPurpose.childAccount));
    return LearnPage(
      title: l.learnAddChildTitle,
      subtitle: l.learnAddChildBody,
      bottom: AisButton(
        key: const Key('add-child-submit'),
        label: l.learnAddChild,
        icon: Icons.check_rounded,
        size: AisButtonSize.large,
        expand: true,
        busy: _busy,
        onPressed: _ready ? _submit : null,
      ),
      children: [
        TextField(
          key: const Key('child-name'),
          controller: _name,
          textCapitalization: TextCapitalization.words,
          textInputAction: TextInputAction.next,
          maxLength: 120,
          decoration: InputDecoration(
            labelText: l.learnChildName,
            prefixIcon: const Icon(Icons.badge_rounded),
          ),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: AisSpace.base),
        TextField(
          key: const Key('child-grade'),
          controller: _grade,
          maxLength: 40,
          decoration: InputDecoration(
            labelText: l.learnChildGrade,
            helperText: l.learnOptional,
            prefixIcon: const Icon(Icons.school_rounded),
          ),
        ),
        const SizedBox(height: AisSpace.base),
        AisCard(
          key: const Key('child-born'),
          onTap: _pickBirthday,
          semanticLabel: l.learnChildBorn,
          padding: const EdgeInsets.symmetric(
            horizontal: AisMobileLayout.cardPadding,
            vertical: AisSpace.base,
          ),
          child: Row(
            children: [
              const LearnIconDisc(icon: Icons.cake_rounded, size: 40),
              const SizedBox(width: AisSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l.learnChildBorn,
                      style: AisMobileType.caption.copyWith(
                        color: t.colorTextMuted,
                      ),
                    ),
                    Text(
                      _born == null
                          ? l.learnOptional
                          : learnDate(context, _born!),
                      style: AisMobileType.body.copyWith(
                        color: t.colorTextPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              Icon(Icons.calendar_month_rounded, color: t.colorAccentIndigo),
            ],
          ),
        ),
        const SizedBox(height: AisSpace.loose),
        ConsentBlock(
          purpose: ConsentPurpose.childAccount,
          agreed: _agreed,
          onAgreed: (v) => setState(() => _agreed = v),
        ),
        if (_message != null) ...[
          const SizedBox(height: AisSpace.base),
          InlineNotice(
            key: const Key('add-child-failed'),
            message: _message!,
            offline: _offline,
          ),
        ],
      ],
    );
  }
}
