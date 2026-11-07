import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:campus_os_mobile/src/crew/crew_controller.dart';
import 'package:campus_os_mobile/src/crew/location_source.dart';
import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/local_database_host.dart';
import 'package:campus_os_mobile_core/sync/outbox.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/transport/crew.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support.dart';
import 'crew_fakes.dart';

/// What a crew's phone sends (S4-MOB-14, S4-TRA-02), against a fake API:
/// Start, the bus's positions and End in that order through the outbox; a
/// dead zone that loses nothing; batches merged rather than piled up; a
/// trip's id recovered after a restart by sending Start again; boardings
/// with their own keys and the bus's last position; and location listened
/// to only while a trip runs, only once the phone may share it.
void main() {
  setUp(forgetTripIds);

  Map<String, dynamic> bodyOf(RequestOptions o) =>
      (o.data is String ? jsonDecode(o.data as String) : o.data)
          as Map<String, dynamic>;

  ({int status, Object? body}) answer(RequestOptions o) {
    final trip = {
      'id': 'trip-1',
      'routeId': 'route-7',
      'routeCode': 'R-7',
      'direction': 'to_school',
      'serviceDate': '2026-10-31',
      'startedAt': '2026-10-31T02:00:00.000Z',
      'endedAt': null,
      'replayed': false,
    };
    if (o.path.endsWith('/v1/transport/trips')) {
      return (status: 201, body: trip);
    }
    if (o.path.endsWith('/positions')) {
      final n = (bodyOf(o)['fixes'] as List).length;
      return (
        status: 201,
        body: {'accepted': n, 'duplicates': 0, 'outside': 0},
      );
    }
    if (o.path.endsWith('/end')) {
      return (
        status: 201,
        body: {...trip, 'endedAt': '2026-10-31T03:00:00.000Z'},
      );
    }
    if (o.path.endsWith('/v1/transport/boardings')) {
      return (status: 201, body: {'id': 'b-1'});
    }
    return (status: 404, body: {'message': 'no'});
  }

  late SwitchHttp http;
  late FakeLocationSource location;
  late MemoryKeyValueStore store;

  Future<ProviderContainer> crew({Map<String, String> kept = const {}}) async {
    http = SwitchHttp(FakeHttp(answer));
    store = MemoryKeyValueStore({StoreKeys.session: storedSession(), ...kept});
    final container = ProviderContainer(
      overrides: [
        keyValueStoreProvider.overrideWithValue(store),
        authGatewayProvider.overrideWithValue(FakeAuthGateway()),
        apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
        httpClientAdapterProvider.overrideWithValue(http),
        localDatabaseFilesProvider.overrideWithValue(MemoryDatabaseFiles()),
        syncAutoStartProvider.overrideWithValue(false),
        // No send on enqueue: the test says when the phone has signal.
        outboxProvider.overrideWith((ref) {
          final db = ref.watch(localDatabaseProvider);
          if (db == null) return null;
          return Outbox(db, handlers: ref.watch(outboxHandlersProvider));
        }),
        locationSourceProvider.overrideWithValue(location),
      ],
    );
    addTearDown(container.dispose);
    await container.read(authControllerProvider.future);
    container.listen(crewControllerProvider, (_, _) {});
    await pumpEventQueue();
    return container;
  }

  CrewFix fix(int second, double lat) => CrewFix(
    recordedAt: DateTime.utc(2026, 10, 31, 2, 1, second),
    lat: lat,
    lng: 76.95,
    speedKmh: 31.4,
    heading: 180,
    accuracyM: 8,
  );

  List<RequestOptions> posts(String suffix) => [
    for (final o in http.inner.seen)
      if (o.path.endsWith(suffix)) o,
  ];

  setUp(() => location = FakeLocationSource());

  test('Start, positions and End go in that order; a waiting batch is merged '
      'into, not queued behind', () async {
    final c = await crew();
    final controller = c.read(crewControllerProvider.notifier);
    await controller.start(routeSeven, 'to_school');
    expect(location.listening, isTrue, reason: 'shares only once a trip runs');

    location
      ..push(fix(0, 11.01))
      ..push(fix(5, 11.011));
    await pumpEventQueue();
    expect(c.read(crewControllerProvider).sharing, Sharing.on);
    await controller.queueFixesNow();
    location.push(fix(10, 11.012));
    await pumpEventQueue();
    await controller.queueFixesNow();
    await controller.end();
    expect(location.listening, isFalse, reason: 'End stops the location');
    expect(await store.read(StoreKeys.crewTrip), isNull);

    await c.read(outboxProvider)!.flush();
    final order = [
      for (final o in http.inner.seen)
        if (o.path.contains('/transport/trips')) o.path.split('/v1/').last,
    ];
    expect(order, [
      'transport/trips',
      'transport/trips/trip-1/positions',
      'transport/trips/trip-1/end',
    ]);
    final start = bodyOf(posts('/v1/transport/trips').single);
    expect(start['routeId'], 'route-7');
    expect(start['direction'], 'to_school');
    expect(start['idempotencyKey'], startsWith('trip:'));
    final sent = bodyOf(posts('/positions').single)['fixes'] as List;
    expect(sent, hasLength(3), reason: 'two queued batches went as one');
    expect(sent.first, {
      'recordedAt': '2026-10-31T02:01:00.000Z',
      'lat': 11.01,
      'lng': 76.95,
      'speedKmh': 31.4,
      'heading': 180,
      'accuracyM': 8,
    });
    expect(await outboxRows(c), isEmpty);
  });

  test(
    'a dead zone loses nothing: everything waits, then lands in order',
    () async {
      final c = await crew();
      final controller = c.read(crewControllerProvider.notifier);
      http.offline = true;
      await controller.start(routeSeven, 'to_school');
      location.push(fix(0, 11.01));
      await pumpEventQueue();
      await controller.queueFixesNow();
      final outbox = c.read(outboxProvider)!;
      final first = await outbox.flush();
      expect(first.failure, isNotNull);
      expect(
        await outboxRows(c),
        hasLength(2),
        reason: 'Start and a batch wait',
      );
      expect(http.inner.seen, isEmpty);

      http.offline = false;
      await outbox.flush();
      expect(posts('/v1/transport/trips'), hasLength(1));
      expect(posts('/positions'), hasLength(1));
      expect(await outboxRows(c), isEmpty);
    },
  );

  test('after a restart the trip id is asked for again with the same Start '
      'key, and the server answers the same trip', () async {
    final c = await crew();
    final controller = c.read(crewControllerProvider.notifier);
    await controller.start(routeSeven, 'from_school');
    final outbox = c.read(outboxProvider)!;
    await outbox.flush();

    forgetTripIds(); // the app was closed and opened again
    location.push(fix(0, 11.01));
    await pumpEventQueue();
    await controller.queueFixesNow();
    await outbox.flush();

    final starts = posts('/v1/transport/trips');
    expect(starts, hasLength(2));
    expect(
      bodyOf(starts[1])['idempotencyKey'],
      bodyOf(starts[0])['idempotencyKey'],
      reason: 'a replay, which the server answers with the same trip',
    );
    expect(bodyOf(starts[1])['direction'], 'from_school');
    expect(
      posts('/positions').single.path,
      endsWith('/trips/trip-1/positions'),
    );
  });

  test(
    'a running trip is read back when the app opens, and shares again',
    () async {
      final kept = CrewTrip(
        startKey: 'trip:kept',
        routeId: 'route-7',
        routeCode: 'R-7',
        direction: 'to_school',
        startedAt: DateTime.utc(2026, 10, 31, 2),
      );
      final c = await crew(
        kept: {StoreKeys.crewTrip: jsonEncode(kept.toJson())},
      );
      final state = c.read(crewControllerProvider);
      expect(state.trip?.startKey, 'trip:kept');
      expect(location.listening, isTrue);
    },
  );

  test(
    'without permission nothing is listened to until the crew allows it',
    () async {
      location = FakeLocationSource(
        current: LocationAccess.askable,
        onRequest: LocationAccess.granted,
      );
      final c = await crew();
      final controller = c.read(crewControllerProvider.notifier);
      await controller.start(routeSeven, 'to_school');
      expect(c.read(crewControllerProvider).sharing, Sharing.noPermission);
      expect(location.watches, 0, reason: 'never asked behind the explainer');

      expect(await controller.allowLocation(), LocationAccess.granted);
      expect(location.requests, 1);
      expect(location.listening, isTrue);
      expect(c.read(crewControllerProvider).sharing, Sharing.waiting);
    },
  );

  test('a boarding carries its own key and the bus’s last position', () async {
    final c = await crew();
    final controller = c.read(crewControllerProvider.notifier);
    await controller.start(routeSeven, 'to_school');
    location.push(fix(0, 11.0081));
    await pumpEventQueue();
    final stop = manifestSeven.stops.first;
    await controller.tap(
      routeId: 'route-7',
      stop: stop,
      pupil: stop.pupils.first,
      kind: 'board',
    );
    await controller.tap(
      routeId: 'route-7',
      stop: stop,
      pupil: stop.pupils.first,
      kind: 'alight',
    );
    expect(c.read(crewControllerProvider).taps, {'pupil-aarav': 'alight'});

    await c.read(outboxProvider)!.flush();
    final taps = [for (final o in posts('/v1/transport/boardings')) bodyOf(o)];
    expect([for (final t in taps) t['kind']], ['board', 'alight']);
    expect(taps[0]['idempotencyKey'], isNot(taps[1]['idempotencyKey']));
    expect(taps[0]['studentId'], 'pupil-aarav');
    expect(taps[0]['stopId'], 'stop-1');
    expect(taps[0]['lat'], 11.0081);
  });

  test(
    'one trip at a time: a second Start while one runs does nothing',
    () async {
      final c = await crew();
      final controller = c.read(crewControllerProvider.notifier);
      await controller.start(routeSeven, 'to_school');
      await controller.start(routeSeven, 'from_school');
      await c.read(outboxProvider)!.flush();
      expect(posts('/v1/transport/trips'), hasLength(1));
      expect(c.read(crewControllerProvider).trip?.direction, 'to_school');
    },
  );
}

Future<List<OutboxEntry>> outboxRows(ProviderContainer c) {
  final db = c.read(localDatabaseProvider)!;
  return db.select(db.outboxEntries).get();
}

/// The fake API, or no network at all.
class SwitchHttp implements HttpClientAdapter {
  SwitchHttp(this.inner);

  final FakeHttp inner;
  bool offline = false;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    if (offline) {
      throw DioException(
        requestOptions: options,
        type: DioExceptionType.connectionError,
      );
    }
    return inner.fetch(options, requestStream, cancelFuture);
  }

  @override
  void close({bool force = false}) {}
}
