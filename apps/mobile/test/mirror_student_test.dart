import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile/src/student/student_failure.dart';
import 'package:ai_school_mobile_core/sync/feed.dart';
import 'package:ai_school_mobile/src/student/student_providers.dart';
import 'package:ai_school_mobile/src/student/student_routes.dart';
import 'package:ai_school_mobile_core/sync/sync_failure.dart';
import 'package:clock/clock.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'mirror_support.dart';
import 'student_fakes.dart';
import 'sync_fakes.dart';

/// The student's timetable and results read the phone's own copy of the
/// change feed (S3-MOB-27): shown with no signal and a "last updated" hint,
/// the offline state only when nothing was ever saved, and a lesson or result
/// the server dropped leaves the screen once the feed has restarted.
final thursday = DateTime(2026, 10, 22, 9);

FeedChange entry(String periodId, int day, {String? room}) =>
    upsert('e-$day-$periodId', {
      'branchId': 'branch-1',
      'sectionId': 'sec-a',
      'periodId': periodId,
      'dayOfWeek': day,
      'subjectId': null,
      'teacherStaffId': null,
      'room': room,
      'updatedAt': rowTime,
    });

/// Thursday's first two lessons: Mathematics, then Science.
List<FeedChange> thursdayEntries() => [
  entry('p1', 4, room: 'Room 204'),
  entry('p2', 4, room: 'Lab 2'),
];

FeedChange paper(String subject, double marks, {String exam = 'exam-half'}) =>
    upsert('$exam-$subject', {
      'studentId': aarav.id,
      'examId': exam,
      'examName': exam == 'exam-half' ? 'Half-yearly' : 'Unit test 1',
      'academicYear': '2026-27',
      'subjectId': subject.toLowerCase(),
      'subjectName': subject,
      'marks': marks,
      'absent': false,
      'totalMarks': 80,
      'percentage': marks / 80 * 100,
      'grade': 'B1',
      'gradePoint': 8,
      'passed': true,
      'remark': null,
      'signedOffBy': 'Principal',
      'publishedAt': '2026-10-12T09:00:00.000Z',
    }, studentId: aarav.id);

