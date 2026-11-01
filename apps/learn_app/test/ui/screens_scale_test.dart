import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn_fakes.dart';
import '../support.dart';

/// The Learn app's screens at the phone's largest text (moved from
/// apps/mobile with the app, S4-MOB-07), in both languages: a
/// parent who reads at 200% gets taller rows, never a clipped one. An
/// overflow fails the test with the widget named.
void main() {
  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

  Future<void> large(WidgetTester tester) async {
    phoneSized(tester);
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  }

  // Every target on the home is 48dp and labelled (S3-MOB-18).
  testWidgets('learn home: every target is 48dp', (tester) async {
    final handle = tester.ensureSemantics();
    phoneSized(tester);
    await pumpApp(
      tester,
      Flavor.learn,
      store: signedIn(),
      family: FakeFamilyGateway([kavya, arjun]),
      learn: FakeLearnGateway(
        catalogueValue: catalogue,
        entitlementsValue: [held(motion.id, studentId: kavya.id)],
      ),
    );
    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    handle.dispose();
  });

  for (final language in ['en', 'hi']) {
    testWidgets('learn home at 200% · $language', (tester) async {
      await large(tester);
      await pumpApp(
        tester,
        Flavor.learn,
        store: signedIn(),
        family: FakeFamilyGateway([kavya, arjun]),
        learn: FakeLearnGateway(
          catalogueValue: catalogue,
          entitlementsValue: [held(motion.id, studentId: kavya.id)],
        ),
        locale: Locale(language),
      );
      // The Learn app's floating bar names its tabs its own way.
      expect(find.byKey(const Key('tab-home')), findsOneWidget);
    });
  }

  // The learning app's own screens (S3-MOB-20), in its three languages:
  // Tamil's long words are the ones that find a tight layout.
  for (final language in ['en', 'hi', 'ta']) {
    final locale = Locale(language);

    testWidgets('learn welcome and sign-up form at 200% · $language', (
      tester,
    ) async {
      await large(tester);
      await pumpApp(tester, Flavor.learn, locale: locale);
      await tester.tap(find.byKey(const Key('onboarding-skip-0')));
      await tester.pumpAndSettle();
      // At this size the page is taller than the phone: it scrolls.
      await tester.ensureVisible(find.byKey(const Key('welcome-start')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('welcome-start')));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const Key('adult-confirm')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('adult-confirm')));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const Key('phone-send')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('phone-send')), findsOneWidget);
    });

    testWidgets('learn course and lesson at 200% · $language', (tester) async {
      await large(tester);
      await pumpApp(
        tester,
        Flavor.learn,
        store: signedIn(),
        learn: FakeLearnGateway(
          catalogueValue: catalogue,
          entitlementsValue: [held(quadratics.id)],
        ),
        locale: locale,
      );
      final router = GoRouter.of(tester.element(find.byType(Scaffold).first));
      // Not held: the price and the buy bar.
      router.push('/learn/course/${motion.id}');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('buy')), findsOneWidget);
      router.push(
        '/learn/course/${motion.id}/lesson/${lessonOne.contentItemId}',
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('play-pause')), findsOneWidget);
    });
  }
}
