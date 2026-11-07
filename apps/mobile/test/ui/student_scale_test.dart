import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:clock/clock.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn_fakes.dart';
import '../student_fakes.dart';
import '../support.dart';

/// The student app's screens (S3-MOB-07) at the phone's largest text, in
/// both languages: taller rows, never a clipped one. An overflow fails the
/// test with the widget named.
void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;

  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

  Future<void> large(WidgetTester tester) async {
    // A phone's width, and as tall as the longest screen so every card is
    // laid out.
    tester.view
      ..physicalSize = const Size(1080, 3 * 6000)
      ..devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  }

  for (final language in ['en', 'hi']) {
    final locale = Locale(language);

    testWidgets('Today, Class and the pushed screens at 200% · $language', (
      tester,
    ) async {
      await large(tester);
      await withClock(Clock.fixed(DateTime(2026, 10, 22, 9)), () async {
        await pumpApp(
          tester,
          Flavor.student,
          store: signedIn(),
          learn: FakeLearnGateway(
            catalogueValue: catalogue,
            entitlementsValue: [held(motion.id)],
          ),
          locale: locale,
        );
        expect(find.byKey(const Key('next-up')), findsOneWidget);
        expect(find.byKey(const Key('my-courses')), findsOneWidget);

        await tester.tap(find.byKey(const Key('nav-class')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('teachers')), findsOneWidget);

        final router = GoRouter.of(tester.element(find.byType(Scaffold).first));
        for (final path in [
          '/student/timetable',
          '/student/results',
          '/student/notices',
        ]) {
          router.push(path);
          await tester.pumpAndSettle();
          router.pop();
          await tester.pumpAndSettle();
        }
      });
    });

    testWidgets('the course screen for a pupil at 200% · $language', (
      tester,
    ) async {
      await large(tester);
      await pumpApp(
        tester,
        Flavor.student,
        store: signedIn(),
        learn: FakeLearnGateway(catalogueValue: catalogue),
        access: FakeAccessGateway(pupilModules),
        locale: locale,
      );
      GoRouter.of(
        tester.element(find.byType(Scaffold).first),
      ).push('/learn/course/${motion.id}');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ask-a-parent')), findsOneWidget);
    });
  }
}
