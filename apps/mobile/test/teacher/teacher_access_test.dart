import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile/src/teacher/teacher_data.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../support.dart';
import 'teacher_support.dart';

/// The teacher's screens for everybody: at 200% text in both languages with
/// nothing clipped (an overflow fails the test), 48dp targets, labelled
/// targets, and a register a TalkBack user can mark.
void main() {
  Future<void> seeded(LocalDatabase db) => school(
    db,
    marks: [
      mark('asha', today, 'present', source: 'bus'),
      for (final s in ['asha', 'bilal', 'chitra', 'dev'])
        mark(s, '2026-10-21', s == 'dev' ? 'absent' : 'present'),
    ],
  );

  Future<void> large(WidgetTester tester) async {
    phoneSized(tester);
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  }

  Future<void> tab(WidgetTester tester, String id) async {
    await tester.tap(find.byKey(Key('nav-$id')));
    await tester.pumpAndSettle();
  }

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  for (final language in ['en', 'hi']) {
    final locale = Locale(language);

    testWidgets('every teacher screen at 200% · $language', (tester) async {
      await large(tester);
      await pumpTeacher(tester, seed: seeded, locale: locale);
      expect(find.byKey(const Key('insight-registers')), findsOneWidget);
      await tab(tester, 'attendance');
      expect(find.byKey(const Key('submit-register')), findsOneWidget);
      await tester.scrollUntilVisible(
        find.byKey(const Key('student-dev')),
        200,
        scrollable: find.descendant(
          of: find.byKey(const Key('attendance-scroll')),
          matching: find.byType(Scrollable),
        ),
      );
      await tab(tester, 'class');
      expect(find.byKey(const Key('class-section-sec-a')), findsOneWidget);
      await go(tester, '/teacher/section/sec-a');
      expect(find.byKey(const Key('roster-asha')), findsOneWidget);
      await go(tester, '/teacher/student/asha');
      expect(find.byKey(const Key('note-medical')), findsOneWidget);
    });
  }

  testWidgets('targets are 48dp and labelled on the register', (tester) async {
    phoneSized(tester);
    final handle = tester.ensureSemantics();
    await pumpTeacher(tester, seed: seeded);
    await tab(tester, 'attendance');
    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    handle.dispose();
  });

  testWidgets('targets are 48dp and labelled on Today and Class', (
    tester,
  ) async {
    phoneSized(tester);
    final handle = tester.ensureSemantics();
    await pumpTeacher(tester, seed: seeded);
    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    await tab(tester, 'class');
    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    handle.dispose();
  });

  testWidgets('TalkBack reads a child\'s mark and offers the others as '
      'actions', (tester) async {
    phoneSized(tester);
    final handle = tester.ensureSemantics();
    final register = FakeRegisterHandler();
    await pumpTeacher(tester, register: register, seed: seeded);
    await tab(tester, 'attendance');

    final row = find.byKey(const Key('student-bilal'));
    await tester.ensureVisible(row);
    await tester.pumpAndSettle();
    final node = tester.getSemantics(
      find.descendant(of: row, matching: find.byType(Semantics)).first,
    );
    expect(node.label, contains('Bilal Khan, Present'));
    expect(node.hint, 'Double tap to mark absent');
    final actions = node.getSemanticsData().customSemanticsActionIds!;
    expect(actions, hasLength(3)); // absent, late, remark

    // "Mark late", as TalkBack would perform it.
    final semantics = tester.widget<Semantics>(
      find.descendant(of: row, matching: find.byType(Semantics)).first,
    );
    semantics.properties.customSemanticsActions!.entries
        .firstWhere((e) => e.key.label == 'Mark late')
        .value();
    await tester.pumpAndSettle();
    expect(
      tester
          .getSemantics(
            find.descendant(of: row, matching: find.byType(Semantics)).first,
          )
          .label,
      contains('Late'),
    );
    expect(MarkState.late.attended, isTrue);
    handle.dispose();
  });
}
