/// What the student app draws, in the app's own terms.
///
/// The screens read these and nothing else, so a source that is not built yet
/// (the pupil's timetable, the school's notices) can arrive later behind the
/// same shape without a screen changing.
library;

/// The pupil this login is (GET /v1/me/student).
class StudentSelf {
  const StudentSelf({
    required this.id,
    required this.fullName,
    required this.admissionNo,
    required this.branchName,
    this.className,
    this.sectionName,
  });

  final String id;
  final String fullName;
  final String admissionNo;
  final String branchName;
  final String? className;
  final String? sectionName;

  /// "Aarav", for a greeting. Indian names are given name first often
  /// enough that this is the friendly choice; the full name is everywhere
  /// it matters.
  String get firstName => fullName.trim().split(RegExp(r'\s+')).first;

  /// "Grade 10 · A", or null for a pupil not placed in a class yet.
  String? get classLabel => className == null
      ? null
      : sectionName == null
      ? className
      : '$className · $sectionName';
}

/// What a period of the school day is for. Only a teaching period holds a
/// lesson; the others are drawn so the day reads as the bell rings it.
enum PeriodKind { teaching, breakTime, other }

/// One period of the bell schedule. Times are minutes after midnight, so they
/// compare and sort without a time zone - a bell has none.
class SchoolPeriod {
  const SchoolPeriod({
    required this.id,
    required this.ordinal,
    required this.name,
    required this.startsAt,
    required this.endsAt,
    this.kind = PeriodKind.teaching,
  });

  final String id;
  final int ordinal;
  final String name;
  final int startsAt;
  final int endsAt;
  final PeriodKind kind;

  /// "08:40" as minutes after midnight; null when it is not a time.
  static int? minutesOf(String hhmm) {
    final m = RegExp(r'^(\d{1,2}):(\d{2})').firstMatch(hhmm);
    if (m == null) return null;
    return int.parse(m[1]!) * 60 + int.parse(m[2]!);
  }
}

/// A lesson in the week: which period, which day, and what is taught.
class TimetableLesson {
  const TimetableLesson({
    required this.periodId,
    required this.weekday,
    this.subjectName,
    this.teacherName,
    this.room,
  });

  final String periodId;

  /// ISO weekday: Monday 1 ... Sunday 7, as `DateTime.weekday` counts.
  final int weekday;
  final String? subjectName;
  final String? teacherName;
  final String? room;
}

/// A period on one day, and the lesson in it if there is one.
class DaySlot {
  const DaySlot(this.period, this.lesson);

  final SchoolPeriod period;
  final TimetableLesson? lesson;

  bool get isLesson => lesson != null;
}

/// The pupil's section's week.
class StudentWeek {
  StudentWeek({required List<SchoolPeriod> periods, required this.lessons})
    : periods = [...periods]..sort((a, b) => a.startsAt.compareTo(b.startsAt));

  /// Every period of the day, breaks included, in bell order.
  final List<SchoolPeriod> periods;
  final List<TimetableLesson> lessons;

  /// The weekdays that have at least one lesson, Monday first.
  List<int> get schoolDays =>
      ({for (final l in lessons) l.weekday}.toList()..sort());

  /// [weekday]'s periods in bell order with their lessons, from the first
  /// lesson to the last - a break before school or after it is not part of
  /// anybody's day.
  List<DaySlot> day(int weekday) {
    final byPeriod = {
      for (final l in lessons)
        if (l.weekday == weekday) l.periodId: l,
    };
    if (byPeriod.isEmpty) return const [];
    final slots = [for (final p in periods) DaySlot(p, byPeriod[p.id])];
    final first = slots.indexWhere((s) => s.isLesson);
    final last = slots.lastIndexWhere((s) => s.isLesson);
    return slots.sublist(first, last + 1);
  }

