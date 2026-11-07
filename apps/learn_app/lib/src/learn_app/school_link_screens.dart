import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_widgets.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'consent_block.dart';
import 'package:campus_os_mobile_core/learn_app/learn_kit.dart';
import 'learn_page.dart';
import 'package:campus_os_mobile_core/learn_app/learner_switch.dart';
import 'package:campus_os_mobile_core/learn_app/open_gateway.dart';
import 'package:campus_os_mobile_core/learn_app/open_models.dart';
import 'open_providers.dart';

/// The schools the family is linked to (S3-MOB-21), each a way for the
/// parent to see their child's school side by signing in there with the same
/// phone, and a way to unlink it.
class SchoolLinksScreen extends ConsumerWidget {
  const SchoolLinksScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final links = ref.watch(openLinksProvider);
    return LearnPage(
      title: l.learnSchoolsTitle,
      subtitle: l.learnSchoolsBody,
      onRefresh: () =>
          ref.refresh(openLinksProvider.future).then((_) {}, onError: (_) {}),
      bottom: links.hasValue
          ? CosButton(
              key: const Key('link-school'),
              label: l.learnLinkSchool,
              icon: Icons.link_rounded,
              size: CosButtonSize.large,
              expand: true,
              onPressed: () => context.push('/you/schools/link'),
            )
          : null,
      children: switch (links) {
        AsyncData(:final value) when value.isEmpty => [
          StatePanel(
            state: ScreenState.empty,
            title: l.learnSchoolsEmptyTitle,
            message: l.learnSchoolsEmptyBody,
          ),
        ],
        AsyncData(:final value) => [
          for (var i = 0; i < value.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: CosSpace.base),
              child: Appear(
                index: i,
                child: _LinkCard(link: value[i]),
              ),
            ),
        ],
        AsyncError(:final error) => [
          LearnFailurePanel(
            error: error,
            errorTitle: l.learnSchoolsErrorTitle,
            offlineBody: l.learnOfflineBody,
            onRetry: () => ref.invalidate(openLinksProvider),
          ),
        ],
        _ => const [LearnListSkeleton(rows: 2)],
      },
    );
  }
}

class _LinkCard extends ConsumerStatefulWidget {
  const _LinkCard({required this.link});

  final SchoolLink link;

  @override
  ConsumerState<_LinkCard> createState() => _LinkCardState();
}

class _LinkCardState extends ConsumerState<_LinkCard> {
  bool _busy = false;
  LearnFailure? _failure;

