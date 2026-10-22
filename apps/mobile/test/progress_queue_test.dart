import 'dart:async';

import 'package:ai_school_mobile/src/api.dart';
import 'package:ai_school_mobile/src/auth/auth_controller.dart';
import 'package:ai_school_mobile/src/learn/learn_failure.dart';
import 'package:ai_school_mobile/src/learn/learn_gateway.dart';
import 'package:ai_school_mobile/src/learn/learn_models.dart';
import 'package:ai_school_mobile/src/learn/progress_queue.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'learn_fakes.dart';
import 'support.dart';

ProviderContainer containerFor(MemoryKeyValueStore store, LearnGateway learn) {
  final container = ProviderContainer(
    overrides: [
      keyValueStoreProvider.overrideWithValue(store),
      authGatewayProvider.overrideWithValue(FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      learnGatewayProvider.overrideWithValue(learn),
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

void main() {
  test(
    'a tally keeps the furthest point, adds the time, and stays finished',
    () async {
      final c = containerFor(signedIn(), FakeLearnGateway());
      final queue = c.read(progressQueueProvider.notifier);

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
    },
  );

  test('tallies survive a restart', () async {
    final store = signedIn();
    final first = containerFor(store, FakeLearnGateway());
    await first
        .read(progressQueueProvider.notifier)
        .record(
          studentId: 's1',
          contentItemId: 'i1',
          positionMs: 3000,
          watchedDeltaMs: 3000,
        );

    final second = containerFor(store, FakeLearnGateway());
    final t = (await second.read(progressQueueProvider.future)).of('s1', 'i1');
    expect(t?.watchedMs, 3000);
    expect(t?.unsent, isTrue);
  });

  test('a corrupt store costs the unsent tallies, not the app', () async {
    final store = signedIn()..values[StoreKeys.learnProgress] = '{not json';
    final c = containerFor(store, FakeLearnGateway());
    expect((await c.read(progressQueueProvider.future)).tallies, isEmpty);
  });

  test('sent is marked sent; nothing is sent twice', () async {
    final learn = FakeLearnGateway();
    final c = containerFor(signedIn(), learn);
    final queue = c.read(progressQueueProvider.notifier);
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
  });

  test('two flushes at once are one request', () async {
    final learn = HeldSync();
    final c = containerFor(signedIn(), learn);
    final queue = c.read(progressQueueProvider.notifier);
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 1000,
      watchedDeltaMs: 1000,
    );

    final a = queue.flush();
    final b = queue.flush();
    await Future<void>.delayed(Duration.zero);
    learn.gate.complete();
    expect(await a, SyncOutcome.sent);
    expect(await b, SyncOutcome.sent);
    expect(learn.synced, hasLength(1));
  });

  test('watching while a send is out is not lost with it', () async {
    final learn = HeldSync();
    final c = containerFor(signedIn(), learn);
    final queue = c.read(progressQueueProvider.notifier);
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 1000,
      watchedDeltaMs: 1000,
    );

    final sending = queue.flush();
    await Future<void>.delayed(Duration.zero);
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 2000,
      watchedDeltaMs: 1000,
    );
    learn.gate.complete();
    await sending;

    final t = (await c.read(progressQueueProvider.future)).of('s1', 'i1')!;
    expect(t.unsent, isTrue, reason: 'rev 2 was recorded after rev 1 went');
    expect(t.watchedMs, 2000);
  });

  test('the server’s higher numbers are taken', () async {
    final learn = _Ahead();
    final c = containerFor(signedIn(), learn);
    final queue = c.read(progressQueueProvider.notifier);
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

  test('offline and refused both keep the tally', () async {
    final learn = FakeLearnGateway()
      ..syncFailure = const LearnFailure(LearnFailureKind.offline);
    final c = containerFor(signedIn(), learn);
    final queue = c.read(progressQueueProvider.notifier);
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
  });

  test('sign-out takes the unsent progress with the session', () async {
    final store = signedIn();
    final c = containerFor(store, FakeLearnGateway());
    await c.read(authControllerProvider.future);
    final queue = c.read(progressQueueProvider.notifier);
    await queue.record(
      studentId: 's1',
      contentItemId: 'i1',
      positionMs: 1000,
      watchedDeltaMs: 1000,
    );
    expect(store.values[StoreKeys.learnProgress], isNotNull);

    await c.read(authControllerProvider.notifier).signOut();
    expect(store.values.containsKey(StoreKeys.learnProgress), isFalse);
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
