import 'package:campus_os_mobile/src/student/student_failure.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../student_fakes.dart';
import '../support.dart';

void main() {
  homeworkCard();
  coursesCard();
}

/// The homework card on Today (owner, 2026-11-19): a school whose plan has no
/// homework shows no card, rather than "Not available to you".
void homeworkCard() {
  MemoryKeyValueStore signedIn() => MemoryKeyValueStore({StoreKeys.session: storedSession()});
  void tall(WidgetTester tester) {
    tester.view
      ..physicalSize = const Size(1080, 3 * 2600)
      ..devicePixelRatio = 3;
    addTearDown(tester.view.reset);
  }

  testWidgets('no homework in the school: no homework card, and nothing asked', (tester) async {
    tall(tester);
    final homework = FakeHomeworkDue();
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      access: FakeAccessGateway({'exams_grading': 'R', 'chat': 'R'}),
      studentHomework: homework,
    );
    expect(find.byKey(const Key('homework-card')), findsNothing);
    expect(find.text('Not available to you'), findsNothing);
  });

  testWidgets('homework refused: no panel telling a child to ask', (tester) async {
    tall(tester);
    final homework = FakeHomeworkDue()..failure = const StudentFailure(StudentFailureKind.forbidden);
    await pumpApp(tester, Flavor.student, store: signedIn(), studentHomework: homework);
    expect(find.text('Not available to you'), findsNothing);
  });

  testWidgets('a school with homework still shows the card', (tester) async {
    tall(tester);
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      access: FakeAccessGateway({'smart_lms': 'R', 'exams_grading': 'R'}),
      studentHomework: FakeHomeworkDue(),
    );
    expect(find.byKey(const Key('homework-card')), findsOne);
  });
}

void coursesCard() {
  testWidgets('no LMS in the school: no courses card either', (tester) async {
    tester.view
      ..physicalSize = const Size(1080, 3 * 2600)
      ..devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await pumpApp(
      tester,
      Flavor.student,
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      access: FakeAccessGateway({'exams_grading': 'R', 'chat': 'R'}),
    );
    expect(find.byKey(const Key('my-courses')), findsNothing);
  });
}
