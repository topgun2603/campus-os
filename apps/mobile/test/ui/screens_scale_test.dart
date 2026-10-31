import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn_fakes.dart';
import '../support.dart';

/// The restyled screens at the phone's largest text, in both languages: a
/// parent who reads at 200% gets taller rows, never a clipped one. An
/// overflow fails the test with the widget named.
void main() {
  // The three school apps; the Learn app's are in apps/learn_app (S4-MOB-07).
  const schoolApps = [Flavor.parent, Flavor.student, Flavor.teacher];

  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

  Future<void> large(WidgetTester tester) async {
    phoneSized(tester);
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  }

  // Every target on each app's home is 48dp and labelled (S3-MOB-18): the
  // kit's own check, on the screens a person actually opens.
  for (final flavor in schoolApps) {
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

    for (final flavor in schoolApps) {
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
        expect(find.byKey(const Key('nav-home')), findsOneWidget);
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
}
