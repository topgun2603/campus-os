import 'package:flutter/material.dart';

import '../theme/ais_tokens.dart';

/// What every kit widget reaches for, in one line.
///
///     final t = context.tokens;
///     Text(name, style: context.style(AisMobileType.subtitle));
extension AisContext on BuildContext {
  /// The theme's tokens, with the flavour's accent already laid over them.
  AisTokens get tokens => AisTokens.of(this);

  /// Whether the phone asked for less motion (Android's "Remove animations").
  /// The kit's one switch for it: every animation in lib/src/ui reads this,
  /// and skips rather than shortens.
  bool get reduceMotion => MediaQuery.maybeDisableAnimationsOf(this) ?? false;

  /// [style] in [color], or the primary text colour - and fit for the
  /// language on screen.
  ///
  /// The display steps are tracked tight (-0.8px at 32), which is what makes
  /// a Latin headline look set rather than typed. Devanagari cannot take it:
  /// its letters hang from a shared head-line, and pulling them together
  /// collides the conjuncts ("स्कूल" becomes a smudge). So in Hindi a
  /// negative tracking is dropped to zero, and nothing else changes.
  TextStyle style(TextStyle style, [Color? color]) =>
      scripted(style.copyWith(color: color ?? tokens.colorTextPrimary));

  /// [style] with its tracking made safe for the language on screen.
  TextStyle scripted(TextStyle style) {
    final hindi = Localizations.maybeLocaleOf(this)?.languageCode == 'hi';
    return hindi && (style.letterSpacing ?? 0) < 0
        ? style.copyWith(letterSpacing: 0)
        : style;
  }
}

/// Numbers that tick up, sit in a column or line up in a stat tile do not
/// wobble: every figure the same width.
const List<FontFeature> tabularFigures = [FontFeature.tabularFigures()];

/// The six tints the kit draws from when something needs a colour of its own
/// but means nothing by it: an avatar, a subject's mark, a chat sender's name.
/// The module tints, which every theme already balances for contrast.
enum AisHue { academics, exams, finance, operations }

extension AisHueColors on AisHue {
  Color bg(AisTokens t) => switch (this) {
    AisHue.academics => t.moduleAcademicsBg,
    AisHue.exams => t.moduleExamsBg,
    AisHue.finance => t.moduleFinanceBg,
    AisHue.operations => t.moduleOperationsBg,
  };

  Color ink(AisTokens t) => switch (this) {
    AisHue.academics => t.moduleAcademicsInk,
    AisHue.exams => t.moduleExamsInk,
    AisHue.finance => t.moduleFinanceInk,
    AisHue.operations => t.moduleOperationsInk,
  };

  /// A stable hue for [seed] - the same name is the same colour on every
  /// screen and every launch, because people learn colours faster than
  /// names.
  static AisHue of(String seed) {
    var h = 0;
    for (final unit in seed.codeUnits) {
      h = (h * 31 + unit) & 0x7fffffff;
    }
    return AisHue.values[h % AisHue.values.length];
  }
}

/// What a value means, which decides its colour: a fact that is good, one
/// that needs a look, one that needs action, or one that is only information.
enum AisTone { positive, attention, alert, info, neutral, accent }

extension AisToneColors on AisTone {
  /// The tinted background for this tone (a pill, a chip, a tinted card).
  Color bg(AisTokens t) => switch (this) {
    AisTone.positive => t.pillPaidBg,
    AisTone.attention => t.pillPendingBg,
    AisTone.alert => t.pillHighRiskBg,
    AisTone.info => t.pillReadBg,
    AisTone.neutral => t.pillSkippedBg,
    AisTone.accent => t.pillSelectedBg,
  };

  /// The ink that reads on [bg], and the colour of a chart in this tone.
  Color ink(AisTokens t) => switch (this) {
    AisTone.positive => t.pillPaidInk,
    AisTone.attention => t.pillPendingInk,
    AisTone.alert => t.pillHighRiskInk,
    AisTone.info => t.pillReadInk,
    AisTone.neutral => t.pillSkippedInk,
    AisTone.accent => t.pillSelectedInk,
  };

  /// The tone's colour as a mark on a card - an arc, a bar, an icon.
  Color mark(AisTokens t) => switch (this) {
    AisTone.positive => t.colorSemanticSuccess,
    AisTone.attention => t.colorSemanticWarning,
    AisTone.alert => t.colorSemanticDanger,
    AisTone.info => t.pillReadInk,
    AisTone.neutral => t.colorTextMuted,
    AisTone.accent => t.colorAccentIndigo,
  };
}

/// A two-letter mark from a name: "Kavya Iyer" -> "KI", "मेरा स्कूल" -> "मे".
///
/// Devanagari takes the first grapheme of the first word only, since a
/// consonant and its vowel sign are one letter to a reader but two code units
/// to Dart, and splitting them draws a dotted circle.
String initialsOf(String name) {
  // Only words with a letter or a figure: "Maths · Exercise" is "ME", not
  // "M·".
  final wordy = RegExp(r'[\p{L}\p{N}]', unicode: true);
  final words = name.trim().split(RegExp(r'\s+')).where(wordy.hasMatch);
  if (words.isEmpty) return '?';
  String first(String word) => word.characters.first;
  final latin = RegExp(r'^[A-Za-z0-9]');
  if (!latin.hasMatch(words.first)) return first(words.first);
  final marks = words.take(2).map(first).join();
  return marks.toUpperCase();
}