  /// The people who teach this section, each with the subjects they take,
  /// most lessons first.
  List<ClassTeacher> get teachers {
    final subjects = <String, Set<String>>{};
    final count = <String, int>{};
    for (final l in lessons) {
      final name = l.teacherName;
      if (name == null || name.trim().isEmpty) continue;
      (subjects[name] ??= <String>{}).addAll([?l.subjectName]);
      count[name] = (count[name] ?? 0) + 1;
    }
    final names = subjects.keys.toList()
      ..sort((a, b) {
        final byCount = count[b]!.compareTo(count[a]!);
        return byCount != 0 ? byCount : a.compareTo(b);
      });
    return [
      for (final n in names)
        ClassTeacher(name: n, subjects: subjects[n]!.toList()..sort()),
    ];
  }

  /// Lessons a week per subject, most first.
  List<({String subject, int lessons})> get subjectLoad {
    final count = <String, int>{};
    for (final l in lessons) {
      final s = l.subjectName;
      if (s == null) continue;
      count[s] = (count[s] ?? 0) + 1;
    }
    final rows = [
      for (final e in count.entries) (subject: e.key, lessons: e.value),
    ];
    rows.sort((a, b) {
      final byCount = b.lessons.compareTo(a.lessons);
      return byCount != 0 ? byCount : a.subject.compareTo(b.subject);
    });
    return rows;
  }
}

/// Somebody who teaches the pupil's section.
class ClassTeacher {
  const ClassTeacher({required this.name, required this.subjects});

  final String name;
  final List<String> subjects;
}

/// One subject's published result in one exam (GET /v1/exams/results).
class SubjectResult {
  const SubjectResult({
    required this.examId,
    required this.examName,
    required this.subjectId,
    required this.subjectName,
    required this.totalMarks,
    required this.publishedAt,
    this.academicYear = '',
    this.marks,
    this.percentage,
    this.absent = false,
    this.grade,
    this.gradePoint,
    this.gradeRemark,
    this.gradeNote,
    this.passed,
    this.remark,
    this.scaleId,
  });

  final String examId;
  final String examName;
  final String academicYear;
  final String subjectId;
  final String subjectName;
  final num? marks;
  final num totalMarks;

  /// Marks over total, to two places; null when absent.
  final double? percentage;
  final bool absent;

  /// From the scale pinned when the marks were published.
  final String? grade;
  final num? gradePoint;
  final String? gradeRemark;

  /// Why there is no grade, when there is none.
  final String? gradeNote;
  final bool? passed;

  /// The teacher's remark on this paper.
  final String? remark;

  /// The grading scale revision the grade was read from.
  final String? scaleId;
  final DateTime publishedAt;
}

/// One exam's results for the pupil, every subject.
class ExamResults {
  ExamResults({
    required this.examId,
    required this.examName,
    required List<SubjectResult> subjects,
  }) : subjects = [...subjects]
         ..sort((a, b) => a.subjectName.compareTo(b.subjectName));

  final String examId;
  final String examName;
  final List<SubjectResult> subjects;

  /// When the last of its subjects was published - an exam is published
  /// paper by paper.
  DateTime get publishedAt =>
      subjects.map((s) => s.publishedAt).reduce((a, b) => a.isAfter(b) ? a : b);

  /// Marks over total across the papers sat, or null when none were.
  double? get overall {
    num got = 0;
    num out = 0;
    for (final s in subjects) {
      if (s.absent || s.marks == null) continue;
      got += s.marks!;
      out += s.totalMarks;
    }
    return out == 0 ? null : got / out * 100;
  }

  /// The paper with the highest percentage, or null when none was sat.
  SubjectResult? get strongest {
    SubjectResult? best;
    for (final s in subjects) {
      if (s.percentage == null) continue;
      if (best == null || s.percentage! > best.percentage!) best = s;
    }
    return best;
  }

  /// The grading scales this exam's grades were read from.
  Set<String> get scaleIds => {
    for (final s in subjects)
      if (s.scaleId != null) s.scaleId!,
  };
}

