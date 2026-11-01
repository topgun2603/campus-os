import 'dart:async';

import 'package:drift/drift.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:ai_school_mobile_core/sync/local_database.dart';
import 'package:ai_school_mobile_core/sync/local_first.dart';
import 'package:ai_school_mobile_core/sync/sync_providers.dart';
import 'student_failure.dart';
import 'student_gateway.dart';
import 'student_models.dart';

/// Where the student app's timetable and results come from (S3-MOB-27): the
/// phone's mirrors of the change feed, dressed with what the API last said.
/// A seam so a widget test can hand them in without a database.
abstract interface class StudentSource {
  /// The pupil's section's week as the phone holds it.
  Stream<StudentWeek> week(StudentSelf me);

  /// Every published result of the pupil's.
  Stream<StudentResults> results(StudentSelf me);
}

class MirrorStudentSource implements StudentSource {
  MirrorStudentSource(this.ref);

  final Ref ref;

  StudentFailure _miss(MirrorMiss miss) => StudentFailure(switch (miss) {
    MirrorMiss.denied => StudentFailureKind.forbidden,
    MirrorMiss.offline => StudentFailureKind.offline,
    MirrorMiss.failed => StudentFailureKind.server,
  });

  // ------------------------------------------------------------ the week

  /// The bell schedule and the names the entries only point at by id. The
  /// entries are the truth of which lessons exist; this is only their label,
  /// kept from the last time the API answered.
  static String weekKey(String studentId) => 'student.week.$studentId';

  @override
  Stream<StudentWeek> week(StudentSelf me) {
    final db = ref.watch(localDatabaseProvider);
    if (db == null) return const Stream.empty();
    final offline = ref.watch(syncControllerProvider.select((s) => s.offline));
    // Dressing is fetched in the background on every open and kept; the
    // screen never waits on it when it already has a copy.
    final tried = _dressWeek(db, me);
    return watchMirror<StudentWeek, _WeekRead>(
      db,
      feeds: const [timetableFeed],
      offline: offline,
      tables: [db.timetableEntries, db.students, db.readCaches],
      read: () => _readWeek(db, me),
      isEmpty: (r) => r.entries.isEmpty,
      miss: _miss,
      build: (r, _) async {
        final dress = r.dress;
        if (r.entries.isEmpty) {
          return StudentWeek(
            periods: dress?.periods ?? const [],
            lessons: const [],
          );
        }
        if (dress == null) {
          // Entries but no bell schedule: wait for the API, or say why not.
          final failure = await tried;
          if (failure != null) throw failure;
          return null;
        }
        return StudentWeek(
          periods: dress.periods,
          lessons: [
            for (final e in r.entries)
              if (dress.periods.any((p) => p.id == e.periodId))
                TimetableLesson(
                  periodId: e.periodId,
                  weekday: e.dayOfWeek,
                  subjectName: dress.label(e)?.subject,
                  teacherName: dress.label(e)?.teacher,
                  room: e.room ?? dress.label(e)?.room,
                ),
          ],
        );
      },
    );
  }

  Future<_WeekRead> _readWeek(LocalDatabase db, StudentSelf me) async {
    final rows =
        await (db.select(db.timetableEntries).join([
              innerJoin(
                db.students,
                db.students.sectionId.equalsExp(db.timetableEntries.sectionId),
              ),
            ])..where(db.students.id.equals(me.id)))
            .map((r) => r.readTable(db.timetableEntries))
            .get();
    final cached = await db.readCached(weekKey(me.id));
    return _WeekRead(rows, _WeekDress.from(cached?.json));
  }

  /// Asks the API for the week and keeps its labels. Null when it did; the
  /// failure when it did not.
  Future<StudentFailure?> _dressWeek(LocalDatabase db, StudentSelf me) async {
    try {
      final week = await ref.read(studentGatewayProvider).week(me);
      await db.writeCached(weekKey(me.id), _WeekDress.encode(week));
      return null;
    } on Object catch (error) {
      return StudentFailure.of(error);
    }
  }

  // --------------------------------------------------------- the results

  /// What a result row from the feed does not carry: the note on a grade and
  /// the scale it was read from. Optional: without it a result shows its
  /// marks and grade, and the legend of what grades mean waits.
  static String resultsKey(String studentId) => 'student.results.$studentId';

