import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/outbox.dart';
import 'package:campus_os_mobile_core/sync/outbox_handlers.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile/src/teacher/teacher_data.dart';
import 'package:campus_os_mobile/src/teacher/teacher_sources.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:clock/clock.dart';
import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support.dart';
import 'teacher_support.dart';

/// Today (S3-MOB-08): the registers, the room against the usual, marking,
/// what needs a look, and the day's periods.
void main() {
  /// The two sections, a week of registers behind them, 8-B taken today.
  Future<void> week(LocalDatabase db) => school(
    db,
    marks: [
      for (final d in ['2026-10-19', '2026-10-20', '2026-10-21'])
        for (final s in ['asha', 'bilal', 'chitra', 'dev', 'esha', 'farhan'])
          mark(s, d, s == 'dev' ? 'absent' : 'present'),
      mark('esha', today, 'present'),
      mark('farhan', today, 'absent'),
    ],
  );

  testWidgets('the registers: how many are taken, and the next to take', (
    tester,
  ) async {
    phoneSized(tester);
    await pumpTeacher(tester, seed: week);

    expect(find.text('1 of 2 registers taken'), findsOneWidget);
    expect(find.text('Still to take: Grade 8-A'), findsOneWidget);

    await tester.tap(find.text("Take Grade 8-A's register"));
    await tester.pumpAndSettle();
    // The Attendance tab, at that section.
    expect(find.text('Submit register · 4'), findsOneWidget);
  });

  testWidgets('every register taken says so, with the children it covers', (
    tester,
  ) async {
    phoneSized(tester);
    await pumpTeacher(
      tester,
      seed: (db) => school(
        db,
        marks: [
          for (final s in ['asha', 'bilal', 'chitra', 'dev', 'esha', 'farhan'])
            mark(s, today, s == 'bilal' ? 'absent' : 'present'),
          for (final s in ['asha', 'bilal', 'chitra', 'dev', 'esha', 'farhan'])
            mark(s, '2026-10-21', 'present'),
        ],
      ),
    );
    expect(find.text('Every register is taken for today'), findsOneWidget);
    expect(find.text('6 of 6 children marked'), findsOneWidget);
    // 5 of 6 in, against a day when all were: the change, and which way.
    expect(find.text('83% of your children are in today'), findsOneWidget);
    expect(find.text('The school day before: 100%'), findsOneWidget);
    expect(find.text('17%'), findsOneWidget);
  });

  testWidgets('part of the day is "so far", never set against the usual', (
    tester,
  ) async {
    phoneSized(tester);
    await pumpTeacher(tester, seed: week);
    expect(find.text('50% in so far today'), findsOneWidget);
    expect(find.textContaining('2 of 6 children marked'), findsOneWidget);
    expect(
      find.descendant(
        of: find.byKey(const Key('insight-attendance')),
        matching: find.byType(DeltaChip),
      ),
      findsNothing,
    );
  });

  testWidgets('a child absent three days running needs a look, and opens', (
    tester,
  ) async {
    phoneSized(tester);
    await pumpTeacher(tester, seed: week);

    final alert = find.byKey(const Key('alert-absent-dev'));
    await tester.ensureVisible(alert);
    await tester.pumpAndSettle();
    expect(
      find.text('Dev Patel has been absent 3 days running'),
      findsOneWidget,
    );
    await tester.tap(alert);
    await tester.pumpAndSettle();
    // The child's profile.
    expect(find.text('Recent absences and late days'), findsOneWidget);
  });

  testWidgets('marks the server refused are raised here too', (tester) async {
    phoneSized(tester);
    final register = FakeRegisterHandler()
      ..failure = const SyncFailure(SyncFailureKind.rejected, status: 403);
    final c = await pumpTeacher(tester, register: register, seed: week);
    // Queued as a register would be; the send it asks for is refused.
    await c
        .read(outboxProvider)!
        .markAttendance(studentId: 'asha', date: today, state: 'absent');
    await tester.pumpAndSettle();
    final alert = find.byKey(const Key('alert-failed'));
    await tester.ensureVisible(alert);
    expect(find.text('1 mark was not sent'), findsOneWidget);
    // And the Attendance tab carries a badge until it is dealt with.
    expect(
      find.descendant(
        of: find.byKey(const Key('nav-attendance')),
        matching: find.text('1'),
      ),
      findsOneWidget,
    );
  });

  testWidgets('homework to mark, once the learning screens answer', (
    tester,
  ) async {
    phoneSized(tester);
    await pumpTeacher(
      tester,
      seed: week,
      overrides: [
        teacherPendingMarkingProvider.overrideWith(
          (ref) async => const PendingMarking(submissions: 7, assignments: 2),
        ),
      ],
    );
    expect(find.text('7 submissions to mark'), findsOneWidget);
    expect(find.text('2 pieces of homework'), findsOneWidget);
  });

  testWidgets('no marking card while nothing answers for it', (tester) async {
    phoneSized(tester);
    await pumpTeacher(tester, seed: week);
    expect(find.byKey(const Key('insight-marking')), findsNothing);
  });

  testWidgets('without a timetable: the sections and a calm word why', (
    tester,
  ) async {
    phoneSized(tester);
    await pumpTeacher(tester, seed: week);
    final notice = find.textContaining("once the school's timetable");
    await tester.ensureVisible(notice);
    expect(notice, findsOneWidget);
    expect(find.byKey(const Key('today-section-sec-a')), findsOneWidget);
  });

  testWidgets('with a timetable: the periods, the one on now, and a tap '
      "to its register", (tester) async {
    phoneSized(tester);
    await withClock(Clock.fixed(DateTime(2026, 10, 22, 9, 5)), () async {
      await pumpTeacher(
        tester,
        seed: week,
        overrides: [teacherTimetableProvider.overrideWithValue(_OnePeriod())],
      );
      final now = find.text('Now');
      await tester.ensureVisible(now);
      await tester.pumpAndSettle();
      expect(now, findsOneWidget);
      await tester.tap(find.text('Grade 8-A · Mathematics'));
      await tester.pumpAndSettle();
      expect(find.text('Submit register · 4'), findsOneWidget);
    });
  });

  group('the five states', () {
    testWidgets('loading', (tester) async {
      await pumpTeacher(tester);
      expect(find.byKey(const ValueKey('state-loading')), findsOneWidget);
    });

    testWidgets('empty', (tester) async {
      await pumpTeacher(tester, seed: current);
      expect(find.byKey(const ValueKey('state-empty')), findsOneWidget);
    });

    testWidgets('offline', (tester) async {
      await pumpTeacher(tester, sync: const TeacherSyncView(offline: true));
      expect(find.byKey(const ValueKey('state-offline')), findsOneWidget);
    });

    testWidgets('offline over what is saved', (tester) async {
      await pumpTeacher(
        tester,
        seed: week,
        sync: const TeacherSyncView(offline: true),
      );
      expect(find.byKey(const ValueKey('offline-banner')), findsOneWidget);
      expect(find.text('1 of 2 registers taken'), findsOneWidget);
    });

    testWidgets('error', (tester) async {
      await pumpTeacher(
        tester,
        seed: (db) => db
            .into(db.syncStates)
            .insert(
              const SyncStatesCompanion(
                feed: Value('sections'),
                lastError: Value('server (500)'),
              ),
            ),
      );
      expect(find.byKey(const ValueKey('state-error')), findsOneWidget);
    });

    testWidgets('no permission', (tester) async {
      await pumpTeacher(
        tester,
        seed: (db) => current(db, denied: {'students'}),
      );
      expect(find.byKey(const ValueKey('state-noPermission')), findsOneWidget);
    });
  });

  test('a queued mark reads back from its outbox entry', () {
    final entry = OutboxEntry(
      id: 3,
      kind: AttendanceMarkHandler.kindName,
      entity: 'attendance:asha:$today:day',
      idempotencyKey: 'k',
      payload:
          '{"studentId":"asha","date":"$today","state":"late","note":"Bus"}',
      clientTs: '2026-10-22T03:00:00.000Z',
      createdAt: DateTime(2026),
      updatedAt: DateTime(2026),
      state: OutboxState.pending,
      attempts: 0,
      solo: false,
    );
    final q = QueuedMark.of(entry)!;
    expect(
      (q.studentId, q.state, q.note, q.waiting),
      ('asha', MarkState.late, 'Bus', true),
    );
    expect(QueuedMark.of(entry.copyWith(kind: 'chat.send')), isNull);
    expect(OutboxOutcome.accepted.verdict, OutboxVerdict.accepted);
  });
}

class _OnePeriod implements TeacherTimetable {
  @override
  Future<List<TeacherPeriod>?> periodsOn(String date) async => const [
    TeacherPeriod(
      periodId: 'p2',
      name: 'Period 2',
      startsAt: '08:45',
      endsAt: '09:25',
      sectionId: 'sec-a',
      sectionLabel: 'Grade 8-A',
      subjectName: 'Mathematics',
    ),
  ];
}
