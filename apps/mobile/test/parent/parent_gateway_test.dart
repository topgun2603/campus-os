import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile/src/parent/parent_gateway.dart';
import 'package:campus_os_mobile/src/parent/parent_models.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support.dart';

typedef Answer = ({int status, Object? body});

/// A fake server that can also set the request id header, so a failure's
/// reference is what the server said.
class _Server implements HttpClientAdapter {
  _Server(this.handle);

  final Answer Function(RequestOptions options) handle;
  final seen = <RequestOptions>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    seen.add(options);
    final answer = handle(options);
    return ResponseBody.fromString(
      answer.body == null ? '' : jsonEncode(answer.body),
      answer.status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
        'x-request-id': ['req_${options.path.hashCode.abs()}'],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

/// The real generated client and the real token interceptor over a fake
/// server: what is tested is the wire.
Future<(ApiParentGateway, _Server)> gatewayOver(
  Answer Function(RequestOptions request) handle,
) async {
  final server = _Server(handle);
  final container = ProviderContainer(
    overrides: [
      keyValueStoreProvider.overrideWithValue(
        MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      ),
      authGatewayProvider.overrideWithValue(FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      httpClientAdapterProvider.overrideWithValue(server),
    ],
  );
  addTearDown(container.dispose);
  await container.read(authControllerProvider.future);
  return (ApiParentGateway(container.read(apiProvider)), server);
}

Map<String, Object?> money(int paise, String display) => {
  'paise': paise,
  'display': display,
};

void main() {
  group('fees', () {
    test('what each child owes, and the family year', () async {
      final (gateway, server) = await gatewayOver((r) {
        if (r.path == '/v1/finance/outstanding') {
          return (
            status: 200,
            body: {
              'items': [
                {
                  'studentId': 'child-kavya',
                  'studentName': 'Kavya Iyer',
                  'className': 'Grade 8-A',
                  'outstanding': money(420000, '₹4,200'),
                  'overdueDays': 12,
                  'invoices': 2,
                },
              ],
              'page': 1,
              'pageSize': 100,
              'total': 1,
              'totalOutstanding': money(420000, '₹4,200'),
            },
          );
        }
        if (r.path == '/v1/finance/collection') {
          return (
            status: 200,
            body: {
              'billed': money(5800000, '₹58,000'),
              'collected': money(5380000, '₹53,800'),
              'outstanding': money(420000, '₹4,200'),
              'collectedPercent': 92.8,
              'invoices': 6,
              'academicYear': '2026-27',
            },
          );
        }
        return (status: 404, body: null);
      });

      final fees = await gateway.fees();
      final kavya = fees.duesFor('child-kavya')!;
      expect(kavya.outstanding.paise, 420000);
      expect(kavya.outstanding.display, '₹4,200');
      expect((kavya.overdueDays, kavya.invoices), (12, 2));
      expect(fees.collectedPercent, 92.8);
      expect(fees.academicYear, '2026-27');
      // A family is one page: every child at once.
      final asked = server.seen.firstWhere(
        (o) => o.path == '/v1/finance/outstanding',
      );
      expect(asked.queryParameters['pageSize'], 100);
    });

    test('a 403 is not shared, with the server reference kept', () async {
      final (gateway, _) = await gatewayOver(
        (r) => (status: 403, body: {'message': 'No'}),
      );
      await expectLater(
        gateway.fees(),
        throwsA(
          isA<ParentFailure>()
              .having((f) => f.kind, 'kind', ParentFailureKind.forbidden)
              .having((f) => f.traceId, 'traceId', startsWith('req_')),
        ),
      );
    });

    test('a child\'s bills and receipts, asked by studentId', () async {
      final (gateway, server) = await gatewayOver((r) {
        if (r.path == '/v1/finance/invoices') {
          return (
            status: 200,
            body: [
              {
                'id': 'inv-1',
                'studentId': 'child-kavya',
                'number': 'INV/2026-27/0142',
                'title': 'Term 2 tuition',
                'academicYear': '2026-27',
                'instalmentNo': 2,
                'issuedOn': '2026-09-01',
                'dueOn': '2026-10-10',
                'net': money(420000, '₹4,200'),
                'paid': money(100000, '₹1,000'),
                'owed': money(320000, '₹3,200'),
                'payable': true,
                'status': 'part_paid',
              },
              {
                'id': 'inv-0',
                'studentId': 'child-kavya',
                'number': 'INV/2026-27/0090',
                'title': 'Term 1 tuition',
                'academicYear': '2026-27',
                'instalmentNo': 1,
                'issuedOn': '2026-04-01',
                'dueOn': '2026-04-10',
                'net': money(420000, '₹4,200'),
                'paid': money(420000, '₹4,200'),
                'owed': money(0, '₹0'),
                'payable': false,
                'status': 'void',
              },
            ],
          );
        }
        if (r.path == '/v1/finance/receipts') {
          return (
            status: 200,
            body: [
              {
                'id': 'rcpt-1',
                'invoiceId': 'inv-0',
                'invoiceNumber': 'INV/2026-27/0090',
                'invoiceTitle': 'Term 1 tuition',
                'amount': money(420000, '₹4,200'),
                'method': 'bank_transfer',
                'status': 'succeeded',
                'paidAt': '2026-04-05T08:00:00.000Z',
                'receiptNo': 'R-1',
                'reference': 'order_1',
              },
            ],
          );
        }
        return (status: 404, body: null);
      });

      final invoices = await gateway.invoices('child-kavya');
      expect(invoices.first.status, InvoiceStatus.partPaid);
      expect(invoices.first.owed.paise, 320000);
      expect(invoices.first.dueOn, DateTime(2026, 10, 10));
      expect(invoices.first.payable, isTrue);
      expect(invoices.last.status, InvoiceStatus.voided);
      final receipts = await gateway.receipts('child-kavya');
      expect(receipts.single.method, 'bank_transfer');
      expect(receipts.single.status, PaymentStatus.succeeded);
      expect(receipts.single.reference, 'order_1');
      for (final o in server.seen) {
        expect(o.queryParameters['studentId'], 'child-kavya');
      }
    });

    test('a 403 on bills is not shared, not "unavailable"', () async {
      final (gateway, _) = await gatewayOver(
        (r) => (status: 403, body: {'message': 'No'}),
      );
      await expectLater(
        gateway.invoices('child-kavya'),
        throwsA(
          isA<ParentFailure>().having(
            (f) => f.kind,
            'kind',
            ParentFailureKind.forbidden,
          ),
        ),
      );
    });
  });

  group('paying', () {
    test('opens the order for the invoice, naming no amount', () async {
      final (gateway, server) = await gatewayOver(
        (r) => (
          status: 201,
          body: {
            'paymentId': 'pay-1',
            'orderId': 'order_Nq8',
            'amountPaise': 420000,
            'currency': 'INR',
            'keyId': 'rzp_test_1',
          },
        ),
      );
      final checkout = await gateway.startPayment('inv-1');
      expect(checkout.purchaseId, 'pay-1');
      expect(checkout.amountPaise, 420000);
      final sent = server.seen.single;
      expect(sent.path, '/v1/finance/invoices/inv-1/payments');
      expect(sent.method, 'POST');
      // The invoice is in the path and the amount is the server's: no body.
      expect(sent.data, isNull);
    });

    test('part of a bill: the amount in the body, the UPI apps first '
        '(S2-PAY-12)', () async {
      final (gateway, server) = await gatewayOver(
        (r) => (
          status: 201,
          body: {
            'paymentId': 'pay-2',
            'orderId': 'order_Nq9',
            'amountPaise': 150000,
            'currency': 'INR',
            'keyId': 'rzp_test_1',
          },
        ),
      );
      final checkout = await gateway.startPayment('inv-1', amountPaise: 150000);
      expect(checkout.amountPaise, 150000);
      expect(checkout.upiFirst, isTrue);
      final sent = server.seen.single;
      expect(sent.path, '/v1/finance/invoices/inv-1/payments');
      final body = sent.data is String
          ? jsonDecode(sent.data as String)
          : sent.data;
      expect(body, {'amountPaise': 150000});
    });

    test('payments in progress are read for one child', () async {
      final (gateway, server) = await gatewayOver(
        (r) => (
          status: 200,
          body: [
            {
              'id': 'pay-3',
              'invoiceId': 'inv-1',
              'invoiceNumber': 'INV/2026-27/0142',
              'invoiceTitle': 'Term 2 tuition',
              'amount': money(100000, '₹1,000'),
              'method': 'upi',
              'startedAt': '2026-10-22T03:10:00.000Z',
              'holdsUntil': '2026-10-22T03:40:00.000Z',
            },
          ],
        ),
      );
      final open = await gateway.paymentsInProgress('child-kavya');
      expect(open.single.id, 'pay-3');
      expect(open.single.amount.paise, 100000);
      expect(open.single.invoiceId, 'inv-1');
      expect(
        open.single.holdsUntil.difference(open.single.startedAt),
        const Duration(minutes: 30),
      );
      final sent = server.seen.single;
      expect(sent.path, '/v1/finance/payments-in-progress');
      expect(sent.queryParameters['studentId'], 'child-kavya');
    });

    test("today's answer for a parent is 403", () async {
      final (gateway, _) = await gatewayOver(
        (r) => (status: 403, body: {'message': 'invoicing_payments W'}),
      );
      await expectLater(
        gateway.startPayment('inv-1'),
        throwsA(
          isA<ParentFailure>().having(
            (f) => f.kind,
            'kind',
            ParentFailureKind.forbidden,
          ),
        ),
      );
    });

    test('409 and 422 say paid already and not payable', () async {
      for (final (code, kind) in [
        (409, ParentFailureKind.alreadyPaid),
        (422, ParentFailureKind.notPayable),
      ]) {
        final (gateway, _) = await gatewayOver(
          (r) => (status: code, body: {'message': 'x'}),
        );
        await expectLater(
          gateway.startPayment('inv-1'),
          throwsA(isA<ParentFailure>().having((f) => f.kind, 'kind', kind)),
        );
      }
    });

    test('a payment is only as paid as the server says', () async {
      final statuses = ['pending', 'succeeded', 'failed', 'refunded'];
      final expected = PaymentStatus.values;
      for (var i = 0; i < statuses.length; i++) {
        final (gateway, _) = await gatewayOver(
          (r) => (
            status: 200,
            body: {
              'id': 'pay-1',
              'invoiceId': 'inv-1',
              'mandateId': null,
              'amountPaise': 420000,
              'amount': '₹4,200',
              'status': statuses[i],
              'escrowState': 'held',
              'method': 'upi',
              'provider': 'razorpay',
              'providerRef': 'order_Nq8',
              'paidAt': null,
              'settledAt': null,
            },
          ),
        );
        expect(await gateway.paymentStatus('pay-1'), expected[i]);
      }
    });
  });

  test('results map onto subjects, absent and ungraded included', () async {
    final (gateway, server) = await gatewayOver(
      (r) => (
        status: 200,
        body: [
          {
            'absent': false,
            'academicYear': '2026-27',
            'examId': 'e1',
            'examName': 'Term 2',
            'grade': 'A1',
            'gradeNote': null,
            'gradePoint': 10,
            'gradeRemark': 'Outstanding',
            'gradingScale': {'id': 's1', 'name': 'CBSE 9-point', 'revision': 2},
            'marks': 91,
            'passed': true,
            'percentage': 91,
            'publishedAt': '2026-10-12T06:30:00.000Z',
            'remark': 'Careful work',
            'signedOffBy': 'Mrs. Rao',
            'subjectId': 'maths',
            'subjectName': 'Mathematics',
            'totalMarks': 100,
          },
          {
            'absent': true,
            'academicYear': '2026-27',
            'examId': 'e1',
            'examName': 'Term 2',
            'grade': null,
            'gradeNote': 'Absent',
            'gradePoint': null,
            'gradeRemark': null,
            'gradingScale': null,
            'marks': null,
            'passed': null,
            'percentage': null,
            'publishedAt': '2026-10-12T06:30:00.000Z',
            'remark': null,
            'signedOffBy': 'Mrs. Rao',
            'subjectId': 'sci',
            'subjectName': 'Science',
            'totalMarks': 80,
          },
        ],
      ),
    );
    final rows = await gateway.results('child-kavya');
    expect(server.seen.single.queryParameters['studentId'], 'child-kavya');
    expect(rows.first.grade, 'A1');
    expect(rows.first.scaleName, 'CBSE 9-point');
    expect(rows.last.absent, isTrue);
    expect(rows.last.marks, isNull);
    final report = reportsOf(rows).single;
    expect(report.percent, 91);
  });

  group('notices and the unread count', () {
    Answer chat(RequestOptions r) {
      if (r.path == '/v1/chat/channels') {
        return (
          status: 200,
          body: {
            'items': [
              {
                'id': 'ch-a',
                'branchId': 'b',
                'kind': 'announcement',
                'name': 'Grade 8 · A announcements',
                'status': 'open',
                'unreadCount': 2,
                'lastMessageAt': '2026-10-21T10:00:00Z',
              },
              {
                'id': 'ch-d',
                'branchId': 'b',
                'kind': 'direct',
                'name': 'Mrs. Rao',
                'status': 'open',
                'unreadCount': 3,
              },
              // A kind this build has never heard of: counted, not fatal.
              {
                'id': 'ch-x',
                'branchId': 'b',
                'kind': 'broadcast-v2',
                'name': 'Something new',
                'status': 'open',
                'unreadCount': 1,
              },
              {
                'id': 'ch-p',
                'branchId': 'b',
                'kind': 'announcement',
                'name': 'Pending',
                'status': 'pending_moderator',
                'unreadCount': 0,
              },
            ],
          },
        );
      }
      if (r.path == '/v1/chat/channels/ch-a/messages') {
        return (
          status: 200,
          body: {
            'channelId': 'ch-a',
            'nextBefore': null,
            'withheldFields': <String>[],
            'messages': [
              {
                'id': 'm2',
                'channelId': 'ch-a',
                'authorUserId': 'u',
                'authorLabel': 'Mrs. Rao',
                'body': 'Project models due Monday.',
                'clientTs': '2026-10-21T10:00:00Z',
                'receivedAt': '2026-10-21T10:00:01Z',
                'held': false,
                'withdrawn': false,
                'attachments': <Object>[],
              },
              {
                'id': 'm-held',
                'channelId': 'ch-a',
                'authorUserId': 'u',
                'authorLabel': 'Mrs. Rao',
                'body': 'Held for quiet hours',
                'clientTs': '2026-10-21T23:00:00Z',
                'receivedAt': '2026-10-21T23:00:01Z',
                'held': true,
                'withdrawn': false,
                'attachments': <Object>[],
              },
              {
                'id': 'm1',
                'channelId': 'ch-a',
                'authorUserId': 'u',
                'authorLabel': 'School office',
                'clientTs': '2026-10-20T09:00:00Z',
                'receivedAt': '2026-10-20T09:00:01Z',
                'held': false,
                'withdrawn': true,
                'attachments': <Object>[],
              },
            ],
          },
        );
      }
      return (status: 404, body: null);
    }

    test('unread is every seat summed, whatever kind', () async {
      final (gateway, _) = await gatewayOver(chat);
      expect(await gateway.unreadMessages(), 6);
    });

    test('notices are announcement posts, newest first, held ones left '
        'out and withdrawn ones kept as such', () async {
      final (gateway, server) = await gatewayOver(chat);
      final board = await gateway.notices();
      expect([for (final n in board.notices) n.id], ['m2', 'm1']);
      expect(board.notices.first.channelName, 'Grade 8 · A announcements');
      expect(board.notices.last.withdrawn, isTrue);
      expect(board.notices.last.body, isNull);
      expect(board.unread, 2);
      // Only the open announcement channel's feed was read.
      expect(
        server.seen.map((o) => o.path),
        isNot(contains('/v1/chat/channels/ch-p/messages')),
      );
    });

    test('a body that is not the envelope is a server failure', () async {
      final (gateway, _) = await gatewayOver(
        (r) => (status: 200, body: ['not', 'an', 'envelope']),
      );
      await expectLater(
        gateway.unreadMessages(),
        throwsA(
          isA<ParentFailure>().having(
            (f) => f.kind,
            'kind',
            ParentFailureKind.server,
          ),
        ),
      );
    });
  });

  group('a child’s day', () {
    Map<String, Object?> lesson(String period, int ordinal, String from) => {
      'periodId': 'p$ordinal',
      'periodName': period,
      'periodOrdinal': ordinal,
      'startsAt': from,
      'endsAt': '${from.substring(0, 3)}50',
      'branchId': 'b1',
      'timetableEntryId': 'e$ordinal',
      'sectionId': 's1',
      'sectionLabel': 'Grade 8-A',
      'subjectId': 'sub$ordinal',
      'subjectName': 'Subject $ordinal',
      'room': null,
      'teacherStaffId': null,
      'teacherName': 'Mrs Rao',
      'covering': false,
      'cover': null,
    };

    Map<String, Object?> body(
      String date,
      List<Object?> lessons,
      List<Object?> holidays,
    ) => {
      'as': 'pupil',
      'studentId': 'child-kavya',
      'staffId': null,
      'from': date,
      'to': date,
      'periods': <Object?>[],
      'days': [
        {'date': date, 'dayOfWeek': 4, 'lessons': lessons},
      ],
      'holidays': holidays,
    };

    test('lessons in bell order and the calendar, for the day asked', () async {
      final (gateway, server) = await gatewayOver((r) {
        if (r.path == '/v1/me/children/child-kavya/timetable') {
          return (
            status: 200,
            body: body(
              '2026-10-22',
              [lesson('P2', 2, '09:40'), lesson('P1', 1, '08:40')],
              [
                {
                  'id': 'h1',
                  'kind': 'event',
                  'title': 'Sports Day',
                  'startsOn': '2026-10-22',
                  'endsOn': '2026-10-22',
                  'schoolClosed': false,
                },
              ],
            ),
          );
        }
        return (status: 404, body: null);
      });

      final day = await gateway.childDay('child-kavya', DateTime(2026, 10, 22));
      expect(day.lessons.map((l) => l.periodName), ['P1', 'P2']);
      expect(day.lessons.first.startsAt, 8 * 60 + 40);
      expect(day.lessons.first.subjectName, 'Subject 1');
      expect(day.happenings.single.title, 'Sports Day');
      expect(day.closure, isNull);
      expect(server.seen.single.queryParameters['date'], '2026-10-22');
    });

    test('a closure is a closure, with no lessons', () async {
      final (gateway, _) = await gatewayOver(
        (r) => (
          status: 200,
          body: body('2026-11-08', [], [
            {
              'id': 'h2',
              'kind': 'holiday',
              'title': 'Diwali',
              'startsOn': '2026-11-08',
              'endsOn': '2026-11-10',
              'schoolClosed': true,
            },
          ]),
        ),
      );
      final day = await gateway.childDay('child-kavya', DateTime(2026, 11, 8));
      expect(day.lessons, isEmpty);
      expect(day.closure?.title, 'Diwali');
    });

    test('403, 404 and 500 are each their own failure', () async {
      for (final (status, kind) in [
        (403, ParentFailureKind.forbidden),
        (404, ParentFailureKind.notFound),
        (500, ParentFailureKind.server),
      ]) {
        final (gateway, _) = await gatewayOver(
          (r) => (status: status, body: {'message': 'No'}),
        );
        await expectLater(
          gateway.childDay('child-x', DateTime(2026, 10, 22)),
          throwsA(isA<ParentFailure>().having((f) => f.kind, 'kind', kind)),
        );
      }
    });

    test('a body this build cannot read is a failure, not a crash', () async {
      final (gateway, _) = await gatewayOver(
        (r) => (status: 200, body: {'days': 'none'}),
      );
      await expectLater(
        gateway.childDay('child-kavya', DateTime(2026, 10, 22)),
        throwsA(isA<ParentFailure>()),
      );
    });
  });

  test('no network is offline, and nothing else', () async {
    final (gateway, _) = await gatewayOver(
      (r) => throw DioException(
        requestOptions: r,
        type: DioExceptionType.connectionError,
        error: const SocketException('down'),
      ),
    );
    await expectLater(
      gateway.results('child-kavya'),
      throwsA(
        isA<ParentFailure>().having(
          (f) => f.kind,
          'kind',
          ParentFailureKind.offline,
        ),
      ),
    );
  });
}
