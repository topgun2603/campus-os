import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:ai_school_mobile_core/auth/auth_controller.dart';
import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/learn/learn_widgets.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/theme/learn_style.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'language_menu.dart';
import 'package:ai_school_mobile_core/learn_app/learn_kit.dart';
import 'learn_home.dart';
import 'learn_page.dart';
import 'package:ai_school_mobile_core/learn_app/learner_switch.dart';
import 'package:ai_school_mobile_core/learn_app/open_models.dart';
import 'open_providers.dart';

/// The You tab (S3-MOB-21): who is signed in, the language, the family, the
/// linked schools, what was bought, privacy, and signing out.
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
    return RefreshIndicator(
      color: t.colorAccentIndigo,
      onRefresh: () =>
          ref.refresh(openFamilyProvider.future).then((_) {}, onError: (_) {}),
      child: ListView(
        key: const Key('you'),
        padding: EdgeInsets.zero,
        children: [
          Container(
            clipBehavior: Clip.antiAlias,
            decoration: learnHero(
              context,
              radius: BorderRadius.vertical(
                bottom: Radius.circular(LearnStyle.of(context).shape.sheet),
              ),
            ),
            child: HeroRings(
              child: Padding(
                padding: EdgeInsets.fromLTRB(
                  AisMobileLayout.gutter,
                  top + AisSpace.section,
                  AisMobileLayout.gutter,
                  AisSpace.section + 4,
                ),
                child: LearnFlexRow(
                  reserve: 68 + AisSpace.base + 2 + 72,
                  gap: AisSpace.base + 2,
                  trailingGap: 0,
                  leading: Container(
                    width: 68,
                    height: 68,
                    decoration: BoxDecoration(
                      color: t.colorSurfaceCard,
                      shape: BoxShape.circle,
                      border: Border.all(color: look.cta, width: 3),
                    ),
                    child: Icon(
                      Icons.face_rounded,
                      size: 38,
                      color: t.colorAccentIndigo,
                    ),
                  ),
                  body: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Semantics(
                        header: true,
                        child: Text(
                          family.value?.displayName ?? l.youTitle,
                          key: const Key('you-name'),
                          style: context
                              .scripted(AisMobileType.headline)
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
                          style: AisMobileType.body.copyWith(
                            color: look.onHero,
                            fontFeatures: tabularFigures,
                          ),
                        ),
                    ],
                  ),
                  trailing: const LearnScene(size: 72, float: false),
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(
              AisMobileLayout.gutter,
              AisSpace.loose + 4,
              AisMobileLayout.gutter,
              learnNavClearance,
            ),
            child: AisStack(
              gap: AisSpace.base,
              children: [
                // The family could not be read: say so, and keep the rest.
                if (family case AsyncError(:final error))
                  LearnFailurePanel(
                    error: error,
                    errorTitle: l.learnFamilyErrorTitle,
                    offlineBody: l.learnOfflineBody,
                    onRetry: () => ref.invalidate(openFamilyProvider),
                    compact: true,
                  ),
                Appear(
                  child: LearnMenuCard(
                    key: const Key('you-purchases'),
                    icon: Icons.receipt_long_rounded,
                    warm: true,
                    title: l.learnPurchasesTitle,
                    subtitle: l.learnPurchasesMenu,
                    onTap: () => context.push('/you/purchases'),
                  ),
                ),
                Appear(
                  index: 1,
                  child: LearnMenuCard(
                    key: const Key('you-family'),
                    icon: Icons.family_restroom_rounded,
                    title: l.learnFamilyTitle,
                    subtitle: kids == null || kids == 0
                        ? l.learnAddChild
                        : l.learnChildren(kids),
                    onTap: () => context.push('/you/family'),
                  ),
                ),
                Appear(
                  index: 2,
                  child: LearnMenuCard(
                    key: const Key('you-schools'),
                    icon: Icons.account_balance_rounded,
                    title: l.learnSchoolsTitle,
                    subtitle: l.learnSchoolsMenu,
                    onTap: () => context.push('/you/schools'),
                  ),
                ),
                Appear(
                  index: 3,
                  child: AisCard(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AisMobileLayout.cardPadding,
                      vertical: AisSpace.base,
                    ),
                    child: LearnFlexRow(
                      reserve: 44 + AisSpace.base + LanguageMenu.width(context),
                      trailingGap: 0,
                      minEms: 6,
                      leading: const LearnIconDisc(
                        icon: Icons.translate_rounded,
                        size: 44,
                      ),
                      body: Text(
                        l.youLanguage,
                        style: context
                            .scripted(AisMobileType.subtitle)
                            .copyWith(
                              color: t.colorTextPrimary,
                              fontWeight: FontWeight.w700,
                            ),
                      ),
                      trailing: const LanguageMenu(),
                    ),
                  ),
                ),
                Appear(
                  index: 4,
                  child: LearnMenuCard(
                    key: const Key('you-privacy'),
                    icon: Icons.shield_rounded,
                    title: l.learnPrivacyTitle,
                    subtitle: l.learnPrivacyMenu,
                    onTap: () => context.push('/you/privacy'),
                  ),
                ),
                const SizedBox(height: AisSpace.tight),
                Appear(
                  index: 5,
                  child: AisButton(
                    key: const Key('sign-out'),
                    label: l.signOut,
                    icon: Icons.logout_rounded,
                    variant: AisButtonVariant.tonal,
                    size: AisButtonSize.large,
                    expand: true,
                    onPressed: () =>
                        ref.read(authControllerProvider.notifier).signOut(),
                  ),
                ),
              ],
            ),
          ),
        ],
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