  Future<void> _unlink() async {
    final l = AppLocalizations.of(context);
    final link = widget.link;
    final sure = await confirmLearn(
      context,
      title: l.learnUnlinkTitle(link.schoolName),
      body: l.learnUnlinkBody(link.studentName),
      confirm: l.learnUnlinkConfirm,
    );
    if (!sure || !mounted) return;
    setState(() {
      _busy = true;
      _failure = null;
    });
    try {
      await ref.read(openGatewayProvider).unlink(link.id);
    } on LearnFailure catch (failure) {
      if (!mounted) return;
      if (failure.kind != LearnFailureKind.notFound) {
        setState(() {
          _busy = false;
          _failure = failure;
        });
        return;
      }
    }
    if (!mounted) return;
    ref.invalidate(openLinksProvider);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final link = widget.link;
    return CosCard(
      key: Key('link-${link.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              LearnIconDisc(
                icon: Icons.account_balance_rounded,
                size: 48,
                warm: link.active,
              ),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      link.schoolName,
                      style: context
                          .scripted(CosMobileType.subtitle)
                          .copyWith(
                            color: link.active
                                ? t.colorTextPrimary
                                : t.colorTextMuted,
                            fontWeight: FontWeight.w800,
                          ),
                    ),
                    Text(
                      link.studentName,
                      style: CosMobileType.caption.copyWith(
                        color: t.colorTextMuted,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: CosSpace.base),
          Text(
            link.active
                ? l.learnLinkedOn(learnDate(context, link.linkedAt))
                : l.learnUnlinkedOn(learnDate(context, link.unlinkedAt!)),
            style: CosMobileType.caption.copyWith(color: t.colorTextSecondary),
          ),
          if (link.active) ...[
            const SizedBox(height: 4),
            Text(
              l.learnSchoolSignIn(link.schoolSlug),
              style: CosMobileType.caption.copyWith(
                color: t.colorTextSecondary,
              ),
            ),
            if (_failure != null) ...[
              const SizedBox(height: CosSpace.tight),
              InlineNotice(
                key: const Key('unlink-failed'),
                offline: _failure!.kind == LearnFailureKind.offline,
                message: _failure!.kind == LearnFailureKind.offline
                    ? l.learnNotSentOffline
                    : l.errUnknown,
              ),
            ],
            const SizedBox(height: CosSpace.tight),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: CosButton(
                key: Key('unlink-${link.id}'),
                label: l.learnUnlinkAction,
                icon: Icons.link_off_rounded,
                variant: CosButtonVariant.tonal,
                busy: _busy,
                onPressed: _unlink,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Links to a child's school with the one-time code the school issued, and
/// the parent's consent to the current school-link text.
class LinkSchoolScreen extends ConsumerStatefulWidget {
  const LinkSchoolScreen({super.key});

  @override
  ConsumerState<LinkSchoolScreen> createState() => _LinkSchoolScreenState();
}

class _LinkSchoolScreenState extends ConsumerState<LinkSchoolScreen> {
  static final _slug = RegExp(r'^[a-z][a-z0-9-]{1,62}$');

  final _school = TextEditingController();
  final _code = TextEditingController();
  final _relationship = TextEditingController();
  String? _learnerId;
  bool _agreed = false;
  bool _busy = false;
  String? _message;
  bool _offline = false;

  @override
  void dispose() {
    _school.dispose();
    _code.dispose();
    _relationship.dispose();
    super.dispose();
  }

  String get _slugText => _school.text.trim().toLowerCase();

  bool get _ready =>
      _slug.hasMatch(_slugText) &&
      _code.text.trim().isNotEmpty &&
      _relationship.text.trim().isNotEmpty &&
      _agreed &&
      ref.read(consentTextProvider(ConsentPurpose.schoolLink)).hasValue;

  Future<void> _submit() async {
    final l = AppLocalizations.of(context);
    final text = ref.read(consentTextProvider(ConsentPurpose.schoolLink)).value;
    if (text == null || !_ready || _busy) return;
    setState(() {
      _busy = true;
      _message = null;
      _offline = false;
    });
    try {
      final link = await ref
          .read(openGatewayProvider)
          .link(
            schoolSlug: _slugText,
            code: _code.text.trim().toUpperCase(),
            relationship: _relationship.text.trim(),
            consentVersion: text.version,
            learnerId: _learnerId,
          );
      if (!mounted) return;
      ref.invalidate(openLinksProvider);
      showAisToast(context, l.learnLinked(link.schoolName));
      context.pop();
    } on LearnFailure catch (failure) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _offline = failure.kind == LearnFailureKind.offline;
        _message = switch (failure.kind) {
          LearnFailureKind.offline => l.learnNotSentOffline,
          LearnFailureKind.invalidCode => l.learnLinkCodeInvalid,
          LearnFailureKind.tooMany => l.learnLinkTooMany,
          LearnFailureKind.consentChanged => l.learnConsentChanged,
          _ => l.errUnknown,
        };
        if (failure.kind == LearnFailureKind.consentChanged) {
          _agreed = false;
          ref.invalidate(consentTextProvider(ConsentPurpose.schoolLink));
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    ref.watch(consentTextProvider(ConsentPurpose.schoolLink));
    final children = ref.watch(openFamilyProvider).value?.children ?? const [];
    final slugBad = _school.text.isNotEmpty && !_slug.hasMatch(_slugText);
    return LearnPage(
      title: l.learnLinkSchoolTitle,
      subtitle: l.learnLinkSchoolBody,
      bottom: CosButton(
        key: const Key('link-submit'),
        label: l.learnLinkSchool,
        icon: Icons.link_rounded,
        size: CosButtonSize.large,
        expand: true,
        busy: _busy,
        onPressed: _ready ? _submit : null,
      ),
      children: [
        TextField(
          key: const Key('link-school-code'),
          controller: _school,
          autocorrect: false,
          textInputAction: TextInputAction.next,
          decoration: InputDecoration(
            labelText: l.schoolLabel,
            hintText: l.schoolHint,
            errorText: slugBad ? l.errSchoolInvalid : null,
            prefixIcon: const Icon(Icons.account_balance_rounded),
          ),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: CosSpace.base),
        TextField(
          key: const Key('link-code'),
          controller: _code,
          autocorrect: false,
          maxLength: 20,
          textCapitalization: TextCapitalization.characters,
          textInputAction: TextInputAction.next,
          decoration: InputDecoration(
            labelText: l.learnLinkCode,
            hintText: '7K2QF-9XM4A',
            prefixIcon: const Icon(Icons.key_rounded),
          ),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: CosSpace.base),
        TextField(
          key: const Key('link-relationship'),
          controller: _relationship,
          maxLength: 40,
          textCapitalization: TextCapitalization.words,
          decoration: InputDecoration(
            labelText: l.learnLinkRelationship,
            hintText: l.learnLinkRelationshipHint,
            prefixIcon: const Icon(Icons.family_restroom_rounded),
          ),
          onChanged: (_) => setState(() {}),
        ),
        if (children.isNotEmpty) ...[
          const SizedBox(height: CosSpace.base),
          Text(
            l.learnLinkWhichChild,
            style: context.style(CosMobileType.label),
          ),
          const SizedBox(height: CosSpace.tight),
          Wrap(
            spacing: CosSpace.tight,
            runSpacing: CosSpace.tight,
            children: [
              LearnChip(
                key: const Key('link-child-none'),
                label: l.learnLinkNoProfile,
                selected: _learnerId == null,
                onTap: () => setState(() => _learnerId = null),
              ),
              for (final c in children)
                LearnChip(
                  key: Key('link-child-${c.id}'),
                  label: c.firstName,
                  icon: Icons.child_care_rounded,
                  selected: _learnerId == c.id,
                  onTap: () => setState(() => _learnerId = c.id),
                ),
            ],
          ),
        ],
        const SizedBox(height: CosSpace.loose),
        ConsentBlock(
          purpose: ConsentPurpose.schoolLink,
          agreed: _agreed,
          onAgreed: (v) => setState(() => _agreed = v),
        ),
        if (_message != null) ...[
          const SizedBox(height: CosSpace.base),
          InlineNotice(
            key: const Key('link-failed'),
            message: _message!,
            offline: _offline,
          ),
        ],
      ],
    );
  }
}
