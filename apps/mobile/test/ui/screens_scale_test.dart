import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn_fakes.dart';
import '../support.dart';

/// The restyled screens at the phone's largest text, in both languages: a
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

  // Every target on each app's home is 48dp and labelled (S3-MOB-18): the
  // kit's own check, on the screens a person actually opens.
  for (final flavor in Flavor.values) {
    testWidgets('${flavor.name} home: every target is 48dp', (tester) async {
      final handle = tester.ensureSemantics();
      phoneSized(tester);
      await pumpApp(
        tester,
        flavor,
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
  }

  for (final language in ['en', 'hi']) {
    final locale = Locale(language);

    testWidgets('sign-in at 200% · $language', (tester) async {
      await large(tester);
      await pumpApp(tester, Flavor.parent, locale: locale);
      // The hero is tall at this size; the field is a scroll below it.
      await tester.scrollUntilVisible(
        find.byKey(const Key('school-continue')),
        200,
      );
      expect(find.byKey(const Key('school-field')), findsOneWidget);
    });

    for (final flavor in Flavor.values) {
      testWidgets('${flavor.name} home at 200% · $language', (tester) async {
        await large(tester);
        await pumpApp(
          tester,
          flavor,
          store: signedIn(),
          family: FakeFamilyGateway([kavya, arjun]),
          learn: FakeLearnGateway(
            catalogueValue: catalogue,
            entitlementsValue: [held(motion.id, studentId: kavya.id)],
          ),
          locale: locale,
        );
        // The learning app's floating bar names its tabs its own way.
        expect(
          find.byKey(Key(flavor == Flavor.learn ? 'tab-home' : 'nav-home')),
          findsOneWidget,
        );
      });
    }

    testWidgets('store and course at 200% · $language', (tester) async {
      await large(tester);
      await pumpApp(
        tester,
        Flavor.parent,
        store: signedIn(),
        family: FakeFamilyGateway([kavya]),
        learn: FakeLearnGateway(catalogueValue: catalogue),
        locale: locale,
      );
      final router = GoRouter.of(tester.element(find.byType(Scaffold).first));
      router.push('/learn');
      await tester.pumpAndSettle();
      expect(find.byKey(Key('course-${motion.id}')), findsOneWidget);
      router.push('/learn/course/${motion.id}');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('buy')), findsOneWidget);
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
      // At this size the sheet is taller than the phone: it scrolls.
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
