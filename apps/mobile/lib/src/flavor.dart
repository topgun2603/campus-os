import 'package:flutter/material.dart';

import 'theme/ais_tokens.dart';

/// Which of the three apps this build is.
///
/// One codebase, three flavors (docs/stack-blueprint.html, section 04). The
/// Android application id and launcher name live in
/// android/app/build.gradle.kts under the same three names; this is the Dart
/// side, and the names must match, because Flutter hands the build's
/// `--flavor` to Dart as `appFlavor`.
enum Flavor {
  /// Plum: warm and reassuring, and clear of every semantic colour - amber
  /// was the obvious warm choice and sits a shade from "pending", which is the
  /// one colour a parent must never confuse with the app's own.
  parent('AI School Parent', AisAccents.plum),

  /// Indigo, the product's own action colour: the most vivid of the six, and
  /// the one lime celebrates best against.
  student('AI School Student', AisAccents.indigo),

  /// Teal: calm and professional, for a screen read between two classes.
  teacher('AI School Teacher', AisAccents.teal);

  const Flavor(this.title, this.accent);

  /// The name a person sees: the launcher label, and the app's title.
  final String title;

  /// The flavour's accent, from the six the design system offers schools
  /// (tokens.json, accent). It repaints the action colour, the selected tint
  /// and the ink header - nothing else differs between the three apps but
  /// this and the navigation (apps/mobile/docs/design.md).
  final AisAccent accent;

  /// The glyph on the app's mark: the launcher icon, the splash and the
  /// header (`AppMark`). The same three as ais_brand_glyph in
  /// each flavor's android/app/src/(flavor)/res/values/brand.xml.
  IconData get glyph => switch (this) {
    Flavor.parent => Icons.favorite_rounded,
    Flavor.student => Icons.school_rounded,
    Flavor.teacher => Icons.check_rounded,
  };

  /// The flavor named by `flutter run --flavor <name>`, or an error that says
  /// how to run it. A build with no flavor is not one of the three apps, and
  /// guessing one would ship a parent the teacher's home screen.
  static Flavor fromName(String? name) {
    for (final flavor in values) {
      if (flavor.name == name) return flavor;
    }
    throw StateError(
      'No flavor "${name ?? ''}". Run with --flavor parent, student or teacher.',
    );
  }
}
