@Tags(['golden'])
library;

import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:ai_school_mobile/src/learn/learn_models.dart';

import '../learn/fakes.dart';
import '../learn_fakes.dart';
import '../learn_open_fakes.dart';
import '../support.dart';

/// The standalone learning app (S3-MOB-20) as a phone shows it, 360 x 780: its
/// welcome, sign-up, home, explore and You tabs, in light, dark and Hindi, and
/// Tamil where the words are longest. They are the proof that it does not
/// look like a school app: a gradient and a drawn scene where the school
/// apps have an ink band, rounded covers where they have flat rows, and a
/// floating bar where they have a tab strip.
void main() {
  final signedIn = MemoryKeyValueStore({StoreKeys.session: storedSession()});

  FakeLearnGateway courses() => FakeLearnGateway(
    catalogueValue: catalogue,
    entitlementsValue: const [
      Entitlement(
        courseId: 'course-motion',
        courseTitle: 'Motion and measurement',
        active: true,
      ),
    ],
    progressValue: {
      'course-motion': [ChildProgressFixture.of('self', 1, 2)],
    },
  );

  void screen(
    String name,
    Future<void> Function(WidgetTester tester, Locale locale) open, {
    List<(Brightness, String)> looks = const [
      (Brightness.light, 'en'),
      (Brightness.dark, 'en'),
      (Brightness.light, 'hi'),
      (Brightness.light, 'ta'),
    ],
  }) {
    for (final (brightness, language) in looks) {
      final label = brightness == Brightness.dark ? 'dark' : language;
      testWidgets('$name · $label', (tester) async {
        tester.view
          ..physicalSize = const Size(720, 1560)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        // The home greets by the hour: pinned, so a golden is the same at any
        // time of day (every other golden does the same).
        await withClock(
          Clock.fixed(DateTime(2026, 10, 22, 9)),
          () => open(tester, Locale(language)),
        );
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/screens/learn-app-$name.$label.png'),
        );
      });
    }
  }

  screen('welcome', (tester, locale) async {
    await pumpApp(tester, Flavor.learn, locale: locale);
  });

  screen('age', (tester, locale) async {
    await pumpApp(tester, Flavor.learn, locale: locale);
    await tester.tap(find.byKey(const Key('welcome-start')));
    await tester.pumpAndSettle();
  });

  screen('phone', (tester, locale) async {
    await pumpApp(tester, Flavor.learn, locale: locale);
    await tester.tap(find.byKey(const Key('welcome-start')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('age-adult')));
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'ta')]);

  screen('home', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
  });

  screen('home-new', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: FakeLearnGateway(catalogueValue: catalogue),
    );
  }, looks: const [(Brightness.light, 'en')]);

  screen('explore', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tester.tap(find.byKey(const Key('tab-explore')));
    await tester.pumpAndSettle();
  });

  // A course from the store: its cover, its lessons as a path, and the price
  // with the buy button pinned under it.
  screen('course', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: FakeLearnGateway(catalogueValue: catalogue),
    );
    await tester.tap(find.byKey(const Key('tab-explore')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(Key('course-${motion.id}')));
    await tester.pumpAndSettle();
  });

  // Held: the progress card, ticks on the path once finished, and the bar
  // leads back in.
  screen('course-held', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tester.tap(find.byKey(const Key('my-course-course-motion')));
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en'), (Brightness.dark, 'en')]);

  screen('lesson', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tester.tap(find.byKey(const Key('my-course-course-motion')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('course-start')));
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'ta')]);

  // A state in the learning app's own picture: nothing matches the search.
  screen('explore-none', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tester.tap(find.byKey(const Key('tab-explore')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('store-search')), 'zzzz');
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en')]);

  screen('you', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tester.tap(find.byKey(const Key('tab-you')));
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'ta')]);

  // S3-MOB-21: learning for a child, the family with consent, purchases.
  screen('home-family', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
      open: FakeOpenGateway(children: [aarav]),
    );
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'ta')]);

  screen('family', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
      open: FakeOpenGateway(children: [aarav]),
    );
    await tester.tap(find.byKey(const Key('tab-you')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('you-family')));
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en'), (Brightness.dark, 'en')]);

  screen('add-child', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tester.tap(find.byKey(const Key('tab-you')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('you-family')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('add-child')));
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'hi')]);

  screen('purchase', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
      open: FakeOpenGateway(purchasesValue: [openPurchase()]),
    );
    await tester.tap(find.byKey(const Key('tab-you')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('you-purchases')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('purchase-purchase-1')));
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'ta')]);
}
