import 'dart:convert';
import 'dart:typed_data';

import 'package:campus_os_api/campus_os_api.dart' hide LearningStreak;
import 'package:campus_os_mobile_core/auth/my_access.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile/src/learn/homework/student_homework_tab.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile/src/student/notices_screen.dart';
import 'package:campus_os_mobile/src/student/results_screen.dart';
import 'package:campus_os_mobile/src/student/student_failure.dart';
import 'package:campus_os_mobile/src/student/student_gateway.dart';
import 'package:campus_os_mobile/src/student/student_models.dart';
import 'package:campus_os_mobile/src/student/student_widgets.dart';
import 'package:campus_os_mobile/src/student/timetable_screen.dart';
import 'package:campus_os_mobile/src/student/today_tab.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'learn_fakes.dart';
import 'student_fakes.dart';
import 'support.dart';

/// Thursday 22 October 2026, 09:00 - the first lesson of the day is on.
final thursdayMorning = DateTime(2026, 10, 22, 9);

MemoryKeyValueStore signedIn() =>
    MemoryKeyValueStore({StoreKeys.session: storedSession()});

/// A phone as tall as the Today scroll, so every card is built and found.
void tall(WidgetTester tester) {
  tester.view
    ..physicalSize = const Size(1080, 3 * 2600)
    ..devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

Future<ProviderContainer> openStudent(
  WidgetTester tester, {
  FakeStudentGateway? student,
  FakeHomeworkDue? homework,
  FakeAccessGateway? access,
  FakeLearnGateway? learn,
  MemoryKeyValueStore? store,
  Locale? locale,
}) => pumpApp(
  tester,
  Flavor.student,
  store: store ?? signedIn(),
  student: student,
  studentHomework: homework,
  access: access,
  learn: learn,
  locale: locale,
);

/// [body] with the clock at [at].
Future<void> at(DateTime at, Future<void> Function() body) =>
    withClock(Clock.fixed(at), body);

Future<void> push(WidgetTester tester, String path) async {
  GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
  await tester.pumpAndSettle();
}

void main() {
  // Several tests open the app more than once, each with its own in-memory
  // database; drift's warning about that is about production, not this.
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
  tearDown(() => StudentComing.showItem = null);

  group('Today', () {
    testWidgets('leads with the day, homework, the streak and results', (
      tester,
    ) async {
      tall(tester);
      await at(thursdayMorning, () async {
        final homework = FakeHomeworkDue();
        await openStudent(tester, homework: homework);

        expect(find.byType(StudentTodayTab), findsOneWidget);
        expect(find.text('Good morning, Aarav'), findsOneWidget);
        expect(find.text('Grade 10 · A · Anna Nagar Campus'), findsOneWidget);
        expect(find.text('Thursday, 22 October'), findsOneWidget);

        // What is on now, and after it.
        expect(find.text('Mathematics is on now, until 09:20'), findsOneWidget);
        expect(
          find.text('Room 204 · Ms. Bhatia · then Science at 09:20'),
          findsOneWidget,
        );
        final lessons = find.byKey(const Key('today-lessons'));
        expect(
          find.descendant(of: lessons, matching: find.text('Now')),
          findsOneWidget,
        );
        expect(
          find.descendant(of: lessons, matching: find.text('Break')),
          findsNWidgets(2),
        );

        // Homework, from the learning screens' provider.
        expect(homework.asked, [aarav.id]);
        expect(find.text('2 pieces of homework to hand in'), findsOneWidget);
        expect(
          find.text('Next: Mathematics · Exercise 4.3, due today'),
          findsOneWidget,
        );
        expect(find.text('1 due today'), findsOneWidget);

        // The streak, in the header and as a card.
        expect(find.byKey(const Key('header-streak')), findsOneWidget);
        expect(find.text('4 days of learning in a row'), findsOneWidget);
        expect(
          find.text("Today counts - see you tomorrow · your best: 9 days"),
          findsOneWidget,
        );

        // Results: strengths and the comparison, never a rank.
        expect(
          find.text('Science is your strongest subject in Half-yearly'),
          findsOneWidget,
        );
        expect(
          find.text('Overall 77.8% · Unit test 1 was 72.5%'),
          findsOneWidget,
        );
        final delta = tester.widget<DeltaChip>(
          find.descendant(
            of: find.byKey(const Key('results-card')),
            matching: find.byType(DeltaChip),
          ),
        );
        expect((delta.label, delta.direction, delta.good), ('5%', 1, true));

        // Notices, pinned first.
        final notices = find.byKey(const Key('notices'));
        final titles = tester
            .widgetList<CosListRow>(
              find.descendant(of: notices, matching: find.byType(CosListRow)),
            )
            .map((r) => r.title)
            .toList();
        expect(titles.first, 'Parent-teacher meeting on Saturday');
        expect(titles, hasLength(3));

        // And the learner's own courses, as before.
        expect(find.byKey(const Key('my-courses')), findsOneWidget);
      });
    });

    testWidgets('between lessons it says what is next and how many are left', (
      tester,
    ) async {
      tall(tester);
      await at(DateTime(2026, 10, 22, 10, 5), () async {
        await openStudent(tester);
        expect(find.text('English is next, at 10:20'), findsOneWidget);
        expect(
          find.text('Room 204 · Ms. Rao · 5 of 7 lessons to go'),
          findsOneWidget,
        );
      });
    });

    testWidgets('after the last bell, and on a Sunday, it points to the next '
        'school day', (tester) async {
      tall(tester);
      await at(DateTime(2026, 10, 22, 16), () async {
        await openStudent(tester);
        expect(find.text("That's all your lessons for today"), findsOneWidget);
        expect(find.text('Next: Hindi, Friday at 08:40'), findsOneWidget);
      });
    });

    testWidgets('on a Sunday there are no lessons and no list', (tester) async {
      tall(tester);
      await at(DateTime(2026, 10, 25, 10), () async {
        await openStudent(tester);
        expect(find.text('No lessons today'), findsOneWidget);
        expect(find.text('Next: Mathematics, Monday at 08:40'), findsOneWidget);
        expect(find.byKey(const Key('today-lessons')), findsNothing);
      });
    });

    testWidgets('loading is skeletons under a header that is loading too', (
      tester,
    ) async {
      tall(tester);
      final student = FakeStudentGateway()..holding.add('me');
      await openStudent(tester, student: student);
      expect(find.byKey(const Key('state-loading')), findsOneWidget);
      expect(find.text('Good morning, Aarav'), findsNothing);
      expect(find.byKey(const Key('next-up')), findsNothing);
    });

    testWidgets('each card loads on its own', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        final student = FakeStudentGateway()
          ..holding.addAll(['week', 'results']);
        await openStudent(
          tester,
          student: student,
          homework: FakeHomeworkDue()..hold = true,
        );
        // The pupil is known; the day, homework and results are still coming.
        expect(find.text('Good morning, Aarav'), findsOneWidget);
        expect(find.byKey(const Key('state-loading')), findsNWidgets(3));
        expect(find.byKey(const Key('streak-card')), findsOneWidget);
      });
    });

    testWidgets('offline with nothing to show says so, and tries again', (
      tester,
    ) async {
      tall(tester);
      await at(thursdayMorning, () async {
        final student = FakeStudentGateway()
          ..failures['me'] = const StudentFailure(StudentFailureKind.offline);
        await openStudent(tester, student: student);
        expect(find.byKey(const Key('state-offline')), findsOneWidget);
        expect(find.text('You are offline'), findsOneWidget);

        student.failures.clear();
        await tester.tap(find.text('Try again'));
        await tester.pumpAndSettle();
        expect(student.calls['me'], 2);
        expect(find.text('Good morning, Aarav'), findsOneWidget);
      });
    });

    testWidgets('an error shows the reference the office can quote', (
      tester,
    ) async {
      tall(tester);
      final student = FakeStudentGateway()
        ..failures['me'] = const StudentFailure(
          StudentFailureKind.server,
          requestId: 'req_8f3a2c91',
        );
      await openStudent(tester, student: student);
      expect(find.byKey(const Key('state-error')), findsOneWidget);
      expect(find.text("Today didn't load"), findsOneWidget);
      expect(find.textContaining('req_8f3a2c91'), findsOneWidget);
    });

    testWidgets('a login that is nobody\'s record still has its courses', (
      tester,
    ) async {
      tall(tester);
      final student = FakeStudentGateway()
        ..failures['me'] = const StudentFailure(StudentFailureKind.notAPupil);
      await openStudent(
        tester,
        student: student,
        learn: FakeLearnGateway(
          catalogueValue: catalogue,
          entitlementsValue: [held(motion.id)],
        ),
      );
      expect(
        find.text("This login isn't linked to a pupil yet"),
        findsOneWidget,
      );
      expect(find.byKey(Key('my-course-${motion.id}')), findsOneWidget);
      // Nothing asked of a record that is not there.
      expect(student.calls['week'], isNull);
    });

    testWidgets('results not open to a pupil read as no-permission, and the '
        'rest of the day still reads', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        final student = FakeStudentGateway()
          ..failures['results'] = const StudentFailure(
            StudentFailureKind.forbidden,
          );
        await openStudent(tester, student: student);
        final card = find.byKey(const Key('results-card'));
        expect(
          find.descendant(
            of: card,
            matching: find.byKey(const Key('state-noPermission')),
          ),
          findsOneWidget,
        );
        expect(
          find.text("Results aren't open to your login yet"),
          findsOneWidget,
        );
        expect(find.byKey(const Key('next-up')), findsOneWidget);
      });
    });

    testWidgets('sources not built yet are "coming", named only in a debug '
        'build', (tester) async {
      tall(tester);
      final student = FakeStudentGateway()
        ..failures['week'] = const StudentFailure.notYet('S3-MOB-13')
        ..failures['notices'] = const StudentFailure.notYet('S4-WEB-05')
        ..failures['streak'] = const StudentFailure.notYet('streak');
      final homework = FakeHomeworkDue()
        ..failure = const StudentFailure.notYet('S3-MOB-17');
      await openStudent(tester, student: student, homework: homework);
      expect(find.byKey(const Key('coming-S3-MOB-13')), findsOneWidget);
      expect(find.byKey(const Key('coming-S4-WEB-05')), findsOneWidget);
      expect(find.byKey(const Key('coming-S3-MOB-17')), findsOneWidget);
      expect(find.textContaining('S3-MOB-17'), findsOneWidget);
      // No source for a streak: no card, and no number made up for it.
      expect(find.byKey(const Key('streak-card')), findsNothing);
      expect(find.byKey(const Key('header-streak')), findsNothing);
      // "Full week" opens nothing that could not load.
      expect(find.text('Full week'), findsNothing);
    });

    testWidgets('a release build says "coming soon" without a backlog id', (
      tester,
    ) async {
      tall(tester);
      StudentComing.showItem = false;
      final homework = FakeHomeworkDue()
        ..failure = const StudentFailure.notYet('S3-MOB-17');
      await openStudent(tester, homework: homework);
      expect(find.byKey(const Key('coming-S3-MOB-17')), findsOneWidget);
      expect(find.textContaining('S3-MOB-17'), findsNothing);
      expect(
        find.text(
          'This part of the app is coming soon. It will work offline like '
          'the rest.',
        ),
        findsOneWidget,
      );
    });

    testWidgets('empty states teach what will appear', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        final student = FakeStudentGateway(
          week: StudentWeek(periods: const [], lessons: const []),
          results: const [],
        )..notices = const [];
        await openStudent(
          tester,
          student: student,
          homework: FakeHomeworkDue(const []),
        );
        expect(find.text('No timetable yet'), findsOneWidget);
        expect(find.text('No results yet'), findsOneWidget);
        expect(find.text('No notices right now'), findsOneWidget);
        expect(find.text("You're all caught up on homework"), findsOneWidget);
        expect(find.text('Nothing due in the next 7 days'), findsOneWidget);
      });
    });

    testWidgets('a failed card offers to try again, and only that card', (
      tester,
    ) async {
      tall(tester);
      await at(thursdayMorning, () async {
        final student = FakeStudentGateway()
          ..failures['results'] = const StudentFailure(
            StudentFailureKind.offline,
          );
        await openStudent(tester, student: student);
        final card = find.byKey(const Key('results-card'));
        expect(
          find.descendant(
            of: card,
            matching: find.byKey(const Key('state-offline')),
          ),
          findsOneWidget,
        );
        student.failures.clear();
        await tester.tap(
          find.descendant(of: card, matching: find.text('Try again')),
        );
        await tester.pumpAndSettle();
        expect(student.calls['results'], 2);
        expect(student.calls['me'], 1);
        expect(
          find.text('Science is your strongest subject in Half-yearly'),
          findsOneWidget,
        );
      });
    });

    testWidgets('a streak milestone is celebrated once, on the day', (
      tester,
    ) async {
      tall(tester);
      await at(thursdayMorning, () async {
        final store = signedIn();
        final student = FakeStudentGateway(
          streakValue: const LearningStreak(
            current: 7,
            best: 7,
            lastSevenDays: [true, true, true, true, true, true, true],
          ),
        );
        await openStudent(tester, student: student, store: store);
        expect(find.text('7-day streak!'), findsOneWidget);
        expect(find.text('Your best yet'), findsOneWidget);
        expect(store.values[celebratedStreakKey], endsWith(':7'));

        await tester.tap(find.text('Continue'));
        await tester.pumpAndSettle();
        expect(find.text('7-day streak!'), findsNothing);

        // Opened again the same day: no second celebration.
        await tester.pumpWidget(const SizedBox.shrink());
        await openStudent(tester, student: student, store: store);
        expect(find.text('7-day streak!'), findsNothing);
      });
    });

    testWidgets('the homework card opens the Homework tab', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        await openStudent(tester);
        await tester.tap(find.text('2 pieces of homework to hand in'));
        await tester.pumpAndSettle();
        expect(find.byType(StudentHomeworkTab), findsOneWidget);
      });
    });

    testWidgets('the results card opens results', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        await openStudent(tester);
        await tester.tap(find.text('See all results'));
        await tester.pumpAndSettle();
        expect(find.byType(ResultsScreen), findsOneWidget);
      });
    });

    testWidgets('pull to refresh asks every source again', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        final student = FakeStudentGateway();
        await openStudent(tester, student: student);
        // What a pull does at its end: the indicator's own refresh.
        // (Its future ends when the refresh does, so it is pumped, not
        // awaited first.)
        final done = tester
            .state<RefreshIndicatorState>(find.byType(RefreshIndicator))
            .show();
        await tester.pumpAndSettle();
        await done;
        expect(student.calls['me'], 2);
        expect(student.calls['week'], 2);
        expect(student.calls['results'], 2);
      });
    });
  });

  group('Class', () {
    Future<void> openClass(WidgetTester tester) async {
      await tester.tap(find.byKey(const Key('nav-class')));
      await tester.pumpAndSettle();
    }

    testWidgets('the class, its teachers, and the ways in', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        await openStudent(tester);
        await openClass(tester);
        expect(find.byKey(const Key('class-card')), findsOneWidget);
        expect(find.text('Admission no. ADM-2026-0142'), findsOneWidget);
        expect(find.text('7 subjects with 7 teachers'), findsOneWidget);
        expect(
          find.text('37 lessons a week · most often Mathematics (8)'),
          findsOneWidget,
        );
        final teachers = find.byKey(const Key('teachers'));
        expect(
          find.descendant(of: teachers, matching: find.text('Ms. Bhatia')),
          findsOneWidget,
        );
        // Classmates are private, and the screen says so.
        expect(find.byKey(const Key('classmates-note')), findsOneWidget);
        // Messages is one tap from Class.
        final chat = tester.widget<ChalkboardCard>(
          find.byKey(const Key('messages-entry')),
        );
        expect(chat.onTap, isNotNull);
        // Class sits in a top bar, with the pupil's class under it.
        final bar = find.byKey(const Key('page-bar'));
        expect(
          find.descendant(of: bar, matching: find.text('Class')),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: bar,
            matching: find.byKey(const Key('drawer-menu')),
          ),
          findsOneWidget,
        );
      });
    });

    testWidgets('with no timetable the teachers are "coming" and the links '
        'still work', (tester) async {
      tall(tester);
      final student = FakeStudentGateway()
        ..failures['week'] = const StudentFailure.notYet('S3-MOB-13');
      await openStudent(tester, student: student);
      await openClass(tester);
      expect(find.text('Your teachers'), findsOneWidget);
      expect(find.byKey(const Key('coming-S3-MOB-13')), findsWidgets);
      await tester.tap(find.byKey(const Key('open-notices')));
      await tester.pumpAndSettle();
      expect(find.byType(NoticesScreen), findsOneWidget);
    });

    testWidgets('loading, offline and no-permission', (tester) async {
      tall(tester);
      final student = FakeStudentGateway()..holding.add('me');
      await openStudent(tester, student: student);
      await openClass(tester);
      expect(find.byKey(const Key('state-loading')), findsWidgets);

      final offline = FakeStudentGateway()
        ..failures['me'] = const StudentFailure(StudentFailureKind.offline);
      await tester.pumpWidget(const SizedBox.shrink());
      await openStudent(tester, student: offline);
      await openClass(tester);
      expect(
        find.descendant(
          of: find.byKey(const Key('class-failure')),
          matching: find.byKey(const Key('state-offline')),
        ),
        findsOneWidget,
      );

      final refused = FakeStudentGateway()
        ..failures['me'] = const StudentFailure(StudentFailureKind.forbidden);
      await tester.pumpWidget(const SizedBox.shrink());
      await openStudent(tester, student: refused);
      await openClass(tester);
      expect(
        find.descendant(
          of: find.byKey(const Key('class-failure')),
          matching: find.byKey(const Key('state-noPermission')),
        ),
        findsOneWidget,
      );
    });

    testWidgets('the timetable row opens the week', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        await openStudent(tester);
        await openClass(tester);
        await tester.tap(find.byKey(const Key('open-timetable')));
        await tester.pumpAndSettle();
        expect(find.byType(TimetableScreen), findsOneWidget);
      });
    });
  });

  group('Timetable', () {
    testWidgets('opens on today, and a chip shows another day', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        await openStudent(tester);
        await push(tester, '/student/timetable');
        final thursday = tester.widget<CosChoiceChip>(
          find.byKey(const Key('day-4')),
        );
        expect(thursday.selected, isTrue);
        expect(
          find.text('Thursday · 7 lessons, 08:40 to 14:20'),
          findsOneWidget,
        );
        expect(find.byKey(const Key('slot-b2')), findsOneWidget);
        // Now is marked on today only.
        expect(find.text('Now'), findsOneWidget);

        await tester.tap(find.byKey(const Key('day-6')));
        await tester.pumpAndSettle();
        expect(
          find.text('Saturday · 4 lessons, 08:40 to 11:40'),
          findsOneWidget,
        );
        expect(find.byKey(const Key('slot-b2')), findsNothing);
        expect(find.text('Now'), findsNothing);
      });
    });

    testWidgets('on a Sunday it opens on Monday', (tester) async {
      tall(tester);
      await at(DateTime(2026, 10, 25, 10), () async {
        await openStudent(tester);
        await push(tester, '/student/timetable');
        expect(
          tester.widget<CosChoiceChip>(find.byKey(const Key('day-1'))).selected,
          isTrue,
        );
      });
    });

    testWidgets('loading, coming, empty and offline', (tester) async {
      tall(tester);
      final student = FakeStudentGateway()..holding.add('week');
      await openStudent(tester, student: student);
      await push(tester, '/student/timetable');
      expect(
        find.descendant(
          of: find.byType(TimetableScreen),
          matching: find.byKey(const Key('state-loading')),
        ),
        findsOneWidget,
      );

      for (final (failure, key) in [
        (const StudentFailure.notYet('S3-MOB-13'), 'coming-S3-MOB-13'),
        (const StudentFailure(StudentFailureKind.offline), 'state-offline'),
        (
          const StudentFailure(StudentFailureKind.forbidden),
          'state-noPermission',
        ),
      ]) {
        await tester.pumpWidget(const SizedBox.shrink());
        await openStudent(
          tester,
          student: FakeStudentGateway()..failures['week'] = failure,
        );
        await push(tester, '/student/timetable');
        expect(
          find.descendant(
            of: find.byType(TimetableScreen),
            matching: find.byKey(Key(key)),
          ),
          findsOneWidget,
          reason: key,
        );
      }

      await tester.pumpWidget(const SizedBox.shrink());
      await openStudent(
        tester,
        student: FakeStudentGateway(
          week: StudentWeek(periods: bell, lessons: const []),
        ),
      );
      await push(tester, '/student/timetable');
      expect(find.text('No timetable yet'), findsWidgets);
    });
  });

  group('Results', () {
    testWidgets('the latest exam, each subject\'s trend and next step, and '
        'what the grades mean', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        await openStudent(tester);
        await push(tester, '/student/results');
        expect(
          find.text('You scored 77.8% overall in Half-yearly'),
          findsOneWidget,
        );
        expect(
          find.text('Unit test 1: 72.5% · strongest: Science'),
          findsOneWidget,
        );

        // Maths: B1, up on the unit test, 3.5 points from A2.
        expect(
          tester
              .widget<StatusPill>(
                find.byKey(const Key('grade-subject-mathematics')),
              )
              .label,
          'B1',
        );
        expect(find.text('62 / 80 · 77.5% · Very good'), findsOneWidget);
        expect(find.text('3.5% more reaches A2'), findsOneWidget);
        expect(
          find.text('“Method is right - watch the signs in step 3.”'),
          findsOneWidget,
        );
        // Science is in the top band.
        final science = tester.widget<StatusPill>(
          find.byKey(const Key('grade-subject-science')),
        );
        expect(science.label, 'A1');
        expect(science.tone, CosTone.positive);
        expect(find.text('Top grade - keep it up'), findsOneWidget);

        // The scale: every band, the ones earned marked.
        expect(find.text('What your grade means'), findsOneWidget);
        expect(find.text('CBSE 9-point · revision 1'), findsOneWidget);
        expect(find.text('91–100% · grade point 10'), findsOneWidget);
        expect(find.textContaining('below the pass mark'), findsOneWidget);
      });
    });

    testWidgets('an earlier exam is a chip away', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        await openStudent(tester);
        await push(tester, '/student/results');
        await tester.tap(find.byKey(const Key('exam-exam-unit-1')));
        await tester.pumpAndSettle();
        expect(
          find.text('You scored 72.5% overall in Unit test 1'),
          findsOneWidget,
        );
        expect(find.text('28 / 40 · 70% · Good'), findsOneWidget);
      });
    });

    testWidgets('an absent paper and a paper with no grade say why', (
      tester,
    ) async {
      tall(tester);
      final student = FakeStudentGateway(
        results: [
          SubjectResult(
            examId: 'e',
            examName: 'Term 1',
            subjectId: 'art',
            subjectName: 'Art',
            totalMarks: 50,
            absent: true,
            publishedAt: DateTime.utc(2026, 9),
          ),
          SubjectResult(
            examId: 'e',
            examName: 'Term 1',
            subjectId: 'music',
            subjectName: 'Music',
            marks: 40,
            totalMarks: 50,
            percentage: 80,
            gradeNote: 'No grading scale was in force for 2026-27.',
            publishedAt: DateTime.utc(2026, 9),
          ),
        ],
      );
      await openStudent(tester, student: student);
      await push(tester, '/student/results');
      expect(
        tester.widget<StatusPill>(find.byKey(const Key('grade-art'))).label,
        'Absent',
      );
      expect(find.text('No marks for this paper'), findsOneWidget);
      expect(
        tester.widget<StatusPill>(find.byKey(const Key('grade-music'))).label,
        '80%',
      );
      expect(
        find.text('No grading scale was in force for 2026-27.'),
        findsOneWidget,
      );
      expect(find.text('What your grade means'), findsNothing);
    });

    testWidgets('loading, empty, no-permission and error', (tester) async {
      tall(tester);
      await openStudent(
        tester,
        student: FakeStudentGateway()..holding.add('results'),
      );
      await push(tester, '/student/results');
      expect(
        find.descendant(
          of: find.byType(ResultsScreen),
          matching: find.byKey(const Key('state-loading')),
        ),
        findsOneWidget,
      );

      await tester.pumpWidget(const SizedBox.shrink());
      await openStudent(tester, student: FakeStudentGateway(results: const []));
      await push(tester, '/student/results');
      expect(
        find.descendant(
          of: find.byType(ResultsScreen),
          matching: find.byKey(const Key('state-empty')),
        ),
        findsOneWidget,
      );

      await tester.pumpWidget(const SizedBox.shrink());
      await openStudent(
        tester,
        student: FakeStudentGateway()
          ..failures['results'] = const StudentFailure(
            StudentFailureKind.forbidden,
          ),
      );
      await push(tester, '/student/results');
      expect(
        find.descendant(
          of: find.byType(ResultsScreen),
          matching: find.text("Results aren't open to your login yet"),
        ),
        findsOneWidget,
      );

      await tester.pumpWidget(const SizedBox.shrink());
      await openStudent(
        tester,
        student: FakeStudentGateway()
          ..failures['results'] = const StudentFailure(
            StudentFailureKind.server,
            requestId: 'req_1',
          ),
      );
      await push(tester, '/student/results');
      expect(
        find.descendant(
          of: find.byType(ResultsScreen),
          matching: find.byKey(const Key('state-error')),
        ),
        findsOneWidget,
      );
    });

    testWidgets('a scale that will not load leaves the results readable', (
      tester,
    ) async {
      tall(tester);
      final student = FakeStudentGateway()
        ..failures['scale'] = const StudentFailure(StudentFailureKind.offline);
      await openStudent(tester, student: student);
      await push(tester, '/student/results');
      expect(find.byKey(const Key('results-overview')), findsOneWidget);
      expect(find.text('3.5% more reaches A2'), findsNothing);
      expect(
        find.descendant(
          of: find.byKey(const Key('grade-meaning-scale-cbse')),
          matching: find.byKey(const Key('state-offline')),
        ),
        findsOneWidget,
      );
    });
  });

  group('Notices', () {
    testWidgets('every notice in full, pinned first', (tester) async {
      tall(tester);
      await at(thursdayMorning, () async {
        await openStudent(tester);
        await push(tester, '/student/notices');
        final cards = find.byWidgetPredicate(
          (w) =>
              w.key is ValueKey<String> &&
              (w.key! as ValueKey<String>).value.startsWith('notice-card-'),
        );
        expect(cards, findsNWidgets(3));
        final first = tester.getTopLeft(
          find.byKey(const Key('notice-card-n-ptm')),
        );
        final second = tester.getTopLeft(
          find.byKey(const Key('notice-card-n-lab')),
        );
        expect(first.dy, lessThan(second.dy));
        expect(find.text('Mr. Iyer · Today, 08:05'), findsOneWidget);
      });
    });

    testWidgets('empty and coming', (tester) async {
      tall(tester);
      await openStudent(tester, student: FakeStudentGateway()..notices = []);
      await push(tester, '/student/notices');
      expect(
        find.descendant(
          of: find.byType(NoticesScreen),
          matching: find.text('No notices right now'),
        ),
        findsOneWidget,
      );
      await tester.pumpWidget(const SizedBox.shrink());
      await openStudent(
        tester,
        student: FakeStudentGateway()
          ..failures['notices'] = const StudentFailure.notYet('S4-WEB-05'),
      );
      await push(tester, '/student/notices');
      expect(
        find.descendant(
          of: find.byType(NoticesScreen),
          matching: find.byKey(const Key('coming-S4-WEB-05')),
        ),
        findsOneWidget,
      );
    });
  });

  group('the store, for a pupil', () {
    testWidgets('a pupil sees no buy button, and is told to ask a parent', (
      tester,
    ) async {
      tall(tester);
      final learn = FakeLearnGateway();
      final access = FakeAccessGateway(pupilModules);
      await openStudent(tester, learn: learn, access: access);
      await push(tester, '/learn/course/${motion.id}');
      expect(find.byKey(const Key('course-price')), findsOneWidget);
      expect(find.byKey(const Key('buy')), findsNothing);
      expect(find.byKey(const Key('ask-a-parent')), findsOneWidget);
      expect(find.text('Ask a parent to get this course'), findsOneWidget);
      expect(access.calls, 1);
      expect(learn.buys, isEmpty);
    });

    testWidgets('until the server says who may buy, there is no live button', (
      tester,
    ) async {
      tall(tester);
      final access = FakeAccessGateway()..hold = true;
      await openStudent(tester, access: access);
      await push(tester, '/learn/course/${motion.id}');
      final button = tester.widget<CosButton>(find.byKey(const Key('buy')));
      expect(button.onPressed, isNull);
    });

    testWidgets('when the check fails it says so and tries again', (
      tester,
    ) async {
      tall(tester);
      final access = FakeAccessGateway()
        ..failure = const StudentFailure(StudentFailureKind.offline);
      await openStudent(tester, access: access);
      await push(tester, '/learn/course/${motion.id}');
      expect(find.byKey(const Key('buy-check-failed')), findsOneWidget);
      expect(find.byKey(const Key('buy')), findsNothing);

      access.failure = null;
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      final button = tester.widget<CosButton>(find.byKey(const Key('buy')));
      expect(button.onPressed, isNotNull);
    });

    testWidgets('a school that lets pupils buy gets the button: rows, not a '
        'role', (tester) async {
      tall(tester);
      await openStudent(
        tester,
        access: FakeAccessGateway({...pupilModules, 'course_purchases': 'W'}),
      );
      await push(tester, '/learn/course/${motion.id}');
      expect(find.byKey(const Key('buy')), findsOneWidget);
      expect(find.byKey(const Key('ask-a-parent')), findsNothing);
    });
  });

  group('the API behind it', () {
    late _Server server;
    late CampusOsApi api;

    setUp(() {
      server = _Server();
      api = CampusOsApi(
        dio: Dio(BaseOptions(baseUrl: 'https://api.example.test'))
          ..httpClientAdapter = server,
        interceptors: const [],
      );
    });

    test('the pupil is GET /v1/me/student', () async {
      server.answers['/v1/me/student'] = (
        200,
        {
          'id': 'student-aarav',
          'fullName': 'Aarav Khanna',
          'admissionNo': 'ADM-2026-0142',
          'className': 'Grade 10',
          'sectionName': 'A',
          'branchName': 'Anna Nagar Campus',
        },
      );
      final me = await ApiStudentGateway(api).me();
      expect(me.id, 'student-aarav');
      expect(me.classLabel, 'Grade 10 · A');
    });

    test('404 from /v1/me/student is "not a pupil", not an error', () async {
      server.answers['/v1/me/student'] = (404, {'message': 'no'});
      await expectLater(
        ApiStudentGateway(api).me(),
        throwsA(
          isA<StudentFailure>().having(
            (f) => f.kind,
            'kind',
            StudentFailureKind.notAPupil,
          ),
        ),
      );
    });

    test('results are GET /v1/exams/results for the pupil, and 403 is '
        'no-permission with the request id', () async {
      server.answers['/v1/exams/results'] = (403, {'message': 'refused'});
      await expectLater(
        ApiStudentGateway(api).results('student-aarav'),
        throwsA(
          isA<StudentFailure>()
              .having((f) => f.kind, 'kind', StudentFailureKind.forbidden)
              .having((f) => f.requestId, 'requestId', 'req-test'),
        ),
      );
      expect(
        server.seen.single.uri.queryParameters['studentId'],
        'student-aarav',
      );
    });

    test(
      'a published result and its scale are read as the app needs them',
      () async {
        server.answers['/v1/exams/results'] = (
          200,
          [
            {
              'examId': 'exam-half',
              'examName': 'Half-yearly',
              'academicYear': '2026-27',
              'subjectId': 'subject-maths',
              'subjectName': 'Mathematics',
              'marks': 62,
              'absent': false,
              'totalMarks': 80,
              'percentage': 77.5,
              'grade': 'B1',
              'gradePoint': 8,
              'passed': true,
              'gradeRemark': 'Very good',
              'gradingScale': {
                'id': 'scale-cbse',
                'name': 'CBSE',
                'revision': 1,
              },
              'gradeNote': null,
              'remark': null,
              'signedOffBy': 'Lakshmi Raghavan',
              'publishedAt': '2026-10-12T10:00:00.000Z',
            },
          ],
        );
        server.answers['/v1/settings/grading-scales/scale-cbse'] = (
          200,
          {
            'id': 'scale-cbse',
            'name': 'CBSE 9-point',
            'academicYear': '2026-27',
            'minClassOrdinal': null,
            'maxClassOrdinal': null,
            'bands': [
              {
                'label': 'A2',
                'minPct': 81,
                'maxPct': 90.99,
                'gradePoint': 9,
                'passes': true,
                'remark': null,
              },
              {
                'label': 'B1',
                'minPct': 71,
                'maxPct': 80.99,
                'gradePoint': 8,
                'passes': true,
                'remark': 'Very good',
              },
            ],
            'preset': 'cbse_9_point',
            'revision': 1,
            'supersedesId': null,
            'status': 'active',
            'createdBy': 'Lakshmi Raghavan',
            'createdAt': '2026-06-01T00:00:00.000Z',
            'endedBy': null,
            'endedAt': null,
            'endReason': null,
            'publishedSheets': 4,
          },
        );
        final gateway = ApiStudentGateway(api);
        final rows = await gateway.results('student-aarav');
        expect(rows.single.grade, 'B1');
        expect(rows.single.scaleId, 'scale-cbse');
        expect(rows.single.publishedAt, DateTime.utc(2026, 10, 12, 10));
        final scale = await gateway.gradingScale('scale-cbse');
        expect(scale.bands.first.label, 'A2');
        expect(scale.nextStep(77.5)!.band.label, 'A2');
      },
    );

    test('the week is GET /v1/me/timetable, Monday to Sunday', () async {
      server.answers['/v1/me/timetable'] = (
        200,
        {
          'as': 'pupil',
          'studentId': 'student-aarav',
          'from': '2026-10-19',
          'to': '2026-10-25',
          'periods': [
            {
              'id': 'p1',
              'branchId': 'b',
              'academicYear': '2026-27',
              'ordinal': 1,
              'name': 'Period 1',
              'startsAt': '08:40',
              'endsAt': '09:20',
              'kind': 'teaching',
            },
            {
              'id': 'pb',
              'branchId': 'b',
              'academicYear': '2026-27',
              'ordinal': 2,
              'name': 'Break',
              'startsAt': '09:20',
              'endsAt': '09:40',
              'kind': 'break',
            },
          ],
          'days': [
            {
              'date': '2026-10-22',
              'dayOfWeek': 4,
              'lessons': [
                {
                  'periodId': 'p1',
                  'periodName': 'Period 1',
                  'periodOrdinal': 1,
                  'startsAt': '08:40',
                  'endsAt': '09:20',
                  'branchId': 'b',
                  'sectionId': 'sec',
                  'sectionLabel': '8-A',
                  'subjectId': 's',
                  'subjectName': 'Mathematics',
                  'teacherName': 'Ms Iyer',
                  'room': '12',
                  'covering': false,
                },
              ],
            },
          ],
        },
      );
      final week = await withClock(
        Clock.fixed(DateTime(2026, 10, 22, 9)),
        () => ApiStudentGateway(api).week(aarav),
      );
      final asked = server.seen.single;
      expect(asked.queryParameters['from'], '2026-10-19');
      expect(asked.queryParameters['to'], '2026-10-25');
      expect(week.periods.map((p) => p.name), ['Period 1', 'Break']);
      expect(week.periods.last.kind.name, 'breakTime');
      final thursday = week.day(4).single;
      expect(thursday.lesson!.subjectName, 'Mathematics');
      expect(thursday.lesson!.teacherName, 'Ms Iyer');
    });

    test('the streak is GET /v1/learning/progress/streak', () async {
      server.answers['/v1/learning/progress/streak'] = (
        200,
        {
          'studentId': 'student-aarav',
          'current': 3,
          'best': 9,
          'learnedToday': true,
          'lastLearnedOn': '2026-10-22',
          'today': '2026-10-22',
          'timeZone': 'Asia/Kolkata',
          // The campus never opens on Sunday (S3-API-46); the server has
          // already counted that when it worked out [current].
          'offDays': [7],
          'days': [
            for (var i = 0; i < 7; i++)
              {'date': '2026-10-${16 + i}', 'learned': i >= 4, 'off': i == 3},
          ],
        },
      );
      final streak = await ApiStudentGateway(api).streak('student-aarav');
      expect((streak.current, streak.best), (3, 9));
      expect(streak.lastSevenDays.last, isTrue);
      expect(streak.lastSevenDays.first, isFalse);
      expect(server.seen.single.queryParameters['studentId'], 'student-aarav');
    });

    test('notices have no pupil route yet, and ask nothing', () {
      expect(
        ApiStudentGateway(api).announcements(aarav),
        throwsA(isA<StudentFailure>()),
      );
      expect(server.seen, isEmpty);
    });

    test('who may buy is the modules of GET /v1/me/context', () async {
      server.answers['/v1/me/context'] = (
        200,
        {
          'school': {'id': 't', 'name': 'Greenwood', 'slug': 'greenwood'},
          'branches': [],
          'allBranches': false,
          'terms': [],
          'modules': [
            {'key': 'smart_lms', 'level': 'R'},
            {'key': 'learning_progress', 'level': 'W'},
          ],
          'user': {
            'id': 'u',
            'name': 'Aarav Khanna',
            'roles': ['pupil'],
          },
          'impersonatedBy': null,
          // Required since S4-API-11; the answer the API gives today.
          'claudeAddon': {'enabled': false, 'capReached': false},
        },
      );
      final access = await ApiAccessGateway(api).myAccess();
      expect(access.canStartPurchase, isFalse);
      expect(access.can('smart_lms', 'R'), isTrue);
      expect(access.can('smart_lms', 'W'), isFalse);
      expect(access.can('learning_progress', 'R'), isTrue);
      expect(
        const MyAccess({'course_purchases': 'A'}).canStartPurchase,
        isTrue,
      );
    });
  });
}

/// A fake API that answers by path and stamps every answer with a request id.
class _Server implements HttpClientAdapter {
  final answers = <String, (int, Object?)>{};
  final seen = <RequestOptions>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    seen.add(options);
    final (status, body) = answers[options.uri.path] ?? (500, null);
    return ResponseBody.fromString(
      body == null ? '' : jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
        'x-request-id': ['req-test'],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}
