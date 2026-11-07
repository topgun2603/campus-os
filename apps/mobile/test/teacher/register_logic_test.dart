import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile/src/teacher/register_controller.dart';
import 'package:campus_os_mobile/src/teacher/teacher_data.dart';
import 'package:flutter_test/flutter_test.dart';

import 'teacher_support.dart';

/// The register's rules, without a screen: what a submit sends, when the
/// mirror can draw, and what Today calls a run of absences.
void main() {
  final asha = student('asha', 'Asha Menon');
  final bilal = student('bilal', 'Bilal Khan');

  QueuedMark queued(
    String studentId,
    String state, {
    OutboxState status = OutboxState.pending,
    String? note,
  }) => QueuedMark(
    entryId: 1,
    studentId: studentId,
    date: today,
    periodId: null,
    state: MarkState.parse(state),
    note: note,
    status: status,
  );

  List<({String studentId, MarkState state, String? note})> send(
    List<RegisterLine> lines, [
    Map<String, DraftMark> changes = const {},
  ]) => RegisterDraftController.toSend(RegisterView(lines: lines), changes);

  group('what a submit sends', () {
    test('an untouched new register: everybody, present', () {
      expect(
        send([RegisterLine(student: asha), RegisterLine(student: bilal)]),
        [
          (studentId: 'asha', state: MarkState.present, note: null),
          (studentId: 'bilal', state: MarkState.present, note: null),
        ],
      );
    });

    test('a register the teacher already took: nothing, until a change', () {
      final lines = [
        RegisterLine(student: asha, server: mark('asha', today, 'present')),
        RegisterLine(student: bilal, server: mark('bilal', today, 'absent')),
      ];
      expect(send(lines), isEmpty);
      expect(
        send(lines, {'bilal': const DraftMark(state: MarkState.present)}),
        [(studentId: 'bilal', state: MarkState.present, note: null)],
      );
    });

    test('a change back to what is recorded sends nothing', () {
      final lines = [
        RegisterLine(student: asha, server: mark('asha', today, 'absent')),
      ];
      expect(
        send(lines, {'asha': const DraftMark(state: MarkState.absent)}),
        isEmpty,
      );
    });

    test("a machine's mark is confirmed as the teacher's", () {
      final lines = [
        RegisterLine(
          student: asha,
          server: mark('asha', today, 'present', source: 'bus'),
        ),
        RegisterLine(
          student: bilal,
          server: mark('bilal', today, 'present', source: 'rfid'),
        ),
      ];
      expect(send(lines).map((m) => m.studentId), ['asha', 'bilal']);
      expect(send(lines).every((m) => m.state == MarkState.present), isTrue);
    });

    test('a mark already waiting in the outbox is not queued twice', () {
      final lines = [
        RegisterLine(student: asha, queued: queued('asha', 'late')),
      ];
      expect(send(lines), isEmpty);
      // The register shows the waiting mark, not the default.
      expect(effectiveState(lines.single, null), MarkState.late);
    });

    test('a failed mark the teacher touches again is sent again', () {
      final lines = [
        RegisterLine(
          student: asha,
          queued: queued('asha', 'absent', status: OutboxState.failed),
        ),
      ];
      expect(send(lines), isEmpty);
      expect(send(lines, {'asha': const DraftMark(state: MarkState.absent)}), [
        (studentId: 'asha', state: MarkState.absent, note: null),
      ]);
    });

    test('a conflict shows the server\'s mark, not the one refused', () {
      final line = RegisterLine(
        student: asha,
        server: mark('asha', today, 'present'),
        queued: queued('asha', 'absent', status: OutboxState.conflict),
      );
      expect(line.recorded, MarkState.present);
    });

    test('a remark goes only when the teacher typed one', () {
      final lines = [
        RegisterLine(
          student: asha,
          server: mark('asha', today, 'absent', note: 'Fever'),
        ),
      ];
      // The same remark: nothing to send.
      expect(send(lines, {'asha': const DraftMark(note: 'Fever')}), isEmpty);
      expect(send(lines, {'asha': const DraftMark(note: 'Fever, 2 days')}), [
        (studentId: 'asha', state: MarkState.absent, note: 'Fever, 2 days'),
      ]);
      // A state change alone leaves the remark on file alone (no note sent).
      expect(send(lines, {'asha': const DraftMark(state: MarkState.late)}), [
        (studentId: 'asha', state: MarkState.late, note: null),
      ]);
    });
  });

  group('the register at a glance', () {
    test('taken means every child is marked, by a teacher or on the way', () {
      expect(
        RegisterView(
          lines: [
            RegisterLine(student: asha, server: mark('asha', today, 'present')),
            RegisterLine(student: bilal, queued: queued('bilal', 'absent')),
          ],
        ).taken,
        isTrue,
      );
      expect(
        RegisterView(
          lines: [
            RegisterLine(
              student: asha,
              server: mark('asha', today, 'present', source: 'bus'),
            ),
          ],
        ).taken,
        isFalse,
      );
      expect(const RegisterView(lines: []).taken, isFalse);
    });

    test('counts what is waiting, failed and in conflict', () {
      final view = RegisterView(
        lines: [
          RegisterLine(student: asha, queued: queued('asha', 'present')),
          RegisterLine(
            student: bilal,
            queued: queued('bilal', 'absent', status: OutboxState.failed),
          ),
        ],
      );
      expect((view.waiting, view.failed, view.conflicts), (1, 1, 0));
    });
  });

  group('whether the mirror can draw', () {
    SyncStateRow state(
      String feed, {
      bool current = true,
      bool denied = false,
      String? error,
    }) => SyncStateRow(
      feed: feed,
      epoch: 1,
      resetting: false,
      denied: denied,
      currentAt: current ? DateTime.utc(2026, 10, 22, 3) : null,
      lastError: error,
    );

    MirrorReadiness readiness(
      List<SyncStateRow> states, {
      bool rows = false,
      TeacherSyncView sync = const TeacherSyncView(),
    }) => mirrorStatus(states, sync, registerFeeds, hasRows: rows).readiness;

    final all = [for (final f in registerFeeds) state(f)];

    test('rows on the phone are drawn, offline or not', () {
      expect(
        readiness(
          const [],
          rows: true,
          sync: const TeacherSyncView(offline: true),
        ),
        MirrorReadiness.ready,
      );
    });

    test('every feed current and nothing in it: ready (the empty state)', () {
      expect(readiness(all), MirrorReadiness.ready);
    });

    test('a feed never current: loading, offline or error', () {
      expect(readiness(const []), MirrorReadiness.loading);
      expect(
        readiness(const [], sync: const TeacherSyncView(offline: true)),
        MirrorReadiness.offline,
      );
      expect(
        readiness([state('students', current: false, error: 'server (503)')]),
        MirrorReadiness.error,
      );
      expect(
        readiness([
          state('students', current: false, error: 'server (503)'),
        ], sync: const TeacherSyncView(running: true)),
        MirrorReadiness.loading,
      );
    });

    test('a 403 on any feed is no permission, whatever else is there', () {
      expect(
        readiness([
          ...all.where((s) => s.feed != 'attendance-marks'),
          state('attendance-marks', denied: true),
        ], rows: true),
        MirrorReadiness.denied,
      );
    });
  });

  group('history', () {
    test('a run of absences: the latest days, unbroken, three or more', () {
      final marks = [
        mark('asha', '2026-10-16', 'present'),
        mark('asha', '2026-10-19', 'absent'),
        mark('asha', '2026-10-20', 'absent'),
        mark('asha', '2026-10-21', 'absent'),
        mark('bilal', '2026-10-19', 'absent'),
        mark('bilal', '2026-10-20', 'absent'),
        mark('bilal', '2026-10-21', 'present'),
      ];
      final runs = absenceRuns([asha, bilal], marks, today: today);
      expect(runs, hasLength(1));
      expect(runs.single.student.id, 'asha');
      expect(runs.single.days, 3);
      expect(runs.single.since, '2026-10-19');
      expect(runs.single.lastPresent, '2026-10-16');
    });

    test('an old run is history, not an alert', () {
      final marks = [
        for (final d in ['2026-09-01', '2026-09-02', '2026-09-03'])
          mark('asha', d, 'absent'),
      ];
      expect(absenceRuns([asha], marks, today: today), isEmpty);
    });

    test('school days are the days somebody took a register, newest first', () {
      final marks = [
        mark('asha', '2026-10-19', 'present'),
        mark('bilal', '2026-10-19', 'present'),
        mark('asha', '2026-10-21', 'absent'),
        mark('asha', today, 'present'),
      ];
      expect(schoolDaysBefore(marks, today), ['2026-10-21', '2026-10-19']);
      expect(attendedShare(marks), 0.75);
      expect(attendedShare(const []), isNull);
    });

    test('late is in the room', () {
      expect(MarkState.late.attended, isTrue);
      expect(MarkState.absent.attended, isFalse);
      expect(MarkState.parse('excused'), isNull);
    });

    test('days are calendar days', () {
      expect(dayOf(DateTime(2026, 1, 5, 23, 59)), '2026-01-05');
      expect(parseDay('2026-10-22'), DateTime(2026, 10, 22));
    });
  });
}
