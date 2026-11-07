import 'package:campus_os_mobile/src/student/homework_due.dart';
import 'package:campus_os_mobile/src/student/student_insights.dart';
import 'package:campus_os_mobile/src/student/student_models.dart';
import 'package:flutter_test/flutter_test.dart';

import 'student_fakes.dart';

/// The arithmetic behind the student's sentences, held to the minute.
void main() {
  final week = sampleWeek();
  // 2026-10-22 is a Thursday.
  DateTime thursday(int h, int m) => DateTime(2026, 10, 22, h, m);

  group('the day', () {
    test('a lesson on now, and the one after it', () {
      final plan = planFor(week, thursday(9, 0));
      expect(plan.isSchoolDay, isTrue);
      expect(plan.current?.lesson?.subjectName, 'Mathematics');
      expect(plan.next?.lesson?.subjectName, 'Science');
      expect(plan.done, 0);
      expect(plan.lessons, hasLength(7));
      expect(plan.firstBell, 8 * 60 + 40);
      expect(plan.lastBell, 14 * 60 + 20);
    });

    test(
      'a bell is the boundary: 09:20 is the second lesson, not the first',
      () {
        final plan = planFor(week, thursday(9, 20));
        expect(plan.current?.lesson?.subjectName, 'Science');
        expect(plan.done, 1);
      },
    );

    test('in a break nothing is on, and the next lesson is next', () {
      final plan = planFor(week, thursday(10, 5));
      expect(plan.current, isNull);
      expect(plan.next?.lesson?.subjectName, 'English');
      expect(plan.done, 2);
    });

    test('after the last bell the day is over', () {
      final plan = planFor(week, thursday(15, 0));
      expect(plan.over, isTrue);
      expect(plan.current, isNull);
      expect(plan.next, isNull);
    });

    test('a day keeps its breaks between lessons but not after the last', () {
      // Saturday ends after period 4; lunch comes after it and is not part of
      // anybody's Saturday.
      final saturday = week.day(6);
      expect(saturday.map((s) => s.period.id), ['p1', 'p2', 'b1', 'p3', 'p4']);
      // Friday's seventh period is free: the day ends with the sixth.
      expect(week.day(5).last.period.id, 'p6');
    });

    test('Sunday is not a school day, and Monday is the next one', () {
      final sunday = DateTime(2026, 10, 25, 10);
      expect(planFor(week, sunday).isSchoolDay, isFalse);
      final next = nextSchoolDay(week, sunday)!;
      expect(next.date, DateTime(2026, 10, 26));
      expect(next.first.lesson?.subjectName, 'Mathematics');
      expect(openingDay(week, sunday), 1);
      expect(openingDay(week, thursday(9, 0)), 4);
    });

    test('an empty week has no next school day', () {
      final empty = StudentWeek(periods: bell, lessons: const []);
      expect(nextSchoolDay(empty, thursday(9, 0)), isNull);
      expect(empty.day(4), isEmpty);
      expect(empty.teachers, isEmpty);
    });
  });

  group('the class', () {
    test('teachers come from the timetable, most lessons first', () {
      final teachers = week.teachers;
      expect(teachers.first.name, 'Ms. Bhatia');
      expect(teachers.first.subjects, ['Mathematics']);
      expect(teachers, hasLength(7));
    });

    test('subjects by lessons a week', () {
      final load = week.subjectLoad;
      expect(load.first.subject, 'Mathematics');
      expect(load.first.lessons, 8);
      expect(load.fold<int>(0, (s, e) => s + e.lessons), week.lessons.length);
    });

    test('a lesson nobody is named for does not invent a teacher', () {
      final w = StudentWeek(
        periods: bell,
        lessons: const [
          TimetableLesson(periodId: 'p1', weekday: 1, subjectName: 'Art'),
        ],
      );
      expect(w.teachers, isEmpty);
      expect(w.subjectLoad.single.subject, 'Art');
    });
  });

  group('results', () {
    final results = StudentResults(sampleResults());

    test('exams in the order they were published, latest last', () {
      expect(results.exams.map((e) => e.examName), [
        'Unit test 1',
        'Half-yearly',
      ]);
      expect(results.latest!.examName, 'Half-yearly');
      expect(results.before(results.latest!)!.examName, 'Unit test 1');
      expect(results.before(results.exams.first), isNull);
    });

    test('overall is marks over total, not an average of percentages', () {
      // 311 of 400, and 145 of 200.
      expect(results.latest!.overall, closeTo(77.75, 0.001));
      expect(results.exams.first.overall, closeTo(72.5, 0.001));
    });

    test('the strongest paper, and a subject trend up to an exam', () {
      expect(results.latest!.strongest!.subjectName, 'Science');
      expect(results.trend('subject-mathematics'), [70.0, 77.5]);
      expect(results.trend('subject-mathematics', upTo: results.exams.first), [
        70.0,
      ]);
    });

    test('an absent paper counts in neither overall nor strongest', () {
      final r = StudentResults([
        SubjectResult(
          examId: 'e',
          examName: 'Term',
          subjectId: 'a',
          subjectName: 'Art',
          totalMarks: 50,
          absent: true,
          publishedAt: DateTime.utc(2026),
        ),
        SubjectResult(
          examId: 'e',
          examName: 'Term',
          subjectId: 'm',
          subjectName: 'Music',
          marks: 40,
          totalMarks: 50,
          percentage: 80,
          publishedAt: DateTime.utc(2026),
        ),
      ]);
      expect(r.latest!.overall, 80);
      expect(r.latest!.strongest!.subjectName, 'Music');
    });

    test('nothing sat: no overall, no strongest', () {
      final r = StudentResults([
        SubjectResult(
          examId: 'e',
          examName: 'Term',
          subjectId: 'a',
          subjectName: 'Art',
          totalMarks: 50,
          absent: true,
          publishedAt: DateTime.utc(2026),
        ),
      ]);
      expect(r.latest!.overall, isNull);
      expect(r.latest!.strongest, isNull);
      expect(StudentResults(const []).isEmpty, isTrue);
    });
  });

  group('the grade scale', () {
    test('the band a percentage is in, and the step to the next', () {
      expect(cbse.bandFor(77.5)!.label, 'B1');
      final step = cbse.nextStep(77.5)!;
      expect(step.band.label, 'A2');
      expect(step.points, closeTo(3.5, 0.001));
    });

    test('the top band has no next step', () {
      expect(cbse.bandFor(92.5)!.label, 'A1');
      expect(cbse.nextStep(92.5), isNull);
    });

    test('a failing band steps to the lowest pass', () {
      final step = cbse.nextStep(20)!;
      expect(step.band.label, 'D');
      expect(step.points, 13);
    });

    test('bands are held top first whatever order they came in', () {
      final s = GradingScale(
        id: 's',
        name: 'Two',
        revision: 1,
        bands: const [
          GradeBand(label: 'Pass', minPct: 0, maxPct: 49, passes: true),
          GradeBand(label: 'Merit', minPct: 50, maxPct: 100, passes: true),
        ],
      );
      expect(s.bands.first.label, 'Merit');
    });
  });

  group('homework', () {
    final now = DateTime(2026, 10, 22, 9);

    test('pending soonest first, with what is due today and overdue', () {
      final s = HomeworkSummary([
        ...sampleHomework(now),
        HomeworkDue(
          id: 'late',
          title: 'Map work',
          subjectName: 'Social Science',
          dueAt: DateTime(2026, 10, 20, 21),
        ),
      ], now);
      expect(s.pending.map((h) => h.id), ['late', 'hw-maths', 'hw-hindi']);
      expect(s.dueToday, 1);
      expect(s.overdue, 1);
      expect(s.handedIn, 1);
      expect(s.total, 4);
      expect(s.allDone, isFalse);
    });

    test('everything handed in is all done', () {
      final s = HomeworkSummary([
        HomeworkDue(
          id: 'x',
          title: 'x',
          subjectName: 'x',
          dueAt: now,
          submitted: true,
        ),
      ], now);
      expect(s.allDone, isTrue);
      expect(s.soonest, isNull);
    });
  });

  group('streaks', () {
    test('a milestone is celebrated on the day it is reached', () {
      const seven = LearningStreak(
        current: 7,
        best: 7,
        lastSevenDays: [true, true, true, true, true, true, true],
      );
      expect(milestoneReached(seven), 7);
    });

    test('not when today has nothing yet, and not between milestones', () {
      const notToday = LearningStreak(
        current: 7,
        best: 7,
        lastSevenDays: [true, true, true, true, true, true, false],
      );
      expect(milestoneReached(notToday), isNull);
      expect(milestoneReached(sampleStreak), isNull);
      expect(sampleStreak.daysThisWeek, 5);
    });
  });
}
