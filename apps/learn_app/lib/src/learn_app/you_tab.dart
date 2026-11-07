import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/learn/learn_providers.dart';
import 'package:campus_os_mobile_core/learn/learn_widgets.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/theme/learn_style.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'language_menu.dart';
import 'package:campus_os_mobile_core/learn_app/learn_kit.dart';
import 'learn_app_bar.dart';
import 'learn_nav_bar.dart';
import 'learn_page.dart';
import 'package:campus_os_mobile_core/learn_app/learner_switch.dart';
import 'package:campus_os_mobile_core/learn_app/open_models.dart';
import 'open_providers.dart';

/// The Profile tab (S3-MOB-21; redrawn in S4-MOB-22 to the owner's
/// docs/design/learn-app-design-system.png): a green card with who is signed
/// in, a white card of their courses counted three ways riding over its foot,
/// then plain rows - what was bought, the family, the linked schools,
/// privacy, the language - and signing out.
class LearnYouTab extends ConsumerWidget {
  const LearnYouTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final top = MediaQuery.paddingOf(context).top;
    final family = ref.watch(openFamilyProvider);
    final phone = ref.watch(openPhoneProvider).value;
    final kids = family.value?.children.length;
    final held = [
      for (final e in ref.watch(entitlementsProvider).value ?? const [])
        if (e.active) e,
    ];
    final completed = held.where((e) {
      final rows = ref.watch(courseProgressProvider(e.courseId)).value;
      return rows != null && rows.isNotEmpty && rows.first.finished;
    }).length;

    Widget divider() => Divider(
      height: 1,
      indent: AisSpace.base + 40,
      color: t.colorBorderHairline,
    );

