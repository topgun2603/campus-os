import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:ai_school_mobile_core/auth/auth_controller.dart';
import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/theme/learn_style.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'language_menu.dart';
import 'package:ai_school_mobile_core/learn_app/learn_kit.dart';
import 'package:ai_school_mobile_core/learn_app/learner_switch.dart';
import 'open_providers.dart';

/// The learning app's top bar (S4-MOB-11): fixed over every tab, so the
/// brand, the menu and the way to search are always where the thumb left
/// them. The menu opens [LearnDrawer]; search moves to Explore; the round
/// face opens You.
///
/// On the Shorts tab it turns dark ([dark]), so a white band does not sit on
/// top of a full-bleed video.
class LearnAppBar extends StatelessWidget implements PreferredSizeWidget {
  const LearnAppBar({
    super.key,
    required this.onSearch,
    required this.onYou,
    this.dark = false,
  });

  final VoidCallback onSearch;
  final VoidCallback onYou;
  final bool dark;

  static const double height = 60;

  @override
  Size get preferredSize => const Size.fromHeight(height);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final ink = dark ? Colors.white : t.colorTextPrimary;
    final duration = context.reduceMotion ? Duration.zero : AisMotion.slow;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      child: AnimatedContainer(
        key: const Key('learn-app-bar'),
        duration: duration,
        decoration: BoxDecoration(
          color: dark ? Colors.black : t.colorSurfaceCard,
          border: Border(
            bottom: BorderSide(
              color: dark ? Colors.white12 : t.colorBorderHairline,
            ),
          ),
        ),
        child: SafeArea(
          bottom: false,
          child: SizedBox(
            height: height,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: AisSpace.tight),
              child: Row(
                children: [
                  Builder(
                    builder: (context) => IconButton(
                      key: const Key('learn-menu'),
                      tooltip: l.learnMenu,
                      icon: Icon(Icons.menu_rounded, color: ink),
                      onPressed: () => Scaffold.of(context).openDrawer(),
                    ),
                  ),
                  const SizedBox(width: 2),
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      color: look.cta,
                      borderRadius: BorderRadius.circular(11),
                    ),
                    child: Icon(Icons.eco_rounded, color: look.onCta, size: 20),
                  ),
                  const SizedBox(width: AisSpace.tight + 2),
                  Expanded(
                    child: Text(
                      Flavor.learn.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: context
                          .scripted(AisMobileType.title)
                          .copyWith(color: ink, fontWeight: FontWeight.w800),
                    ),
                  ),
                  IconButton(
                    key: const Key('learn-search'),
                    tooltip: l.learnSearchHint,
                    icon: Icon(Icons.search_rounded, color: ink),
                    onPressed: onSearch,
                  ),
                  Semantics(
                    button: true,
                    label: l.navYou,
                    excludeSemantics: true,
                    child: Pressable(
                      key: const Key('learn-avatar'),
                      button: false,
                      onTap: onYou,
                      borderRadius: BorderRadius.circular(20),
                      child: Padding(
                        padding: const EdgeInsets.all(4),
                        child: CircleAvatar(
                          radius: 17,
                          backgroundColor: look.mint,
                          child: Icon(
                            Icons.face_rounded,
                            size: 22,
                            color: look.mintInk,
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
      ),
    );
  }
}

/// The app drawer (S4-MOB-11): who is signed in, every tab, the pages that
/// live behind You, the language, and signing out - everything in the app
/// from one place, whichever tab is open.
class LearnDrawer extends ConsumerWidget {
  const LearnDrawer({
    super.key,
    required this.destinations,
    required this.index,
    required this.onSelect,
  });

  final List<AisDestination> destinations;
  final int index;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final family = ref.watch(openFamilyProvider).value;
    final phone = ref.watch(openPhoneProvider).value;
    final kids = family?.children.length ?? 0;

    // The router is taken before the drawer closes: the drawer's own
    // context goes with it, and a push from there would be lost.
    final router = GoRouter.of(context);
    void go(String path) {
      Navigator.of(context).pop();
      router.push(path);
    }

    return Drawer(
      key: const Key('learn-drawer'),
      backgroundColor: t.colorSurfacePaper,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.horizontal(right: Radius.circular(28)),
      ),
      child: Column(
        children: [
          Container(
            width: double.infinity,
            decoration: learnHero(context),
            child: HeroRings(
              child: SafeArea(
                bottom: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AisSpace.loose,
                    AisSpace.loose,
                    AisSpace.loose,
                    AisSpace.loose,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 56,
                        height: 56,
                        decoration: BoxDecoration(
                          color: t.colorSurfaceCard,
                          shape: BoxShape.circle,
                          border: Border.all(color: look.cta, width: 3),
                        ),
                        child: Icon(
                          Icons.face_rounded,
                          size: 32,
                          color: t.colorAccentIndigo,
                        ),
                      ),
                      const SizedBox(height: AisSpace.base),
                      Text(
                        family?.displayName ?? l.youTitle,
                        key: const Key('drawer-name'),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: context
                            .scripted(AisMobileType.title)
                            .copyWith(
                              color: look.onHero,
                              fontWeight: FontWeight.w800,
                            ),
                      ),
                      if (phone != null)
                        Text(
                          phone,
                          style: AisMobileType.body.copyWith(
                            color: look.onHero.withValues(alpha: 0.85),
                            fontFeatures: tabularFigures,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.symmetric(
                horizontal: AisSpace.tight + 4,
                vertical: AisSpace.base,
              ),
              children: [
                for (var i = 0; i < destinations.length; i++)
                  _DrawerRow(
                    key: Key('drawer-${destinations[i].id}'),
                    icon: i == index
                        ? destinations[i].selectedIcon
                        : destinations[i].icon,
                    label: destinations[i].label,
                    selected: i == index,
                    onTap: () {
                      Navigator.of(context).pop();
                      onSelect(i);
                    },
                  ),
                const _Rule(),
                _DrawerRow(
                  key: const Key('drawer-purchases'),
                  icon: Icons.receipt_long_rounded,
                  label: l.learnPurchasesTitle,
                  onTap: () => go('/you/purchases'),
                ),
                _DrawerRow(
                  key: const Key('drawer-family'),
                  icon: Icons.family_restroom_rounded,
                  label: l.learnFamilyTitle,
                  detail: kids == 0 ? l.learnAddChild : l.learnChildren(kids),
                  onTap: () => go('/you/family'),
                ),
                _DrawerRow(
                  key: const Key('drawer-schools'),
                  icon: Icons.account_balance_rounded,
                  label: l.learnSchoolsTitle,
                  onTap: () => go('/you/schools'),
                ),
                _DrawerRow(
                  key: const Key('drawer-privacy'),
                  icon: Icons.shield_rounded,
                  label: l.learnPrivacyTitle,
                  onTap: () => go('/you/privacy'),
                ),
                const _Rule(),
                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AisSpace.base,
                    vertical: AisSpace.tight,
                  ),
                  child: Row(
                    children: [
                      Icon(Icons.translate_rounded, color: t.colorTextMuted),
                      const SizedBox(width: AisSpace.base + 4),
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
                      const LanguageMenu(),
                    ],
                  ),
                ),
              ],
            ),
          ),
          SafeArea(
            top: false,
            minimum: const EdgeInsets.fromLTRB(
              AisSpace.loose,
              0,
              AisSpace.loose,
              AisSpace.base,
            ),
            child: AisButton(
              key: const Key('drawer-sign-out'),
              label: l.signOut,
              icon: Icons.logout_rounded,
              variant: AisButtonVariant.tonal,
              expand: true,
              onPressed: () {
                Navigator.of(context).pop();
                ref.read(authControllerProvider.notifier).signOut();
              },
            ),
          ),
        ],
      ),
    );
  }
}

class _DrawerRow extends StatelessWidget {
  const _DrawerRow({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.detail,
    this.selected = false,
  });

  final IconData icon;
  final String label;
  final String? detail;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final ink = selected ? look.mintInk : t.colorTextPrimary;
    return Semantics(
      button: true,
      selected: selected,
      label: detail == null ? label : '$label. $detail',
      excludeSemantics: true,
      child: Pressable(
        button: false,
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        decoration: BoxDecoration(
          color: selected ? look.mint : Colors.transparent,
          borderRadius: BorderRadius.circular(16),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            minHeight: AisMobileLayout.touchTarget + 4,
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: AisSpace.base,
              vertical: AisSpace.tight,
            ),
            child: Row(
              children: [
                Icon(icon, color: selected ? look.mintInk : t.colorTextMuted),
                const SizedBox(width: AisSpace.base + 4),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        label,
                        style: context
                            .scripted(AisMobileType.body)
                            .copyWith(
                              color: ink,
                              fontWeight: selected
                                  ? FontWeight.w800
                                  : FontWeight.w600,
                            ),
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
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Rule extends StatelessWidget {
  const _Rule();

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(
      horizontal: AisSpace.base,
      vertical: AisSpace.tight,
    ),
    child: Divider(height: 1, color: context.tokens.colorBorderHairline),
  );
}
