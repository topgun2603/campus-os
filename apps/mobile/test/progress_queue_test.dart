import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_gateway.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart';
import 'package:campus_os_mobile_core/learn/progress_queue.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database_host.dart';
import 'package:campus_os_mobile_core/sync/outbox_handlers.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'learn_fakes.dart';
import 'support.dart';

ProviderContainer containerFor(
  MemoryKeyValueStore store,
  LearnGateway learn, {
  LocalDatabaseFiles? files,
}) {
  final container = ProviderContainer(
    overrides: [
      keyValueStoreProvider.overrideWithValue(store),
      authGatewayProvider.overrideWithValue(FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      learnGatewayProvider.overrideWithValue(learn),
      localDatabaseFilesProvider.overrideWithValue(
        files ?? MemoryDatabaseFiles(),
      ),
      syncAutoStartProvider.overrideWithValue(false),
    ],
  );
  addTearDown(container.dispose);
  return container;
}

MemoryKeyValueStore signedIn() =>
    MemoryKeyValueStore({StoreKeys.session: storedSession()});

/// A gateway whose sync waits until the test lets it answer.
class HeldSync extends FakeLearnGateway {
  final gate = Completer<void>();

  @override
  Future<List<StoredProgress>> syncProgress(
    List<ProgressPacket> packets,
  ) async {
    synced.add(packets);
    await gate.future;
    return [
      for (final p in packets)
        StoredProgress(
          studentId: p.studentId,
          contentItemId: p.contentItemId,
          furthestPositionMs: p.furthestPositionMs,
          watchedMs: p.watchedMs,
          completed: p.completed,
        ),
    ];
  }
}

Future<ProgressQueue> queueOf(ProviderContainer c) async {
  await c.read(authControllerProvider.future);
  await c.read(progressQueueProvider.future);
  return c.read(progressQueueProvider.notifier);
}

void main() {
  test(
    'a tally keeps the furthest point, adds the time, and stays finished',
    () async {
      final c = containerFor(signedIn(), FakeLearnGateway());
      final queue = await queueOf(c);

      await queue.record(
        studentId: 's1',
        contentItemId: 'i1',
        positionMs: 9000,
        watchedDeltaMs: 9000,
      );
      await queue.record(
        studentId: 's1',
        contentItemId: 'i1',
        positionMs: 4000,
        watchedDeltaMs: 2000,
        completed: true,
      );
      await queue.record(
        studentId: 's1',
        contentItemId: 'i1',
        positionMs: 5000,
      );

      final t = (await c.read(progressQueueProvider.future)).of('s1', 'i1')!;
      expect(t.furthestPositionMs, 9000);
      expect(t.watchedMs, 11000);
      expect(t.completed, isTrue);
      // The third changed nothing, so it is not a new packet.
      expect(t.rev, 2);
      expect(t.idempotencyKey, 'progress:s1:i1:2');
      expect(t.unsent, isTrue);
    },
  );

  test('one lesson is one queued packet, the latest tally', () async {
    final c = containerFor(signedIn(), FakeLearnGateway());
    final queue = await queueOf(c);
    for (var i = 1; i <= 3; i++) {
      await queue.record(
        studentId: 's1',
        contentItemId: 'i1',
        positionMs: i * 1000,
        watchedDeltaMs: 1000,
      );
    }

    final unsent = await c
        .read(outboxProvider)!
        .watchUnsent(kind: LearnProgressHandler.kindName)
        .first;
    expect(unsent, hasLength(1));
    expect(unsent.single.idempotencyKey, 'progress:s1:i1:3');
    expect(jsonDecode(unsent.single.payload)['watchedMs'], 3000);
  });

  test('tallies and their unsent packets survive a restart', () async {
    final dir = await Directory.systemTemp.createTemp('ais-progress-');
    addTearDown(() => dir.delete(recursive: true));
    final store = signedIn();

    final first = containerFor(
      store,
      FakeLearnGateway(),
      files: DeviceDatabaseFiles(keys: store, root: () async => dir),
    );
    await (await queueOf(first)).record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 3000,
      watchedDeltaMs: 3000,
    );
    first.dispose();

    final learn = FakeLearnGateway();
    final second = containerFor(
      store,
      learn,
      files: DeviceDatabaseFiles(keys: store, root: () async => dir),
    );
    final queue = await queueOf(second);
    final t = (await second.read(progressQueueProvider.future)).of('s1', 'i1');
    expect(t?.watchedMs, 3000);
    expect(t?.unsent, isTrue);

    expect(await queue.flush(), SyncOutcome.sent);
    expect(learn.synced.single.single.idempotencyKey, 'progress:s1:i1:1');
  });

  test('S3-MOB-12 tallies in the key-value store are moved in once', () async {
    final store = signedIn()
      ..values[StoreKeys.learnProgress] = jsonEncode([
        // Unsent (rev 2, server has rev 1).
        {
          's': 's1',
          'c': 'i1',
          'f': 4000,
          'w': 5000,
          'd': false,
          't': '2026-10-20T09:00:00.000Z',
          'r': 2,
          'x': 1,
        },
        // Sent.
        {
          's': 's1',
          'c': 'i2',
          'f': 1000,
          'w': 1000,
          'd': true,
          't': '2026-10-20T09:00:00.000Z',
          'r': 1,
          'x': 1,
        },
      ]);
    final learn = FakeLearnGateway();
    final c = containerFor(store, learn);
    final queue = await queueOf(c);

    final state = await c.read(progressQueueProvider.future);
    expect(state.of('s1', 'i1')!.unsent, isTrue);
    expect(state.of('s1', 'i2')!.unsent, isFalse);
    expect(store.values.containsKey(StoreKeys.learnProgress), isFalse);

    await queue.flush();
    final packet = learn.synced.single.single;
    expect(packet.idempotencyKey, 'progress:s1:i1:2');
    expect(packet.clientTs, DateTime.utc(2026, 10, 20, 9));
  });

  test('a corrupt old entry costs the unsent tallies, not the app', () async {
    final store = signedIn()..values[StoreKeys.learnProgress] = '{not json';
    final c = containerFor(store, FakeLearnGateway());
    await queueOf(c);
    expect((await c.read(progressQueueProvider.future)).tallies, isEmpty);
    expect(store.values.containsKey(StoreKeys.learnProgress), isFalse);
  });

  test('sent is marked sent; nothing is sent twice', () async {
    final learn = FakeLearnGateway();
    final c = containerFor(signedIn(), learn);
    final queue = await queueOf(c);
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 1000,
      watchedDeltaMs: 1000,
    );
    await queue.record(
      studentId: 's2',
      contentItemId: 'i1',
      positionMs: 2000,
      watchedDeltaMs: 2000,
    );

    expect(await queue.flush(), SyncOutcome.sent);
    expect(learn.synced.single, hasLength(2));
    expect(await queue.flush(), SyncOutcome.nothingToSend);
    expect(learn.synced, hasLength(1));
    expect((await c.read(progressQueueProvider.future)).unsent, 0);
  });

  test('two flushes at once are one request', () async {
    final learn = HeldSync();
    final c = containerFor(signedIn(), learn);
    final queue = await queueOf(c);
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 1000,
      watchedDeltaMs: 1000,
    );

    final a = queue.flush();
    final b = queue.flush();
    await Future<void>.delayed(const Duration(milliseconds: 20));
    learn.gate.complete();
    expect(await a, SyncOutcome.sent);
    expect(await b, SyncOutcome.sent);
    expect(learn.synced, hasLength(1));
  });

  test('watching while a send is out is not lost with it', () async {
    final learn = HeldSync();
    final c = containerFor(signedIn(), learn);
    final queue = await queueOf(c);
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 1000,
      watchedDeltaMs: 1000,
    );

    final sending = queue.flush();
    await Future<void>.delayed(const Duration(milliseconds: 20));
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 2000,
      watchedDeltaMs: 1000,
    );
    learn.gate.complete();
    await sending;

    // Rev 2 was recorded while rev 1 was out: it queued behind it rather
    // than changing the packet in flight, and went after it.
    expect(
      [for (final call in learn.synced) call.single.idempotencyKey],
      ['progress:s1:i1:1', 'progress:s1:i1:2'],
    );
    final t = (await c.read(progressQueueProvider.future)).of('s1', 'i1')!;
    expect(t.watchedMs, 2000);
    expect(t.unsent, isFalse);
  });

  test('the server’s higher numbers are taken', () async {
    final learn = _Ahead();
    final c = containerFor(signedIn(), learn);
    final queue = await queueOf(c);
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 1000,
      watchedDeltaMs: 1000,
    );
    await queue.flush();

    final t = (await c.read(progressQueueProvider.future)).of('s1', 'i1')!;
    expect(t.watchedMs, 60000);
    expect(t.furthestPositionMs, 30000);
    expect(t.completed, isTrue);
    expect(t.unsent, isFalse);
  });

  test('offline keeps the tally; a refusal keeps it and says so', () async {
    final learn = FakeLearnGateway()
      ..syncFailure = const LearnFailure(LearnFailureKind.offline);
    final c = containerFor(signedIn(), learn);
    final queue = await queueOf(c);
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 1000,
      watchedDeltaMs: 1000,
    );

    expect(await queue.flush(), SyncOutcome.kept);
    learn.syncFailure = const LearnFailure(LearnFailureKind.forbidden);
    expect(await queue.flush(), SyncOutcome.refused);
    final state = await c.read(progressQueueProvider.future);
    expect(state.unsent, 1);
    expect(state.last, SyncOutcome.refused);

    // Refused waits for something new rather than asking again forever...
    expect(await queue.flush(), SyncOutcome.refused);
    expect(learn.synced, hasLength(2));

    // ...and a newer tally for the lesson tries again.
    learn.syncFailure = null;
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 2000,
      watchedDeltaMs: 1000,
    );
    expect(await queue.flush(), SyncOutcome.sent);
    expect(learn.synced.last.single.watchedMs, 2000);
  });

  test('sign-out takes the unsent progress with the session', () async {
    final files = MemoryDatabaseFiles();
    final c = containerFor(signedIn(), FakeLearnGateway(), files: files);
    final queue = await queueOf(c);
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 1000,
      watchedDeltaMs: 1000,
    );

    await c.read(authControllerProvider.notifier).signOut();

    expect(files.wipes, 1);
    expect(c.read(outboxProvider), isNull);
    expect((await c.read(progressQueueProvider.future)).tallies, isEmpty);
  });
}

/// A server that already has more than this phone: another device watched.
class _Ahead extends FakeLearnGateway {
  @override
  Future<List<StoredProgress>> syncProgress(
    List<ProgressPacket> packets,
  ) async => [
    for (final p in packets)
      StoredProgress(
        studentId: p.studentId,
        contentItemId: p.contentItemId,
        furthestPositionMs: 30000,
        watchedMs: 60000,
        completed: true,
      ),
  ];
}
