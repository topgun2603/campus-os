import 'package:campus_os_mobile/src/parent/attendance_math.dart';
import 'package:campus_os_mobile/src/parent/parent_models.dart';
import 'package:campus_os_mobile_core/ui/attendance_calendar.dart';
import 'package:flutter_test/flutter_test.dart';

import '../parent_fakes.dart';

/// The arithmetic behind the parent's insight cards: how a register's marks
/// become days, weeks and months, and how results become report cards.
void main() {
  final thursday = DateTime(2026, 10, 22);

  group('the school calendar', () {
    test('a closed day is no school, not a gap - but a mark still wins', () {
      final h = AttendanceHistory.fold(
        [mark('2026-10-20', 'present')],
        closed: {DateTime(2026, 10, 19), DateTime(2026, 10, 20)},
      );
      final today = DateTime(2026, 10, 22);
      expect(h.dayOf(DateTime(2026, 10, 19), today), AttendanceDay.noSchool);
      expect(h.dayOf(DateTime(2026, 10, 20), today), AttendanceDay.present);
      expect(h.dayOf(DateTime(2026, 10, 21), today), AttendanceDay.unmarked);
    });
  });

  group('a day folded from its marks', () {
    test('a mark for the day itself is the day', () {
      final h = AttendanceHistory.fold([
        mark('2026-10-20', 'late'),
        mark('2026-10-20', 'absent', period: 'p1'),
      ]);
      expect(h.record(DateTime(2026, 10, 20))!.status, AttendanceDay.late);
    });

    test('period marks: all absent is absent, a mix is part of the day', () {
      final h = AttendanceHistory.fold([
        mark('2026-10-19', 'absent', period: 'p1'),
        mark('2026-10-19', 'absent', period: 'p2'),
        mark('2026-10-20', 'present', period: 'p1'),
        mark('2026-10-20', 'absent', period: 'p2'),
        mark('2026-10-21', 'present', period: 'p1'),
        mark('2026-10-21', 'late', period: 'p2'),
      ]);
      expect(h.record(DateTime(2026, 10, 19))!.status, AttendanceDay.absent);
      expect(h.record(DateTime(2026, 10, 20))!.status, AttendanceDay.partial);
      expect(h.record(DateTime(2026, 10, 21))!.status, AttendanceDay.late);
    });

    test('a state this build does not know is not drawn as anything', () {
      final h = AttendanceHistory.fold([
        mark('2026-10-20', 'excused'),
        mark('not-a-date', 'present'),
      ]);
      expect(h.isEmpty, isTrue);
    });

    test('notes travel with the day, blanks dropped', () {
      final h = AttendanceHistory.fold([
        mark('2026-10-07', 'absent', note: ' Fever '),
        mark('2026-10-07', 'absent', period: 'p1', note: '  '),
      ]);
      expect(h.record(DateTime(2026, 10, 7))!.notes, ['Fever']);
    });
  });

  group('how a day is drawn', () {
    final h = AttendanceHistory.fold([mark('2026-10-20', 'present')]);

    test('a school day gone by with no mark is "not marked", not present', () {
      expect(h.dayOf(DateTime(2026, 10, 21), thursday), AttendanceDay.unmarked);
    });

    test('today and later, unmarked, are "not yet"', () {
      expect(h.dayOf(thursday, thursday), AttendanceDay.upcoming);
      expect(h.dayOf(DateTime(2026, 10, 23), thursday), AttendanceDay.upcoming);
    });

    test('Sundays, and Saturdays at a school that never marks them, are '
        'no school', () {
      expect(h.dayOf(DateTime(2026, 10, 18), thursday), AttendanceDay.noSchool);
      expect(h.dayOf(DateTime(2026, 10, 17), thursday), AttendanceDay.noSchool);
      expect(h.weekOf(thursday), hasLength(5));
    });

    test('a school that has marked a Saturday sits on Saturdays', () {
      final six = AttendanceHistory.fold([mark('2026-10-10', 'present')]);
      expect(six.saturdays, isTrue);
      expect(six.weekOf(thursday), hasLength(6));
      expect(
        six.dayOf(DateTime(2026, 10, 17), thursday),
        AttendanceDay.unmarked,
      );
    });
  });

  group('tallies', () {
    final h = AttendanceHistory.fold(kavyaOctober());

    test('this week so far, and the week before', () {
      final week = h.thisWeek(thursday);
      expect((week.marked, week.attended, week.perfect), (4, 4.0, true));
      final before = h.lastWeek(thursday);
      expect((before.marked, before.attended), (5, 5.0));
    });

    test('a month counts late as there and absent as not', () {
      final october = h.month(thursday, thursday);
      expect(october.marked, 15);
      expect(october.absent, 1);
      expect(october.late, 1);
      expect(october.rate, closeTo(14 / 15 * 100, 0.01));
      final september = h.previousMonth(thursday);
      expect(september.rate, closeTo(20 / 22 * 100, 0.01));
      expect(h.saturdays, isFalse);
      expect(h.dayOf(DateTime(2026, 10, 2), thursday), AttendanceDay.unmarked);
    });

    test('nothing marked is no rate, not zero', () {
      expect(h.tally(DateTime(2026, 1, 1), DateTime(2026, 1, 31)).rate, isNull);
    });

    test('a part day is half a day', () {
      final p = AttendanceHistory.fold([
        mark('2026-10-20', 'present', period: 'a'),
        mark('2026-10-20', 'absent', period: 'b'),
        mark('2026-10-21', 'present'),
      ]);
      final t = p.tally(DateTime(2026, 10, 20), DateTime(2026, 10, 21));
      expect((t.attended, t.partial, t.perfect), (1.5, 1, false));
    });

    test('the days worth a word, newest first', () {
      final noted = h.worthNoting(DateTime(2026, 10));
      expect([for (final r in noted) r.date.day], [9, 7]);
      expect(h.months.first, DateTime(2026, 10));
    });
  });

  group('report cards', () {
    test('results group by exam, oldest first', () {
      final reports = reportsOf(kavyaResults());
      expect(
        [for (final r in reports) r.examName],
        ['Unit test 1', 'Term 1', 'Term 2'],
      );
      expect(reports.last.subjects.map((s) => s.subjectName), [
        'English',
        'Mathematics',
        'Science',
      ]);
    });

    test('the whole exam weighs each paper by its marks', () {
      final r = ExamReport([
        result('T', 'A', 18, total: 20),
        result('T', 'B', 50, total: 100),
      ]);
      expect(r.percent, closeTo(68 / 120 * 100, 0.001));
    });

    test('an absent paper counts in neither the marks nor the total', () {
      final r = ExamReport([
        result('T', 'A', 40, total: 50),
        result('T', 'B', 0, absent: true),
      ]);
      expect((r.marks, r.totalMarks, r.absences), (40, 50, 1));
      expect(r.best!.subjectName, 'A');
    });

    test('absent throughout is no percentage at all', () {
      final r = ExamReport([result('T', 'A', 0, absent: true)]);
      expect(r.percent, isNull);
      expect(r.best, isNull);
    });

    test('a paper below the pass mark is counted', () {
      final r = ExamReport([
        result('T', 'A', 20, passed: false),
        result('T', 'B', 80),
      ]);
      expect(r.notPassed, 1);
    });
  });

  group('fees', () {
    test('the family figures, and the most overdue bill', () {
      final f = familyFees();
      expect(f.duesFor('child-kavya')!.overdue, isFalse);
      expect(f.duesFor('child-arjun')!.overdue, isTrue);
      expect(f.duesFor('nobody'), isNull);
      expect(f.mostOverdueDays, 12);
    });

    test('an invoice is payable while something is owed on it', () {
      Invoice bill(InvoiceStatus status, int owed) => Invoice(
        id: 'i',
        studentId: 's',
        number: 'INV/1',
        title: 'Term 2',
        net: rupees(4200),
        paid: rupees(4200 - owed),
        owed: rupees(owed),
        dueOn: DateTime(2026, 10, 10),
        status: status,
      );
      expect(bill(InvoiceStatus.due, 4200).payable, isTrue);
      expect(bill(InvoiceStatus.partPaid, 100).payable, isTrue);
      expect(bill(InvoiceStatus.paid, 0).payable, isFalse);
      expect(bill(InvoiceStatus.voided, 4200).payable, isFalse);
      expect(bill(InvoiceStatus.due, 4200).overdueOn(thursday), isTrue);
      expect(
        bill(InvoiceStatus.due, 4200).overdueOn(DateTime(2026, 10, 10, 18)),
        isFalse,
      );
    });
  });
}
