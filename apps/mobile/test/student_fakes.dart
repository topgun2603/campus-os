import 'dart:async';

import 'package:campus_os_mobile_core/auth/my_access.dart';
import 'package:campus_os_mobile/src/student/homework_due.dart';
import 'package:campus_os_mobile/src/student/student_failure.dart';
import 'package:campus_os_mobile/src/student/student_gateway.dart';
import 'package:campus_os_mobile/src/student/student_models.dart';
import 'package:clock/clock.dart';

// ------------------------------------------------------------------ fixtures

/// One of the seeded pupils (Grade 10 at Anna Nagar, S3-API-15's seed).
const aarav = StudentSelf(
  id: 'student-aarav',
  fullName: 'Aarav Khanna',
  admissionNo: 'ADM-2026-0142',
  className: 'Grade 10',
  sectionName: 'A',
  branchName: 'Anna Nagar Campus',
);

int _t(int h, int m) => h * 60 + m;

/// Anna Nagar's bell: seven periods, a short break and lunch.
final bell = [
  SchoolPeriod(
    id: 'p1',
    ordinal: 1,
    name: 'Period 1',
    startsAt: _t(8, 40),
    endsAt: _t(9, 20),
  ),
  SchoolPeriod(
    id: 'p2',
    ordinal: 2,
    name: 'Period 2',
    startsAt: _t(9, 20),
    endsAt: _t(10, 0),
  ),
  SchoolPeriod(
    id: 'b1',
    ordinal: 3,
    name: 'Break',
    startsAt: _t(10, 0),
    endsAt: _t(10, 20),
    kind: PeriodKind.breakTime,
  ),
  SchoolPeriod(
    id: 'p3',
    ordinal: 4,
    name: 'Period 3',
    startsAt: _t(10, 20),
    endsAt: _t(11, 0),
  ),
  SchoolPeriod(
    id: 'p4',
    ordinal: 5,
    name: 'Period 4',
    startsAt: _t(11, 0),
    endsAt: _t(11, 40),
  ),
  SchoolPeriod(
    id: 'b2',
    ordinal: 6,
    name: 'Lunch',
    startsAt: _t(11, 40),
    endsAt: _t(12, 20),
    kind: PeriodKind.breakTime,
  ),
  SchoolPeriod(
    id: 'p5',
    ordinal: 7,
    name: 'Period 5',
    startsAt: _t(12, 20),
    endsAt: _t(13, 0),
  ),
  SchoolPeriod(
    id: 'p6',
    ordinal: 8,
    name: 'Period 6',
    startsAt: _t(13, 0),
    endsAt: _t(13, 40),
  ),
  SchoolPeriod(
    id: 'p7',
    ordinal: 9,
    name: 'Period 7',
    startsAt: _t(13, 40),
    endsAt: _t(14, 20),
  ),
];

const _subjects = {
  'MA': ('Mathematics', 'Ms. Bhatia', 'Room 204'),
  'SC': ('Science', 'Mr. Iyer', 'Lab 2'),
  'EN': ('English', 'Ms. Rao', 'Room 204'),
  'HI': ('Hindi', 'Mrs. Sharma', 'Room 204'),
  'SS': ('Social Science', 'Mr. Khan', 'Room 204'),
  'CS': ('Computer Science', 'Ms. Thomas', 'Lab 1'),
  'PE': ('Physical Education', 'Mr. Das', 'Court A'),
};

/// Monday to Saturday; Saturday is a half day. Null is a free period.
const _grid = {
  1: ['MA', 'SC', 'EN', 'HI', 'SS', 'CS', 'PE'],
  2: ['SC', 'MA', 'HI', 'EN', 'SS', 'MA', null],
  3: ['EN', 'MA', 'SC', 'SS', 'HI', 'PE', 'CS'],
  4: ['MA', 'SC', 'EN', 'SS', 'HI', 'CS', 'PE'],
  5: ['HI', 'EN', 'MA', 'SC', 'SS', 'MA', null],
  6: ['MA', 'SC', 'EN', 'CS'],
};

StudentWeek sampleWeek() {
  final teaching = bell.where((p) => p.kind == PeriodKind.teaching).toList();
  return StudentWeek(
    periods: bell,
    lessons: [
      for (final day in _grid.entries)
        for (var i = 0; i < day.value.length; i++)
          if (day.value[i] case final code?)
            TimetableLesson(
              periodId: teaching[i].id,
              weekday: day.key,
              subjectName: _subjects[code]!.$1,
              teacherName: _subjects[code]!.$2,
              room: _subjects[code]!.$3,
            ),
    ],
  );
}

