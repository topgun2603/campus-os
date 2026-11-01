import 'package:flutter/material.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/theme/learn_style.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';

/// The learning app's bottom navigation (S4-MOB-02; floating in S4-MOB-22).
///
/// Style 03 of the owner's reference, "Floating (Detached)": a white bar
/// with round ends, lifted off the page by a deep, soft shadow and standing
/// clear of the screen's sides and of the phone's own buttons - their height
/// plus a gap, never one in place of the other.
///
/// Every tab keeps its icon and its name. The current one turns forest
/// green, filled and bold, so the selected state is carried by shape, colour
/// and weight at once - as docs/design/learn-app-design-system.png draws it.
///
/// [centre], when given, is the raised golden-yellow button in the middle of
/// the bar - the one thing the app most wants a thumb on. Its name is read
/// out, not printed: the showcase leaves the slot under it bare.
///
/// The Scaffold sets `extendBody: true`, so the page runs under the bar and
/// shows round its ends; lists clear it with [learnNavClearance].
class LearnNavBar extends StatelessWidget {
  const LearnNavBar({
    super.key,
    required this.destinations,
    required this.index,
    required this.onSelect,
    this.centre,
    this.dark = false,
  });

  final List<AisDestination> destinations;
  final int index;
  final ValueChanged<int> onSelect;
  final LearnNavAction? centre;

  /// Black, under the Shorts feed, as the top bar is above it.
  final bool dark;

  /// How far the centre button stands above the bar.
  static const double rise = 26;

  /// The centre button's size, and the slot left for it in the bar.
  static const double centreSize = 56;
  static const double centreSlot = 72;

  /// The floating bar's corners.
  static const double radius = 22;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final bottom = learnBottomInset(context);
    final split = (destinations.length / 2).ceil();
    final centre = this.centre;

    Widget item(int i) => Expanded(
      child: _NavItem(
        destination: destinations[i],
        selected: i == index,
        dark: dark,
        onTap: () => onSelect(i),
      ),
    );

    final bar = DecoratedBox(
      key: const Key('learn-nav'),
      decoration: BoxDecoration(
        color: dark ? const Color(0xFF16181D) : t.colorSurfaceCard,
        borderRadius: BorderRadius.circular(radius),
        border: dark ? Border.all(color: Colors.white12) : null,
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: dark ? 0.5 : 0.08),
            blurRadius: 24,
            offset: const Offset(0, 6),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AisSpace.tight),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (var i = 0; i < split; i++) item(i),
            if (centre != null) const SizedBox(width: centreSlot),
            for (var i = split; i < destinations.length; i++) item(i),
          ],
        ),
      ),
    );

    return Semantics(
      container: true,
      explicitChildNodes: true,
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          AisMobileLayout.gutter - 4,
          0,
          AisMobileLayout.gutter - 4,
          bottom + AisSpace.tight + 2,
        ),
        child: centre == null
            ? bar
            : Stack(
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: rise),
                    child: bar,
                  ),
                  Positioned(
                    top: 0,
                    left: 0,
                    right: 0,
                    child: Center(
                      child: _CentreButton(action: centre, dark: dark),
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}

/// The raised button in the middle of [LearnNavBar].
class LearnNavAction {
  const LearnNavAction({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
}

/// The room a tab's list leaves at its end, so its last card clears the
/// floating bar and the phone's buttons under it. Under `extendBody` the
/// Scaffold counts the bar into the page's bottom padding.
double learnNavClearance(BuildContext context) =>
    MediaQuery.paddingOf(context).bottom + AisSpace.loose;

class _CentreButton extends StatelessWidget {
  const _CentreButton({required this.action, required this.dark});

  final LearnNavAction action;
  final bool dark;

  @override
  Widget build(BuildContext context) {
    final look = LearnStyle.of(context).look;
    return Semantics(
      button: true,
      label: action.label,
      excludeSemantics: true,
      child: Pressable(
        key: const Key('learn-nav-centre'),
        button: false,
        onTap: action.onTap,
        borderRadius: BorderRadius.circular(LearnNavBar.centreSize),
        child: Container(
          width: LearnNavBar.centreSize,
          height: LearnNavBar.centreSize,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [
                look.cta,
                Color.lerp(look.cta, const Color(0xFFE09A00), 0.6)!,
              ],
            ),
            boxShadow: [
              BoxShadow(
                color: look.cta.withValues(alpha: 0.45),
                blurRadius: 14,
                offset: const Offset(0, 5),
              ),
            ],
          ),
          child: Icon(action.icon, color: look.onCta, size: 32),
        ),
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.destination,
    required this.selected,
    required this.onTap,
    this.dark = false,
  });

  final AisDestination destination;
  final bool selected;
  final bool dark;
  final VoidCallback onTap;

  /// The icon's band at the top of the tab, under the indicator.
  static const double iconBox = 34;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final duration = context.reduceMotion ? Duration.zero : AisMotion.slow;
    final on = dark ? Colors.white : look.mintInk;
    final off = dark ? Colors.white70 : t.colorTextSecondary;
    return Semantics(
      button: true,
      selected: selected,
      label: destination.label,
      excludeSemantics: true,
      child: Pressable(
        key: Key('tab-${destination.id}'),
        button: false,
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            minHeight: AisMobileLayout.touchTarget + 10,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                height: iconBox,
                child: Center(
                  child: AnimatedScale(
                    scale: selected ? 1.08 : 1,
                    duration: duration,
                    curve: Curves.easeOutBack,
                    child: Icon(
                      selected ? destination.selectedIcon : destination.icon,
                      size: 23,
                      color: selected ? on : off,
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(2, 0, 2, 4),
                // Shrinks only when the name is wider than its slot, so it
                // is never cut or ellipsed.
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: AnimatedDefaultTextStyle(
                    duration: duration,
                    curve: AisMotion.ease,
                    style: AisMobileType.caption.copyWith(
                      fontSize: 11.5,
                      color: selected ? on : off,
                      fontWeight: selected ? FontWeight.w700 : FontWeight.w600,
                    ),
                    child: Text(destination.label, maxLines: 1),
                  ),
                ),
              ),
              // The short green rule under the tab in use, as the
              // showcase draws it.
              AnimatedContainer(
                duration: duration,
                width: selected ? 20 : 0,
                height: 3,
                margin: const EdgeInsets.only(bottom: 4),
                decoration: BoxDecoration(
                  color: on,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The Learn app's four tabs (S4-MOB-02), the first always home.
List<AisDestination> learnDestinations(AppLocalizations l) => [
  AisDestination(
    id: 'home',
    label: l.navHome,
    icon: Icons.home_outlined,
    selectedIcon: Icons.home_rounded,
  ),
  AisDestination(
    id: 'explore',
    label: l.navExplore,
    icon: Icons.manage_search_rounded,
    selectedIcon: Icons.manage_search_rounded,
  ),
  AisDestination(
    id: 'shorts',
    label: l.navShorts,
    icon: Icons.video_library_outlined,
    selectedIcon: Icons.video_library_rounded,
  ),
  AisDestination(
    id: 'you',
    label: l.navYou,
    icon: Icons.person_outline_rounded,
    selectedIcon: Icons.person_rounded,
  ),
];
