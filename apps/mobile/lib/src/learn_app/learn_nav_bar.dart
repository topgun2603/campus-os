import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/ais_tokens.dart';
import '../theme/learn_style.dart';
import '../ui/kit.dart';

/// The learning app's bottom navigation (S4-MOB-02), which replaced the
/// floating pill bar of S3-MOB-20.
///
/// Docked and full width: a card-white sheet with the brand's round top
/// corners and a soft leaf-tinted shadow cast upwards, reaching into the
/// phone's gesture area so nothing of the page shows under it. Every tab
/// keeps its icon and its name. The current tab sits under a sunflower
/// lozenge - the brand's call-to-action yellow - and its name turns leaf
/// green and bold, so the selected state is carried by shape, colour and
/// weight at once, never colour alone.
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
  });

  final List<AisDestination> destinations;
  final int index;
  final ValueChanged<int> onSelect;

  /// The lozenge's resting size, a little wider than a thumb.
  static const double sunWidth = 60;
  static const double sunHeight = 34;

  /// How much wider the lozenge gets halfway between two tabs.
  static const double _stretch = 22;

  /// The lozenge's travel. Longer than a button's press: it crosses the bar.
  static const Duration travel = Duration(milliseconds: 360);

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final style = LearnStyle.of(context);
    final duration = context.reduceMotion ? Duration.zero : travel;
    final top = Radius.circular(style.shape.card);
    return Semantics(
      container: true,
      explicitChildNodes: true,
      child: DecoratedBox(
        key: const Key('learn-nav'),
        decoration: BoxDecoration(
          color: t.colorSurfaceCard,
          borderRadius: BorderRadius.vertical(top: top),
          boxShadow: [
            for (final shadow in style.shadow(context))
              BoxShadow(
                color: shadow.color,
                blurRadius: shadow.blurRadius,
                offset: Offset(0, -shadow.offset.dy / 2),
              ),
          ],
        ),
        child: SafeArea(
          top: false,
          minimum: const EdgeInsets.only(bottom: AisSpace.tight),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              AisSpace.tight,
              AisSpace.tight + 2,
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
                              color: style.look.cta,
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
  });

  final AisDestination destination;
  final bool selected;
  final VoidCallback onTap;

  /// Where the lozenge sits in the tab: under the icon, with room above.
  static const double sunTop = 4;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final reduce = context.reduceMotion;
    final duration = reduce ? Duration.zero : AisMotion.slow;
    final name = selected ? t.colorAccentIndigo : t.colorTextMuted;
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
            minHeight: AisMobileLayout.touchTarget + 16,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                height: LearnNavBar.sunHeight + sunTop * 2,
                child: Center(
                  child: AnimatedSlide(
                    // The arriving icon lifts as the lozenge lands under it.
                    offset: selected ? const Offset(0, -0.04) : Offset.zero,
                    duration: duration,
                    curve: Curves.easeOutBack,
                    child: AnimatedScale(
                      scale: selected ? 1.1 : 1,
                      duration: duration,
                      curve: Curves.easeOutBack,
                      child: TweenAnimationBuilder<Color?>(
                        tween: ColorTween(
                          end: selected ? look.onCta : t.colorTextMuted,
                        ),
                        duration: duration,
                        builder: (context, colour, _) => Icon(
                          selected
                              ? destination.selectedIcon
                              : destination.icon,
                          size: 24,
                          color: colour,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(4, 2, 4, 4),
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
