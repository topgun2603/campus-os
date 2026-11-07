import 'dart:convert';

import 'package:campus_os_api/campus_os_api.dart' show CampusOsApi;
import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/sync/feed.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/local_database_host.dart';
import 'package:campus_os_mobile_core/sync/outbox.dart';
import 'package:campus_os_mobile_core/sync/outbox_handlers.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/sync/synced_tables.dart';
import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';
import 'sync_fakes.dart';

/// The real handlers, on the real generated client and token interceptor,
/// against a fake server.
///
/// [held]: queuing does not send at once, so a test decides when the flush
/// happens and what is in it.
Future<ProviderContainer> containerWith(
  FakeHttp http, {
  FakeFeed? feed,
  bool held = true,
}) async {
  final container = ProviderContainer(
    overrides: [
      keyValueStoreProvider.overrideWithValue(
        MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      ),
      authGatewayProvider.overrideWithValue(FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      httpClientAdapterProvider.overrideWithValue(http),
      localDatabaseFilesProvider.overrideWithValue(MemoryDatabaseFiles()),
      syncAutoStartProvider.overrideWithValue(false),
      if (feed != null) feedGatewayProvider.overrideWithValue(feed),
      if (held)
        outboxProvider.overrideWith((ref) {
          final db = ref.watch(localDatabaseProvider);
          if (db == null) return null;
          return Outbox(db, handlers: ref.watch(outboxHandlersProvider));
        }),
    ],
  );
  addTearDown(container.dispose);
  await container.read(authControllerProvider.future);
  return container;
}

Map<String, dynamic> bodyOf(RequestOptions o) =>
    (o.data is String ? jsonDecode(o.data as String) : o.data)
        as Map<String, dynamic>;

/// An attendance batch answered mark by mark with [outcome].
({int status, Object? body}) attendanceAnswer(
  RequestOptions o, {
  String Function(Map<String, dynamic> mark) outcome = _created,
}) {
  final body = bodyOf(o);
  final marks = (body['marks'] as List).cast<Map<String, dynamic>>();
  final results = [
    for (final m in marks)
      {
        'studentId': m['studentId'],
        'periodId': m['periodId'],
        'outcome': outcome(m),
      },
  ];
  return (
    status: 200,
    body: {
      'date': body['date'],
      'created': results.length,
      'updated': 0,
      'unchanged': 0,
      'refused': 0,
      'results': results,
    },
  );
}

String _created(Map<String, dynamic> _) => 'created';

Future<List<OutboxEntry>> outboxRows(ProviderContainer c) {
  final db = c.read(localDatabaseProvider)!;
  return db.select(db.outboxEntries).get();
}

void main() {
  group('attendance', () {
    test('marks go as one register per day, as the teacher, with their keys '
        'and the time they were marked', () async {
      final http = FakeHttp(attendanceAnswer);
      final c = await containerWith(http);
      final outbox = c.read(outboxProvider)!;

      final marked = DateTime.utc(2026, 10, 22, 9, 5);
      final a = await withClock(
        Clock.fixed(marked),
        () => outbox.markAttendance(
          studentId: 's1',
          date: '2026-10-22',
          state: 'absent',
          note: 'Fever',
        ),
      );
      await outbox.markAttendance(
        studentId: 's2',
        date: '2026-10-22',
        state: 'late',
      );
      await outbox.markAttendance(
        studentId: 's3',
        date: '2026-10-21',
        state: 'present',
      );
      await outbox.flush();

      final posts = [
        for (final o in http.seen)
          if (o.path.endsWith('/v1/attendance/batch')) o,
      ];
      expect(posts, hasLength(2), reason: 'one request per day');
      final day = bodyOf(
        posts.firstWhere((o) => bodyOf(o)['date'] == '2026-10-22'),
      );
      expect(day['source'], 'teacher');
      final marks = (day['marks'] as List).cast<Map<String, dynamic>>();
      expect([for (final m in marks) m['studentId']], ['s1', 's2']);
      expect(marks[0]['state'], 'absent');
      expect(marks[0]['note'], 'Fever');
      expect(marks[0]['idempotencyKey'], a.idempotencyKey);
      expect(marks[0]['clientTs'], '2026-10-22T09:05:00.000Z');
      expect(marks[1]['state'], 'late');
      expect(http.authorizations.first, 'Bearer access-stored');
      expect(await outboxRows(c), isEmpty);
    });

    test('two periods of one child in one day are two requests', () {
      const handler = AttendanceMarkHandler(_noClient);
      OutboxEntry entry(int id, String student, String? period) => OutboxEntry(
        id: id,
        kind: AttendanceMarkHandler.kindName,
        entity: AttendanceMarkHandler.entityOf(
          studentId: student,
          date: '2026-10-22',
          periodId: period,
        ),
        idempotencyKey: 'k$id',
        payload: jsonEncode({
          'studentId': student,
          'date': '2026-10-22',
          'state': 'present',
          'periodId': ?period,
        }),
        clientTs: '2026-10-22T09:00:00.000Z',
        createdAt: DateTime(2026),
        updatedAt: DateTime(2026),
        state: OutboxState.sending,
        attempts: 0,
        solo: false,
      );

      final batches = handler.batches([
        entry(1, 's1', 'p1'),
        entry(2, 's2', 'p1'),
        entry(3, 's1', 'p2'),
      ]);

      expect(
        [
          for (final b in batches) [for (final e in b) e.id],
        ],
        [
          [1, 2],
          [3],
        ],
      );
    });

    test(
      'a mark the server outranks is kept as a conflict; the rest clear',
      () async {
        final http = FakeHttp(
          (o) => attendanceAnswer(
            o,
            outcome: (m) => m['studentId'] == 's1' ? 'refused' : 'unchanged',
          ),
        );
        final c = await containerWith(http);
        final outbox = c.read(outboxProvider)!;
        await outbox.markAttendance(
          studentId: 's1',
          date: '2026-10-22',
          state: 'absent',
        );
        await outbox.markAttendance(
          studentId: 's2',
          date: '2026-10-22',
          state: 'present',
        );

        final result = await outbox.flush();

        expect(result.conflicts, 1);
        final left = (await outboxRows(c)).single;
        expect(left.state, OutboxState.conflict);
        expect(left.lastError, 'outranked');
        expect(
          await outbox
              .watchEntity(
                AttendanceMarkHandler.entityOf(
                  studentId: 's1',
                  date: '2026-10-22',
                ),
              )
              .first,
          OutboxEntityStatus.conflict,
        );
      },
    );

    test(
      'a register refused whole finds the child it was refused for',
      () async {
        final http = FakeHttp((o) {
          final marks = (bodyOf(o)['marks'] as List)
              .cast<Map<String, dynamic>>();
          // A child outside this teacher's classes: the whole batch is refused.
          if (marks.any((m) => m['studentId'] == 'not-mine')) {
            return (status: 403, body: {'message': 'Forbidden'});
          }
          return attendanceAnswer(o);
        });
        final c = await containerWith(http);
        final outbox = c.read(outboxProvider)!;
        for (final s in ['s1', 'not-mine', 's2']) {
          await outbox.markAttendance(
            studentId: s,
            date: '2026-10-22',
            state: 'present',
          );
        }

        await outbox.flush();

        final left = (await outboxRows(c)).single;
        expect(jsonDecode(left.payload)['studentId'], 'not-mine');
        expect(left.state, OutboxState.failed);
        expect(left.lastError, 'forbidden (403)');
      },
    );

    test('marked again before it went: only the last mark is sent', () async {
      final http = FakeHttp(attendanceAnswer);
      final c = await containerWith(http);
      final outbox = c.read(outboxProvider)!;
      await outbox.markAttendance(
        studentId: 's1',
        date: '2026-10-22',
        state: 'absent',
      );
      await outbox.markAttendance(
        studentId: 's1',
        date: '2026-10-22',
        state: 'present',
      );

      await outbox.flush();

      final marks = bodyOf(http.seen.single)['marks'] as List;
      expect(marks.single['state'], 'present');
    });
  });

  test(
    'a 200 whose body this build cannot read still clears the queue',
    () async {
      // A newer server's answer: a field or enum value this build does not
      // know. The marks landed; sending them again until the outbox gave up
      // would be wrong.
      final http = FakeHttp(
        (o) => (
          status: 200,
          body: {
            'date': '2026-10-22',
            'results': [
              {'studentId': 's1', 'outcome': 'merged-by-principal'},
            ],
          },
        ),
      );
      final c = await containerWith(http);
      final outbox = c.read(outboxProvider)!;
      await outbox.markAttendance(
        studentId: 's1',
        date: '2026-10-22',
        state: 'present',
      );

      final result = await outbox.flush();

      expect(result.failure, isNull);
      expect(result.accepted, 1);
      expect(await outboxRows(c), isEmpty);
    },
  );

  group('removing an attendance remark', () {
    test('is a DELETE on the remark, for the day or the period', () async {
      final http = FakeHttp((o) => (status: 204, body: null));
      final c = await containerWith(http);
      final outbox = c.read(outboxProvider)!;
      await outbox.clearAttendanceRemark(studentId: 's1', date: '2026-10-22');
      await outbox.clearAttendanceRemark(
        studentId: 's2',
        date: '2026-10-22',
        periodId: 'p3',
      );

      await outbox.flush();

      expect(http.seen, hasLength(2));
      expect(
        http.seen.every((o) => o.method == 'DELETE'),
        isTrue,
        reason: 'the batch cannot clear a remark: blank means leave it',
      );
      final day = http.seen.firstWhere((o) => o.path.contains('/s1/'));
      expect(
        day.path,
        endsWith('/v1/attendance/2026-10-22/students/s1/remark'),
      );
      expect(day.queryParameters.containsKey('periodId'), isFalse);
      final period = http.seen.firstWhere((o) => o.path.contains('/s2/'));
      expect(period.queryParameters['periodId'], 'p3');
      expect(await outboxRows(c), isEmpty);
    });

    test('has its own idempotency key, kept through a retry', () async {
      var attempts = 0;
      final http = FakeHttp((o) {
        attempts++;
        // The reply is lost the first time: a 500 says nothing happened,
        // and the entry goes again under the same key.
        return attempts == 1
            ? (status: 500, body: {'message': 'down'})
            : (status: 204, body: null);
      });
      final c = await containerWith(http);
      final outbox = c.read(outboxProvider)!;
      final queued = await outbox.clearAttendanceRemark(
        studentId: 's1',
        date: '2026-10-22',
      );
      expect(queued.idempotencyKey, startsWith('attendance.remark.clear:'));
      final other = await outbox.clearAttendanceRemark(
        studentId: 's9',
        date: '2026-10-22',
      );
      expect(other.idempotencyKey, isNot(queued.idempotencyKey));

      await outbox.flush();
      final stillThere = await outboxRows(c);
      expect(
        stillThere.map((e) => e.idempotencyKey),
        contains(queued.idempotencyKey),
        reason: 'a 500 is retried, not dropped',
      );

      await outbox.flush();
      expect(await outboxRows(c), isEmpty);
    });

    test('asked twice before it went is one request', () async {
      final http = FakeHttp((o) => (status: 204, body: null));
      final c = await containerWith(http);
      final outbox = c.read(outboxProvider)!;
      for (var i = 0; i < 2; i++) {
        await outbox.clearAttendanceRemark(studentId: 's1', date: '2026-10-22');
      }

      await outbox.flush();

      expect(http.seen, hasLength(1));
    });

    test('goes after the mark made before it, for the same cell', () async {
      final http = FakeHttp((o) {
        if (o.method == 'DELETE') return (status: 204, body: null);
        return attendanceAnswer(o);
      });
      final c = await containerWith(http);
      final outbox = c.read(outboxProvider)!;
      await outbox.markAttendance(
        studentId: 's1',
        date: '2026-10-22',
        state: 'absent',
      );
      await outbox.clearAttendanceRemark(studentId: 's1', date: '2026-10-22');

      await outbox.flush();

      // The same cell: the removal waits for the mark, never overtakes it.
      expect(http.seen.map((o) => o.method), ['POST', 'DELETE']);
      expect(await outboxRows(c), isEmpty);
    });

    test('a refusal fails it for the person, who is told why', () async {
      final http = FakeHttp((o) => (status: 403, body: {'message': 'No'}));
      final c = await containerWith(http);
      final outbox = c.read(outboxProvider)!;
      await outbox.clearAttendanceRemark(studentId: 's1', date: '2026-10-22');

      await outbox.flush();

      final left = (await outboxRows(c)).single;
      expect(left.state, OutboxState.failed);
      expect(left.lastError, 'forbidden (403)');
    });

    test('an answer this build cannot read still counts: it landed', () async {
      final http = FakeHttp((o) => (status: 200, body: {'unexpected': true}));
      final c = await containerWith(http);
      final outbox = c.read(outboxProvider)!;
      await outbox.clearAttendanceRemark(studentId: 's1', date: '2026-10-22');

      final result = await outbox.flush();

      expect(result.failed, 0);
      expect(await outboxRows(c), isEmpty);
    });
  });

  group('chat', () {
    test(
      'a message goes with its own id as the key, in order per channel',
      () async {
        final http = FakeHttp((o) {
          final b = bodyOf(o);
          return (
            status: 200,
            body: {
              'replayed': false,
              'held': false,
              'message': {
                'id': b['id'],
                'channelId': o.path.split('/')[4],
                'body': b['body'],
              },
            },
          );
        });
        final c = await containerWith(http);
        final outbox = c.read(outboxProvider)!;

        final first = await outbox.sendChat(channelId: 'ch-1', body: 'Hello');
        await outbox.sendChat(
          channelId: 'ch-1',
          body: 'Is Aarav coming today?',
        );
        await outbox.sendChat(channelId: 'ch-2', body: 'Thank you');
        await outbox.flush();

        // Queuing sends at once, so how the two channels interleave depends
        // on timing. Within a channel, the order is the order written.
        final ch1 = [
          for (final o in http.seen)
            if (o.path == '/v1/chat/channels/ch-1/messages') bodyOf(o),
        ];
        expect(
          [for (final b in ch1) b['body']],
          ['Hello', 'Is Aarav coming today?'],
        );
        expect(
          http.seen.where((o) => o.path == '/v1/chat/channels/ch-2/messages'),
          hasLength(1),
        );
        final id = jsonDecode(first.payload)['messageId'];
        expect(ch1.first['id'], id);
        expect(ch1.first['idempotencyKey'], 'chat:$id');
        expect(ch1.first['clientTs'], first.clientTs);
        expect(await outboxRows(c), isEmpty);
      },
    );

    test(
      'offline, a message waits with its clock; replayed later, the same',
      () async {
        var online = false;
        final http = FakeHttp((o) {
          if (!online) {
            throw DioException.connectionError(
              requestOptions: o,
              reason: 'no network',
            );
          }
          return (
            status: 200,
            body: {
              'replayed': true,
              'held': false,
              'message': {'id': bodyOf(o)['id']},
            },
          );
        });
        final c = await containerWith(http);
        final outbox = c.read(outboxProvider)!;
        final sent = await outbox.sendChat(channelId: 'ch-1', body: 'Hi');
        final entity = ChatSendHandler.entityOf('ch-1');

        final offline = await outbox.flush();
        expect(offline.failure?.unreachable, isTrue);
        expect(
          await outbox.watchEntity(entity).first,
          OutboxEntityStatus.queued,
        );

        online = true;
        await outbox.flush();
        expect(bodyOf(http.seen.last)['idempotencyKey'], sent.idempotencyKey);
        expect(await outbox.watchEntity(entity).first, OutboxEntityStatus.none);
      },
    );

    test('a channel waiting for a teacher (409) fails the message for the '
        'person to see; the next in the channel waits', () async {
      final http = FakeHttp((o) => (status: 409, body: {'message': 'Waiting'}));
      final c = await containerWith(http);
      final outbox = c.read(outboxProvider)!;
      await outbox.sendChat(channelId: 'ch-1', body: 'One');
      await outbox.sendChat(channelId: 'ch-1', body: 'Two');

      await outbox.flush();

      expect(http.seen, hasLength(1));
      final rows = await outboxRows(c);
      expect(
        [for (final r in rows) r.state],
        [OutboxState.failed, OutboxState.pending],
      );
      expect(rows.first.lastError, 'rejected (409)');
    });
  });

  test('the sync controller pushes before it pulls', () async {
    final order = <String>[];
    final http = FakeHttp((o) {
      order.add('push');
      return attendanceAnswer(o);
    });
    final feed = _RecordingFeed(order);
    final c = await containerWith(http, feed: feed);
    await c
        .read(outboxProvider)!
        .enqueue(
          kind: AttendanceMarkHandler.kindName,
          entity: AttendanceMarkHandler.entityOf(
            studentId: 's1',
            date: '2026-10-22',
          ),
          payload: {
            'studentId': 's1',
            'date': '2026-10-22',
            'state': 'present',
          },
          push: false,
        );

    await c.read(syncControllerProvider.notifier).syncNow();

    expect(order.first, 'push');
    expect(order.skip(1), everyElement('pull'));
    // One push, then one pull per registered feed - not a literal that goes
    // stale each time a feed is added.
    expect(order.length, 1 + syncedTables.length);
  });

  test(
    'queuing a change sends it at once, without waiting for a pull',
    () async {
      final http = FakeHttp(attendanceAnswer);
      final feed = FakeFeed();
      final c = await containerWith(http, feed: feed, held: false);

      await c
          .read(outboxProvider)!
          .markAttendance(
            studentId: 's1',
            date: '2026-10-22',
            state: 'present',
          );
      await pumpEventQueue();

      expect(http.seen, hasLength(1));
      expect(feed.asked, isEmpty);
    },
  );
}

class _RecordingFeed extends FakeFeed {
  _RecordingFeed(this.order);

  final List<String> order;

  @override
  Future<FeedPage> page(String feed, {String? since, required int limit}) {
    order.add('pull');
    return super.page(feed, since: since, limit: limit);
  }
}

CampusOsApi _noClient() => throw UnimplementedError();
