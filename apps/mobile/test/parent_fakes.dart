import 'dart:async';

import 'package:campus_os_mobile_core/learn/learn_models.dart' show Checkout;
import 'package:campus_os_mobile/src/parent/attendance_math.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile/src/parent/nps_card.dart';
import 'package:campus_os_mobile/src/parent/parent_gateway.dart';
import 'package:campus_os_mobile/src/parent/parent_models.dart';
import 'package:campus_os_mobile/src/parent/parent_providers.dart';

/// The parent's API, faked. Every call can be made to fail, or to hang.
class FakeParentGateway implements ParentGateway {
  FakeParentGateway({
    this.feesValue,
    Map<String, List<SubjectResult>>? results,
    Map<String, List<Invoice>>? invoices,
    Map<String, List<Receipt>>? receipts,
    this.board = const NoticeBoard(notices: []),
    this.unread = 0,
  }) : resultsValue = results ?? {},
       invoicesValue = invoices,
       receiptsValue = receipts;

  FeesOverview? feesValue;
  Map<String, List<SubjectResult>> resultsValue;

  /// Null: the API's answer today - no route, [ParentFailureKind.unavailable].
  Map<String, List<Invoice>>? invoicesValue;
  Map<String, List<Receipt>>? receiptsValue;
  NoticeBoard board;
  int unread;

  ParentFailure? feesFailure;
  ParentFailure? resultsFailure;
  ParentFailure? noticesFailure;
  ParentFailure? unreadFailure;
  ParentFailure? startFailure;

  /// What [paymentStatus] answers, in turn; the last repeats.
  List<PaymentStatus> statuses = [PaymentStatus.succeeded];

  /// Calls that never answer, for a loading state.
  bool hang = false;

  final started = <String>[];

  /// The amount each [startPayment] named, in order; null for "all of it".
  final startedAmounts = <int?>[];

  /// What [paymentsInProgress] answers, by child.
  Map<String, List<PaymentInProgress>> inProgressValue = {};
  ParentFailure? inProgressFailure;
  int inProgressCalls = 0;
  int feesCalls = 0;
  int statusCalls = 0;

  Future<T> _answer<T>(T Function() value, ParentFailure? failure) async {
    if (hang) return Completer<T>().future;
    if (failure != null) throw failure;
    return value();
  }

  @override
  Future<FeesOverview> fees() {
    feesCalls++;
    return _answer(
      () => feesValue ?? (throw const ParentFailure(ParentFailureKind.server)),
      feesFailure,
    );
  }

  @override
  Future<List<Invoice>> invoices(String studentId) => _answer(
    () => invoicesValue == null
        ? throw const ParentFailure(ParentFailureKind.unavailable)
        : invoicesValue![studentId] ?? const [],
    null,
  );

  @override
  Future<List<Receipt>> receipts(String studentId) => _answer(
    () => receiptsValue == null
        ? throw const ParentFailure(ParentFailureKind.unavailable)
        : receiptsValue![studentId] ?? const [],
    null,
  );

  @override
  Future<List<PaymentInProgress>> paymentsInProgress(String studentId) {
    inProgressCalls++;
    return _answer(
      () => inProgressValue[studentId] ?? const [],
      inProgressFailure,
    );
  }

  @override
  Future<Checkout> startPayment(String invoiceId, {int? amountPaise}) async {
    started.add(invoiceId);
    startedAmounts.add(amountPaise);
    if (startFailure != null) throw startFailure!;
    return Checkout(
      purchaseId: 'pay-$invoiceId',
      orderId: 'order_$invoiceId',
      keyId: 'rzp_test_key',
      amountPaise: amountPaise ?? 420000,
      currency: 'INR',
      upiFirst: true,
    );
  }

  @override
  Future<PaymentStatus> paymentStatus(String paymentId) async {
    final i = statusCalls < statuses.length ? statusCalls : statuses.length - 1;
    statusCalls++;
    return statuses[i];
  }

  @override
  Future<List<SubjectResult>> results(String studentId) =>
      _answer(() => resultsValue[studentId] ?? const [], resultsFailure);

  @override
  Future<NoticeBoard> notices() => _answer(() => board, noticesFailure);

  @override
  Future<int> unreadMessages() => _answer(() => unread, unreadFailure);

  /// The class's rate and exam averages, null / empty where the school
  /// withholds them.
  double? classRate;
  Map<String, double> classAverages = {};

  Set<DateTime> closed = {};

  @override
  Future<Set<DateTime>> closedDays(DateTime from, DateTime to) async => closed;

  @override
  Future<double?> classAttendance(String studentId) async => classRate;