/// The CBSE nine-point scale, as the grading-scale preset writes it.
final cbse = GradingScale(
  id: 'scale-cbse',
  name: 'CBSE 9-point',
  revision: 1,
  bands: const [
    GradeBand(
      label: 'A1',
      minPct: 91,
      maxPct: 100,
      gradePoint: 10,
      passes: true,
      remark: 'Outstanding',
    ),
    GradeBand(
      label: 'A2',
      minPct: 81,
      maxPct: 90.99,
      gradePoint: 9,
      passes: true,
      remark: 'Excellent',
    ),
    GradeBand(
      label: 'B1',
      minPct: 71,
      maxPct: 80.99,
      gradePoint: 8,
      passes: true,
      remark: 'Very good',
    ),
    GradeBand(
      label: 'B2',
      minPct: 61,
      maxPct: 70.99,
      gradePoint: 7,
      passes: true,
      remark: 'Good',
    ),
    GradeBand(
      label: 'C1',
      minPct: 51,
      maxPct: 60.99,
      gradePoint: 6,
      passes: true,
      remark: 'Fair',
    ),
    GradeBand(
      label: 'C2',
      minPct: 41,
      maxPct: 50.99,
      gradePoint: 5,
      passes: true,
      remark: 'Average',
    ),
    GradeBand(
      label: 'D',
      minPct: 33,
      maxPct: 40.99,
      gradePoint: 4,
      passes: true,
    ),
    GradeBand(
      label: 'E',
      minPct: 0,
      maxPct: 32.99,
      gradePoint: null,
      passes: false,
      remark: 'Needs improvement',
    ),
  ],
);

SubjectResult _paper(
  String exam,
  String examName,
  DateTime published,
  String subject,
  num marks,
  num total, {
  String? remark,
}) {
  final percentage = (marks / total * 10000).round() / 100;
  final band = cbse.bandFor(percentage)!;
  return SubjectResult(
    examId: exam,
    examName: examName,
    academicYear: '2026-27',
    subjectId: 'subject-${subject.toLowerCase().replaceAll(' ', '-')}',
    subjectName: subject,
    marks: marks,
    totalMarks: total,
    percentage: percentage,
    grade: band.label,
    gradePoint: band.gradePoint,
    gradeRemark: band.remark,
    passed: band.passes,
    remark: remark,
    scaleId: cbse.id,
    publishedAt: published,
  );
}

/// Two exams: a unit test in August and the half-yearly in October.
List<SubjectResult> sampleResults() {
  final unit = DateTime.utc(2026, 8, 20);
  final half = DateTime.utc(2026, 10, 12);
  return [
    _paper('exam-unit-1', 'Unit test 1', unit, 'Mathematics', 28, 40),
    _paper('exam-unit-1', 'Unit test 1', unit, 'Science', 34, 40),
    _paper('exam-unit-1', 'Unit test 1', unit, 'English', 31, 40),
    _paper('exam-unit-1', 'Unit test 1', unit, 'Hindi', 30, 40),
    _paper('exam-unit-1', 'Unit test 1', unit, 'Social Science', 22, 40),
    _paper(
      'exam-half',
      'Half-yearly',
      half,
      'Mathematics',
      62,
      80,
      remark: 'Method is right - watch the signs in step 3.',
    ),
    _paper('exam-half', 'Half-yearly', half, 'Science', 74, 80),
    _paper('exam-half', 'Half-yearly', half, 'English', 66, 80),
    _paper('exam-half', 'Half-yearly', half, 'Hindi', 58, 80),
    _paper('exam-half', 'Half-yearly', half, 'Social Science', 51, 80),
  ];
}

/// Notices relative to [now]: one pinned from the office, one from a
/// teacher this morning, one from last week.
List<Announcement> sampleNotices(DateTime now) {
  final today = DateTime(now.year, now.month, now.day);
  return [
    Announcement(
      id: 'n-lab',
      title: 'Science lab: bring your record book',
      body:
          'Thursday’s practical is titration. Bring your record book and a pencil.',
      from: 'Mr. Iyer',
      postedAt: today.add(const Duration(hours: 8, minutes: 5)),
    ),
    Announcement(
      id: 'n-ptm',
      title: 'Parent-teacher meeting on Saturday',
      body:
          'Half-yearly results will be discussed with parents from 9:00 to 12:00 in your classroom.',
      from: 'Principal’s office',
      postedAt: today.subtract(const Duration(hours: 8)),
      pinned: true,
    ),
    Announcement(
      id: 'n-trials',
      title: 'Inter-house basketball trials',
      body: 'Trials for the Grade 9 and 10 teams are on Court A after school.',
      from: 'Sports department',
      postedAt: today.subtract(const Duration(days: 4)),
    ),
  ];
}

/// Four days in a row up to today; nine is the best.
const sampleStreak = LearningStreak(
  current: 4,
  best: 9,
  lastSevenDays: [true, false, false, true, true, true, true],
);

/// Homework relative to [now]: one due today, one on Saturday, one handed in.
List<HomeworkDue> sampleHomework(DateTime now) {
  final today = DateTime(now.year, now.month, now.day);
  return [
    HomeworkDue(
      id: 'hw-maths',
      title: 'Exercise 4.3',
      subjectName: 'Mathematics',
      dueAt: today.add(const Duration(hours: 21)),
    ),
    HomeworkDue(
      id: 'hw-hindi',
      title: 'Letter writing',
      subjectName: 'Hindi',
      dueAt: today.add(const Duration(days: 2, hours: 21)),
    ),
    HomeworkDue(
      id: 'hw-english',
      title: 'Book review',
      subjectName: 'English',
      dueAt: today.subtract(const Duration(days: 2)),
      submitted: true,
    ),
  ];
}

