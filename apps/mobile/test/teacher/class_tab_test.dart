import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile/src/teacher/teacher_data.dart';
import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../support.dart';
import 'teacher_support.dart';

/// The Class tab, a section's roster and a child's profile (S3-MOB-08):
/// what the phone holds, within the teacher's reach and field mask.
void main() {
  Future<void> openClass(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('nav-class')));
    await tester.pumpAndSettle();
  }

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  Future<void> withHistory(LocalDatabase db) => school(
    db,
    marks: [
      for (final d in ['2026-10-19', '2026-10-20', '2026-10-21'])
        for (final s in ['asha', 'bilal', 'chitra', 'dev'])
          mark(
            s,
            d,
            s == 'bilal' && d == '2026-10-20' ? 'absent' : 'present',
            note: s == 'bilal' && d == '2026-10-20' ? 'Wedding' : null,
          ),
    ],
  );

  testWidgets('the sections, the teacher\'s own first, with today\'s '
      'register', (tester) async {
    phoneSized(tester);
    await pumpTeacher(tester, seed: withHistory);
    await openClass(tester);

    final a = find.byKey(const Key('class-section-sec-a'));
    final b = find.byKey(const Key('class-section-sec-b'));
    expect(a, findsOneWidget);
    expect(b, findsOneWidget);
    expect(tester.getTopLeft(a).dy, lessThan(tester.getTopLeft(b).dy));
    for (final text in ['Class teacher', '4 children', 'Room 12']) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(
      find.descendant(of: a, matching: find.text('Register not taken')),
      findsOneWidget,
    );
  });

  testWidgets('search finds a child by name or admission number', (
    tester,
  ) async {
    phoneSized(tester);
    await pumpTeacher(tester, seed: withHistory);
    await openClass(tester);

    await tester.enterText(find.byKey(const Key('student-search')), 'esh');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('found-esha')), findsOneWidget);
    expect(find.byKey(const Key('found-asha')), findsNothing);

    await tester.enterText(
      find.byKey(const Key('student-search')),
      'adm-bilal',
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('found-bilal')), findsOneWidget);

    await tester.enterText(find.byKey(const Key('student-search')), 'zzz');
    await tester.pumpAndSettle();
    expect(find.textContaining('No child in your classes'), findsOneWidget);
  });

  testWidgets('a section: its size, this week against last, and each '
      'child\'s attendance', (tester) async {
    phoneSized(tester);
    await pumpTeacher(tester, seed: withHistory);
    await openClass(tester);
    await tester.tap(find.byKey(const Key('class-section-sec-a')));
    await tester.pumpAndSettle();

    expect(find.text('Room for 40'), findsOneWidget);
    // 11 of 12 marks this week were in the room.
    expect(find.text('92%'), findsOneWidget);
    expect(find.text('No marks last week'), findsOneWidget);
    expect(
      find.descendant(
        of: find.byKey(const Key('roster-bilal')),
        matching: find.text('67%'),
      ),
      findsOneWidget,
    );

    await tester.tap(find.byKey(const Key('roster-bilal')));
    await tester.pumpAndSettle();
    expect(find.text('In the room 2 of 3 school days'), findsOneWidget);
    expect(find.text('Wedding'), findsOneWidget);
  });

  group('a child\'s profile shows what the field mask let through', () {
    testWidgets('a medical note the server sent is shown first', (
      tester,
    ) async {
      phoneSized(tester);
      await pumpTeacher(tester, seed: withHistory);
      await go(tester, '/teacher/student/asha');
      expect(find.byKey(const Key('note-medical')), findsOneWidget);
      expect(find.text('Asthma: inhaler in her bag'), findsOneWidget);
      // Never sent, so never drawn - not even as "hidden".
      expect(find.byKey(const Key('note-counsellor')), findsNothing);
    });

    testWidgets('a withheld note leaves no trace', (tester) async {
      phoneSized(tester);
      await pumpTeacher(tester, seed: withHistory);
      await go(tester, '/teacher/student/bilal');
      expect(find.byKey(const Key('note-medical')), findsNothing);
      expect(find.byKey(const Key('note-counsellor')), findsNothing);
      expect(find.textContaining('Medical'), findsNothing);
    });

    testWidgets('a counsellor note, when the role may read it', (tester) async {
      phoneSized(tester);
      await pumpTeacher(
        tester,
        seed: (db) async {
          await withHistory(db);
          await put(
            db,
            students: [
              student('chitra', 'Chitra Rao', counsellor: 'Weekly check-in'),
            ],
          );
        },
      );
      await go(tester, '/teacher/student/chitra');
      expect(find.text('Weekly check-in'), findsOneWidget);
    });

    testWidgets('a child who left the teacher\'s reach is said to have', (
      tester,
    ) async {
      final c = await pumpTeacher(tester, seed: withHistory);
      await go(tester, '/teacher/student/dev');
      expect(find.text('Dev Patel'), findsWidgets);
      // The next pull deletes them from the phone.
      final db = c.read(localDatabaseProvider)!;
      await (db.delete(db.students)..where((s) => s.id.equals('dev'))).go();
      await tester.pumpAndSettle();
      expect(find.text('This child is not in your classes'), findsOneWidget);
    });
  });

  testWidgets('a section that is not the teacher\'s', (tester) async {
    await pumpTeacher(tester, seed: withHistory);
    await go(tester, '/teacher/section/sec-z');
    expect(find.text('This section is not one of yours'), findsOneWidget);
  });

  group('the five states', () {
    testWidgets('loading', (tester) async {
      await pumpTeacher(tester);
      await openClass(tester);
      expect(find.byKey(const ValueKey('state-loading')), findsOneWidget);
    });

    testWidgets('empty', (tester) async {
      await pumpTeacher(tester, seed: current);
      await openClass(tester);
      expect(find.byKey(const ValueKey('state-empty')), findsOneWidget);
    });

    testWidgets('offline', (tester) async {
      await pumpTeacher(tester, sync: const TeacherSyncView(offline: true));
      await openClass(tester);
      expect(find.byKey(const ValueKey('state-offline')), findsOneWidget);
    });

    testWidgets('error', (tester) async {
      await pumpTeacher(
        tester,
        seed: (db) => db
            .into(db.syncStates)
            .insert(
              const SyncStatesCompanion(
                feed: Value('classes'),
                lastError: Value('server (502)'),
              ),
            ),
      );
      await openClass(tester);
      expect(find.byKey(const ValueKey('state-error')), findsOneWidget);
    });

    testWidgets('no permission', (tester) async {
      await pumpTeacher(
        tester,
        seed: (db) => current(db, denied: {'students'}),
      );
      await openClass(tester);
      expect(find.byKey(const ValueKey('state-noPermission')), findsOneWidget);
    });

    testWidgets('a profile offline, over what is saved', (tester) async {
      phoneSized(tester);
      await pumpTeacher(
        tester,
        seed: withHistory,
        sync: const TeacherSyncView(offline: true),
      );
      await go(tester, '/teacher/student/asha');
      expect(find.byKey(const ValueKey('offline-banner')), findsOneWidget);
      expect(find.text('Asthma: inhaler in her bag'), findsOneWidget);
    });

    testWidgets('a profile with no permission', (tester) async {
      await pumpTeacher(
        tester,
        seed: (db) => current(db, denied: {'students'}),
      );
      await go(tester, '/teacher/student/asha');
      expect(find.byKey(const ValueKey('state-noPermission')), findsOneWidget);
    });
  });
}
