import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:campus_os_mobile/src/exams/child_date_sheets.dart';
import 'package:campus_os_mobile/src/exams/date_sheet.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:built_collection/built_collection.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../parent_fakes.dart';
import '../student_fakes.dart';
import '../support.dart';

/// A child's published exam timetable in the parent and student apps
/// (S4-MOB-42): the home card, the screen by day, and its states.
const _unitTest = ExamTimetable(
  examId: 'ut1',
  examName: 'Unit Test 1 2024-25',
  startsOn: '2024-07-15',
  endsOn: '2024-07-19',
  sittings: [
    Sitting(
      id: 'p-eng',
      subjectName: 'English',
      sitsOn: '2024-07-16',
      startsAt: '09:30',
      durationMinutes: 90,
      totalMarks: 50,
      passMarks: 18,
    ),
    Sitting(
      id: 'p-lang',
      subjectName: 'First language',
      sitsOn: '2024-07-15',
      startsAt: '09:30',
      durationMinutes: 60,
      totalMarks: 50,
    ),
  ],
);

void main() {
  MemoryKeyValueStore signedIn() => MemoryKeyValueStore({StoreKeys.session: storedSession()});

  void tall(WidgetTester tester) {
    tester.view
      ..physicalSize = const Size(1080, 3 * 2600)
      ..devicePixelRatio = 3;
    addTearDown(tester.view.reset);
  }

  test('the API sheet becomes the shared timetable', () {
    final sheet = api.ChildDateSheet(
      (b) => b
        ..examId = 'ut1'
        ..examName = 'Unit Test 1 2024-25'
        ..kind = 'unit_test'
        ..academicYear = '2024-25'
        ..className = 'Std 8'
        ..startsOn = '2024-07-15'
        ..endsOn = '2024-07-19'
        ..papers = ListBuilder([
          api.ChildDateSheetPaper(
            (p) => p
              ..paperId = 'p1'
              ..subjectName = 'Mathematics'
              ..sitsOn = '2024-07-17'
              ..startsAt = '09:30'
              ..durationMinutes = 90
              ..totalMarks = 50
              ..passMarks = 18,
          ),
        ]),
    );
    final t = timetableOf(sheet);
    expect((t.examName, t.startsOn, t.endsOn), ('Unit Test 1 2024-25', '2024-07-15', '2024-07-19'));
    final s = t.sittings.single;
    expect((s.subjectName, s.sitsOn, s.startsAt, s.durationMinutes, s.totalMarks, s.passMarks, s.detail), (
      'Mathematics',
      '2024-07-17',
      '09:30',
      90,
      50,
      18,
      null,
    ));
  });

  testWidgets('a parent sees the newest exam on the home and opens it by day', (tester) async {
    tall(tester);
    final sheets = FakeDateSheetGateway(sheets: {kavya.id: [_unitTest]});
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya]),
      parent: fullParent(),
      dateSheets: sheets,
    );
    final card = find.byKey(const Key('insight-date-sheet'));
    expect(card, findsOne);
    expect(find.text('Unit Test 1 2024-25: 15 Jul to 19 Jul'), findsOne);
    expect(find.text('2 papers for Kavya'), findsOne);
    expect(sheets.asked, contains(kavya.id));

    await tester.tap(find.text('See timetable'));
    await tester.pumpAndSettle();
    expect(find.text('Exam timetable'), findsOne);
    // Days in order: Monday's first language before Tuesday's English.
    final monday = tester.getTopLeft(find.text('Mon, 15 Jul, 2024')).dy;
    final tuesday = tester.getTopLeft(find.text('Tue, 16 Jul, 2024')).dy;
    expect(monday, lessThan(tuesday));
    expect(find.text('9:30 AM · 1 h 30 min · 50 marks · pass 18'), findsOne);
    expect(find.text('9:30 AM · 1 h · 50 marks'), findsOne);
  });

  testWidgets('no published sheet: no card on the home', (tester) async {
    tall(tester);
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya]),
      parent: fullParent(),
    );
    expect(find.byKey(const Key('insight-date-sheet')), findsNothing);
  });

  testWidgets('the screen when nothing is published, and when it cannot be read', (tester) async {
    tall(tester);
    final sheets = FakeDateSheetGateway();
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya]),
      parent: fullParent(),
      dateSheets: sheets,
      overrides: const [],
    );
    final nav = tester.element(find.byType(Scaffold).first);
    Navigator.of(nav).push(MaterialPageRoute<void>(builder: (_) => ChildDateSheetScreen(studentId: kavya.id)));
    await tester.pumpAndSettle();
    expect(find.text('No exam timetable yet'), findsOne);

    sheets.failure = const ParentFailure(ParentFailureKind.forbidden);
    Navigator.of(nav).push(MaterialPageRoute<void>(builder: (_) => ChildDateSheetScreen(studentId: arjun.id)));
    await tester.pumpAndSettle();
    expect(find.text('Your school has not shared the exam timetable with this login.'), findsOne);
  });

  testWidgets('a pupil sees their own timetable on Today', (tester) async {
    tall(tester);
    final sheets = FakeDateSheetGateway(sheets: {aarav.id: [_unitTest]});
    await pumpApp(tester, Flavor.student, store: signedIn(), dateSheets: sheets);
    expect(find.byKey(const Key('insight-date-sheet')), findsOne);
    expect(find.text('2 papers'), findsOne);
    expect(sheets.asked, [aarav.id]);
  });
}
