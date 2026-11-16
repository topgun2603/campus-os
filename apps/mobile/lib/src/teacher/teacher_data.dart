import 'dart:async';
import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:drift/drift.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/local_reads.dart';
import 'package:campus_os_mobile_core/sync/outbox_handlers.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'school_week.dart';

// The teacher app's reads (S3-MOB-08). Everything here comes from the
// phone's mirror of the change feed (S3-MOB-02) and from the outbox
// (S3-MOB-04), so all of it works in a corridor with no signal. Nothing here
// asks the API: the register, the roster and the student profile are what
// the feed already put on the phone, narrowed by the server to this person's
// reach and field mask.

/// A register state, as the API spells it (`AttendanceMarkInput.state`).
enum MarkState {
  present,
  absent,
  late;

  /// The state a stored mark or an outbox payload names, or null for one this
  /// build does not know - shown as unmarked rather than guessed at.
  static MarkState? parse(String? wire) => switch (wire) {
    'present' => MarkState.present,
    'absent' => MarkState.absent,
    'late' => MarkState.late,
    _ => null,
  };

  /// In the room: present or late. What an attendance rate counts.
  bool get attended => this != MarkState.absent;
}

/// `yyyy-mm-dd` for [d]'s calendar day. A register is for a day, and a day
/// has no time zone: the phone's own date is the one the teacher means.
String dayOf(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-'
    '${d.month.toString().padLeft(2, '0')}-'
    '${d.day.toString().padLeft(2, '0')}';

/// The calendar day a `yyyy-mm-dd` names, at local midnight.
DateTime parseDay(String day) {
  final p = day.split('-').map(int.parse).toList();
  return DateTime(p[0], p[1], p[2]);
}

/// Today, by the phone's clock. A provider so a screen that stays open past
/// midnight can be told, and so a test can fix the day.
final teacherTodayProvider = Provider<String>((ref) => dayOf(clock.now()));

/// The hour, by the phone's clock: what the Class tab's greeting follows. A
/// provider so a test can fix the time of day.
final teacherHourProvider = Provider<int>((ref) => clock.now().hour);

/// Who the signed-in teacher is, as the section rows name class teachers
/// (`section.class_teacher_id` is an `app_user` id - the token's `sub`).
final teacherUserIdProvider = Provider<String?>(
  (ref) => ref.watch(localIdentityProvider)?.user,
);

// ------------------------------------------------------------------ sync

/// What the screens need to know about sync, in one place - and one seam
/// for tests.
class TeacherSyncView {
  const TeacherSyncView({
    this.offline = false,
    this.running = false,
    this.lastSuccessAt,
  });

  /// The last attempt never reached the server.
  final bool offline;
  final bool running;
  final DateTime? lastSuccessAt;
}

final teacherSyncProvider = Provider<TeacherSyncView>((ref) {
  final s = ref.watch(syncControllerProvider);
  return TeacherSyncView(
    offline: s.offline,
    running: s.running,
    lastSuccessAt: s.lastSuccessAt,
  );
});

/// The feeds a teacher screen is drawn from.
const rosterFeeds = {'classes', 'sections', 'students'};
const registerFeeds = {...rosterFeeds, 'attendance-marks'};

/// Whether the mirror can draw a screen yet, and if not, why not.
enum MirrorReadiness {
  /// Rows to show, or a table that is current and holds none (empty).
  ready,

  /// The first pull has not finished.
  loading,

  /// The first pull never reached the server.
  offline,

  /// The first pull reached the server and failed.
  error,

  /// The server said 403 for one of the feeds: this account may not read it.
  denied,
}

class MirrorStatus {
  const MirrorStatus(this.readiness, {this.savedAt, this.error});

  final MirrorReadiness readiness;

  /// When what is on the phone was last current - for "showing what was
  /// saved at 8:12".
  final DateTime? savedAt;

  /// The last error a feed recorded, for the error state.
  final String? error;
}

/// [feeds]' readiness, from their `sync_states` rows and the sync status.
///
/// [hasRows]: the screen has something to draw. Rows on the phone are always
/// drawn - offline or failing, what was saved is still true enough to read -
/// so only an empty mirror needs a state of its own.
MirrorStatus mirrorStatus(
  List<SyncStateRow> states,
  TeacherSyncView sync,
  Set<String> feeds, {
  required bool hasRows,
}) {
  final mine = [
    for (final s in states)
      if (feeds.contains(s.feed)) s,
  ];
  DateTime? savedAt = sync.lastSuccessAt;
  for (final s in mine) {
    final at = s.currentAt;
    if (at != null && (savedAt == null || at.isAfter(savedAt))) savedAt = at;
  }
  if (mine.any((s) => s.denied)) {
    return MirrorStatus(MirrorReadiness.denied, savedAt: savedAt);
  }
  if (hasRows) return MirrorStatus(MirrorReadiness.ready, savedAt: savedAt);
  final current =
      mine.length == feeds.length && mine.every((s) => s.currentAt != null);
  if (current) return MirrorStatus(MirrorReadiness.ready, savedAt: savedAt);
  if (sync.offline) {
    return MirrorStatus(MirrorReadiness.offline, savedAt: savedAt);
  }
  final error = mine.map((s) => s.lastError).whereType<String>().firstOrNull;
  if (error != null && !sync.running) {
    return MirrorStatus(MirrorReadiness.error, savedAt: savedAt, error: error);
  }
  return MirrorStatus(MirrorReadiness.loading, savedAt: savedAt);
}

final _syncStatesProvider = Provider<AsyncValue<List<SyncStateRow>>>(
  (ref) => ref.watch(syncStatesProvider),
);

// ---------------------------------------------------------------- mirror

/// Reads the teacher screens make that `LocalReads` does not: everything in
/// reach at once, for the home's insights and the class list's counts.
extension TeacherReads on LocalDatabase {
  /// Every enrolled student in reach, by name.
  Stream<List<LocalStudent>> watchEnrolled() => watchStudents();

  /// Every mark in reach between two days, inclusive.
  Stream<List<LocalAttendanceMark>> watchMarksBetween(String from, String to) =>
      (select(attendanceMarks)..where(
            (m) =>
                m.attendanceDate.isBiggerOrEqualValue(from) &
                m.attendanceDate.isSmallerOrEqualValue(to),
          ))
          .watch();
}

/// A section, with its class and what the teacher is to it.
class TeacherSection {
  const TeacherSection({
    required this.section,
    required this.className,
    required this.classOrdinal,
    required this.isClassTeacher,
  });

  final LocalSection section;
  final String? className;
  final int classOrdinal;

  /// This teacher is the section's class teacher - the register is theirs.
  final bool isClassTeacher;

  String get id => section.id;

  /// "Grade 8-A": the class and the section, as a register is called.
  String get label =>
      className == null ? section.name : '$className-${section.name}';
}

/// Every section in reach: the teacher's own (class teacher) first, then by
/// class and name. The feed sends a section when the teacher reaches a child
/// in it, so this is "my sections" without a second rule on the phone.
final teacherSectionsProvider =
    StreamProvider.autoDispose<List<TeacherSection>>((ref) {
      final db = ref.watch(localDatabaseProvider);
      if (db == null) return Stream.value(const []);
      final me = ref.watch(teacherUserIdProvider);
      return combineLatest(db.watchSections(), db.watchClasses(), (
        sections,
        cls,
      ) {
        final byId = {for (final c in cls) c.id: c};
        final list = [
          for (final s in sections)
            TeacherSection(
              section: s,
              className: byId[s.classId]?.name,
              classOrdinal: byId[s.classId]?.ordinal ?? 1 << 20,
              isClassTeacher: me != null && s.classTeacherId == me,
            ),
        ];
        list.sort((a, b) {
          if (a.isClassTeacher != b.isClassTeacher) {
            return a.isClassTeacher ? -1 : 1;
          }
          final byClass = a.classOrdinal.compareTo(b.classOrdinal);
          if (byClass != 0) return byClass;
          return a.label.compareTo(b.label);
        });
        return list;
      });
    });

/// The latest of two streams, combined, once both have spoken.
Stream<R> combineLatest<A, B, R>(
  Stream<A> a,
  Stream<B> b,
  R Function(A a, B b) combine,
) {
  late StreamController<R> out;
  StreamSubscription<A>? sa;
  StreamSubscription<B>? sb;
  A? lastA;
  B? lastB;
  var hasA = false, hasB = false;
  void emit() {
    if (hasA && hasB) out.add(combine(lastA as A, lastB as B));
  }

  out = StreamController<R>(
    onListen: () {
      sa = a.listen((v) {
        lastA = v;
        hasA = true;
        emit();
      }, onError: out.addError);
      sb = b.listen((v) {
        lastB = v;
        hasB = true;
        emit();
      }, onError: out.addError);
    },
    onCancel: () async {
      await sa?.cancel();
      await sb?.cancel();
    },
  );
  return out.stream;
}

/// One section's enrolled students, by name.
final rosterProvider = StreamProvider.autoDispose
    .family<List<LocalStudent>, String>((ref, sectionId) {
      final db = ref.watch(localDatabaseProvider);
      if (db == null) return Stream.value(const []);
      return db.watchStudents(sectionId: sectionId);
    });

/// Every enrolled student in reach.
final teacherStudentsProvider = StreamProvider.autoDispose<List<LocalStudent>>((
  ref,
) {
  final db = ref.watch(localDatabaseProvider);
  if (db == null) return Stream.value(const []);
  return db.watchEnrolled();
});

/// One student, whatever their status (a withdrawn child's profile still
/// opens). Null when the phone does not hold them: never sent, or gone out
/// of reach.
final teacherStudentProvider = StreamProvider.autoDispose
    .family<LocalStudent?, String>((ref, id) {
      final db = ref.watch(localDatabaseProvider);
      if (db == null) return Stream.value(null);
      return db.watchStudent(id);
    });

/// One student's marks, newest first.
final studentMarksProvider = StreamProvider.autoDispose
    .family<List<LocalAttendanceMark>, String>((ref, id) {
      final db = ref.watch(localDatabaseProvider);
      if (db == null) return Stream.value(const []);
      return db.watchMarksForStudent(id);
    });

/// How far back the home and the class list look: six weeks covers "this
/// week against last week" and a run of absences.
const historyDays = 42;

/// Every mark in reach for the last [historyDays] days, today included.
final recentMarksProvider =
    StreamProvider.autoDispose<List<LocalAttendanceMark>>((ref) {
      final db = ref.watch(localDatabaseProvider);
      if (db == null) return Stream.value(const []);
      final today = ref.watch(teacherTodayProvider);
      final from = dayOf(
        parseDay(today).subtract(const Duration(days: historyDays)),
      );
      return db.watchMarksBetween(from, today);
    });

/// The mirror's readiness for [feeds], given whether the screen has rows.
MirrorStatus readMirror(Ref ref, Set<String> feeds, {required bool hasRows}) {
  final states = ref.watch(_syncStatesProvider).value ?? const [];
  return mirrorStatus(
    states,
    ref.watch(teacherSyncProvider),
    feeds,
    hasRows: hasRows,
  );
}

/// The same, for a widget.
MirrorStatus watchMirror(
  WidgetRef ref,
  Set<String> feeds, {
  required bool hasRows,
}) {
  final states = ref.watch(_syncStatesProvider).value ?? const [];
  return mirrorStatus(
    states,
    ref.watch(teacherSyncProvider),
    feeds,
    hasRows: hasRows,
  );
}

// ---------------------------------------------------------------- outbox

/// A register mark made on this phone and not yet settled with the server.
class QueuedMark {
  const QueuedMark({
    required this.entryId,
    required this.studentId,
    required this.date,
    required this.periodId,
    required this.state,
    required this.note,
    required this.status,
    this.reason,
  });

  final int entryId;
  final String studentId;
  final String date;
  final String? periodId;
  final MarkState? state;
  final String? note;

  /// pending or sending (waiting), failed, or conflict.
  final OutboxState status;

  /// Why it failed or conflicted, as the outbox recorded it.
  final String? reason;

  bool get waiting =>
      status == OutboxState.pending || status == OutboxState.sending;

  static QueuedMark? of(OutboxEntry e) {
    if (e.kind != AttendanceMarkHandler.kindName) return null;
    final Map<String, Object?> p;
    try {
      p = (jsonDecode(e.payload) as Map).cast<String, Object?>();
    } on Object {
      return null;
    }
    final student = p['studentId'];
    final date = p['date'];
    if (student is! String || date is! String) return null;
    return QueuedMark(
      entryId: e.id,
      studentId: student,
      date: date,
      periodId: p['periodId'] as String?,
      state: MarkState.parse(p['state'] as String?),
      note: p['note'] as String?,
      status: e.state,
      reason: e.lastError,
    );
  }
}

/// Every register mark the outbox holds - waiting, failed or in conflict -
/// oldest first. What the register draws over the server's rows.
final queuedMarksProvider = Provider.autoDispose<AsyncValue<List<QueuedMark>>>((
  ref,
) {
  final unsent = ref.watch(
    outboxUnsentProvider(AttendanceMarkHandler.kindName),
  );
  final attention = ref.watch(outboxAttentionProvider);
  if (unsent is AsyncError) {
    return AsyncError(unsent.error!, unsent.stackTrace ?? StackTrace.empty);
  }
  final a = unsent.value;
  final b = attention.value;
  if (a == null || b == null) return const AsyncLoading();
  final byId = <int, OutboxEntry>{
    for (final e in a) e.id: e,
    for (final e in b) e.id: e,
  };
  final ids = byId.keys.toList()..sort();
  return AsyncData([for (final id in ids) ?QueuedMark.of(byId[id]!)]);
});

// -------------------------------------------------------------- register

/// Which register: a section, a day, and a period (null: the day itself,
/// which is what schools mark until the timetable exists - the API's rule).
typedef RegisterKey = ({String sectionId, String date, String? periodId});

/// One child's line in the register.
class RegisterLine {
  const RegisterLine({required this.student, this.server, this.queued});

  final LocalStudent student;

  /// The mark the server holds, as last pulled.
  final LocalAttendanceMark? server;

  /// The latest change to this cell on the phone that the server has not
  /// settled - waiting, failed, or in conflict.
  final QueuedMark? queued;

  MarkState? get serverState => MarkState.parse(server?.state);

  /// What the register shows before the teacher touches it: what is waiting
  /// to send, else what the server holds, else nothing (unmarked).
  MarkState? get recorded {
    final q = queued;
    if (q != null && q.status != OutboxState.conflict && q.state != null) {
      return q.state;
    }
    return serverState;
  }

  String? get recordedNote {
    final q = queued;
    if (q != null && q.status != OutboxState.conflict && q.note != null) {
      return q.note;
    }
    return server?.note;
  }

  /// A machine said so (a bus boarding, a gate reader) and no teacher has
  /// yet. The teacher's register outranks it.
  bool get byMachine =>
      server != null && server!.source != 'teacher' && queued == null;
}

class RegisterView {
  const RegisterView({required this.lines});

  final List<RegisterLine> lines;

  int get size => lines.length;

  /// Every child has a mark, on the server or on its way.
  bool get taken =>
      lines.isNotEmpty &&
      lines.every((l) => l.recorded != null && !l.byMachine);

  /// Some marks exist but not for everybody.
  bool get started => lines.any((l) => l.recorded != null);

  int get waiting => lines.where((l) => l.queued?.waiting ?? false).length;
  int get failed =>
      lines.where((l) => l.queued?.status == OutboxState.failed).length;
  int get conflicts =>
      lines.where((l) => l.queued?.status == OutboxState.conflict).length;

  /// When the server last changed a mark here.
  DateTime? get savedAt {
    DateTime? at;
    for (final l in lines) {
      final s = l.server?.updatedAt;
      final d = s == null ? null : DateTime.tryParse(s);
      if (d != null && (at == null || d.isAfter(at))) at = d;
    }
    return at;
  }
}

/// The marks of one section on one day, as the server holds them.
final sectionMarksProvider = StreamProvider.autoDispose
    .family<List<LocalAttendanceMark>, ({String sectionId, String date})>((
      ref,
      key,
    ) {
      final db = ref.watch(localDatabaseProvider);
      if (db == null) return Stream.value(const []);
      return db.watchMarksForSection(key.sectionId, key.date);
    });

/// One register: the roster, the server's marks, and the outbox's, joined.
final registerProvider = Provider.autoDispose
    .family<AsyncValue<RegisterView>, RegisterKey>((ref, key) {
      final roster = ref.watch(rosterProvider(key.sectionId));
      final marks = ref.watch(
        sectionMarksProvider((sectionId: key.sectionId, date: key.date)),
      );
      final queued = ref.watch(queuedMarksProvider);
      for (final v in [roster, marks, queued]) {
        if (v is AsyncError) {
          return AsyncError(v.error!, v.stackTrace ?? StackTrace.empty);
        }
      }
      final students = roster.value;
      final held = marks.value;
      final waiting = queued.value;
      if (students == null || held == null || waiting == null) {
        return const AsyncLoading();
      }
      final server = {
        for (final m in held)
          if (m.periodId == key.periodId) m.studentId: m,
      };
      final mine = <String, QueuedMark>{};
      for (final q in waiting) {
        if (q.date == key.date && q.periodId == key.periodId) {
          // Oldest first: the last one for a cell is the latest change.
          mine[q.studentId] = q;
        }
      }
      return AsyncData(
        RegisterView(
          lines: [
            for (final s in students)
              RegisterLine(
                student: s,
                server: server[s.id],
                queued: mine[s.id],
              ),
          ],
        ),
      );
    });

// --------------------------------------------------------------- history

/// Day-level marks only: a period's mark is a lesson, not the day.
Iterable<LocalAttendanceMark> dayMarks(Iterable<LocalAttendanceMark> marks) =>
    marks.where((m) => m.periodId == null);

/// The share of marked children who were in the room, or null with no marks.
double? attendedShare(Iterable<LocalAttendanceMark> marks) {
  var marked = 0, attended = 0;
  for (final m in marks) {
    final s = MarkState.parse(m.state);
    if (s == null) continue;
    marked++;
    if (s.attended) attended++;
  }
  return marked == 0 ? null : attended / marked;
}

/// A child who has been absent for the last [days] school days they were
/// marked, the most recent within the last week.
class AbsenceRun {
  const AbsenceRun({
    required this.student,
    required this.days,
    required this.since,
    this.lastPresent,
  });

  final LocalStudent student;
  final int days;

  /// The first day of the run.
  final String since;

  /// The last day they were in the room, if the phone knows it.
  final String? lastPresent;
}

/// Runs of absence of at least [minimum] school days among [students].
///
/// A run is counted over the campus's real school days ([weeks]: its weekly
/// off days and holidays), newest first. A holiday in the middle neither
/// breaks nor adds to it; a school day with no register, or a child marked in
/// the room, ends it. Today, if its register is not taken yet, is not a gap.
List<AbsenceRun> absenceRuns(
  List<LocalStudent> students,
  List<LocalAttendanceMark> marks, {
  required String today,
  SchoolWeeks weeks = const SchoolWeeks.none(),
  int minimum = 3,
}) {
  final byStudent = <String, Map<String, LocalAttendanceMark>>{};
  for (final m in dayMarks(marks)) {
    (byStudent[m.studentId] ??= {})[m.attendanceDate] = m;
  }
  final recent = dayOf(parseDay(today).subtract(const Duration(days: 7)));
  final floor = dayOf(
    parseDay(today).subtract(const Duration(days: historyDays)),
  );
  final runs = <AbsenceRun>[];
  for (final s in students) {
    final mine = byStudent[s.id];
    if (mine == null || mine.isEmpty) continue;
    final week = weeks.forBranch(s.branchId);
    // Without the campus's own calendar a day that carries a register is
    // open: the register is the proof, and nothing is guessed beyond it.
    bool open(String day) =>
        week.isSchoolDay(day) || (!week.known && mine.containsKey(day));
    var run = 0;
    String? since;
    String? newest;
    var d = parseDay(today);
    while (dayOf(d).compareTo(floor) >= 0) {
      final key = dayOf(d);
      d = DateTime(d.year, d.month, d.day - 1);
      if (!open(key)) continue;
      final m = mine[key];
      if (m == null) {
        if (key == today) continue;
        break;
      }
      if (m.state != 'absent') break;
      run++;
      since = key;
      newest ??= key;
    }
    if (run < minimum || newest!.compareTo(recent) < 0) continue;
    String? lastPresent;
    for (final k in (mine.keys.toList()..sort((a, b) => b.compareTo(a)))) {
      if (k.compareTo(since!) < 0 && mine[k]!.state != 'absent') {
        lastPresent = k;
        break;
      }
    }
    runs.add(
      AbsenceRun(
        student: s,
        days: run,
        since: since!,
        lastPresent: lastPresent,
      ),
    );
  }
  runs.sort((a, b) => b.days.compareTo(a.days));
  return runs;
}

/// The school days in [marks] before [today], newest first: a day somebody
/// took a register that the campus's calendar says it was open. A register
/// on a holiday or an off day is left out of the trend; with no calendar
/// ([week] not known) any registered day counts.
List<String> schoolDaysBefore(
  Iterable<LocalAttendanceMark> marks,
  String today, {
  SchoolWeek week = const SchoolWeek.assumed(),
}) {
  final days = {
    for (final m in dayMarks(marks))
      if (m.attendanceDate.compareTo(today) < 0 &&
          (!week.known || week.isSchoolDay(m.attendanceDate)))
        m.attendanceDate,
  }.toList()..sort((a, b) => b.compareTo(a));
  return days;
}