void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;

  FakeFeed scripted() => FakeFeed()
    ..script('students', [
      done([upsertStudent(aarav.id, name: aarav.fullName, sectionId: 'sec-a')]),
    ])
    ..script('timetable-entries', [done(thursdayEntries())])
    ..script('exam-results', [
      done([paper('Mathematics', 62), paper('Science', 74)]),
    ]);

  group('timetable', () {
    testWidgets('is drawn from the mirror, labelled by what the API said', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        final c = await openMirrored(tester, Flavor.student, scripted());
        await pull(tester, c);
        await push(tester, studentTimetablePath);

        expect(find.text('Mathematics'), findsOneWidget);
        expect(find.text('Science'), findsOneWidget);
        // Nothing to apologise for while the copy is as fresh as the server's.
        expect(find.byKey(const Key('offline-banner')), findsNothing);
        expect(find.byKey(const Key('stale-hint')), findsNothing);
      });
    });

    testWidgets(
      'offline with a copy: the lessons stay, with when they were saved',
      (tester) async {
        await withClock(Clock.fixed(thursday), () async {
          final feed = scripted();
          final student = FakeStudentGateway();
          final c = await openMirrored(
            tester,
            Flavor.student,
            feed,
            student: student,
          );
          await pull(tester, c);
          await push(tester, studentTimetablePath);
          expect(find.text('Science'), findsOneWidget);

          // The phone loses its signal: the API and the feed both fail.
          student.failures['me'] = const StudentFailure(
            StudentFailureKind.offline,
          );
          student.failures['week'] = const StudentFailure(
            StudentFailureKind.offline,
          );
          feed.script('students', [offline]);
          await pull(tester, c);
          c
            ..invalidate(studentSelfProvider)
            ..invalidate(studentWeekProvider);
          await settle(tester);

          expect(find.byKey(const Key('state-offline')), findsNothing);
          expect(find.text('Mathematics'), findsOneWidget);
          expect(find.text('Science'), findsOneWidget);
          expect(find.byKey(const Key('offline-banner')), findsOneWidget);
          expect(find.textContaining('Offline'), findsOneWidget);
        });
      },
    );

    testWidgets('offline with nothing saved is still the offline state', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        final feed = FakeFeed()..script('classes', [offline]);
        final student = FakeStudentGateway()
          ..failures['me'] = const StudentFailure(StudentFailureKind.offline)
          ..failures['week'] = const StudentFailure(StudentFailureKind.offline);
        final c = await openMirrored(
          tester,
          Flavor.student,
          feed,
          student: student,
        );
        await pull(tester, c);
        await push(tester, studentTimetablePath);

        expect(find.byKey(const Key('state-offline')), findsOneWidget);
        expect(find.text('Mathematics'), findsNothing);
      });
    });

    testWidgets('a feed that is failing keeps the copy and says it is old', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        final feed = scripted();
        final c = await openMirrored(tester, Flavor.student, feed);
        await pull(tester, c);
        await push(tester, studentTimetablePath);

        feed.script('timetable-entries', [serverError]);
        await pull(tester, c);

        expect(find.byKey(const Key('state-error')), findsNothing);
        expect(find.text('Science'), findsOneWidget);
        expect(find.byKey(const Key('stale-hint')), findsOneWidget);
        expect(find.textContaining('Last updated'), findsOneWidget);
      });
    });

    testWidgets('a forced full resync drops the lesson the server dropped', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        final feed = scripted();
        final c = await openMirrored(tester, Flavor.student, feed);
        await pull(tester, c);
        await push(tester, studentTimetablePath);
        expect(find.text('Science'), findsOneWidget);

        // Pruned past the horizon: the feed starts the table over and the
        // Science lesson is not in it.
        feed.script('timetable-entries', [
          restart([entry('p1', 4, room: 'Room 204')]),
        ]);
        await pull(tester, c);

        expect(find.text('Mathematics'), findsOneWidget);
        expect(find.text('Science'), findsNothing);
      });
    });

    testWidgets('a feed that is current and empty is the empty state', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        final feed = FakeFeed()
          ..script('students', [
            done([
              upsertStudent(aarav.id, name: aarav.fullName, sectionId: 'sec-a'),
            ]),
          ]);
        final c = await openMirrored(tester, Flavor.student, feed);
        await pull(tester, c);
        await push(tester, studentTimetablePath);
        expect(find.byKey(const Key('state-loading')), findsNothing);
        expect(find.byKey(const Key('state-empty')), findsOneWidget);
      });
    });
  });

  group('results', () {
    testWidgets('are drawn from the mirror', (tester) async {
      final c = await openMirrored(tester, Flavor.student, scripted());
      await pull(tester, c);
      await push(tester, studentResultsPath);
      expect(find.text('Mathematics'), findsWidgets);
      expect(find.text('Science'), findsWidgets);
      expect(find.byKey(const Key('stale-hint')), findsNothing);
    });

    testWidgets('offline with a copy: the marks stay', (tester) async {
      final feed = scripted();
      final c = await openMirrored(tester, Flavor.student, feed);
      await pull(tester, c);
      await push(tester, studentResultsPath);

      feed.script('students', [offline]);
      await pull(tester, c);

      expect(find.byKey(const Key('state-offline')), findsNothing);
      expect(find.text('Mathematics'), findsWidgets);
      expect(find.byKey(const Key('offline-banner')), findsOneWidget);
    });

    testWidgets('offline with nothing saved is still the offline state', (
      tester,
    ) async {
      final feed = FakeFeed()..script('classes', [offline]);
      final c = await openMirrored(tester, Flavor.student, feed);
      await pull(tester, c);
      await push(tester, studentResultsPath);
      expect(find.byKey(const Key('state-offline')), findsOneWidget);
    });

    testWidgets('a failing feed keeps the marks and dates them', (
      tester,
    ) async {
      final feed = scripted();
      final c = await openMirrored(tester, Flavor.student, feed);
      await pull(tester, c);
      await push(tester, studentResultsPath);

      feed.script('exam-results', [serverError]);
      await pull(tester, c);

      expect(find.byKey(const Key('state-error')), findsNothing);
      expect(find.text('Mathematics'), findsWidgets);
      expect(find.byKey(const Key('stale-hint')), findsOneWidget);
    });

    testWidgets('a forced resync removes the paper the server dropped', (
      tester,
    ) async {
      final feed = scripted();
      final c = await openMirrored(tester, Flavor.student, feed);
      await pull(tester, c);
      await push(tester, studentResultsPath);
      expect(find.text('Science'), findsWidgets);

      feed.script('exam-results', [
        restart([paper('Mathematics', 62)]),
      ]);
      await pull(tester, c);

      expect(find.text('Mathematics'), findsWidgets);
      expect(find.text('Science'), findsNothing);
    });

    testWidgets('a school that shares no results is the no-permission state', (
      tester,
    ) async {
      final feed = scripted();
      // The scripted page is first in the queue; the 403 comes on the next.
      final c = await openMirrored(tester, Flavor.student, feed);
      await pull(tester, c);
      feed.script('exam-results', [
        const SyncFailure(SyncFailureKind.forbidden, status: 403),
      ]);
      await pull(tester, c);
      await push(tester, studentResultsPath);
      expect(find.byKey(const Key('state-noPermission')), findsOneWidget);
    });
  });
}