/// Everything published for the pupil, oldest exam first.
class StudentResults {
  StudentResults(List<SubjectResult> rows) : exams = _group(rows);

  final List<ExamResults> exams;

  bool get isEmpty => exams.isEmpty;

  ExamResults? get latest => exams.isEmpty ? null : exams.last;

  /// The exam before [exam], or null for the first.
  ExamResults? before(ExamResults exam) {
    final i = exams.indexWhere((e) => e.examId == exam.examId);
    return i > 0 ? exams[i - 1] : null;
  }

  /// [subjectId]'s percentage in each exam up to and including [upTo], oldest
  /// first, skipping the ones it was not sat in.
  List<double> trend(String subjectId, {ExamResults? upTo}) {
    final out = <double>[];
    for (final e in exams) {
      for (final s in e.subjects) {
        if (s.subjectId == subjectId && s.percentage != null) {
          out.add(s.percentage!);
        }
      }
      if (upTo != null && e.examId == upTo.examId) break;
    }
    return out;
  }

  static List<ExamResults> _group(List<SubjectResult> rows) {
    final byExam = <String, List<SubjectResult>>{};
    for (final r in rows) {
      (byExam[r.examId] ??= []).add(r);
    }
    final exams = [
      for (final e in byExam.entries)
        ExamResults(
          examId: e.key,
          examName: e.value.first.examName,
          subjects: e.value,
        ),
    ];
    exams.sort((a, b) => a.publishedAt.compareTo(b.publishedAt));
    return exams;
  }
}

/// One band of a grading scale: what a range of percentages is called.
class GradeBand {
  const GradeBand({
    required this.label,
    required this.minPct,
    required this.maxPct,
    required this.passes,
    this.gradePoint,
    this.remark,
  });

  final String label;
  final num minPct;
  final num maxPct;
  final num? gradePoint;
  final bool passes;
  final String? remark;

  bool holds(double pct) => pct >= minPct && pct <= maxPct;
}

/// A school's grading scale revision (GET /v1/settings/grading-scales/{id}).
class GradingScale {
  GradingScale({
    required this.id,
    required this.name,
    required this.revision,
    required List<GradeBand> bands,
  }) : bands = [...bands]..sort((a, b) => b.minPct.compareTo(a.minPct));

  final String id;
  final String name;
  final int revision;

  /// Top grade first.
  final List<GradeBand> bands;

  GradeBand? bandFor(double pct) =>
      bands.where((b) => b.holds(pct)).firstOrNull;

  /// The band above the one [pct] is in, and how many percentage points
  /// reach it - null at the top.
  ({GradeBand band, double points})? nextStep(double pct) {
    GradeBand? above;
    for (final b in bands) {
      if (b.minPct > pct) above = b;
    }
    if (above == null) return null;
    return (band: above, points: above.minPct - pct);
  }
}

/// A notice from the school to the pupil's class or campus.
class Announcement {
  const Announcement({
    required this.id,
    required this.title,
    required this.body,
    required this.from,
    required this.postedAt,
    this.pinned = false,
  });

  final String id;
  final String title;
  final String body;

  /// Who posted it: "Principal's office", "Ms. Bhatia".
  final String from;
  final DateTime postedAt;
  final bool pinned;
}

/// Days in a row on which the pupil learned something.
class LearningStreak {
  const LearningStreak({
    required this.current,
    required this.best,
    required this.lastSevenDays,
  });

  /// Days in a row up to today (or yesterday, when today has nothing yet).
  final int current;
  final int best;

  /// Whether they learned on each of the last seven days, oldest first, the
  /// last being today.
  final List<bool> lastSevenDays;

  bool get learnedToday => lastSevenDays.isNotEmpty && lastSevenDays.last;
  int get daysThisWeek => lastSevenDays.where((d) => d).length;
}
