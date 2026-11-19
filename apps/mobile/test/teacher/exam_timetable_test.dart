import 'package:campus_os_mobile/src/exams/date_sheet.dart';
import 'package:campus_os_mobile/src/teacher/exam_marks.dart';
import 'package:campus_os_mobile/src/teacher/exam_timetable.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations_en.dart';
import 'package:flutter_test/flutter_test.dart';

/// The teacher's exam timetable (S4-MOB-41), without a screen: the marking
/// list read as timetables, the sittings by day, and a length in words.
Map<String, Object?> _paper(
  String id,
  String exam,
  String subject,
  String? day, {
  String? at = '09:30',
  int minutes = 90,
}) => {
  'paperId': id,
  'examId': exam,
  'examName': exam == 'ut1' ? 'Unit Test 1 2024-25' : 'Half-yearly 2024-25',
  'className': 'Std 8',
  'subjectName': subject,
  'totalMarks': 50,
  'sitsOn': day,
  'startsAt': at,
  'durationMinutes': minutes,
  'sheetStatus': 'entering',
  'open': true,
  'sections': [
    {'sectionId': 's-a', 'name': 'A'},
    {'sectionId': 's-b', 'name': 'B'},
  ],
  'children': 80,
  'entered': 0,
};

void main() {
  registersWording();
  test('the marking list carries the sitting: start time and length', () {
    final [p] = markingPapersFromJson([_paper('p1', 'ut1', 'Maths', '2024-07-17')]);
    expect(p.startsAt, '09:30');
    expect(p.durationMinutes, 90);
    // An older answer without them still reads.
    final [old] = markingPapersFromJson([
      {..._paper('p2', 'ut1', 'Maths', '2024-07-17')}
        ..remove('startsAt')
        ..remove('durationMinutes'),
    ]);
    expect(old.startsAt, isNull);
    expect(old.durationMinutes, 0);
  });

  test('timetables: one per exam, newest first, papers with no day left out, the window from the days', () {
    final papers = markingPapersFromJson([
      _paper('p1', 'ut1', 'Maths', '2024-07-17'),
      _paper('p2', 'ut1', 'Science', '2024-07-15'),
      _paper('p3', 'ut1', 'Hindi', null),
      _paper('p4', 'hy', 'Maths', '2024-09-20'),
    ]);
    final exams = teacherTimetables(papers);
    expect(exams.map((e) => e.examName), ['Half-yearly 2024-25', 'Unit Test 1 2024-25']);
    final ut = exams.last;
    expect((ut.startsOn, ut.endsOn), ('2024-07-15', '2024-07-17'));
    expect(ut.sittings.map((s) => s.subjectName), ['Maths', 'Science'], reason: 'Hindi has no day');
    expect(ut.sittings.first.detail, 'Std 8 · A, B');
  });

  test('one exam of the same name across classes is one timetable', () {
    final papers = markingPapersFromJson([
      _paper('p1', 'ut1', 'Biology', '2024-07-15'),
      {..._paper('p2', 'ut1', 'Biology', '2024-07-15'), 'examId': 'ut1-std12', 'className': 'Std 12'},
    ]);
    final exams = teacherTimetables(papers);
    expect(exams, hasLength(1));
    expect(exams.single.sittings.map((s) => s.detail), ['Std 8 · A, B', 'Std 12 · A, B']);
  });

  test('nothing dated is no timetable', () {
    expect(teacherTimetables(markingPapersFromJson([_paper('p', 'ut1', 'Maths', null)])), isEmpty);
    expect(teacherTimetables(const []), isEmpty);
  });

  test('sittings by day, days in order, each day by time with an untimed paper last', () {
    Sitting s(String id, String day, String? at) => Sitting(
      id: id,
      subjectName: id,
      sitsOn: day,
      startsAt: at,
      durationMinutes: 60,
      totalMarks: 50,
    );
    final days = sittingsByDay([
      s('c', '2024-07-16', '09:30'),
      s('b', '2024-07-15', null),
      s('a', '2024-07-15', '13:00'),
      s('z', '2024-07-15', '09:30'),
    ]);
    expect([for (final (d, list) in days) '$d: ${list.map((x) => x.id).join(',')}'], [
      '2024-07-15: z,a,b',
      '2024-07-16: c',
    ]);
  });

  test('a length in words', () {
    final l = AppLocalizationsEn();
    expect(sheetLength(l, 45), '45 min');
    expect(sheetLength(l, 120), '2 h');
    expect(sheetLength(l, 90), '1 h 30 min');
  });
}

/// The registers card names three sections and counts the rest (owner,
/// 2026-11-19: the Today screen read as two screens of section names).
void registersWording() {
  final l = AppLocalizationsEn();
  test('the next registers: three by name, the rest as a number', () {
    expect(l.teacherRegistersNext('LKG-A, LKG-B, UKG-A', 49), 'Next: LKG-A, LKG-B, UKG-A · 49 more');
    expect(l.teacherRegistersNext('Std 8-A', 0), 'Next: Std 8-A');
    expect(l.teacherRegistersSome(0, 52), '0 of 52 registers taken');
  });
}