// --------------------------------------------------------------------- fakes

/// The student app's sources, faked. By default a pupil with a full week,
/// two exams' results, notices and a streak; set a value to change it, a
/// failure to make that read fail, or name a read in [holding] to keep it
/// loading.
class FakeStudentGateway implements StudentGateway {
  FakeStudentGateway({
    this.self = aarav,
    StudentWeek? week,
    List<SubjectResult>? results,
    this.notices,
    this.streakValue = sampleStreak,
  }) : weekValue = week ?? sampleWeek(),
       resultsValue = results ?? sampleResults();

  StudentSelf self;
  StudentWeek weekValue;
  List<SubjectResult> resultsValue;

  /// Null: [sampleNotices] at the time of asking.
  List<Announcement>? notices;
  LearningStreak streakValue;
  Map<String, GradingScale> scales = {cbse.id: cbse};

  /// Read name ('me', 'week', 'results', 'scale', 'notices', 'streak') ->
  /// what it throws.
  final failures = <String, Object>{};

  /// Reads that never answer: the loading state, held.
  final holding = <String>{};
  final calls = <String, int>{};

  Future<T> _answer<T>(String read, T Function() value) {
    calls[read] = (calls[read] ?? 0) + 1;
    if (holding.contains(read)) return Completer<T>().future;
    final failure = failures[read];
    if (failure != null) return Future.error(failure);
    return Future.value(value());
  }

  @override
  Future<StudentSelf> me() => _answer('me', () => self);

  @override
  Future<StudentWeek> week(StudentSelf me) => _answer('week', () => weekValue);

  @override
  Future<List<SubjectResult>> results(String studentId) =>
      _answer('results', () => resultsValue);

  @override
  Future<GradingScale> gradingScale(String scaleId) => _answer(
    'scale',
    () =>
        scales[scaleId] ??
        (throw const StudentFailure(StudentFailureKind.notFound)),
  );

  @override
  Future<List<Announcement>> announcements(StudentSelf me) =>
      _answer('notices', () => notices ?? sampleNotices(clock.now()));

  @override
  Future<LearningStreak> streak(String studentId) =>
      _answer('streak', () => streakValue);
}

/// The learning screens' homework provider, faked.
class FakeHomeworkDue implements HomeworkDueSource {
  FakeHomeworkDue([this.homework]);

  /// Null: [sampleHomework] at the time of asking.
  List<HomeworkDue>? homework;
  Object? failure;
  bool hold = false;
  final asked = <String>[];

  @override
  Future<List<HomeworkDue>> dueFor(String studentId) {
    asked.add(studentId);
    if (hold) return Completer<List<HomeworkDue>>().future;
    if (failure != null) return Future.error(failure!);
    return Future.value(homework ?? sampleHomework(clock.now()));
  }
}

/// GET /v1/me/context's modules, faked.
class FakeAccessGateway implements AccessGateway {
  FakeAccessGateway([this.modules = guardianModules]);

  Map<String, String> modules;
  Object? failure;
  bool hold = false;
  int calls = 0;

  @override
  Future<MyAccess> myAccess() {
    calls++;
    if (hold) return Completer<MyAccess>().future;
    if (failure != null) return Future.error(failure!);
    return Future.value(MyAccess(modules));
  }
}

/// The parent preset's learning cells, and chat (ADR-0035): may buy a seat,
/// may reply to a teacher.
const guardianModules = {
  'smart_lms': 'R',
  'chat': 'R',
  'learning_progress': 'W',
  'course_purchases': 'W',
};

/// The pupil preset (authz/default-matrix.json): may learn, may not buy, may
/// sit in their class channel.
const pupilModules = {'smart_lms': 'R', 'chat': 'R', 'learning_progress': 'W'};

/// Each app's whole preset (authz/default-matrix.json) at a school that holds
/// every product: what a home reaches by default in a test, so all its tabs
/// show (S4-MOB-13). The parent's holds [guardianModules].
const parentPreset = {
  ...guardianModules,
  'student_records': 'R',
  'attendance': 'R',
  'exams_grading': 'R',
  'invoicing_payments': 'R',
  'fee_payments': 'W',
  'events': 'R',
  'school_store': 'R',
  'transport': 'R',
};
const pupilPreset = {
  ...pupilModules,
  'student_records': 'R',
  'attendance': 'R',
  'exams_grading': 'R',
  'homework_submissions': 'W',
  'events': 'R',
};
const teacherPreset = {
  'student_records': 'R',
  'attendance': 'W',
  'exams_grading': 'W',
  'ai_student_insights': 'R',
  'smart_lms': 'W',
  'chat': 'W',
  'learning_progress': 'W',
  'course_purchases': 'W',
  'library': 'R',
  'facilities': 'W',
  'appraisal': 'R',
  'events': 'W',
  'consent': 'R',
  'transport': 'R',
};
