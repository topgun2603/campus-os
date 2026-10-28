import 'package:flutter/material.dart';

import 'ais_tokens.dart';

/// What makes the learning app look like its own product (S3-MOB-20): the
/// brand's corners and its look, carried on the theme so the shared kit
/// (cards, buttons) can read them without knowing which app they are in.
///
/// Null on the theme of a school app, which is how [AisCard] and [AisButton]
/// tell the two apart - there is no flavor check in the kit.
@immutable
class LearnStyle extends ThemeExtension<LearnStyle> {
  const LearnStyle({required this.shape, required this.look});

  final AisBrandShape shape;
  final AisBrandLook look;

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
  LearnStyle copyWith({AisBrandShape? shape, AisBrandLook? look}) =>
      LearnStyle(shape: shape ?? this.shape, look: look ?? this.look);

  @override
  LearnStyle lerp(covariant ThemeExtension<LearnStyle>? other, double t) =>
      other is! LearnStyle ? this : (t < 0.5 ? this : other);
}
