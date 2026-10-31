import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/theme/learn_style.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';

/// The learning app's bottom navigation (S4-MOB-02), redrawn flat in
/// S4-MOB-11 after the owner found the round sheet and the big sunflower
/// lozenge heavy.
///
/// Docked and full width: a card-white bar with one hairline along its top,
/// reaching into the phone's gesture area so nothing of the page shows under
/// it. Every tab keeps its icon and its name. The current tab's icon sits in
/// a small mint pill and turns leaf green, and its name turns green and bold,
/// so the selected state is carried by shape, colour and weight at once,
/// never colour alone.
///
/// The lozenge is one thing that travels: it stretches as it leaves a tab and
/// settles as it lands on the next, and the arriving icon lifts a little.
/// With reduced motion it is simply there.
///
/// Names scale with the phone's text size and shrink to fit their slot only
/// when they must (a Tamil word at 200% on a 320 dp phone), so a name is
/// never cut and the bar only grows taller.
class LearnNavBar extends StatelessWidget {
  const LearnNavBar({
    super.key,
    required this.destinations,
    required this.index,
    required this.onSelect,
    this.dark = false,
  });

  final List<AisDestination> destinations;
  final int index;
  final ValueChanged<int> onSelect;

  /// Black, under the Shorts feed, as the top bar is above it.
  final bool dark;

  /// The pill's resting size, Material's indicator size.
  static const double sunWidth = 56;
  static const double sunHeight = 30;

  /// How much wider the pill gets halfway between two tabs.
  static const double _stretch = 16;

  /// The lozenge's travel. Longer than a button's press: it crosses the bar.
  static const Duration travel = Duration(milliseconds: 360);

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final style = LearnStyle.of(context);
    final duration = context.reduceMotion ? Duration.zero : travel;
    return Semantics(
      container: true,
      explicitChildNodes: true,
      child: DecoratedBox(
        key: const Key('learn-nav'),
        decoration: BoxDecoration(
          color: dark ? Colors.black : t.colorSurfaceCard,
          border: Border(
            top: BorderSide(
              color: dark ? Colors.white12 : t.colorBorderHairline,
            ),
          ),
        ),
        child: SafeArea(
          top: false,
          minimum: const EdgeInsets.only(bottom: 2),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              AisSpace.tight,
              AisSpace.tight - 2,
              AisSpace.tight,
              0,
            ),
            child: LayoutBuilder(
              builder: (context, box) {
                final slot = box.maxWidth / destinations.length;
                final sun = math.min(sunWidth, slot - AisSpace.tight);
                return Stack(
                  children: [
                    TweenAnimationBuilder<double>(
                      tween: Tween(end: index.toDouble()),
                      duration: duration,
                      curve: Curves.easeOutCubic,
                      builder: (context, at, _) {
                        // Halfway between two tabs the lozenge is at its
                        // widest; on a tab it is at rest.
                        final between = math.sin(math.pi * (at - at.floor()));
                        final width = sun + _stretch * between;
                        return Positioned(
                          key: const Key('learn-nav-sun'),
                          left: slot * at + (slot - width) / 2,
                          top: _NavItem.sunTop,
                          width: width,
                          height: sunHeight,
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: dark ? Colors.white24 : style.look.mint,
                              borderRadius: BorderRadius.circular(
                                sunHeight / 2,
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        for (var i = 0; i < destinations.length; i++)
                          Expanded(
                            child: _NavItem(
                              destination: destinations[i],
                              selected: i == index,
                              dark: dark,
                              onTap: () => onSelect(i),
                            ),
                          ),
                      ],
                    ),
                  ],
                );
              },
            ),
          ),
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

  /// Where the lozenge sits in the tab: under the icon, with room above.
  static const double sunTop = 4;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final reduce = context.reduceMotion;
    final duration = reduce ? Duration.zero : AisMotion.slow;
    final on = dark ? Colors.white : look.mintInk;
    final off = dark ? Colors.white70 : t.colorTextMuted;
    final name = selected ? on : off;
    return Semantics(
      button: true,
      selected: selected,
      label: destination.label,
      excludeSemantics: true,
      child: Pressable(
        key: Key('tab-${destination.id}'),
        button: false,
        onTap: onTap,
        borderRadius: BorderRadius.circular(LearnNavBar.sunHeight / 2),
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            minHeight: AisMobileLayout.touchTarget + 12,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                height: LearnNavBar.sunHeight + sunTop * 2,
                child: Center(
                  child: AnimatedSlide(
                    // The arriving icon lifts a touch as the pill lands.
                    offset: selected ? const Offset(0, -0.02) : Offset.zero,
                    duration: duration,
                    curve: Curves.easeOutBack,
                    child: AnimatedScale(
                      scale: selected ? 1.05 : 1,
                      duration: duration,
                      curve: Curves.easeOutBack,
                      child: TweenAnimationBuilder<Color?>(
                        tween: ColorTween(end: selected ? on : off),
                        duration: duration,
                        builder: (context, colour, _) => Icon(
                          selected
                              ? destination.selectedIcon
                              : destination.icon,
                          size: 23,
                          color: colour,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(4, 0, 4, 4),
                // Shrinks only when the name is wider than its slot, so it
                // is never cut or ellipsed.
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: AnimatedDefaultTextStyle(
                    duration: duration,
                    curve: AisMotion.ease,
                    style: AisMobileType.caption.copyWith(
                      color: name,
                      fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
                    ),
                    child: Text(destination.label, maxLines: 1),
                  ),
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
    icon: Icons.explore_outlined,
    selectedIcon: Icons.explore_rounded,
  ),
  AisDestination(
    id: 'shorts',
    label: l.navShorts,
    icon: Icons.slow_motion_video_outlined,
    selectedIcon: Icons.slow_motion_video_rounded,
  ),
  AisDestination(
    id: 'you',
    label: l.navYou,
    icon: Icons.person_outline_rounded,
    selectedIcon: Icons.person_rounded,
  ),
];
