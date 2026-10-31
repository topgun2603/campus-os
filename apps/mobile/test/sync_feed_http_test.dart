import 'dart:io';
import 'dart:typed_data';

import 'package:ai_school_mobile_core/api.dart';
import 'package:ai_school_mobile_core/auth/auth_controller.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:ai_school_mobile_core/sync/local_database.dart';
import 'package:ai_school_mobile_core/sync/sync_engine.dart';
import 'package:ai_school_mobile_core/sync/sync_failure.dart';
import 'package:ai_school_mobile_core/sync/sync_providers.dart';
import 'package:ai_school_mobile_core/sync/synced_tables.dart';
import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

/// The real feed gateway, on the real Dio with the real token interceptor,
/// against a fake server.
Future<ProviderContainer> containerWith(
  HttpClientAdapter http, {
  FakeAuthGateway? auth,
}) async {
  final container = ProviderContainer(
    overrides: [
      keyValueStoreProvider.overrideWithValue(
        MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      ),
      authGatewayProvider.overrideWithValue(auth ?? FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      httpClientAdapterProvider.overrideWithValue(http),
    ],
  );
  addTearDown(container.dispose);
  await container.read(authControllerProvider.future);
  return container;
}

Map<String, Object?> studentPage({
  required String next,
  bool hasMore = false,
  bool reset = false,
  List<String> ids = const [],
}) => {
  'reset': reset,
  'next': next,
  'hasMore': hasMore,
  'changes': [
    for (final id in ids)
      {
        'op': 'upsert',
        'id': id,
        'row': {
          'id': id,
          'branchId': 'b1',
          'sectionId': 'sec-a',
          'admissionNo': 'ADM-$id',
          'fullName': 'Student $id',
          'dateOfBirth': null,
          'gender': null,
          'status': 'enrolled',
          'photoUpdatedAt': null,
          'updatedAt': '2026-10-20T09:00:00.000Z',
        },
      },
  ],
};

/// Answers with bytes exactly as given: a body cut off by a dying connection.
class RawHttp implements HttpClientAdapter {
  RawHttp(this.body, {this.status = 200, this.headers = const {}});

  final String body;
  final int status;
  final Map<String, List<String>> headers;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async => ResponseBody.fromString(
    body,
    status,
    headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
      ...headers,
    },
  );

  @override
  void close({bool force = false}) {}
}

/// No network at all.
class NoNetwork implements HttpClientAdapter {
  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) => throw const SocketException('Network is unreachable');

  @override
  void close({bool force = false}) {}
}

Future<SyncFailure> failureOf(Future<Object?> call) async {
  try {
    await call;
  } on SyncFailure catch (failure) {
    return failure;
  }
  fail('expected a SyncFailure');
}

void main() {
  test('asks for the table with the cursor, the limit and the token', () async {
    final http = FakeHttp(
      (o) => (status: 200, body: studentPage(next: 'c2', ids: ['s1'])),
    );
    final c = await containerWith(http);

    final page = await c
        .read(feedGatewayProvider)
        .page('students', since: 'c1', limit: 200);

    final sent = http.seen.single;
    expect(sent.method, 'GET');
    expect(sent.uri.path, '/v1/sync/students');
    expect(sent.uri.queryParameters, {'since': 'c1', 'limit': '200'});
    expect(http.authorizations.single, 'Bearer access-stored');
    expect(page.next, 'c2');
    expect(page.changes.single.row!['fullName'], 'Student s1');
  });

  test('a first sync sends no cursor at all', () async {
    final http = FakeHttp(
      (o) => (status: 200, body: studentPage(next: 'c1', reset: true)),
    );
    final c = await containerWith(http);

    await c.read(feedGatewayProvider).page('students', limit: 50);

    expect(http.seen.single.uri.queryParameters, {'limit': '50'});
  });

  test('401: one refresh and one retry, then unauthorized', () async {
    final auth = FakeAuthGateway();
    final http = FakeHttp((o) => (status: 401, body: null));
    final c = await containerWith(http, auth: auth);

    final failure = await failureOf(
      c.read(feedGatewayProvider).page('students', limit: 200),
    );

    expect(failure.kind, SyncFailureKind.unauthorized);
    expect(auth.refreshes, hasLength(1));
    expect(http.seen, hasLength(2));
  });

  test('403, 400, 5xx and 429 each mean what the engine expects', () async {
    for (final (status, kind) in [
      (403, SyncFailureKind.forbidden),
      (400, SyncFailureKind.badRequest),
      (500, SyncFailureKind.server),
      (503, SyncFailureKind.server),
      (404, SyncFailureKind.rejected),
    ]) {
      final c = await containerWith(
        FakeHttp((o) => (status: status, body: null)),
      );
      final failure = await failureOf(
        c.read(feedGatewayProvider).page('students', limit: 200),
      );
      expect(failure.kind, kind, reason: '$status');
      expect(failure.status, status);
    }

    final c = await containerWith(
      RawHttp(
        '{}',
        status: 429,
        headers: {
          'retry-after': ['30'],
        },
      ),
    );
    final throttled = await failureOf(
      c.read(feedGatewayProvider).page('students', limit: 200),
    );
    expect(throttled.kind, SyncFailureKind.throttled);
    expect(throttled.retryAfter, const Duration(seconds: 30));
    expect(throttled.transient, isTrue);
  });

  test('a body cut off half way is a server failure, not a crash', () async {
    final c = await containerWith(
      RawHttp('{"reset":true,"next":"c1","hasMore":fal'),
    );

    final failure = await failureOf(
      c.read(feedGatewayProvider).page('students', limit: 200),
    );

    expect(failure.kind, SyncFailureKind.server);
    expect(failure.transient, isTrue);
  });

  test('a page without its cursor is refused whole', () async {
    final c = await containerWith(
      FakeHttp(
        (o) => (
          status: 200,
          body: {'reset': false, 'hasMore': false, 'changes': <Object>[]},
        ),
      ),
    );

    final failure = await failureOf(
      c.read(feedGatewayProvider).page('students', limit: 200),
    );

    expect(failure.kind, SyncFailureKind.server);
  });

  test('no network is offline', () async {
    final c = await containerWith(NoNetwork());

    final failure = await failureOf(
      c.read(feedGatewayProvider).page('students', limit: 200),
    );

    expect(failure.kind, SyncFailureKind.offline);
    expect(failure.unreachable, isTrue);
  });

  test(
    'end to end: pages through the real client land in the database',
    () async {
      final pages = {
        null: studentPage(next: 'c1', hasMore: true, reset: true, ids: ['s1']),
        'c1': studentPage(next: 'c2', ids: ['s2']),
      };
      final http = FakeHttp((o) {
        if (!o.uri.path.endsWith('/students')) {
          return (status: 200, body: studentPage(next: 'x', reset: true));
        }
        return (status: 200, body: pages[o.uri.queryParameters['since']]);
      });
      final c = await containerWith(http);
      final db = LocalDatabase(NativeDatabase.memory());
      addTearDown(db.close);

      final result = await SyncEngine(
        db: db,
        feed: c.read(feedGatewayProvider),
        tables: const [StudentsTable()],
      ).pull();

      expect(result.complete, isTrue);
      expect(await db.select(db.students).get(), hasLength(2));
      expect((await db.syncStateOf('students'))!.cursor, 'c2');
    },
  );
}
