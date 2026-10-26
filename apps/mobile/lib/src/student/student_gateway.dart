import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import 'student_failure.dart';
import 'student_models.dart';

/// Where the student app's Today, Class, Timetable and Results read from,
/// behind an interface a test can fake. Every method throws
/// [StudentFailure] and nothing else.
///
/// What a pupil's login may read today (S3-API-15's preset: smart_lms R and
/// learning_progress W, scoped to their own record) decides what is real:
///
/// * [me] - GET /v1/me/student. Real.
/// * [results], [gradingScale] - GET /v1/exams/results and
///   /v1/settings/grading-scales/{id}. Real routes, and both answer a pupil
///   403 until the school grants exams_grading R on the pupil role (a cell in
///   authz/default-matrix.json; the results route already reaches
///   `own_record`). The screens show that as no-permission, not as an error.
/// * [week] - the timetable. GET /v1/timetable (S3-API-01) needs
///   student_records R and a branch, year and section the pupil's record does
///   not carry, so there is nothing a pupil may call. Not yet.
/// * [announcements] - no notices route exists at all. Not yet.
/// * [streak] - nothing records which days a pupil learned on. Not yet.
abstract interface class StudentGateway {
  /// The pupil this login is. [StudentFailureKind.notAPupil] when it is
  /// nobody's own record.
  Future<StudentSelf> me();

  Future<StudentWeek> week(StudentSelf me);

  /// Every published result, every exam.
  Future<List<SubjectResult>> results(String studentId);

  Future<GradingScale> gradingScale(String scaleId);

  /// Newest first; pinned ones are the screen's to lift.
  Future<List<Announcement>> announcements(StudentSelf me);

  Future<LearningStreak> streak(String studentId);
}

/// The items that bring the sources a pupil cannot read yet. Shown only in
/// debug builds; a release build says "coming soon" without an id.
abstract final class StudentSources {
  /// A pupil's own section's week. The timetable feed (S3-MOB-13) is how the
  /// phone will hold it offline; a pupil-readable route is proposed alongside.
  static const timetable = 'S3-MOB-13';

  /// Notices published to the student app (S4-WEB-05).
  static const announcements = 'S4-WEB-05';

  /// Homework due, from the learning screens' providers.
  static const homework = 'S3-MOB-17';

  /// Class chat, in the Messages work.
  static const chat = 'S3-MOB-16';
}

class ApiStudentGateway implements StudentGateway {
  ApiStudentGateway(this.client);

  final api.AiSchoolApi client;

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw StudentFailure.of(error);
    }
  }

  static T _body<T>(T? data) =>
      data ?? (throw const StudentFailure(StudentFailureKind.server));

  @override
  Future<StudentSelf> me() async {
    try {
      final r = _body((await client.getMeApi().getMyStudentRecord()).data);
      return StudentSelf(
        id: r.id,
        fullName: r.fullName,
        admissionNo: r.admissionNo,
        branchName: r.branchName,
        className: r.className,
        sectionName: r.sectionName,
      );
    } on Object catch (error) {
      final failure = StudentFailure.of(error);
      // 404 here is a fact about the login, not a failure: it is nobody's
      // own record (an open learner, a parent in the wrong app).
      if (failure.kind == StudentFailureKind.notFound) {
        throw StudentFailure(
          StudentFailureKind.notAPupil,
          requestId: failure.requestId,
          cause: failure.cause,
        );
      }
      throw failure;
    }
  }

  @override
  Future<StudentWeek> week(StudentSelf me) =>
      Future.error(const StudentFailure.notYet(StudentSources.timetable));

  @override
  Future<List<SubjectResult>> results(String studentId) => _guard(() async {
    final rows = _body(
      (await client.getExamsApi().listExamResults(studentId: studentId)).data,
    );
    return [
      for (final r in rows)
        SubjectResult(
          examId: r.examId,
          examName: r.examName,
          academicYear: r.academicYear,
          subjectId: r.subjectId,
          subjectName: r.subjectName,
          marks: r.marks,
          totalMarks: r.totalMarks,
          percentage: r.percentage?.toDouble(),
          absent: r.absent,
          grade: r.grade,
          gradePoint: r.gradePoint,
          gradeRemark: r.gradeRemark,
          gradeNote: r.gradeNote,
          passed: r.passed,
          remark: r.remark,
          scaleId: r.gradingScale?.id,
          publishedAt:
              DateTime.tryParse(r.publishedAt) ??
              DateTime.fromMillisecondsSinceEpoch(0),
        ),
    ];
  });

  @override
  Future<GradingScale> gradingScale(String scaleId) => _guard(() async {
    final s = _body(
      (await client.getSettingsApi().getGradingScale(scaleId: scaleId)).data,
    );
    return GradingScale(
      id: s.id,
      name: s.name,
      revision: s.revision.toInt(),
      bands: [
        for (final b in s.bands)
          GradeBand(
            label: b.label,
            minPct: b.minPct,
            maxPct: b.maxPct,
            gradePoint: b.gradePoint,
            passes: b.passes,
            remark: b.remark,
          ),
      ],
    );
  });

  @override
  Future<List<Announcement>> announcements(StudentSelf me) =>
      Future.error(const StudentFailure.notYet(StudentSources.announcements));

  @override
  Future<LearningStreak> streak(String studentId) =>
      Future.error(const StudentFailure.notYet('streak'));
}

final studentGatewayProvider = Provider<StudentGateway>(
  (ref) => ApiStudentGateway(ref.watch(apiProvider)),
);
