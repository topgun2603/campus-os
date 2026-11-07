import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/api.dart';
import 'student_failure.dart';
import 'student_models.dart';

/// Where the student app's Today, Class, Timetable and Results read from,
/// behind an interface a test can fake. Every method throws
/// [StudentFailure] and nothing else.
///
/// Where each call reads from:
///
/// * [me] - GET /v1/me/student.
/// * [week] - GET /v1/me/timetable, a Monday-to-Sunday range.
/// * [results], [gradingScale] - GET /v1/exams/results and
///   /v1/settings/grading-scales/{id}; a pupil reads their own.
/// * [streak] - GET /v1/learning/progress/streak.
/// * [announcements] - no pupil-readable notices route exists (the Messages
///   work owns it), so the screen says "coming soon".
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
}

class ApiStudentGateway implements StudentGateway {
  ApiStudentGateway(this.client);

  final api.CampusOsApi client;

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
  Future<StudentWeek> week(StudentSelf me) => _guard(() async {
    final now = clock.now();
    final monday = DateTime(now.year, now.month, now.day - (now.weekday - 1));
    final sunday = DateTime(monday.year, monday.month, monday.day + 6);
    final t = _body(
      (await client.getMeApi().getMyTimetable(
        from: _date(monday),
        to: _date(sunday),
      )).data,
    );
    return StudentWeek(
      periods: [
        for (final p in t.periods)
          if (SchoolPeriod.minutesOf(p.startsAt) case final from?)
            SchoolPeriod(
              id: p.id,
              ordinal: p.ordinal.toInt(),
              name: p.name,
              startsAt: from,
              endsAt: SchoolPeriod.minutesOf(p.endsAt) ?? from,
              kind: switch (p.kind.name) {
                'teaching' => PeriodKind.teaching,
                'break_' => PeriodKind.breakTime,
                _ => PeriodKind.other,
              },
            ),
      ],
      lessons: [
        for (final day in t.days)
          for (final l in day.lessons)
            TimetableLesson(
              periodId: l.periodId,
              weekday: day.dayOfWeek.toInt(),
              subjectName: l.subjectName,
              teacherName: l.teacherName,
              room: l.room,
            ),
      ],
    );
  });

  static String _date(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-'
      '${d.month.toString().padLeft(2, '0')}-'
      '${d.day.toString().padLeft(2, '0')}';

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
  Future<LearningStreak> streak(String studentId) => _guard(() async {
    final s = _body(
      (await client.getLearningApi().getLearningStreak(
        studentId: studentId,
        days: 7,
      )).data,
    );
    // Oldest first, the last being today, as the card draws them.
    final days = [for (final d in s.days) d.learned];
    return LearningStreak(
      current: s.current.toInt(),
      best: s.best.toInt(),
      lastSevenDays: days.length > 7 ? days.sublist(days.length - 7) : days,
    );
  });
}

final studentGatewayProvider = Provider<StudentGateway>(
  (ref) => ApiStudentGateway(ref.watch(apiProvider)),
);
