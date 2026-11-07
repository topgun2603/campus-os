import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/outbox.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile/src/teacher/teacher_data.dart';
import 'package:campus_os_mobile/src/teacher/teacher_widgets.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:drift/drift.dart' show Value;
import 'package:campus_os_mobile/src/app.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support.dart';
import 'teacher_support.dart';

/// The register (S3-MOB-08): marked from the phone's mirror, written through
/// the outbox, in under half a minute.
void main() {
  Future<void> openAttendance(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('nav-attendance')));
    await tester.pumpAndSettle();
  }

  Finder row(String id) => find.byKey(Key('student-$id'));

  /// The state pill on a child's row.
  Finder pill(String id, String word) => find.descendant(
    of: find.descendant(of: row(id), matching: find.byType(MarkPill)),
    matching: find.text(word),
  );

  Future<void> tapRow(WidgetTester tester, String id) async {
    await tester.ensureVisible(row(id));
    await tester.pumpAndSettle();
    await tester.tap(row(id));
    await tester.pumpAndSettle();
  }

  Future<void> submit(WidgetTester tester) async {
    await tester.ensureVisible(find.byKey(const Key('submit-register')));
    await tester.tap(find.byKey(const Key('submit-register')));
    await tester.pumpAndSettle();
  }

  group('taking a register', () {
    testWidgets('everyone starts present; tap the ones who are not here, '
        'submit once', (tester) async {
      phoneSized(tester);
      final register = FakeRegisterHandler();
      await pumpTeacher(tester, register: register, seed: school);
      await openAttendance(tester);

      // The teacher's own section opens first, as not taken.
      expect(find.text('Grade 8-A'), findsWidgets);
      expect(find.textContaining('Everyone starts present'), findsOneWidget);
      expect(find.text('Submit register · 4'), findsOneWidget);

      await tapRow(tester, 'bilal');
      expect(pill('bilal', 'Absent'), findsOneWidget);

      await submit(tester);

      expect(register.sent, [
        {'studentId': 'asha', 'date': today, 'state': 'present', 'note': null},
        {'studentId': 'bilal', 'date': today, 'state': 'absent', 'note': null},
        {
          'studentId': 'chitra',
          'date': today,
          'state': 'present',
          'note': null,
        },
        {'studentId': 'dev', 'date': today, 'state': 'present', 'note': null},
      ]);
      // One request: one register, one day.
      expect(register.requests, hasLength(1));
      expect(find.byKey(const Key('register-confirmation')), findsOneWidget);
      expect(find.text('Register taken for Grade 8-A'), findsOneWidget);
      expect(find.text('3 present · 1 absent · 0 late'), findsOneWidget);
    });

    testWidgets('a second tap undoes the first', (tester) async {
      phoneSized(tester);
      await pumpTeacher(tester, seed: school);
      await openAttendance(tester);

      await tapRow(tester, 'bilal');
      expect(find.text('Changed · not submitted yet'), findsOneWidget);
      await tapRow(tester, 'bilal');
      expect(pill('bilal', 'Present'), findsOneWidget);
    });

    testWidgets('a swipe to the right marks late', (tester) async {
      phoneSized(tester);
      final register = FakeRegisterHandler();
      await pumpTeacher(tester, register: register, seed: school);
      await openAttendance(tester);

      await tester.ensureVisible(row('chitra'));
      await tester.pumpAndSettle();
      await tester.drag(row('chitra'), const Offset(300, 0));
      await tester.pumpAndSettle();
      expect(pill('chitra', 'Late'), findsOneWidget);
      await submit(tester);
      expect(
        register.sent.firstWhere((m) => m['studentId'] == 'chitra')['state'],
        'late',
      );
    });

    testWidgets('all absent, then all present, are one tap each', (
      tester,
    ) async {
      phoneSized(tester);
      await pumpTeacher(tester, seed: school);
      await openAttendance(tester);

      await tester.tap(find.byKey(const Key('all-absent')));
      await tester.pumpAndSettle();
      expect(find.text('0 present, 4 absent, 0 late, of 4'), findsNothing);
      expect(
        find.descendant(
          of: find.byKey(const Key('count-absent')),
          matching: find.text('4'),
        ),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('undo-changes')));
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byKey(const Key('count-present')),
          matching: find.text('4'),
        ),
        findsOneWidget,
      );
    });

    testWidgets('a remark goes with the mark beside it', (tester) async {
      phoneSized(tester);
      final register = FakeRegisterHandler();
      await pumpTeacher(tester, register: register, seed: school);
      await openAttendance(tester);

      await tester.ensureVisible(row('dev'));
      await tester.pumpAndSettle();
      await tester.longPress(row('dev'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('remark-state-absent')));
      await tester.enterText(
        find.byKey(const Key('remark-text')),
        '  Left at noon, dentist  ',
      );
      await tester.tap(find.byKey(const Key('remark-done')));
      await tester.pumpAndSettle();

      expect(find.text('“Left at noon, dentist”'), findsOneWidget);
      await submit(tester);
      expect(register.sent.firstWhere((m) => m['studentId'] == 'dev'), {
        'studentId': 'dev',
        'date': today,
        'state': 'absent',
        'note': 'Left at noon, dentist',
      });
    });
  });

  group('taps survive the app being killed', () {
    testWidgets('an unsubmitted register is there when the app comes back', (
      tester,
    ) async {
      phoneSized(tester);
      final container = await pumpTeacher(tester, seed: school);
      await openAttendance(tester);
      await tapRow(tester, 'bilal');
      expect(pill('bilal', 'Absent'), findsOneWidget);
      // Let the draft reach the database, as it does within a frame or two.
      await tester.runAsync(() => pumpEventQueue(times: 40));

      // The process dies: every widget and every provider goes. The phone's
      // database stays.
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpAndSettle();
      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: const CosApp(flavor: Flavor.teacher),
        ),
      );
      await tester.pumpAndSettle();
      await openAttendance(tester);

      expect(pill('bilal', 'Absent'), findsOneWidget);
      expect(find.byKey(const Key('undo-changes')), findsOneWidget);
    });

    testWidgets('submitted, the taps are not a draft any more', (tester) async {
      phoneSized(tester);
      final container = await pumpTeacher(tester, seed: school);
      await openAttendance(tester);
      await tapRow(tester, 'bilal');
      await submit(tester);
      await tester.runAsync(() => pumpEventQueue(times: 40));

      final db = container.read(localDatabaseProvider)!;
      expect(
        await tester.runAsync(() => db.select(db.registerDrafts).get()),
        isEmpty,
      );
    });
  });

  group('removing a remark', () {
    Future<void> withRemark(LocalDatabase db) => school(
      db,
      marks: [
        mark('asha', today, 'present'),
        mark('bilal', today, 'absent', note: 'Fever'),
        mark('chitra', today, 'present'),
        mark('dev', today, 'late'),
      ],
    );

    testWidgets('the sheet offers it only beside a saved remark', (
      tester,
    ) async {
      phoneSized(tester);
      await pumpTeacher(tester, seed: withRemark);
      await openAttendance(tester);

      await tester.ensureVisible(row('asha'));
      await tester.pumpAndSettle();
      await tester.longPress(row('asha'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('remark-clear')), findsNothing);
      await tester.tap(find.byKey(const Key('remark-done')));
      await tester.pumpAndSettle();

      await tester.ensureVisible(row('bilal'));
      await tester.pumpAndSettle();
      await tester.longPress(row('bilal'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('remark-clear')), findsOneWidget);
    });

    testWidgets('removed, it is gone from the row and sent as its own '
        'request with the mark staying', (tester) async {
      phoneSized(tester);
      final clear = FakeClearHandler();
      final container = await pumpTeacher(
        tester,
        seed: withRemark,
        clear: clear,
      );
      await openAttendance(tester);
      expect(find.text('“Fever”'), findsOneWidget);

      await tester.ensureVisible(row('bilal'));
      await tester.pumpAndSettle();
      await tester.longPress(row('bilal'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('remark-clear')));
      await tester.pumpAndSettle();
      expect(find.text('“Fever”'), findsNothing);
      expect(pill('bilal', 'Absent'), findsOneWidget);

      await submit(tester);

      expect(clear.cleared, [
        {'studentId': 'bilal', 'date': today},
      ]);
      expect(
        (await outboxMarks(container)).where((m) => m['studentId'] == 'bilal'),
        isEmpty,
        reason: 'sent already, nothing left behind',
      );
    });
  });

  group('a register already on the server', () {
    Future<void> taken(LocalDatabase db) => school(
      db,
      marks: [
        mark('asha', today, 'present'),
        mark('bilal', today, 'absent', note: 'Fever'),
        mark('chitra', today, 'present'),
        mark('dev', today, 'late'),
      ],
    );

    testWidgets('opens as taken, and sends nothing unless something changes', (
      tester,
    ) async {
      phoneSized(tester);
      final register = FakeRegisterHandler();
      await pumpTeacher(tester, register: register, seed: taken);
      await openAttendance(tester);

      expect(find.textContaining('Taken · last saved at'), findsOneWidget);
      expect(find.text('“Fever”'), findsOneWidget);
      expect(pill('dev', 'Late'), findsOneWidget);
      // Nothing to send: the button is its own receipt.
      expect(find.text('Register taken'), findsOneWidget);

      await tapRow(tester, 'dev');
      expect(find.text('Save 1 change'), findsOneWidget);
      await submit(tester);

      // Only the child who changed - the others are already the teacher's.
      expect(register.sent, [
        {'studentId': 'dev', 'date': today, 'state': 'present', 'note': null},
      ]);
    });

    testWidgets('a bus boarding shows as the bus\'s, and the register '
        'confirms it as the teacher\'s', (tester) async {
      phoneSized(tester);
      final register = FakeRegisterHandler();
      await pumpTeacher(
        tester,
        register: register,
        seed: (db) =>
            school(db, marks: [mark('asha', today, 'present', source: 'bus')]),
      );
      await openAttendance(tester);

      expect(
        find.text('From the bus · the register confirms it'),
        findsOneWidget,
      );
      expect(find.text('1 of 4 marked'), findsOneWidget);
      await submit(tester);
      expect(register.sent.map((m) => m['studentId']), [
        'asha',
        'bilal',
        'chitra',
        'dev',
      ]);
    });

    testWidgets('yesterday\'s register is a correction, said so', (
      tester,
    ) async {
      phoneSized(tester);
      final register = FakeRegisterHandler();
      await pumpTeacher(
        tester,
        register: register,
        seed: (db) => school(
          db,
          marks: [
            for (final s in ['asha', 'bilal', 'chitra', 'dev'])
              mark(s, '2026-10-21', 'present'),
          ],
        ),
      );
      await openAttendance(tester);
      // A register is for a day that has happened.
      expect(
        tester
            .widget<CosIconButton>(find.byKey(const Key('day-next')))
            .onPressed,
        isNull,
      );

      await tester.tap(find.byKey(const Key('day-previous')));
      await tester.pumpAndSettle();
      expect(find.textContaining('Yesterday · '), findsOneWidget);
      expect(
        find.textContaining('A change here corrects that day'),
        findsOneWidget,
      );
      expect(find.text('Register taken'), findsOneWidget);

      await tapRow(tester, 'asha');
      await submit(tester);
      expect(register.sent.single['date'], '2026-10-21');
    });
  });

  group('offline', () {
    testWidgets('a register taken with no signal is taken: it waits in the '
        'outbox and says so', (tester) async {
      phoneSized(tester);
      final register = FakeRegisterHandler()
        ..failure = const SyncFailure(SyncFailureKind.offline);
      final c = await pumpTeacher(
        tester,
        register: register,
        sync: const TeacherSyncView(offline: true),
        seed: school,
      );
      await openAttendance(tester);
      expect(find.byKey(const ValueKey('offline-banner')), findsOneWidget);

      await tapRow(tester, 'asha');
      await submit(tester);

      expect(find.text('Register taken for Grade 8-A'), findsOneWidget);
      expect(find.text('4 marks will send when online'), findsWidgets);
      expect(find.byKey(const Key('row-waiting')), findsNWidgets(4));
      final queued = await tester.runAsync(() => outboxMarks(c));
      expect(queued, hasLength(4));
      expect(queued!.every((m) => m['outboxState'] == 'pending'), isTrue);
      // The register now reads as taken: from the outbox, over the mirror.
      expect(find.text('Register taken'), findsOneWidget);
    });
  });

  group('what the outbox reports', () {
    testWidgets('a mark the server refused can be tried again or discarded', (
      tester,
    ) async {
      phoneSized(tester);
      final register = FakeRegisterHandler()
        ..failure = const SyncFailure(SyncFailureKind.rejected, status: 422);
      final c = await pumpTeacher(tester, register: register, seed: school);
      await openAttendance(tester);

      await tester.tap(find.byKey(const Key('section-sec-b')));
      await tester.pumpAndSettle();
      await submit(tester);
      // A batch refused whole is resent one by one to find the culprit; each
      // is refused, so each is failed.
      await tester.runAsync(() => c.read(outboxProvider)!.flush());
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('row-failed')), findsNWidgets(2));
      expect(find.text('Try again'), findsWidgets);
      await tester.ensureVisible(find.text('Discard').first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Discard').first);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('row-failed')), findsOneWidget);
    });

    testWidgets('a mark the server outranked is shown as the school\'s, until '
        'the teacher has seen it', (tester) async {
      phoneSized(tester);
      final register = FakeRegisterHandler()
        ..answer = (p) => p['studentId'] == 'esha'
            ? const OutboxOutcome.conflict('outranked')
            : OutboxOutcome.accepted;
      await pumpTeacher(tester, register: register, seed: school);
      await openAttendance(tester);
      await tester.tap(find.byKey(const Key('section-sec-b')));
      await tester.pumpAndSettle();
      await submit(tester);

      expect(find.byKey(const Key('row-conflict')), findsOneWidget);
      expect(
        find.text(
          "The school's record shows something else, and that is what "
          'stands.',
        ),
        findsOneWidget,
      );
      await tester.ensureVisible(find.text('Got it'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Got it'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('row-conflict')), findsNothing);
    });
  });

  group('the five states', () {
    testWidgets('loading: the first pull has not finished', (tester) async {
      await pumpTeacher(tester);
      await openAttendance(tester);
      expect(find.byKey(const ValueKey('state-loading')), findsOneWidget);
    });

    testWidgets('empty: no classes', (tester) async {
      await pumpTeacher(tester, seed: current);
      await openAttendance(tester);
      expect(find.byKey(const ValueKey('state-empty')), findsOneWidget);
      expect(find.text('No classes yet'), findsOneWidget);
    });

    testWidgets('empty: a section with nobody in it', (tester) async {
      await pumpTeacher(
        tester,
        seed: (db) async {
          await current(db);
          await put(
            db,
            classes: [schoolClass('class-8', 'Grade 8')],
            sections: [section('sec-a', 'A', classTeacher: me)],
          );
        },
      );
      await openAttendance(tester);
      expect(find.text('No children in Grade 8-A yet'), findsOneWidget);
    });

    testWidgets('offline: nothing on the phone yet', (tester) async {
      await pumpTeacher(tester, sync: const TeacherSyncView(offline: true));
      await openAttendance(tester);
      expect(find.byKey(const ValueKey('state-offline')), findsOneWidget);
    });

    testWidgets('error: the first pull failed', (tester) async {
      await pumpTeacher(
        tester,
        seed: (db) => db
            .into(db.syncStates)
            .insert(
              const SyncStatesCompanion(
                feed: Value('students'),
                lastError: Value('server (503)'),
              ),
            ),
      );
      await openAttendance(tester);
      expect(find.byKey(const ValueKey('state-error')), findsOneWidget);
    });

    testWidgets('no permission: the feed said 403', (tester) async {
      await pumpTeacher(
        tester,
        seed: (db) => current(db, denied: {'attendance-marks'}),
      );
      await openAttendance(tester);
      expect(find.byKey(const ValueKey('state-noPermission')), findsOneWidget);
    });
  });

  testWidgets('a whole register in Hindi', (tester) async {
    phoneSized(tester);
    await pumpTeacher(tester, seed: school, locale: const Locale('hi'));
    await tester.tap(find.byKey(const Key('nav-attendance')));
    await tester.pumpAndSettle();
    expect(find.text('रजिस्टर जमा करें · 4'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  test('today is a fixed day in these tests', () {
    expect(parseDay(today).weekday, DateTime.thursday);
    expect(OutboxState.values, contains(OutboxState.conflict));
  });
}
