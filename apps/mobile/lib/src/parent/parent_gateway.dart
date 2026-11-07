import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_interceptor.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart' show Checkout;
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'parent_models.dart';

/// The API calls behind the parent's own screens (S3-MOB-06), behind an
/// interface a test can fake. Every method throws [ParentFailure] and
/// nothing else.
///
/// Attendance is not here: it is read from the phone's mirror, which the
/// change feed fills (S3-MOB-02/03), so it works with no signal at all.
abstract interface class ParentGateway {
  /// What each of the family's children owes, and the year's billed and
  /// collected across them.
  Future<FeesOverview> fees();

  /// One child's invoices, newest due first.
  Future<List<Invoice>> invoices(String studentId);

  /// One child's payments, newest first.
  Future<List<Receipt>> receipts(String studentId);

  /// One child's payments that have not finished, oldest first: open
  /// checkouts the bank has not confirmed or refused. Never a failed one.
  Future<List<PaymentInProgress>> paymentsInProgress(String studentId);

  /// Opens a payment against [invoiceId] at the aggregator, for
  /// [amountPaise] - any amount from one rupee up to what is left on the
  /// bill - or, when null, for all of it. The server checks the amount
  /// against the bill; the phone's check is a courtesy.
  Future<Checkout> startPayment(String invoiceId, {int? amountPaise});

  /// What the server knows about a payment. Only the aggregator's signed
  /// webhook moves it to succeeded; the checkout sheet's word is a hint.
  Future<PaymentStatus> paymentStatus(String paymentId);

  /// One child's published results, every exam.
  Future<List<SubjectResult>> results(String studentId);

  /// The school's announcements this parent is seated in.
  Future<NoticeBoard> notices();

  /// Unread messages across every conversation this parent is seated in.
  Future<int> unreadMessages();

  /// The days in [from, to] the school calendar says it is closed (a
  /// holiday or a non-working day), as dates with no time.
  Future<Set<DateTime>> closedDays(DateTime from, DateTime to);

  /// The child's class's attendance this month, as a percentage; null when
  /// the school withholds it (a class too small to be anonymous).
  Future<double?> classAttendance(String studentId);

  /// The class's average percentage in each exam the child sat, by exam id.
  /// An exam whose average is withheld is missing from the map.
  Future<Map<String, double>> classExamAverages(String studentId);

  /// One child's day: the lessons on [date] and the school calendar's
  /// entries that touch it (S3-API-38).
  Future<ChildDay> childDay(String studentId, DateTime date);
}

class ApiParentGateway implements ParentGateway {
  ApiParentGateway(this.client);

  final api.CampusOsApi client;