  @override
  Stream<StudentResults> results(StudentSelf me) {
    final db = ref.watch(localDatabaseProvider);
    if (db == null) return const Stream.empty();
    final offline = ref.watch(syncControllerProvider.select((s) => s.offline));
    unawaited(_dressResults(db, me));
    return watchMirror<StudentResults, _ResultsRead>(
      db,
      feeds: const [examResultsFeed],
      offline: offline,
      tables: [db.examResults, db.readCaches],
      read: () async {
        final rows =
            await (db.select(db.examResults)
                  ..where((r) => r.studentId.equals(me.id))
                  ..orderBy([(r) => OrderingTerm(expression: r.publishedAt)]))
                .get();
        final cached = await db.readCached(resultsKey(me.id));
        final extras = cached?.json;
        return _ResultsRead(rows, extras is Map ? extras : const {});
      },
      isEmpty: (r) => r.rows.isEmpty,
      miss: _miss,
      build: (r, _) => StudentResults([
        for (final row in r.rows)
          _result(row, r.extras['${row.examId}|${row.subjectId}']),
      ]),
    );
  }

  static SubjectResult _result(LocalExamResult r, Object? extra) {
    final x = extra is Map ? extra : const {};
    return SubjectResult(
      examId: r.examId,
      examName: r.examName,
      academicYear: r.academicYear,
      subjectId: r.subjectId,
      subjectName: r.subjectName,
      marks: r.marks,
      totalMarks: r.totalMarks,
      percentage: r.percentage,
      absent: r.absent,
      grade: r.grade,
      gradePoint: r.gradePoint,
      gradeRemark: x['gradeRemark'] as String?,
      gradeNote: x['gradeNote'] as String?,
      passed: r.passed,
      remark: r.remark,
      scaleId: x['scaleId'] as String?,
      publishedAt:
          DateTime.tryParse(r.publishedAt) ??
          DateTime.fromMillisecondsSinceEpoch(0),
    );
  }

  Future<void> _dressResults(LocalDatabase db, StudentSelf me) async {
    try {
      final rows = await ref.read(studentGatewayProvider).results(me.id);
      await db.writeCached(resultsKey(me.id), {
        for (final r in rows)
          '${r.examId}|${r.subjectId}': {
            'gradeRemark': r.gradeRemark,
            'gradeNote': r.gradeNote,
            'scaleId': r.scaleId,
          },
      });
    } on Object {
      // Optional dressing: the mirror stands without it.
    }
  }
}

class _WeekRead {
  const _WeekRead(this.entries, this.dress);

  final List<LocalTimetableEntry> entries;
  final _WeekDress? dress;
}

class _Label {
  const _Label(this.subject, this.teacher, this.room);

  final String? subject;
  final String? teacher;
  final String? room;
}

class _WeekDress {
  const _WeekDress(this.periods, this.labels);

  final List<SchoolPeriod> periods;

  /// By `weekday:periodId`.
  final Map<String, _Label> labels;

  _Label? label(LocalTimetableEntry e) =>
      labels['${e.dayOfWeek}:${e.periodId}'];

  static Object encode(StudentWeek week) => {
    'periods': [
      for (final p in week.periods)
        {
          'id': p.id,
          'ordinal': p.ordinal,
          'name': p.name,
          'startsAt': p.startsAt,
          'endsAt': p.endsAt,
          'kind': p.kind.name,
        },
    ],
    'labels': {
      for (final l in week.lessons)
        '${l.weekday}:${l.periodId}': {
          'subject': l.subjectName,
          'teacher': l.teacherName,
          'room': l.room,
        },
    },
  };

  static _WeekDress? from(Object? json) {
    if (json is! Map) return null;
    final periods = json['periods'];
    final labels = json['labels'];
    if (periods is! List || labels is! Map) return null;
    try {
      return _WeekDress(
        [
          for (final p in periods)
            SchoolPeriod(
              id: (p as Map)['id'] as String,
              ordinal: (p['ordinal'] as num).toInt(),
              name: p['name'] as String,
              startsAt: (p['startsAt'] as num).toInt(),
              endsAt: (p['endsAt'] as num).toInt(),
              kind:
                  PeriodKind.values.asNameMap()[p['kind']] ?? PeriodKind.other,
            ),
        ],
        {
          for (final e in labels.entries)
            e.key as String: _Label(
              (e.value as Map)['subject'] as String?,
              e.value['teacher'] as String?,
              e.value['room'] as String?,
            ),
        },
      );
    } on Object {
      // A cache written by some other build: as if there were none.
      return null;
    }
  }
}

class _ResultsRead {
  const _ResultsRead(this.rows, this.extras);

  final List<LocalExamResult> rows;
  final Map<Object?, Object?> extras;
}

final studentSourceProvider = Provider.autoDispose<StudentSource>(
  MirrorStudentSource.new,
);
