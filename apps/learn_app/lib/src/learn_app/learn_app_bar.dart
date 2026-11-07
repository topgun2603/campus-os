import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/theme/learn_style.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'language_menu.dart';
import 'package:campus_os_mobile_core/learn_app/learn_course_parts.dart';
import 'package:campus_os_mobile_core/learn_app/learner_switch.dart';
import 'open_providers.dart';
import '../white_label.dart';

/// The learning app's top bar (S4-MOB-11): fixed over every tab, so the
/// brand, the menu and the way to search are always where the thumb left
/// them. The menu opens [LearnDrawer]; search moves to Explore; the round
/// face opens You.
///
/// On the Shorts tab it turns dark ([dark]), so a white band does not sit on
/// top of a full-bleed video. On Home it is forest green ([hero]) and runs
/// on into the greeting under it, one green head as
/// docs/design/learn-app-drawer.png draws it.
class LearnAppBar extends StatelessWidget implements PreferredSizeWidget {
  const LearnAppBar({
    super.key,
    required this.onSearch,
    required this.onYou,
    this.dark = false,
    this.hero = false,
  });

  final VoidCallback onSearch;
  final VoidCallback onYou;
  final bool dark;
  final bool hero;

  static const double height = 60;

  @override
  Size get preferredSize => const Size.fromHeight(height);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final ink = dark || hero ? Colors.white : t.colorTextPrimary;
    final duration = context.reduceMotion ? Duration.zero : CosMotion.slow;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: learnSystemBars(onDark: dark || hero),
      child: AnimatedContainer(
        key: const Key('learn-app-bar'),
        duration: duration,
        decoration: hero
            ? BoxDecoration(color: look.heroFrom)
            : learnBarDecoration(context, dark: dark),
        child: SafeArea(
          bottom: false,
          child: SizedBox(
            height: height,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: CosSpace.tight),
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
                  if (AppIdentity.current.mark case final mark?)
                    Image.asset(
                      mark,
                      key: const Key('learn-mark'),
                      width: 34,
                      height: 34,
                      filterQuality: FilterQuality.medium,
                    )
                  else
                    Container(
                      width: 34,
                      height: 34,
                      decoration: BoxDecoration(
                        color: look.cta,
                        borderRadius: BorderRadius.circular(11),
                      ),
                      child: Icon(
                        Icons.eco_rounded,
                        color: look.onCta,
                        size: 20,
                      ),
                    ),
                  const SizedBox(width: CosSpace.tight + 2),
                  Expanded(
                    child: Text(
                      AppIdentity.current.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: context
                          .scripted(CosMobileType.title)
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
                        child: LearnAvatar(size: 36, ring: hero),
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

/// The signed-in person's mark (S4-MOB-22): their initials on the brand's
/// gradient - never a cartoon face. A person icon until the name is known.
class LearnAvatar extends ConsumerWidget {
  const LearnAvatar({super.key, this.size = 36, this.ring = false});

  final double size;

  /// A white ring, so the green disc still reads on a green bar.
  final bool ring;

  /// "Demo Parent" -> "DP"; "Divya" -> "D".
  static String initials(String name) => name
      .trim()
      .split(RegExp(r'\s+'))
      .where((w) => w.isNotEmpty)
      .take(2)
      .map((w) => w.characters.first.toUpperCase())
      .join();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final look = LearnStyle.of(context).look;
    final name = ref.watch(openFamilyProvider).value?.displayName;
    final letters = name == null ? '' : initials(name);
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [look.heroFrom, look.heroTo],
        ),
        border: ring ? Border.all(color: Colors.white, width: 2) : null,
      ),
      child: letters.isEmpty
          ? Icon(Icons.person_rounded, size: size * 0.6, color: look.onHero)
          : Text(
              letters,
              maxLines: 1,
              // Sized by the circle, which does not grow with the text.
              textScaler: TextScaler.noScaling,
              style: TextStyle(
                color: look.onHero,
                fontSize: size * 0.38,
                fontWeight: FontWeight.w700,
                letterSpacing: 0.5,
              ),
            ),
    );
  }
}

/// The app drawer (S4-MOB-11; redrawn in S4-MOB-22 to the owner's
/// docs/design/learn-app-drawer.png): a forest-green head with the app's mark
/// and an emerald-to-yellow sweep, a white sheet that curves up into it with
/// who is signed in at its top, then plain outline rows - the current one a
/// light-green pill - and signing out at the foot, clear of the phone's own
/// buttons.
///
/// Rows only for what the app has. The reference also draws live classes,
/// tests, notes, downloads, bookmarks, reports, notifications and help; each
/// joins here when it is built, never as a row that goes nowhere.
class LearnDrawer extends ConsumerWidget {
  const LearnDrawer({
    super.key,
    required this.destinations,
    required this.index,
    required this.onSelect,
  });

