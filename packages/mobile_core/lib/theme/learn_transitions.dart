import 'package:flutter/material.dart';

import 'ais_tokens.dart';

/// How one screen of the learning app gives way to the next (S3-MOB-20): the
/// new page rises a few pixels and fades through, the old one settles back a
/// little under it. Calmer than Android's zoom, livelier than the school
/// apps' slide, and the same everywhere because it is the theme's - every
/// route of the learning app is a MaterialPage, so no route is left out and
/// no school route is touched (the school themes keep Material's own).
///
/// Under "remove animations" the page is simply there: the route still takes
/// its duration, but nothing on screen moves through it.
class LearnPageTransitionsBuilder extends PageTransitionsBuilder {
  const LearnPageTransitionsBuilder();

  /// How far the incoming page rises, as a share of its height.
  static const double rise = 0.035;

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    if (MediaQuery.maybeDisableAnimationsOf(context) ?? false) return child;
    final enter = CurvedAnimation(
      parent: animation,
      curve: AisMotion.ease,
      reverseCurve: AisMotion.ease.flipped,
    );
    // The fade starts a beat after the rise, so the outgoing page is never
    // seen through a half-faded new one: a fade-through, not a cross-fade.
    final fade = CurvedAnimation(
      parent: animation,
      curve: const Interval(0.2, 1, curve: Curves.easeOut),
    );
    final settle = Tween<double>(begin: 1, end: 0.97).animate(
      CurvedAnimation(parent: secondaryAnimation, curve: AisMotion.ease),
    );
    return ScaleTransition(
      scale: settle,
      child: FadeTransition(
        opacity: fade,
        child: SlideTransition(
          position: Tween<Offset>(
            begin: const Offset(0, rise),
            end: Offset.zero,
          ).animate(enter),
          child: child,
        ),
      ),
    );
  }
}