  @override
  Future<Map<String, double>> classExamAverages(String studentId) async =>
      classAverages;

  /// What [childDay] answers, by child; a child missing here has an empty day.
  Map<String, ChildDay> days = {};
  ParentFailure? dayFailure;
  int dayCalls = 0;

  @override
  Future<ChildDay> childDay(String studentId, DateTime date) {
    dayCalls++;
    return _answer(
      () => days[studentId] ?? ChildDay(date: date, lessons: [], entries: []),
      dayFailure,
    );
  }
}

/// Marks handed in as if the mirror held them.
class FakeAttendanceSource implements AttendanceSource {
  FakeAttendanceSource([Map<String, List<MarkInput>>? marks])
    : byChild = marks ?? {};

  final Map<String, List<MarkInput>> byChild;

  @override
  Stream<List<MarkInput>> marks(String studentId) =>
      Stream.value(byChild[studentId] ?? const []);
}

// ------------------------------------------------------------------ fixtures

Amount rupees(int r) => Amount(r * 100, '₹${_group(r)}');

String _group(int r) {
  final s = r.toString();
  if (s.length <= 3) return s;
  final last = s.substring(s.length - 3);
  var rest = s.substring(0, s.length - 3);
  final parts = <String>[];
  while (rest.length > 2) {
    parts.insert(0, rest.substring(rest.length - 2));
    rest = rest.substring(0, rest.length - 2);
  }
  if (rest.isNotEmpty) parts.insert(0, rest);
  return '${parts.join(',')},$last';
}

/// Kavya owes ₹4,200, nothing overdue; Arjun owes ₹2,100, 12 days late.
FeesOverview familyFees({bool kavyaOwes = true, bool arjunOverdue = true}) =>
    FeesOverview(
      dues: [
        if (kavyaOwes)
          ChildDues(
            studentId: 'child-kavya',
            studentName: 'Kavya Iyer',
            className: 'Grade 8-A',
            outstanding: rupees(4200),
            overdueDays: 0,
            invoices: 1,
          ),
        ChildDues(
          studentId: 'child-arjun',
          studentName: 'Arjun Iyer',
          className: 'Grade 3-B',
          outstanding: rupees(2100),
          overdueDays: arjunOverdue ? 12 : 0,
          invoices: 1,
        ),
      ],
      billed: rupees(58000),
      collected: rupees(51700),
      outstanding: rupees(6300),
      collectedPercent: 89.1,
      invoiceCount: 6,
      academicYear: '2026-27',
    );

SubjectResult result(
  String exam,
  String subject,
  num marks, {
  num total = 100,
  String? grade,
  bool? passed = true,
  bool absent = false,
  String? remark,
  DateTime? published,
  int examOrder = 1,
}) => SubjectResult(
  examId: 'exam-$exam',
  examName: exam,
  academicYear: '2026-27',
  subjectId: 'subject-$subject',
  subjectName: subject,
  marks: absent ? null : marks,
  totalMarks: total,
  percentage: absent ? null : (marks / total * 100).toDouble(),
  grade: absent ? null : grade,
  gradeRemark: grade == null ? null : 'Very good',
  passed: absent ? null : passed,
  absent: absent,
  remark: remark,
  publishedAt: published ?? DateTime(2026, const [7, 9, 10][examOrder], 12),
  signedOffBy: 'Mrs. Rao',
  scaleName: 'CBSE 9-point',
);

/// Kavya: Unit test 1 (72%), Term 1 (76%), Term 2 (82%).
List<SubjectResult> kavyaResults() => [
  result('Unit test 1', 'Mathematics', 70, grade: 'B1', examOrder: 0),
  result('Unit test 1', 'Science', 74, grade: 'B1', examOrder: 0),
  result('Term 1', 'Mathematics', 74, grade: 'B1', examOrder: 1),
  result('Term 1', 'Science', 78, grade: 'B1', examOrder: 1),
  result(
    'Term 2',
    'Mathematics',
    91,
    grade: 'A1',
    examOrder: 2,
    remark: 'Careful, confident work.',
  ),
  result('Term 2', 'Science', 80, grade: 'A2', examOrder: 2),
  result('Term 2', 'English', 75, grade: 'B1', examOrder: 2),
];

MarkInput mark(String date, String state, {String? note, String? period}) =>
    (date: date, state: state, periodId: period, note: note);

