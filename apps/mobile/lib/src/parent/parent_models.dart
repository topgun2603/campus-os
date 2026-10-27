/// What the parent app's own screens show (S3-MOB-06): fees, results and
/// notices, as plain values. The gateway maps the API onto these, so a screen
/// never reads a generated model and a test never builds one.
library;

/// An amount as the API states it: integer paise, and the server's own
/// formatting of it. The phone never does arithmetic on a price it shows -
/// except to add up what the server already said, which [Amount.sum] does in
/// paise.
class Amount {
  const Amount(this.paise, this.display);

  final int paise;

  /// "₹4,200", formatted by the server.
  final String display;

  bool get isZero => paise == 0;
}

/// What one child owes, from `GET /v1/finance/outstanding` - narrowed to the
/// parent's own children by their grant's row scope.
class ChildDues {
  const ChildDues({
    required this.studentId,
    required this.studentName,
    required this.outstanding,
    required this.overdueDays,
    required this.invoices,
    this.className,
  });

  final String studentId;
  final String studentName;
  final String? className;
  final Amount outstanding;

  /// Days past the oldest unpaid due date. Zero: nothing is overdue *yet*,
  /// which is not the same as owing nothing.
  final int overdueDays;

  /// Invoices unpaid or part paid.
  final int invoices;

  bool get overdue => overdueDays > 0;
}

/// The family's fees for the year: what each child owes, and the year's
/// billed and collected across all of them (`GET /v1/finance/collection`
/// has no per-child filter, so the year figures are the family's).
class FeesOverview {
  const FeesOverview({
    required this.dues,
    required this.billed,
    required this.collected,
    required this.outstanding,
    required this.collectedPercent,
    required this.invoiceCount,
    required this.academicYear,
  });

  /// Only children who owe something. A child missing here owes nothing.
  final List<ChildDues> dues;
  final Amount billed;
  final Amount collected;
  final Amount outstanding;

  /// Collected over billed, 0-100. Zero when nothing was billed.
  final double collectedPercent;
  final int invoiceCount;

  /// "2026-27".
  final String academicYear;

  ChildDues? duesFor(String studentId) =>
      dues.where((d) => d.studentId == studentId).firstOrNull;

  /// The most overdue of the family's dues, for a home that says "the oldest
  /// bill is 12 days late".
  int get mostOverdueDays =>
      dues.fold(0, (most, d) => d.overdueDays > most ? d.overdueDays : most);
}

enum InvoiceStatus { due, partPaid, paid, voided }

/// One bill (`GET /v1/finance/invoices?studentId=`).
class Invoice {
  const Invoice({
    required this.id,
    required this.studentId,
    required this.number,
    required this.title,
    required this.net,
    required this.paid,
    required this.owed,
    required this.dueOn,
    required this.status,
  });

  final String id;
  final String studentId;

  /// The school's invoice number, "INV/2026-27/0142".
  final String number;

  /// "Term 2 tuition".
  final String title;
  final Amount net;
  final Amount paid;

  /// Net less paid, as the server computed it.
  final Amount owed;
  final DateTime dueOn;
  final InvoiceStatus status;

  bool get payable =>
      (status == InvoiceStatus.due || status == InvoiceStatus.partPaid) &&
      owed.paise > 0;

  bool overdueOn(DateTime today) =>
      payable && dueOn.isBefore(DateTime(today.year, today.month, today.day));
}

enum PaymentStatus { pending, succeeded, failed, refunded }

/// A payment against an invoice: the receipt, once it succeeded.
class Receipt {
  const Receipt({
    required this.id,
    required this.amount,
    required this.method,
    required this.status,
    this.invoiceId,
    this.invoiceTitle,
    this.paidAt,
    this.reference,
  });

  final String id;
  final String? invoiceId;
  final String? invoiceTitle;
  final Amount amount;

  /// "upi", "card", "netbanking", "cash".
  final String method;
  final PaymentStatus status;
  final DateTime? paidAt;

  /// The aggregator's order id - what a bank or the school office asks for.
  final String? reference;
}

/// A payment the family started that the bank has not confirmed or refused
/// yet (S2-PAY-12): exactly the checkouts that hold part of a bill. Never a
/// failed attempt - those took nothing and the server does not list them.
class PaymentInProgress {
  const PaymentInProgress({
    required this.id,
    required this.invoiceId,
    required this.invoiceTitle,
    required this.amount,
    required this.method,
    required this.startedAt,
    required this.holdsUntil,
  });

  final String id;
  final String invoiceId;
  final String invoiceTitle;
  final Amount amount;
  final String method;
  final DateTime startedAt;

  /// Until when it holds its part of the bill.
  final DateTime holdsUntil;
}

/// One subject's published result in one exam (`GET /v1/exams/results`):
/// only marks an HOD signed off and published.
class SubjectResult {
  const SubjectResult({
    required this.examId,
    required this.examName,
    required this.academicYear,
    required this.subjectId,
    required this.subjectName,
    required this.totalMarks,
    required this.absent,
    required this.publishedAt,
    required this.signedOffBy,
    this.marks,
    this.percentage,
    this.grade,
    this.gradeRemark,
    this.gradeNote,
    this.passed,
    this.remark,
    this.scaleName,
  });

