import 'dart:convert';

import 'package:campus_os_mobile/src/teacher/exam_marks.dart';
import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/exams/exam_marks_outbox.dart'
    show apiSentence;
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/local_database_host.dart';
import 'package:campus_os_mobile_core/sync/outbox.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support.dart';

/// Exam marks' rules and the outbox's marks handler (S4-MOB-40), without a
/// screen: what a typed mark may be, the API's sentence, and the real handler
/// on the real client against a fake server.
const _sheet = {
  'paperId': 'p-maths',
  'totalMarks': 100,
  'status': 'entering',
  'open': true,
  'rows': <Object?>[],
};

void main() {
  group('the handler and the rules', () {
    test('typed marks: blank, decimals, above the total', () {
      expect(typedMark('', 100), MarkTyped.ok);
      expect(typedMark('42', 100), MarkTyped.ok);
      expect(typedMark('42.25', 100), MarkTyped.ok);
      expect(typedMark('42.', 100), MarkTyped.ok);
      expect(typedMark('100', 100), MarkTyped.ok);
      expect(typedMark('100.01', 100), MarkTyped.over);
      expect(typedMark('4.567', 100), MarkTyped.format);
      expect(typedMark('-1', 100), MarkTyped.format);
      expect(typedMark('abc', 100), MarkTyped.format);
    });

    test('the API sentence, from a string or a list', () {
      DioException refusal(Object? data) => DioException(
        requestOptions: RequestOptions(path: '/'),
        type: DioExceptionType.badResponse,
        response: Response(
          requestOptions: RequestOptions(path: '/'),
          statusCode: 422,
          data: data,
        ),
      );
      expect(apiSentence(refusal({'message': 'Too many.'})), 'Too many.');
      expect(
        apiSentence(
          refusal({
            'message': ['First.', 'Second.'],
          }),
        ),
        'First. Second.',
      );
      expect(apiSentence(refusal(null)), isNull);
      final f = MarksFailure.of(refusal({'message': 'Too many.'}));
      expect(f.kind, ParentFailureKind.notPayable);
      expect(f.sentence, 'Too many.');
    });

    test('the real handler: one PUT per paper; a refusal is kept with the '
        'API sentence; offline stays queued', () async {
      var status = 200;
      final http = FakeHttp(
        (o) => status == 200
            ? (status: 200, body: _sheet)
            : (
                status: status,
                body: {'message': 'Marks for this paper are handed in.'},
              ),
      );
      final c = ProviderContainer(
        overrides: [
          keyValueStoreProvider.overrideWithValue(
            MemoryKeyValueStore({StoreKeys.session: storedSession()}),
          ),
          authGatewayProvider.overrideWithValue(FakeAuthGateway()),
          apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
          httpClientAdapterProvider.overrideWithValue(http),
          localDatabaseFilesProvider.overrideWithValue(MemoryDatabaseFiles()),
          syncAutoStartProvider.overrideWithValue(false),
          outboxProvider.overrideWith((ref) {
            final db = ref.watch(localDatabaseProvider);
            if (db == null) return null;
            return Outbox(db, handlers: ref.watch(outboxHandlersProvider));
          }),
        ],
      );
      addTearDown(c.dispose);
      await c.read(authControllerProvider.future);
      final outbox = c.read(outboxProvider)!;
      final db = c.read(localDatabaseProvider)!;

      await outbox.queueExamMarks(
        paperId: 'p-maths',
        entries: const [ExamMarkInput(studentId: 'bilal', marks: 64.5)],
      );
      await outbox.queueExamMarks(
        paperId: 'p-maths',
        entries: const [
          ExamMarkInput(studentId: 'chitra', absent: true),
          ExamMarkInput(studentId: 'bilal', marks: 65),
        ],
      );
      expect(await db.select(db.outboxEntries).get(), hasLength(1));
      await outbox.flush();
      final puts = [
        for (final o in http.seen)
          if (o.method == 'PUT') o,
      ];
      expect(puts, hasLength(1));
      expect(puts.single.path, endsWith('/v1/exams/papers/p-maths/marks'));
      final body = puts.single.data is String
          ? jsonDecode(puts.single.data as String)
          : puts.single.data;
      expect(body, {
        'entries': [
          {'studentId': 'bilal', 'marks': 65},
          {'studentId': 'chitra', 'absent': true},
        ],
      });
      expect(await db.select(db.outboxEntries).get(), isEmpty);

      status = 409;
      await outbox.queueExamMarks(
        paperId: 'p-maths',
        entries: const [ExamMarkInput(studentId: 'bilal', marks: 66)],
      );
      await outbox.flush();
      final refused = (await db.select(db.outboxEntries).get()).single;
      expect(refused.state, OutboxState.failed);
      expect(
        ExamMarksHandler.sentenceOf(refused.lastError),
        'Marks for this paper are handed in.',
      );
    });
  });
}