/// Kavya's register, September and October to the 22nd (a Thursday), Monday
/// to Friday: present but for an absence on 7 October with a note, late on
/// the 9th, nothing marked on the 2nd (a holiday the phone cannot know), and
/// two days absent in September.
List<MarkInput> kavyaOctober() => [
  for (final d in [1, 5, 6, 8, 12, 13, 14, 15, 16, 19, 20, 21, 22])
    mark('2026-10-${d.toString().padLeft(2, '0')}', 'present'),
  mark('2026-10-07', 'absent', note: 'Fever - mother called'),
  mark('2026-10-09', 'late', note: 'Bus was late'),
  for (final d in [
    1,
    2,
    3,
    4,
    7,
    8,
    9,
    10,
    11,
    14,
    15,
    16,
    17,
    18,
    21,
    22,
    25,
    28,
    29,
    30,
  ])
    mark('2026-09-${d.toString().padLeft(2, '0')}', 'present'),
  mark('2026-09-23', 'absent'),
  mark('2026-09-24', 'absent'),
];

NoticeBoard schoolNotices() => NoticeBoard(
  unread: 1,
  notices: [
    Notice(
      id: 'n2',
      channelId: 'ch-8a',
      channelName: 'Grade 8 · A announcements',
      author: 'Mrs. Rao',
      at: DateTime(2026, 10, 21, 16, 5),
      body: 'Science project models are due on Monday 27 October.',
    ),
    Notice(
      id: 'n1',
      channelId: 'ch-school',
      channelName: 'Anna Nagar Campus',
      author: 'School office',
      at: DateTime(2026, 10, 20, 9, 30),
      body:
          'Diwali holidays: school is closed from 30 October to 3 November. '
          'Classes resume on Tuesday 4 November.',
    ),
  ],
);

/// Kavya's two bills: Term 2 tuition owed, Term 1 paid.
List<Invoice> kavyaInvoices() => [
  Invoice(
    id: 'inv-t2',
    studentId: 'child-kavya',
    number: 'INV/2026-27/0142',
    title: 'Term 2 tuition',
    net: rupees(4200),
    paid: rupees(0),
    owed: rupees(4200),
    dueOn: DateTime(2026, 11, 10),
    status: InvoiceStatus.due,
  ),
  Invoice(
    id: 'inv-t1',
    studentId: 'child-kavya',
    number: 'INV/2026-27/0061',
    title: 'Term 1 tuition',
    net: rupees(4200),
    paid: rupees(4200),
    owed: rupees(0),
    dueOn: DateTime(2026, 6, 10),
    status: InvoiceStatus.paid,
  ),
];

List<Receipt> kavyaReceipts() => [
  Receipt(
    id: 'r1',
    invoiceId: 'inv-t1',
    invoiceTitle: 'Term 1 tuition',
    amount: rupees(4200),
    method: 'upi',
    status: PaymentStatus.succeeded,
    paidAt: DateTime(2026, 6, 4),
    reference: 'order_Nq8xYz12',
  ),
];

/// ₹1,000 of Kavya's Term 2 bill in a UPI payment the bank has not
/// confirmed yet, started at 08:40 on Thursday.
List<PaymentInProgress> kavyaInProgress() => [
  PaymentInProgress(
    id: 'p-open',
    invoiceId: 'inv-t2',
    invoiceTitle: 'Term 2 tuition',
    amount: rupees(1000),
    method: 'upi',
    startedAt: DateTime(2026, 10, 22, 8, 40),
    holdsUntil: DateTime(2026, 10, 22, 9, 10),
  ),
];

/// A family with everything to show: Kavya's results and bills, Arjun's
/// overdue fees, two notices and three unread messages.
FakeParentGateway fullParent({bool withBills = false}) => FakeParentGateway(
  feesValue: familyFees(),
  results: {'child-kavya': kavyaResults()},
  invoices: withBills ? {'child-kavya': kavyaInvoices()} : null,
  receipts: withBills ? {'child-kavya': kavyaReceipts()} : null,
  board: schoolNotices(),
  unread: 3,
);

FakeAttendanceSource kavyaRegister() =>
    FakeAttendanceSource({'child-kavya': kavyaOctober()});

/// The recommend-us question (S4-PLT-41): asks when [asking], and records
/// what was sent. [failWith] makes the answer fail with that status.
class FakeNpsGateway implements NpsGateway {
  FakeNpsGateway({this.asking = false, this.failWith});

  bool asking;
  final int? failWith;
  final sent = <({int? score, String comment, bool mayContact})>[];

  @override
  Future<bool> ask() async => asking;

  @override
  Future<void> answer({int? score, String comment = '', bool mayContact = false}) async {
    if (failWith != null) throw Exception('nps $failWith');
    sent.add((score: score, comment: comment, mayContact: mayContact));
    asking = false;
  }
}