  final String examId;
  final String examName;
  final String academicYear;
  final String subjectId;
  final String subjectName;
  final num? marks;
  final num totalMarks;

  /// Marks over total, to two places, as the server computed it.
  final double? percentage;
  final String? grade;
  final String? gradeRemark;

  /// Why there is no grade, when there is none.
  final String? gradeNote;
  final bool? passed;
  final bool absent;

  /// The teacher's remark.
  final String? remark;
  final DateTime publishedAt;
  final String signedOffBy;
  final String? scaleName;
}

/// One exam's results for one child: the report card.
class ExamReport {
  ExamReport(this.subjects)
    : assert(subjects.isNotEmpty),
      examId = subjects.first.examId,
      examName = subjects.first.examName,
      academicYear = subjects.first.academicYear,
      publishedAt = subjects
          .map((s) => s.publishedAt)
          .reduce((a, b) => a.isAfter(b) ? a : b);

  final String examId;
  final String examName;
  final String academicYear;

  /// When the last of its subjects was published.
  final DateTime publishedAt;

  /// In the order the school publishes them: by subject name.
  final List<SubjectResult> subjects;

  Iterable<SubjectResult> get _scored =>
      subjects.where((s) => !s.absent && s.marks != null);

  num get marks => _scored.fold<num>(0, (sum, s) => sum + s.marks!);
  num get totalMarks => _scored.fold<num>(0, (sum, s) => sum + s.totalMarks);

  /// The whole exam's percentage: every scored mark over every scored total,
  /// so a 100-mark paper weighs more than a 20-mark one, as it does on paper.
  /// Null when nothing was scored (absent throughout).
  double? get percent =>
      totalMarks == 0 ? null : (marks / totalMarks * 100).toDouble();

  int get notPassed => subjects.where((s) => s.passed == false).length;
  int get absences => subjects.where((s) => s.absent).length;

  SubjectResult? subject(String subjectId) =>
      subjects.where((s) => s.subjectId == subjectId).firstOrNull;

  /// The best-scoring subject, for "strongest in Mathematics".
  SubjectResult? get best {
    SubjectResult? top;
    for (final s in subjects) {
      if (s.percentage == null) continue;
      if (top == null || s.percentage! > top.percentage!) top = s;
    }
    return top;
  }
}

/// Every exam's report, oldest first - the order a trend is read in.
List<ExamReport> reportsOf(List<SubjectResult> results) {
  final byExam = <String, List<SubjectResult>>{};
  for (final r in results) {
    (byExam[r.examId] ??= []).add(r);
  }
  final reports = [
    for (final rows in byExam.values)
      ExamReport(rows..sort((a, b) => a.subjectName.compareTo(b.subjectName))),
  ]..sort((a, b) => a.publishedAt.compareTo(b.publishedAt));
  return reports;
}

/// A post in one of the school's announcement channels.
class Notice {
  const Notice({
    required this.id,
    required this.channelId,
    required this.channelName,
    required this.author,
    required this.at,
    this.body,
    this.withdrawn = false,
  });

  final String id;
  final String channelId;

  /// "Grade 8 · A announcements", "Anna Nagar Campus".
  final String channelName;
  final String author;
  final DateTime at;

  /// Absent on a withdrawn notice.
  final String? body;
  final bool withdrawn;
}

/// Announcements, newest first, and how many of them are unread.
class NoticeBoard {
  const NoticeBoard({required this.notices, this.unread = 0});

  final List<Notice> notices;
  final int unread;
}

// ------------------------------------------------------------------ the day

/// One lesson in a child's day, as `GET /v1/me/children/{id}/timetable`
/// states it. Times are minutes after midnight: a bell has no time zone.
class DayLesson {
  const DayLesson({
    required this.periodName,
    required this.startsAt,
    required this.endsAt,
    this.subjectName,
    this.teacherName,
    this.room,
    this.covering = false,
  });

  final String periodName;
  final int startsAt;
  final int endsAt;
  final String? subjectName;
  final String? teacherName;
  final String? room;

  /// Someone other than the usual teacher is taking it.
  final bool covering;
}

/// A calendar entry that touches the day.
class DayCalendarEntry {
  const DayCalendarEntry({required this.title, required this.schoolClosed});

  final String title;

  /// The school is shut, not just something happening (an exam, an event).
  final bool schoolClosed;
}

/// A child's day: the lessons in bell order and what the school calendar
/// says about the date.
class ChildDay {
  ChildDay({
    required this.date,
    required List<DayLesson> lessons,
    required this.entries,
  }) : lessons = [...lessons]..sort((a, b) => a.startsAt - b.startsAt);

  /// The date, with no time.
  final DateTime date;
  final List<DayLesson> lessons;
  final List<DayCalendarEntry> entries;

  /// The calendar entry that closes the school today, if one does.
  DayCalendarEntry? get closure =>
      entries.where((e) => e.schoolClosed).firstOrNull;

  /// Entries that are not closures: an exam, an event.
  List<DayCalendarEntry> get happenings => [
    for (final e in entries)
      if (!e.schoolClosed) e,
  ];

  bool get isEmpty => lessons.isEmpty && entries.isEmpty;
}
