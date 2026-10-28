@Tags(['golden'])
library;

import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/gallery/gallery_samples.dart';
import 'package:ai_school_mobile/src/gallery/gallery_sections.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

import 'golden_support.dart';

/// Every section of the gallery, pinned in light, dark and Hindi.
///
/// A change to the kit shows up here as a changed picture, and the review is
/// of the picture. Regenerate after an intended change with
///
///     flutter test --update-goldens test/golden
void main() {
  for (final section in gallerySections) {
    for (final look in Look.values) {
      testWidgets('${section.id} · ${look.name}', (tester) async {
        await pumpKit(
          tester,
          Builder(
            builder: (context) =>
                section.builder(context, GallerySamples.of(look.language)),
          ),
          look: look,
        );
        await expectLater(
          find.byKey(goldenRoot),
          matchesGoldenFile('goldens/kit/${section.id}.${look.name}.png'),
        );
      });
    }
  }

  // The learning app's bar (S4-MOB-02) in Tamil too, whose names run
  // longest: the 200% bar is where a name would be cut.
  testWidgets('learn-nav · tamil', (tester) async {
    final nav = gallerySections.firstWhere((s) => s.id == 'learn-nav');
    await pumpKit(
      tester,
      Builder(builder: (context) => nav.builder(context, GallerySamples.en)),
      look: Look.light,
      language: 'ta',
    );
    await expectLater(
      find.byKey(goldenRoot),
      matchesGoldenFile('goldens/kit/learn-nav.tamil.png'),
    );
  });

  // The accent is the one thing that differs between the apps: the same
  // shell section in the student's indigo and the teacher's teal.
  for (final flavor in [Flavor.student, Flavor.teacher]) {
    testWidgets('shell · ${flavor.name}', (tester) async {
      final shell = gallerySections.firstWhere((s) => s.id == 'shell');
      await pumpKit(
        tester,
        Builder(
          builder: (context) => shell.builder(context, GallerySamples.en),
        ),
        look: Look.light,
        flavor: flavor,
      );
      await expectLater(
        find.byKey(goldenRoot),
        matchesGoldenFile('goldens/kit/shell.${flavor.name}.png'),
      );
    });
  }
}
