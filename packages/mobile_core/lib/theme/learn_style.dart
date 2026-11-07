import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'cos_tokens.dart';

/// What makes the learning app look like its own product (S3-MOB-20): the
/// brand's corners and its look, carried on the theme so the shared kit
/// (cards, buttons) can read them without knowing which app they are in.
///
/// Null on the theme of a school app, which is how [CosCard] and [CosButton]
/// tell the two apart - there is no flavor check in the kit.
@immutable
class LearnStyle extends ThemeExtension<LearnStyle> {
  const LearnStyle({required this.shape, required this.look});

  final CosBrandShape shape;
  final CosBrandLook look;

  /// The learning app's style, or null in a school app.
  static LearnStyle? maybeOf(BuildContext context) =>
      Theme.of(context).extension<LearnStyle>();

  /// For the learning app's own screens, which exist only inside its theme.
  static LearnStyle of(BuildContext context) => maybeOf(context)!;

  /// The learning app's soft shadow, tinted by the brand: wide and light,
  /// where the school apps use a hairline and a tight one.
  List<BoxShadow> shadow(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return [
      BoxShadow(
        color: (dark ? Colors.black : look.heroFrom).withValues(
          alpha: dark ? shape.shadowAlpha + 0.2 : shape.shadowAlpha,
        ),
        blurRadius: shape.shadowBlur,
        offset: Offset(0, shape.shadowDrop),
      ),
    ];
  }

  /// The cover palette for [seed], stable per name: the same subject is
  /// always the same colour pair.
  (Color, Color) cover(String seed) {
    var h = 0;
    for (final unit in seed.codeUnits) {
      h = (h * 31 + unit) & 0x7fffffff;
    }
    final l = look;
    return switch (h % 6) {
      0 => (l.cover0From, l.cover0To),
      1 => (l.cover1From, l.cover1To),
      2 => (l.cover2From, l.cover2To),
      3 => (l.cover3From, l.cover3To),
      4 => (l.cover4From, l.cover4To),
      _ => (l.cover5From, l.cover5To),
    };
  }

  @override
  LearnStyle copyWith({CosBrandShape? shape, CosBrandLook? look}) =>
      LearnStyle(shape: shape ?? this.shape, look: look ?? this.look);

  @override
  LearnStyle lerp(covariant ThemeExtension<LearnStyle>? other, double t) =>
      other is! LearnStyle ? this : (t < 0.5 ? this : other);
}

/// The phone's own bars over a Learn screen (S4-MOB-22): see-through, so the
/// page runs under the 3-button bar instead of stopping at a black band, with
/// icons dark on a light page and light on a dark one ([onDark]).
///
/// Every Learn screen that sets its bars uses this - never
/// [SystemUiOverlayStyle.dark] or [SystemUiOverlayStyle.light], which paint
/// the navigation bar solid black.
SystemUiOverlayStyle learnSystemBars({bool onDark = false}) =>
    SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: onDark ? Brightness.light : Brightness.dark,
      statusBarBrightness: onDark ? Brightness.dark : Brightness.light,
      systemNavigationBarColor: Colors.transparent,
      systemNavigationBarDividerColor: Colors.transparent,
      systemNavigationBarIconBrightness: onDark
          ? Brightness.light
          : Brightness.dark,
      systemNavigationBarContrastEnforced: false,
      systemStatusBarContrastEnforced: false,
    );

/// How much of the screen's foot the phone keeps for itself - the 3-button
/// bar or the gesture handle (S4-MOB-22). The larger of the two ways Flutter
/// reports it: the view's padding, which a test sets, and its view padding,
/// which a phone keeps even while a keyboard is up.
double learnBottomInset(BuildContext context) => math.max(
  MediaQuery.paddingOf(context).bottom,
  MediaQuery.viewPaddingOf(context).bottom,
);