  /// For the chat endpoints read by hand below: signed in, like the rest.
  late final _signedIn = signedInDio(client.dio);

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw ParentFailure.of(error);
    }
  }

  static T _body<T>(T? data) =>
      data ?? (throw const ParentFailure(ParentFailureKind.server));

  static Amount _amount(api.Money m) => Amount(m.paise.toInt(), m.display);

  @override
  Future<FeesOverview> fees() => _guard(() async {
    final finance = client.getFinanceApi();
    // A family is a handful of children; one page of a hundred is all of
    // them, and the totals describe the whole result regardless.
    // Both at once; Future.wait so a failure of one does not leave the
    // other's error unhandled.
    final both = await Future.wait<Object?>([
      finance.getOutstanding(pageSize: 100).then((r) => r.data),
      finance.getCollectionSummary().then((r) => r.data),
    ]);
    final page = _body(both[0] as api.OutstandingPage?);
    final summary = _body(both[1] as api.CollectionSummary?);
    return FeesOverview(
      dues: [
        for (final r in page.items)
          ChildDues(
            studentId: r.studentId,
            studentName: r.studentName,
            className: r.className,
            outstanding: _amount(r.outstanding),
            overdueDays: r.overdueDays.toInt(),
            invoices: r.invoices.toInt(),
          ),
      ],
      billed: _amount(summary.billed),
      collected: _amount(summary.collected),
      outstanding: _amount(summary.outstanding),
      collectedPercent: summary.collectedPercent.toDouble(),
      invoiceCount: summary.invoices.toInt(),
      academicYear: summary.academicYear,
    );
  });

  @override
  Future<List<Invoice>> invoices(String studentId) => _guard(() async {
    final rows = _body(
      (await client.getFinanceApi().listStudentInvoices(
        studentId: studentId,
      )).data,
    );
    return [
      for (final r in rows)
        Invoice(
          id: r.id,
          studentId: r.studentId,
          number: r.number,
          title: r.title,
          net: _amount(r.net),
          paid: _amount(r.paid),
          owed: _amount(r.owed),
          dueOn: r.dueOn.toDateTime(),
          status: switch (r.status.name) {
            'paid' => InvoiceStatus.paid,
            'partPaid' => InvoiceStatus.partPaid,
            'void_' => InvoiceStatus.voided,
            _ => InvoiceStatus.due,
          },
        ),
    ];
  });

  @override
  Future<List<Receipt>> receipts(String studentId) => _guard(() async {
    final rows = _body(
      (await client.getFinanceApi().listStudentReceipts(
        studentId: studentId,
      )).data,
    );
    return [
      for (final r in rows)
        Receipt(
          id: r.id,
          invoiceId: r.invoiceId,
          invoiceTitle: r.invoiceTitle,
          amount: _amount(r.amount),
          method: switch (r.method.name) {
            'bankTransfer' => 'bank_transfer',
            final other => other,
          },
          status: r.status.name == 'refunded'
              ? PaymentStatus.refunded
              : PaymentStatus.succeeded,
          paidAt: r.paidAt == null
              ? null
              : DateTime.tryParse(r.paidAt!)?.toLocal(),
          reference: r.reference,
        ),
    ];
  });

  @override
  Future<List<PaymentInProgress>> paymentsInProgress(String studentId) =>
      _guard(() async {
        final rows = _body(
          (await client.getFinanceApi().listStudentPaymentsInProgress(
            studentId: studentId,
          )).data,
        );
        return [
          for (final r in rows)
            PaymentInProgress(
              id: r.id,
              invoiceId: r.invoiceId,
              invoiceTitle: r.invoiceTitle,
              amount: _amount(r.amount),
              method: r.method,
              startedAt: DateTime.parse(r.startedAt).toLocal(),
              holdsUntil: DateTime.parse(r.holdsUntil).toLocal(),
            ),
        ];
      });

  @override
  Future<Checkout> startPayment(String invoiceId, {int? amountPaise}) =>
      _guard(() async {
        final order = _body(
          (await client.getPaymentsApi().payInvoice(
            invoiceId: invoiceId,
            payInvoice: amountPaise == null
                ? null
                : api.PayInvoice((b) => b..amountPaise = amountPaise),
          )).data,
        );
        return Checkout(
          purchaseId: order.paymentId,
          orderId: order.orderId,
          keyId: order.keyId,
          amountPaise: order.amountPaise.toInt(),
          currency: order.currency,
          upiFirst: true,
        );
      });

  @override
  Future<PaymentStatus> paymentStatus(String paymentId) => _guard(() async {
    final record = _body(
      (await client.getPaymentsApi().getPayment(id: paymentId)).data,
    );
    return switch (record.status.name) {
      'succeeded' => PaymentStatus.succeeded,
      'failed' => PaymentStatus.failed,
      'refunded' => PaymentStatus.refunded,
      _ => PaymentStatus.pending,
    };
  });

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
          grade: r.grade,
          gradeRemark: r.gradeRemark,
          gradeNote: r.gradeNote,
          passed: r.passed,
          absent: r.absent,
          remark: r.remark,
          publishedAt: DateTime.parse(r.publishedAt).toLocal(),
          signedOffBy: r.signedOffBy,
          scaleName: r.gradingScale?.name,
        ),
    ];
  });

  @override
  Future<Set<DateTime>> closedDays(DateTime from, DateTime to) =>
      _guard(() async {
        String iso(DateTime d) =>
            '${d.year.toString().padLeft(4, '0')}-'
            '${d.month.toString().padLeft(2, '0')}-'
            '${d.day.toString().padLeft(2, '0')}';
        final cal = _body(
          (await client.getCalendarApi().getSchoolCalendar(
            from: iso(from),
            to: iso(to),
          )).data,
        );
        final out = <DateTime>{};
        for (final e in cal.entries) {
          if (!e.schoolClosed) continue;
          final start = DateTime.tryParse(e.startsOn);
          final end = DateTime.tryParse(e.endsOn);
          if (start == null || end == null) continue;
          for (
            var d = DateTime(start.year, start.month, start.day);
            !d.isAfter(end) && out.length < 400;
            d = DateTime(d.year, d.month, d.day + 1)
          ) {
            out.add(d);
          }
        }
        return out;
      });

  @override
  Future<ChildDay> childDay(String studentId, DateTime date) =>
      _guard(() async {
        final day =
            '${date.year.toString().padLeft(4, '0')}-'
            '${date.month.toString().padLeft(2, '0')}-'
            '${date.day.toString().padLeft(2, '0')}';
        final t = _body(
          (await client.getMeApi().getMyChildTimetable(
            studentId: studentId,
            date: day,
          )).data,
        );
        int minutes(String hhmm) {
          final m = RegExp(r'^(\d{1,2}):(\d{2})').firstMatch(hhmm);
          return m == null ? 0 : int.parse(m[1]!) * 60 + int.parse(m[2]!);
        }

        return ChildDay(
          date: DateTime(date.year, date.month, date.day),
          lessons: [
            for (final d in t.days)
              if (d.date == day)
                for (final l in d.lessons)
                  DayLesson(
                    periodName: l.periodName,
                    startsAt: minutes(l.startsAt),
                    endsAt: minutes(l.endsAt),
                    subjectName: l.subjectName,
                    teacherName: l.teacherName,
                    room: l.room,
                    covering: l.covering,
                  ),
          ],
          entries: [
            for (final h in t.holidays)
              DayCalendarEntry(title: h.title, schoolClosed: h.schoolClosed),
          ],
        );
      });

  @override
  Future<double?> classAttendance(String studentId) => _guard(() async {
    final c = _body(
      (await client.getAttendanceApi().getAttendanceClassComparison(
        studentId: studentId,
      )).data,
    );
    final whole = c.wholeClass;
    return whole.withheld != null ? null : whole.ratePercent?.toDouble();
  });

  @override
  Future<Map<String, double>> classExamAverages(String studentId) =>
      _guard(() async {
        final c = _body(
          (await client.getExamsApi().getExamClassComparison(
            studentId: studentId,
          )).data,
        );
        final byExam = <String, List<double>>{};
        for (final s in c.subjects) {
          final avg = s.classAveragePercent;
          if (s.withheld != null || avg == null) continue;
          (byExam[s.examId] ??= []).add(avg.toDouble());
        }
        return {
          for (final e in byExam.entries)
            e.key: e.value.reduce((a, b) => a + b) / e.value.length,
        };
      });

  /// The channel list, read as JSON rather than through the generated
  /// models: those throw on an enum value they do not know, and the day the
  /// server adds a kind of channel every phone on this build would lose its
  /// notices and its unread count. The fields read here are checked against
  /// contracts/openapi.json by test/parent/parent_contract_test.dart.
  Future<List<Map<String, Object?>>> _channels() async {
    final response = await _signedIn.get<Object?>('/v1/chat/channels');
    final body = response.data;
    if (body is! Map || body['items'] is! List) {
      throw const ParentFailure(ParentFailureKind.server);
    }
    return [
      for (final c in body['items'] as List)
        if (c is Map) c.cast<String, Object?>(),
    ];
  }

  @override
  Future<int> unreadMessages() => _guard(() async {
    final channels = await _channels();
    return channels.fold<int>(
      0,
      (sum, c) => sum + ((c['unreadCount'] as num?)?.toInt() ?? 0),
    );
  });

  /// How many announcement channels, and how far back in each, the board
  /// reads. A parent of three at one campus sits in four or five.
  static const _maxChannels = 8;
  static const _perChannel = 20;

  @override
  Future<NoticeBoard> notices() => _guard(() async {
    final channels =
        [
          for (final c in await _channels())
            if (c['kind'] == 'announcement' &&
                c['status'] != 'pending_moderator')
              c,
        ]..sort(
          (a, b) => '${b['lastMessageAt']}'.compareTo('${a['lastMessageAt']}'),
        );
    final shown = channels.take(_maxChannels).toList();
    final feeds = await Future.wait([
      for (final c in shown)
        _signedIn.get<Object?>(
          '/v1/chat/channels/${c['id']}/messages',
          queryParameters: {'limit': _perChannel},
        ),
    ]);
    final notices = <Notice>[];
    for (var i = 0; i < shown.length; i++) {
      final body = feeds[i].data;
      if (body is! Map || body['messages'] is! List) continue;
      for (final m in body['messages'] as List) {
        if (m is! Map) continue;
        // A message held for quiet hours is not delivered yet; only its
        // author and the channel's moderators see it.
        if (m['held'] == true) continue;
        final at = DateTime.tryParse('${m['receivedAt']}');
        if (at == null || m['id'] is! String) continue;
        notices.add(
          Notice(
            id: m['id'] as String,
            channelId: '${shown[i]['id']}',
            channelName: '${shown[i]['name']}',
            author: '${m['authorLabel'] ?? ''}',
            at: at.toLocal(),
            body: m['body'] as String?,
            withdrawn: m['withdrawn'] == true,
          ),
        );
      }
    }
    notices.sort((a, b) => b.at.compareTo(a.at));
    return NoticeBoard(
      notices: notices,
      unread: shown.fold<int>(
        0,
        (sum, c) => sum + ((c['unreadCount'] as num?)?.toInt() ?? 0),
      ),
    );
  });
}

final parentGatewayProvider = Provider<ParentGateway>(
  (ref) => ApiParentGateway(ref.watch(apiProvider)),
);
