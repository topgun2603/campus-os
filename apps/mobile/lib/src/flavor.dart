/// Which of the three apps this build is.
///
/// One codebase, three flavors (docs/stack-blueprint.html, section 04). The
/// Android application id and launcher name live in
/// android/app/build.gradle.kts under the same three names; this is the Dart
/// side, and the names must match, because Flutter hands the build's
/// `--flavor` to Dart as `appFlavor`.
enum Flavor {
  parent('AI School Parent'),
  student('AI School Student'),
  teacher('AI School Teacher');

  const Flavor(this.title);

  /// The name a person sees: the launcher label, and the app's title.
  final String title;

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