    return RefreshIndicator(
      color: t.colorAccentIndigo,
      onRefresh: () async {
        ref.invalidate(entitlementsProvider);
        await ref
            .refresh(openFamilyProvider.future)
            .then((_) {}, onError: (_) {});
      },
      child: ListView(
        key: const Key('you'),
        padding: EdgeInsets.fromLTRB(
          AisMobileLayout.gutter,
          top + AisSpace.base,
          AisMobileLayout.gutter,
          learnNavClearance(context),
        ),
        children: [
          // The green card, and the counts riding over its foot.
          Stack(
            children: [
              Container(
                margin: const EdgeInsets.only(bottom: 44),
                padding: const EdgeInsets.fromLTRB(
                  AisSpace.loose,
                  AisSpace.loose,
                  AisSpace.loose,
                  AisSpace.loose + 44,
                ),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: [look.heroFrom, look.heroTo],
                  ),
                  borderRadius: BorderRadius.circular(24),
                ),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(3),
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: look.cta,
                      ),
                      child: const LearnAvatar(size: 68, ring: true),
                    ),
                    const SizedBox(width: AisSpace.base),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Semantics(
                            header: true,
                            child: Text(
                              family.value?.displayName ?? l.youTitle,
                              key: const Key('you-name'),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: context
                                  .scripted(AisMobileType.title)
                                  .copyWith(
                                    color: look.onHero,
                                    fontWeight: FontWeight.w800,
                                  ),
                            ),
                          ),
                          if (phone != null)
                            Text(
                              phone,
                              key: const Key('you-phone'),
                              style: AisMobileType.caption.copyWith(
                                color: look.onHero.withValues(alpha: 0.85),
                                fontFeatures: tabularFigures,
                              ),
                            ),
                          const SizedBox(height: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(20),
                              border: Border.all(color: look.cta),
                              color: Colors.black.withValues(alpha: 0.12),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  Icons.workspace_premium_rounded,
                                  size: 15,
                                  color: look.cta,
                                ),
                                const SizedBox(width: 4),
                                Flexible(
                                  child: Text(
                                    l.youParentBadge,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: AisMobileType.caption.copyWith(
                                      color: look.cta,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              Positioned(
                left: AisSpace.base,
                right: AisSpace.base,
                bottom: 0,
                child: Container(
                  key: const Key('you-stats'),
                  padding: const EdgeInsets.symmetric(vertical: AisSpace.base),
                  decoration: BoxDecoration(
                    color: t.colorSurfaceCard,
                    borderRadius: BorderRadius.circular(18),
                    boxShadow: [
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.08),
                        blurRadius: 18,
                        offset: const Offset(0, 6),
                      ),
                    ],
                  ),
                  child: IntrinsicHeight(
                    child: Row(
                      children: [
                        for (final (i, (n, label)) in [
                          (held.length, l.youStatCourses),
                          (held.length - completed, l.youStatOngoing),
                          (completed, l.youStatCompleted),
                        ].indexed) ...[
                          if (i > 0)
                            VerticalDivider(
                              width: 1,
                              color: t.colorBorderHairline,
                            ),
                          Expanded(
                            child: Column(
                              children: [
                                Text(
                                  '$n',
                                  style: context
                                      .scripted(AisMobileType.title)
                                      .copyWith(
                                        color: t.colorTextPrimary,
                                        fontWeight: FontWeight.w800,
                                        fontFeatures: tabularFigures,
                                      ),
                                ),
                                Text(
                                  label,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: AisMobileType.caption.copyWith(
                                    color: t.colorTextMuted,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AisSpace.loose),
          // The family could not be read: say so, and keep the rest.
          if (family case AsyncError(:final error)) ...[
            LearnFailurePanel(
              error: error,
              errorTitle: l.learnFamilyErrorTitle,
              offlineBody: l.learnOfflineBody,
              onRetry: () => ref.invalidate(openFamilyProvider),
              compact: true,
            ),
            const SizedBox(height: AisSpace.base),
          ],
          AisCard(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Column(
              children: [
                _YouRow(
                  key: const Key('you-purchases'),
                  icon: Icons.receipt_long_outlined,
                  title: l.learnPurchasesTitle,
                  onTap: () => context.push('/you/purchases'),
                ),
                divider(),
                _YouRow(
                  key: const Key('you-family'),
                  icon: Icons.family_restroom_outlined,
                  title: l.learnFamilyTitle,
                  detail: kids == null || kids == 0
                      ? l.learnAddChild
                      : l.learnChildren(kids),
                  onTap: () => context.push('/you/family'),
                ),
                divider(),
                _YouRow(
                  key: const Key('you-schools'),
                  icon: Icons.account_balance_outlined,
                  title: l.learnSchoolsTitle,
                  onTap: () => context.push('/you/schools'),
                ),
                divider(),
                _YouRow(
                  key: const Key('you-privacy'),
                  icon: Icons.shield_outlined,
                  title: l.learnPrivacyTitle,
                  onTap: () => context.push('/you/privacy'),
                ),
                divider(),
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AisSpace.base,
                    2,
                    AisSpace.tight,
                    2,
                  ),
                  child: Row(
                    children: [
                      Icon(
                        Icons.translate_rounded,
                        size: 22,
                        color: t.colorTextPrimary,
                      ),
                      const SizedBox(width: AisSpace.base + 2),
                      Expanded(
                        child: Text(
                          l.youLanguage,
                          style: context
                              .scripted(AisMobileType.body)
                              .copyWith(
                                color: t.colorTextPrimary,
                                fontWeight: FontWeight.w600,
                              ),
                        ),
                      ),
                      const Flexible(
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          alignment: AlignmentDirectional.centerEnd,
                          child: LanguageMenu(),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: AisSpace.base),
          AisCard(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: _YouRow(
              key: const Key('sign-out'),
              icon: Icons.logout_rounded,
              title: l.signOut,
              danger: true,
              onTap: () => ref.read(authControllerProvider.notifier).signOut(),
            ),
          ),
        ],
      ),
    );
  }
}

/// A Profile row: an outline icon, the name, what is behind it, a chevron.
class _YouRow extends StatelessWidget {
  const _YouRow({
    super.key,
    required this.icon,
    required this.title,
    required this.onTap,
    this.detail,
    this.danger = false,
  });

  final IconData icon;
  final String title;
  final String? detail;
  final bool danger;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final ink = danger ? t.pillHighRiskInk : t.colorTextPrimary;
    return Semantics(
      button: true,
      label: detail == null ? title : '$title. $detail',
      excludeSemantics: true,
      child: Pressable(
        button: false,
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            minHeight: AisMobileLayout.touchTarget + 4,
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: AisSpace.base,
              vertical: 6,
            ),
            child: Row(
              children: [
                Icon(icon, size: 22, color: ink),
                const SizedBox(width: AisSpace.base + 2),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        title,
                        style: context
                            .scripted(AisMobileType.body)
                            .copyWith(color: ink, fontWeight: FontWeight.w600),
                      ),
                      if (detail != null)
                        Text(
                          detail!,
                          style: AisMobileType.caption.copyWith(
                            color: t.colorTextMuted,
                          ),
                        ),
                    ],
                  ),
                ),
                if (!danger)
                  Icon(Icons.chevron_right_rounded, color: t.colorTextFaint),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// What the learning app keeps and who sees it, the consents this family
/// gave, and the current texts to read again.
class PrivacyScreen extends ConsumerWidget {
  const PrivacyScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final family = ref.watch(openFamilyProvider);
    Widget point(IconData icon, String text) => Padding(
      padding: const EdgeInsets.only(bottom: AisSpace.base),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          LearnIconDisc(icon: icon, size: 36),
          const SizedBox(width: AisSpace.base),
          Expanded(
            child: Text(
              text,
              style: AisMobileType.body.copyWith(color: t.colorTextSecondary),
            ),
          ),
        ],
      ),
    );
    return LearnPage(
      title: l.learnPrivacyTitle,
      children: [
        AisCard(
          child: Column(
            children: [
              point(Icons.storefront_rounded, l.learnPrivacySeller),
              point(Icons.child_care_rounded, l.learnPrivacyChildren),
              point(Icons.account_balance_rounded, l.learnPrivacySchools),
              point(Icons.notifications_off_rounded, l.learnPrivacyNoPush),
            ],
          ),
        ),
        const SizedBox(height: AisSpace.loose),
        LearnSectionTitle(title: l.learnConsentsGiven),
        const SizedBox(height: AisSpace.tight),
        ...switch (family) {
          AsyncData(:final value) when value.children.isEmpty => [
            StatePanel(
              state: ScreenState.empty,
              title: l.learnConsentsNone,
              compact: true,
            ),
          ],
          AsyncData(:final value) => [
            for (final c in value.children)
              Padding(
                padding: const EdgeInsets.only(bottom: AisSpace.tight),
                child: AisCard(
                  key: Key('consent-${c.id}'),
                  child: AisListRow(
                    leading: const LearnIconDisc(
                      icon: Icons.verified_rounded,
                      size: 40,
                    ),
                    title: c.fullName,
                    subtitle: l.learnConsentGiven(
                      learnDate(context, c.consentGivenAt),
                      c.consentVersion,
                    ),
                  ),
                ),
              ),
          ],
          AsyncError(:final error) => [
            LearnFailurePanel(
              error: error,
              errorTitle: l.learnFamilyErrorTitle,
              offlineBody: l.learnOfflineBody,
              onRetry: () => ref.invalidate(openFamilyProvider),
              compact: true,
            ),
          ],
          _ => const [LearnListSkeleton(rows: 1, height: 72)],
        },
        const SizedBox(height: AisSpace.loose),
        LearnSectionTitle(title: l.learnConsentTexts),
        const SizedBox(height: AisSpace.tight),
        LearnMenuCard(
          key: const Key('read-child-consent'),
          icon: Icons.child_care_rounded,
          title: l.learnConsentChildText,
          onTap: () => _read(context, ConsentPurpose.childAccount),
        ),
        const SizedBox(height: AisSpace.tight),
        LearnMenuCard(
          key: const Key('read-link-consent'),
          icon: Icons.link_rounded,
          title: l.learnConsentLinkText,
          onTap: () => _read(context, ConsentPurpose.schoolLink),
        ),
      ],
    );
  }

  void _read(BuildContext context, ConsentPurpose purpose) {
    final l = AppLocalizations.of(context);
    showAisSheet<void>(
      context,
      scrollable: true,
      title: purpose == ConsentPurpose.childAccount
          ? l.learnConsentChildText
          : l.learnConsentLinkText,
      builder: (context) => _ConsentReader(purpose: purpose),
    );
  }
}

class _ConsentReader extends ConsumerWidget {
  const _ConsentReader({required this.purpose});

  final ConsentPurpose purpose;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final text = ref.watch(consentTextProvider(purpose));
    // The sheet already gives its content the room left (AisSheet).
    return SingleChildScrollView(
      padding: const EdgeInsets.symmetric(horizontal: AisMobileLayout.gutter),
      child: switch (text) {
        AsyncData(:final value) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              value.body,
              style: AisMobileType.body.copyWith(color: t.colorTextSecondary),
            ),
            const SizedBox(height: AisSpace.tight),
            Text(
              l.learnConsentVersion(value.version),
              style: AisMobileType.caption.copyWith(color: t.colorTextMuted),
            ),
          ],
        ),
        AsyncError(:final error) => LearnFailurePanel(
          error: error,
          errorTitle: l.learnConsentErrorTitle,
          offlineBody: l.learnOfflineBody,
          onRetry: () => ref.invalidate(consentTextProvider(purpose)),
          compact: true,
        ),
        _ => const LearnListSkeleton(rows: 1, height: 120),
      },
    );
  }
}
