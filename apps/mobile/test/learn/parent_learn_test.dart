import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/learn/homework/homework_gateway.dart';
import 'package:ai_school_mobile_core/learn/learn_files.dart';
import 'package:ai_school_mobile_core/learn/learn_models.dart';
import 'package:ai_school_mobile_core/learn/learning_summary.dart';
import 'package:ai_school_mobile_core/learn/library/library_models.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../learn_fakes.dart';
import '../support.dart';
import 'fakes.dart';
import 'learn_support.dart';

void main() {
  Future<void> fixed(Future<void> Function() body) =>
      withClock(Clock.fixed(at), body);

  ChildProgress progress(String id, int done, int total) => ChildProgress(
    studentId: id,
    studentName: 'x',
    requiredComplete: done,
    requiredTotal: total,
    watchedMs: 12 * 60000,
  );

  FakeLearnGateway courses() => FakeLearnGateway(
    catalogueValue: catalogue,
    progressValue: {
      motion.id: [progress(kavya.id, 1, 2), progress(arjun.id, 2, 2)],
      quadratics.id: [progress(kavya.id, 0, 4)],
    },
  );

  FakeLibraryGateway lessons() => FakeLibraryGateway()
    ..lessonsValue = {
      motion.id: const [
        LessonStep(
          contentItemId: 'item-1',
          position: 1,
          title: 'What is speed?',
          kind: LibraryKind.video,
          open: true,
          started: true,
          completed: true,
          durationSeconds: 600,
        ),
        LessonStep(
          contentItemId: 'item-2',
          position: 2,
          title: 'Measuring a journey',
          kind: LibraryKind.video,
          open: true,
          started: true,
          furthestMs: 240000,
          watchedMs: 240000,
          durationSeconds: 480,
        ),
        LessonStep(
          contentItemId: 'item-3',
          position: 3,
          title: 'Speed check',
          kind: LibraryKind.checkpoint,
          open: false,
        ),
      ],
    };

  testWidgets('the parent sees at a glance what is due, scored and learnt', (
    tester,
  ) async {
    await fixed(() async {
      await pumpLearn(
        tester,
        Flavor.parent,
        family: FakeFamilyGateway([kavya, arjun]),
        learn: courses(),
        library: lessons(),
        tab: 'learn',
      );
      expect(find.text('Kavya Iyer'), findsOneWidget);
      expect(find.byKey(const Key('parent-due')), findsOneWidget);
      expect(
        find.text('Kavya has 2 pieces of homework overdue.'),
        findsOneWidget,
      );
      expect(
        find.text('Kavya averaged 80% on marked homework.'),
        findsOneWidget,
      );
      expect(
        find.text('Kavya has done 1 of 6 required lessons.'),
        findsOneWidget,
      );
      // The courses, started first.
      await reveal(tester, find.byKey(Key('course-${motion.id}')));
      expect(find.byKey(Key('course-${quadratics.id}')), findsOneWidget);
      expect(find.byKey(Key('course-${counting.id}')), findsNothing);
    });
  });

  testWidgets('a course opens lesson by lesson, locked ones said kindly', (
    tester,
  ) async {
    await fixed(() async {
      await pumpLearn(
        tester,
        Flavor.parent,
        family: FakeFamilyGateway([kavya]),
        learn: courses(),
        library: lessons(),
        tab: 'learn',
      );
      await tapIn(tester, find.byKey(Key('course-${motion.id}')));
      expect(find.text('1 of 3 required lessons done.'), findsOneWidget);
      expect(find.text('Next: Measuring a journey'), findsOneWidget);
      expect(find.text('Video · Started · 4 min watched'), findsOneWidget);
      expect(
        find.text('Checkpoint · Best after the lesson before'),
        findsOneWidget,
      );
    });
  });

  testWidgets('where homework is not served, the courses still show', (
    tester,
  ) async {
    await fixed(() async {
      await pumpLearn(
        tester,
        Flavor.parent,
        family: FakeFamilyGateway([kavya]),
        learn: courses(),
        homework: const UnavailableHomeworkGateway(),
        preview: false,
        tab: 'learn',
      );
      expect(find.byKey(const Key('learn-coming')), findsOneWidget);
      expect(find.textContaining('S3-'), findsNothing);
      expect(find.byKey(const Key('parent-courses')), findsOneWidget);
    });
  });

  testWidgets('with no child linked, says so', (tester) async {
    await fixed(() async {
      await pumpLearn(
        tester,
        Flavor.parent,
        family: FakeFamilyGateway([]),
        tab: 'learn',
      );
      expect(find.byKey(const Key('state-empty')), findsOneWidget);
    });
  });

  testWidgets('learningSummaryProvider puts homework and courses together', (
    tester,
  ) async {
    await fixed(() async {
      final container = await pumpLearn(
        tester,
        Flavor.parent,
        family: FakeFamilyGateway([kavya]),
        learn: courses(),
      );
      final sub = container.listen(
        learningSummaryProvider(kavya.id),
        (_, _) {},
      );
      await tester.pumpAndSettle();
      final s = sub.read().requireValue;
      expect(s.homework!.overdue, 2);
      expect(s.courses, hasLength(2));
      expect(s.coursesInProgress, 2);
      expect(s.lessons, (done: 1, total: 6));
      sub.close();
      await tester.pumpAndSettle();
    });
  });

  testWidgets('signing out deletes learning files with the session', (
    tester,
  ) async {
    await fixed(() async {
      final files = MemoryLearnFiles();
      await files.writeText('drafts/x.json', '{}');
      await pumpLearn(tester, Flavor.student, files: files);
      await tester.tap(find.byKey(const Key('account-menu')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('sign-out')));
      await tester.pumpAndSettle();
      expect(files.wipes, 1);
      expect(files.files, isEmpty);
    });
  });
}