  final List<CosDestination> destinations;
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
    final you = destinations.indexWhere((d) => d.id == 'you');
    final top = MediaQuery.paddingOf(context).top;

    // The router is taken before the drawer closes: the drawer's own
    // context goes with it, and a push from there would be lost.
    final router = GoRouter.of(context);
    void go(String path) {
      Navigator.of(context).pop();
      router.push(path);
    }

    return Drawer(
      key: const Key('learn-drawer'),
      backgroundColor: t.colorSurfaceCard,
      width: 312,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.horizontal(right: Radius.circular(24)),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // The head: forest green, the sweep, the mark and the name.
          SizedBox(
            height: top + 112,
            child: Stack(
              fit: StackFit.expand,
              children: [
                DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: [look.heroFrom, look.heroTo],
                    ),
                  ),
                ),
                CustomPaint(
                  painter: _Sweep(from: const Color(0xFF00A651), to: look.cta),
                ),
                Positioned(
                  left: CosSpace.loose,
                  right: CosSpace.loose,
                  top: top + CosSpace.base,
                  child: Row(
                    children: [
                      if (AppIdentity.current.mark case final mark?)
                        Image.asset(mark, width: 40, height: 40)
                      else
                        Icon(Icons.eco_rounded, color: look.cta, size: 36),
                      const SizedBox(width: CosSpace.tight + 2),
                      Flexible(
                        child: Text(
                          AppIdentity.current.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: context
                              .scripted(CosMobileType.headline)
                              .copyWith(
                                color: look.onHero,
                                fontWeight: FontWeight.w700,
                              ),
                        ),
                      ),
                    ],
                  ),
                ),
                // The white sheet's edge, curving up into the head.
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: -1,
                  height: 30,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: t.colorSurfaceCard,
                      borderRadius: const BorderRadius.only(
                        topLeft: Radius.circular(32),
                        topRight: Radius.circular(32),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          // Who is signed in: tapping it opens Profile.
          Padding(
            padding: const EdgeInsets.fromLTRB(
              CosSpace.base,
              0,
              CosSpace.base,
              CosSpace.tight,
            ),
            child: Pressable(
              key: const Key('drawer-profile'),
              borderRadius: BorderRadius.circular(16),
              onTap: you < 0
                  ? null
                  : () {
                      Navigator.of(context).pop();
                      onSelect(you);
                    },
              child: Padding(
                padding: const EdgeInsets.all(CosSpace.tight),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(3),
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: look.mint,
                      ),
                      child: const LearnAvatar(size: 50),
                    ),
                    const SizedBox(width: CosSpace.base - 2),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            family?.displayName ?? l.youTitle,
                            key: const Key('drawer-name'),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: context
                                .scripted(CosMobileType.subtitle)
                                .copyWith(
                                  color: t.colorTextPrimary,
                                  fontWeight: FontWeight.w700,
                                ),
                          ),
                          if (phone != null)
                            Text(
                              phone,
                              maxLines: 1,
                              style: CosMobileType.caption.copyWith(
                                color: t.colorTextMuted,
                                fontFeatures: tabularFigures,
                              ),
                            ),
                        ],
                      ),
                    ),
                    Icon(
                      Icons.chevron_right_rounded,
                      color: t.colorTextPrimary,
                    ),
                  ],
                ),
              ),
            ),
          ),
          // Every row built, not only those on screen: a short list, and
          // each one is a place the app must be able to reach.
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(
                CosSpace.base,
                CosSpace.tight,
                CosSpace.base,
                CosSpace.base,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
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
                  _DrawerRow(
                    key: const Key('drawer-purchases'),
                    icon: Icons.receipt_long_outlined,
                    label: l.learnPurchasesTitle,
                    onTap: () => go('/you/purchases'),
                  ),
                  _DrawerRow(
                    key: const Key('drawer-family'),
                    icon: Icons.family_restroom_outlined,
                    label: l.learnFamilyTitle,
                    detail: kids == 0 ? l.learnAddChild : l.learnChildren(kids),
                    onTap: () => go('/you/family'),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: CosSpace.base,
                      vertical: CosSpace.tight,
                    ),
                    child: Divider(height: 1, color: t.colorBorderHairline),
                  ),
                  _DrawerRow(
                    key: const Key('drawer-schools'),
                    icon: Icons.account_balance_outlined,
                    label: l.learnSchoolsTitle,
                    onTap: () => go('/you/schools'),
                  ),
                  _DrawerRow(
                    key: const Key('drawer-privacy'),
                    icon: Icons.shield_outlined,
                    label: l.learnPrivacyTitle,
                    onTap: () => go('/you/privacy'),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                      CosSpace.base,
                      0,
                      CosSpace.tight,
                      0,
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.translate_rounded,
                          color: t.colorTextPrimary,
                          size: 24,
                        ),
                        const SizedBox(width: CosSpace.base + 4),
                        Expanded(
                          child: Text(
                            l.youLanguage,
                            style: context
                                .scripted(CosMobileType.body)
                                .copyWith(
                                  color: t.colorTextPrimary,
                                  fontWeight: FontWeight.w500,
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
          ),
          // Above the phone's own buttons, with room to spare: their height
          // plus a gap, never one in place of the other.
          Padding(
            padding: EdgeInsets.fromLTRB(
              CosSpace.base,
              0,
              CosSpace.base,
              learnBottomInset(context) + CosSpace.base,
            ),
            child: _DrawerRow(
              key: const Key('drawer-sign-out'),
              icon: Icons.logout_rounded,
              label: l.signOut,
              danger: true,
              onTap: () {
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

/// The drawer head's sweep: a wide emerald-to-yellow band falling from the
/// top-right corner, with a thin yellow line beside it.
class _Sweep extends CustomPainter {
  const _Sweep({required this.from, required this.to});

  final Color from;
  final Color to;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final band = Path()
      ..moveTo(w * 0.58, 0)
      ..lineTo(w, 0)
      ..lineTo(w, h * 0.78)
      ..quadraticBezierTo(w * 0.86, h * 0.34, w * 0.58, 0)
      ..close();
    canvas.drawPath(
      band,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [from.withValues(alpha: 0.85), to],
        ).createShader(Offset.zero & size),
    );
    final line = Path()
      ..moveTo(w * 0.50, 0)
      ..quadraticBezierTo(w * 0.80, h * 0.40, w, h * 0.92);
    canvas.drawPath(
      line,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3
        ..color = to.withValues(alpha: 0.9),
    );
  }

  @override
  bool shouldRepaint(_Sweep old) => old.from != from || old.to != to;
}

class _DrawerRow extends StatelessWidget {
  const _DrawerRow({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.detail,
    this.selected = false,
    this.danger = false,
  });

  final IconData icon;
  final String label;
  final String? detail;
  final bool selected;
  final bool danger;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final ink = danger
        ? t.pillHighRiskInk
        : selected
        ? look.mintInk
        : t.colorTextPrimary;
    return Semantics(
      button: true,
      selected: selected,
      label: detail == null ? label : '$label. $detail',
      excludeSemantics: true,
      child: Pressable(
        button: false,
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        decoration: BoxDecoration(
          color: selected ? look.mint : Colors.transparent,
          borderRadius: BorderRadius.circular(14),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            minHeight: CosMobileLayout.touchTarget + 2,
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: CosSpace.base,
              vertical: 6,
            ),
            child: Row(
              children: [
                Icon(icon, size: 24, color: ink),
                const SizedBox(width: CosSpace.base + 4),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        label,
                        style: context
                            .scripted(CosMobileType.body)
                            .copyWith(
                              color: ink,
                              fontWeight: selected
                                  ? FontWeight.w700
                                  : FontWeight.w500,
                            ),
                      ),
                      if (detail != null)
                        Text(
                          detail!,
                          style: CosMobileType.caption.copyWith(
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
