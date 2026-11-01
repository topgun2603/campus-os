import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:ai_school_mobile_core/sync/local_database.dart';
import 'package:ai_school_mobile_core/sync/local_first.dart';
import 'package:ai_school_mobile_core/sync/sync_providers.dart';
import 'package:ai_school_mobile_core/parent/parent_failure.dart';
import 'parent_gateway.dart';
import 'parent_models.dart';

/// Where a child's published results come from (S3-MOB-27): the phone's own
/// copy of the exam-results feed, dressed with the grade notes the API adds.
/// A seam so a widget test can hand them in without a database.
abstract interface class ParentResultsSource {
  /// [studentId]'s report cards, oldest exam first, as they change.
  Stream<List<ExamReport>> results(String studentId);
}

class MirrorParentResultsSource implements ParentResultsSource {
  MirrorParentResultsSource(this.ref);

  final Ref ref;

  /// What a result row from the feed does not carry: the note on a grade and
  /// the name of its scale. Optional: without it a result shows its marks
  /// and grade.
  static String key(String studentId) => 'parent.results.$studentId';

  @override
  Stream<List<ExamReport>> results(String studentId) {
    final db = ref.watch(localDatabaseProvider);
    if (db == null) return const Stream.empty();
    final offline = ref.watch(syncControllerProvider.select((s) => s.offline));
    unawaited(_dress(db, studentId));
    return watchMirror<List<ExamReport>, _Read>(
      db,
      feeds: const [examResultsFeed],
      offline: offline,
      tables: [db.examResults, db.readCaches],
      read: () async {
        final rows = await (db.select(
          db.examResults,
        )..where((r) => r.studentId.equals(studentId))).get();
        final cached = (await db.readCached(key(studentId)))?.json;
        return _Read(rows, cached is Map ? cached : const {});
      },
      isEmpty: (r) => r.rows.isEmpty,
      miss: (miss) => ParentFailure(switch (miss) {
        MirrorMiss.denied => ParentFailureKind.forbidden,
        MirrorMiss.offline => ParentFailureKind.offline,
        MirrorMiss.failed => ParentFailureKind.server,
      }),
      build: (r, _) => reportsOf([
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
      grade: r.grade,
      gradeRemark: x['gradeRemark'] as String?,
      gradeNote: x['gradeNote'] as String?,
      passed: r.passed,
      absent: r.absent,
      remark: r.remark,
      publishedAt:
          DateTime.tryParse(r.publishedAt)?.toLocal() ??
          DateTime.fromMillisecondsSinceEpoch(0),
      signedOffBy: r.signedOffBy,
      scaleName: x['scaleName'] as String?,
    );
  }

  Future<void> _dress(LocalDatabase db, String studentId) async {
    try {
      final rows = await ref.read(parentGatewayProvider).results(studentId);
      await db.writeCached(key(studentId), {
        for (final r in rows)
          '${r.examId}|${r.subjectId}': {
            'gradeRemark': r.gradeRemark,
            'gradeNote': r.gradeNote,
            'scaleName': r.scaleName,
          },
      });
    } on Object {
      // Optional dressing: the mirror stands without it.
    }
  }
}

class _Read {
  const _Read(this.rows, this.extras);

  final List<LocalExamResult> rows;
  final Map<Object?, Object?> extras;
}

final parentResultsSourceProvider = Provider.autoDispose<ParentResultsSource>(
  MirrorParentResultsSource.new,
);
