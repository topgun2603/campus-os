@Tags(['golden'])
library;

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile/src/student/student_failure.dart';
import 'package:campus_os_mobile/src/student/student_models.dart';
import 'package:campus_os_mobile/src/student/student_widgets.dart';
import 'package:clock/clock.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn_fakes.dart';
import '../student_fakes.dart';
import '../support.dart';
import 'golden_support.dart';

/// The student app's screens (S3-MOB-07), in light, dark and Hindi, on a
/// Thursday at nine - the first lesson of the day is on.
///
/// Today, Class, the timetable and results are pinned as tall as their
/// scroll, so a review sees every card; the rest at a phone's 360 x 780.
void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
  tearDown(() => StudentComing.showItem = null);

  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

  FakeLearnGateway learning() => FakeLearnGateway(
    catalogueValue: catalogue,
    entitlementsValue: [held(motion.id)],
  );

  void screen(
    String name,
    Future<void> Function(WidgetTester tester, Look look) open, {
    double height = 780,
  }) {
    for (final look in Look.values) {
      testWidgets('$name · ${look.name}', (tester) async {
        tester.view
          ..physicalSize = Size(720, height * 2)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = look.brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        await withClock(
          Clock.fixed(DateTime(2026, 10, 22, 9)),
          () => open(tester, look),
        );
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/student/$name.${look.name}.png'),
        );
      });
    }
  }

  Locale locale(Look look) => Locale(look.language);

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  screen('today', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      learn: learning(),
      locale: locale(look),
    );
  }, height: 2360);

  // What a pupil sees on the day this ships: results not open to a pupil's
  // login under the preset, and the timetable, notices, homework and streak
  // with no source yet - as a release build words it.
  screen('today.as-shipped', (tester, look) async {
    StudentComing.showItem = false;
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      learn: learning(),
      student: FakeStudentGateway()
        ..failures['week'] = const StudentFailure.notYet('S3-MOB-13')
        ..failures['notices'] = const StudentFailure.notYet('S4-WEB-05')
        ..failures['streak'] = const StudentFailure.notYet('streak')
        ..failures['results'] = const StudentFailure(
          StudentFailureKind.forbidden,
        ),
      studentHomework: FakeHomeworkDue()
        ..failure = const StudentFailure.notYet('S3-MOB-17'),
      locale: locale(look),
    );
  }, height: 1500);

  screen('today.loading', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      student: FakeStudentGateway()..holding.add('me'),
      locale: locale(look),
    );
  });

  screen('today.offline', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      student: FakeStudentGateway()
        ..failures['me'] = const StudentFailure(StudentFailureKind.offline),
      locale: locale(look),
    );
  });

  screen('today.celebration', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      learn: learning(),
      student: FakeStudentGateway(
        streakValue: const LearningStreak(
          current: 7,
          best: 7,
          lastSevenDays: [true, true, true, true, true, true, true],
        ),
      ),
      locale: locale(look),
    );
  });

  screen('class', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      learn: learning(),
      locale: locale(look),
    );
    await tester.tap(find.byKey(const Key('nav-class')));
    await tester.pumpAndSettle();
  }, height: 1700);

  screen('timetable', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      learn: learning(),
      locale: locale(look),
    );
    await go(tester, '/student/timetable');
  }, height: 1060);

  screen('results', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      learn: learning(),
      locale: locale(look),
    );
    await go(tester, '/student/results');
  }, height: 2500);

  screen('results.no-permission', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      student: FakeStudentGateway()
        ..failures['results'] = const StudentFailure(
          StudentFailureKind.forbidden,
        ),
      locale: locale(look),
    );
    await go(tester, '/student/results');
  });

  screen('notices', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      learn: learning(),
      locale: locale(look),
    );
    await go(tester, '/student/notices');
  });

  screen('course.pupil', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      learn: FakeLearnGateway(catalogueValue: catalogue),
      access: FakeAccessGateway(pupilModules),
      locale: locale(look),
    );
    await go(tester, '/learn/course/${motion.id}');
  });
}
