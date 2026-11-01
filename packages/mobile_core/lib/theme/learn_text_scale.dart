import 'dart:math' as math;

import 'package:flutter/widgets.dart';

/// The Learn app's type, compact (S4-MOB-22).
///
/// Its screens were written in the kit's large scale - 32 titles, 24
/// headings, a 44 price - and on a 360dp phone two or three words filled a
/// line. This is the one place that answers it, for every Learn screen and
/// every white-label build: body text (14 and under) is untouched, and
/// everything larger is compressed, the larger the more, so the order of
/// sizes stays and nothing shouts.
///
///   13 -> 13   15 -> 14.6   18 -> 16.4   24 -> 19.8   32 -> 23.9   44 -> 30.5
///
/// Tamil's letters are wider and its words longer, so a Tamil screen steps
/// every size down a further 8%: it wraps where English would, rather than
/// running off the edge.
///
/// The phone's own font-size setting still applies on top: a learner who
/// reads at 200% gets 200% of these sizes, never less.
class LearnTextScaler extends TextScaler {
  const LearnTextScaler(this.system, {this.tamil = false});

  /// The phone's own setting.
  final TextScaler system;

  /// Tamil on screen: a further step down.
  final bool tamil;

  /// Sizes up to this are body text and keep their size.
  static const double keep = 14;

  /// How much of each point above [keep] remains.
  static const double above = 0.55;

  /// Tamil's further step.
  static const double tamilStep = 0.92;

  /// [fontSize] in the Learn app's compact scale, before the phone's setting.
  static double compact(double fontSize, {bool tamil = false}) {
    final size = fontSize <= keep ? fontSize : keep + (fontSize - keep) * above;
    return tamil ? size * tamilStep : size;
  }

  @override
  double scale(double fontSize) =>
      system.scale(compact(fontSize, tamil: tamil));

  @override
  // ignore: deprecated_member_use
  double get textScaleFactor => system.textScaleFactor;

  @override
  TextScaler clamp({
    double minScaleFactor = 0,
    double maxScaleFactor = double.infinity,
  }) => LearnTextScaler(
    system.clamp(
      minScaleFactor: minScaleFactor,
      maxScaleFactor: math.max(minScaleFactor, maxScaleFactor),
    ),
    tamil: tamil,
  );

  @override
  bool operator ==(Object other) =>
      other is LearnTextScaler &&
      other.system == system &&
      other.tamil == tamil;

  @override
  int get hashCode => Object.hash(system, tamil);
}

/// Puts [LearnTextScaler] over [child], in the language on screen.
class LearnTextScale extends StatelessWidget {
  const LearnTextScale({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    final tamil = Localizations.maybeLocaleOf(context)?.languageCode == 'ta';
    final system = media.textScaler is LearnTextScaler
        ? (media.textScaler as LearnTextScaler).system
        : media.textScaler;
    return MediaQuery(
      data: media.copyWith(textScaler: LearnTextScaler(system, tamil: tamil)),
      child: child,
    );
  }
}
