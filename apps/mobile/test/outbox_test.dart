import 'dart:collection';
import 'dart:convert';
import 'dart:io';

import 'package:ai_school_mobile_core/sync/local_database.dart';
import 'package:ai_school_mobile_core/sync/outbox.dart';
import 'package:ai_school_mobile_core/sync/sync_failure.dart';
import 'package:clock/clock.dart';
import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';

/// A fake endpoint: records every request and answers from a script - a
/// [SyncFailure] for the whole request, or a function per entry.
class FakeHandler extends OutboxHandler {
  FakeHandler({this.kind = 'test.write', this.batchSize = 1});

  @override
  final String kind;
  final int batchSize;

  final requests = <List<({String key, String clientTs, Object? payload})>>[];
  final script = Queue<Object>();

  /// The default answer per entry when the script is empty.
  OutboxOutcome Function(OutboxEntry e) answer = (_) => OutboxOutcome.accepted;

  @override
  List<List<OutboxEntry>> batches(List<OutboxEntry> entries) => [
    for (var i = 0; i < entries.length; i += batchSize)
      entries.sublist(i, (i + batchSize).clamp(0, entries.length)),
  ];

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    requests.add([
      for (final e in batch)
        (
          key: e.idempotencyKey,
          clientTs: e.clientTs,
          payload: jsonDecode(e.payload),
        ),
    ]);
    if (script.isNotEmpty) {
      final next = script.removeFirst();
      if (next is SyncFailure) throw next;
      if (next is OutboxOutcome Function(OutboxEntry)) {
        return [for (final e in batch) next(e)];
      }
    }
    return [for (final e in batch) answer(e)];
  }

  List<Object?> get sentPayloads => [
    for (final r in requests)
      for (final e in r) e.payload,
  ];
}

LocalDatabase memoryDb() {
  final db = LocalDatabase(NativeDatabase.memory());
  addTearDown(db.close);
  return db;
}

Future<List<OutboxEntry>> all(LocalDatabase db) => (db.select(
  db.outboxEntries,
)..orderBy([(o) => OrderingTerm(expression: o.id)])).get();

void main() {
  group('keys and timestamps', () {
    test(
      'minted when the change is made, and sent unchanged on every retry',
      () async {
        final db = memoryDb();
        final handler = FakeHandler()
          ..script.add(const SyncFailure(SyncFailureKind.offline));
        final outbox = Outbox(db, handlers: [handler]);

        final made = DateTime.utc(2026, 10, 22, 8, 15, 30, 250);
        final entry = await withClock(
          Clock.fixed(made),
          () => outbox.enqueue(
            kind: 'test.write',
            entity: 'e1',
            payload: {'n': 1},
          ),
        );
        expect(entry.idempotencyKey, startsWith('test.write:'));
        expect(entry.clientTs, '2026-10-22T08:15:30.250Z');

        // Offline: nothing decided. Later - much later - the same key and the
        // same timestamp, not the time of sending.
        final first = await outbox.flush();
        expect(first.failure?.kind, SyncFailureKind.offline);
        await withClock(
          Clock.fixed(made.add(const Duration(days: 3))),
          () => outbox.flush(),
        );

        expect(handler.requests, hasLength(2));
        expect(handler.requests[0].single.key, entry.idempotencyKey);
        expect(handler.requests[1].single.key, entry.idempotencyKey);
        expect(handler.requests[1].single.clientTs, '2026-10-22T08:15:30.250Z');
        expect(await all(db), isEmpty);
      },
    );

    test('a lost reply is replayed under the same key', () async {
      final db = memoryDb();
      // The request reached the server and the answer was lost on the way
      // back: to the phone it is a dropped connection.
      final handler = FakeHandler()
        ..script.add(const SyncFailure(SyncFailureKind.timeout));
      final outbox = Outbox(db, handlers: [handler]);
      final entry = await outbox.enqueue(
        kind: 'test.write',
        entity: 'e1',
        payload: {'n': 1},
      );

      await outbox.flush();
      await outbox.flush();

      expect(
        [for (final r in handler.requests) r.single.key],
        [entry.idempotencyKey, entry.idempotencyKey],
      );
    });

    test('a key given is kept, and the same key twice is refused', () async {
      final db = memoryDb();
      final outbox = Outbox(db, handlers: [FakeHandler()]);
      await outbox.enqueue(
        kind: 'test.write',
        entity: 'e1',
        payload: {},
        idempotencyKey: 'mine-1',
      );
      await expectLater(
        outbox.enqueue(
          kind: 'test.write',
          entity: 'e1',
          payload: {},
          idempotencyKey: 'mine-1',
        ),
        throwsA(anything),
      );
      expect((await all(db)).single.idempotencyKey, 'mine-1');
    });

    test('generated keys are UUIDs and do not repeat', () {
      final keys = {for (var i = 0; i < 1000; i++) newIdempotencyKey()};
      expect(keys, hasLength(1000));
      expect(
        keys.first,
        matches(
          RegExp(
            r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
          ),
        ),
      );
    });

    test('a kind nobody sends cannot be queued', () async {
      final outbox = Outbox(memoryDb(), handlers: [FakeHandler()]);
      expect(
        () => outbox.enqueue(kind: 'nobody', entity: 'e', payload: {}),
        throwsArgumentError,
      );
    });
  });

  group('order', () {
    test('one entity: in order, one at a time; others go together', () async {
      final db = memoryDb();
      final handler = FakeHandler(batchSize: 10);
      final outbox = Outbox(db, handlers: [handler]);
      for (final (entity, n) in [('a', 1), ('a', 2), ('b', 1), ('a', 3)]) {
        await outbox.enqueue(
          kind: 'test.write',
          entity: entity,
          payload: {'e': entity, 'n': n},
        );
      }

      await outbox.flush();

      expect(
        [
          for (final r in handler.requests)
            [
              for (final e in r)
                '${(e.payload as Map)['e']}${(e.payload as Map)['n']}',
            ],
        ],
        [
          ['a1', 'b1'],
          ['a2'],
          ['a3'],
        ],
      );
      expect(await all(db), isEmpty);
    });

    test(
      'a refused entry holds back its entity, and only its entity',
      () async {
        final db = memoryDb();
        final handler = FakeHandler()
          ..answer = (e) => jsonDecode(e.payload)['bad'] == true
              ? const OutboxOutcome.rejected('nope')
              : OutboxOutcome.accepted;
        final outbox = Outbox(db, handlers: [handler]);
        final bad = await outbox.enqueue(
          kind: 'test.write',
          entity: 'a',
          payload: {'bad': true},
        );
        await outbox.enqueue(
          kind: 'test.write',
          entity: 'a',
          payload: {'n': 2},
        );
        await outbox.enqueue(
          kind: 'test.write',
          entity: 'b',
          payload: {'n': 1},
        );

        final result = await outbox.flush();

        expect(result.failed, 1);
        expect(result.accepted, 1);
        final left = await all(db);
        expect(
          [for (final e in left) e.state],
          [OutboxState.failed, OutboxState.pending],
        );
        expect(left.first.lastError, 'nope');

        // The person discards it; what waited behind it goes.
        await outbox.discard(bad.id);
        await outbox.flush();
        expect(await all(db), isEmpty);
      },
    );

    test('a failed entry can be tried again', () async {
      final db = memoryDb();
      final handler = FakeHandler()
        ..script.add(const SyncFailure(SyncFailureKind.forbidden, status: 403));
      final outbox = Outbox(db, handlers: [handler]);
      final entry = await outbox.enqueue(
        kind: 'test.write',
        entity: 'a',
        payload: {},
      );

      await outbox.flush();
      expect((await all(db)).single.state, OutboxState.failed);
      expect((await all(db)).single.lastError, 'forbidden (403)');
      await outbox.flush();
      expect(handler.requests, hasLength(1), reason: 'a 4xx is not retried');

      await outbox.retry(entry.id);
      await outbox.flush();
      expect(handler.requests, hasLength(2));
      expect(handler.requests.last.single.key, entry.idempotencyKey);
      expect(await all(db), isEmpty);
    });
  });

  group('failures', () {
    test('offline never counts towards giving up', () async {
      final db = memoryDb();
      final handler = FakeHandler()
        ..script.addAll([
          for (var i = 0; i < 20; i++)
            const SyncFailure(SyncFailureKind.offline),
        ]);
      final outbox = Outbox(db, handlers: [handler], maxServerAttempts: 3);
      await outbox.enqueue(kind: 'test.write', entity: 'a', payload: {});

      for (var i = 0; i < 20; i++) {
        await outbox.flush();
      }

      final entry = (await all(db)).single;
      expect(entry.state, OutboxState.pending);
      expect(entry.attempts, 0);
    });

    test(
      'a server that keeps failing gives up after a few, and says so',
      () async {
        final db = memoryDb();
        final handler = FakeHandler()
          ..script.addAll([
            for (var i = 0; i < 3; i++)
              const SyncFailure(SyncFailureKind.server, status: 503),
          ]);
        final outbox = Outbox(db, handlers: [handler], maxServerAttempts: 3);
        await outbox.enqueue(kind: 'test.write', entity: 'a', payload: {});

        for (var i = 0; i < 2; i++) {
          final r = await outbox.flush();
          expect(r.failure?.kind, SyncFailureKind.server);
          expect((await all(db)).single.state, OutboxState.pending);
        }
        final last = await outbox.flush();
        expect(last.failed, 1);
        final entry = (await all(db)).single;
        expect(entry.state, OutboxState.failed);
        expect(entry.attempts, 3);
        expect(entry.lastError, 'server (503)');

        // Poison does not loop: nothing more is sent until the person acts.
        await outbox.flush();
        expect(handler.requests, hasLength(3));
      },
    );

    test(
      'a batch refused whole is sent again one by one, to find the one',
      () async {
        final db = memoryDb();
        final handler = FakeHandler(batchSize: 10)
          ..script.add(
            const SyncFailure(SyncFailureKind.forbidden, status: 403),
          )
          ..answer = (e) => OutboxOutcome.accepted;
        final outbox = Outbox(db, handlers: [handler]);
        for (final e in ['a', 'b', 'c']) {
          await outbox.enqueue(
            kind: 'test.write',
            entity: e,
            payload: {'e': e},
          );
        }
        handler.script.addAll([
          (OutboxEntry e) => OutboxOutcome.accepted,
          const SyncFailure(SyncFailureKind.forbidden, status: 403),
          (OutboxEntry e) => OutboxOutcome.accepted,
        ]);

        await outbox.flush();

        expect([for (final r in handler.requests) r.length], [3, 1, 1, 1]);
        final left = await all(db);
        expect(left.single.state, OutboxState.failed);
        expect(jsonDecode(left.single.payload)['e'], 'b');
      },
    );

    test(
      'a request in flight when the app died is sent again at launch',
      () async {
        final dir = await Directory.systemTemp.createTemp('ais-outbox-');
        addTearDown(() => dir.delete(recursive: true));
        LocalDatabase open() =>
            LocalDatabase(NativeDatabase(File('${dir.path}/local.sqlite')));

        final first = open();
        final entry = await Outbox(
          first,
          handlers: [FakeHandler()],
        ).enqueue(kind: 'test.write', entity: 'a', payload: {'n': 1});
        // Marked sending, then the process died before the answer.
        await (first.update(first.outboxEntries)).write(
          const OutboxEntriesCompanion(state: Value(OutboxState.sending)),
        );
        await first.close();

        final second = open();
        addTearDown(second.close);
        final handler = FakeHandler();
        await Outbox(second, handlers: [handler]).flush();

        expect(handler.requests.single.single.key, entry.idempotencyKey);
        expect(await all(second), isEmpty);
      },
    );

    test('two flushes at once are one', () async {
      final db = memoryDb();
      final handler = FakeHandler();
      final outbox = Outbox(db, handlers: [handler]);
      await outbox.enqueue(kind: 'test.write', entity: 'a', payload: {});

      await Future.wait([outbox.flush(), outbox.flush()]);

      expect(handler.requests, hasLength(1));
    });
  });

  group('superseding', () {
    test('a change made again before it went replaces it', () async {
      final db = memoryDb();
      final handler = FakeHandler();
      final outbox = Outbox(db, handlers: [handler]);
      final first = await outbox.enqueue(
        kind: 'test.write',
        entity: 'a',
        payload: {'state': 'absent'},
        supersede: true,
      );
      final second = await outbox.enqueue(
        kind: 'test.write',
        entity: 'a',
        payload: {'state': 'present'},
        supersede: true,
      );

      expect(second.id, first.id);
      expect(second.idempotencyKey, isNot(first.idempotencyKey));
      await outbox.flush();
      expect(handler.sentPayloads, [
        {'state': 'present'},
      ]);
    });

    test(
      'one already in flight is not touched; the new one queues behind',
      () async {
        final db = memoryDb();
        late Outbox outbox;
        final handler = FakeHandler();
        var once = false;
        handler.answer = (e) => OutboxOutcome.accepted;
        final slow = _Slow(handler, () async {
          if (once) return;
          once = true;
          await outbox.enqueue(
            kind: 'test.write',
            entity: 'a',
            payload: {'n': 2},
            supersede: true,
          );
        });
        outbox = Outbox(db, handlers: [slow]);
        await outbox.enqueue(
          kind: 'test.write',
          entity: 'a',
          payload: {'n': 1},
          supersede: true,
        );

        await outbox.flush();

        expect(handler.sentPayloads, [
          {'n': 1},
          {'n': 2},
        ]);
      },
    );

    test('a failed one is replaced and goes again', () async {
      final db = memoryDb();
      final handler = FakeHandler()
        ..script.add(const SyncFailure(SyncFailureKind.forbidden, status: 403));
      final outbox = Outbox(db, handlers: [handler]);
      await outbox.enqueue(
        kind: 'test.write',
        entity: 'a',
        payload: {'n': 1},
        supersede: true,
      );
      await outbox.flush();

      await outbox.enqueue(
        kind: 'test.write',
        entity: 'a',
        payload: {'n': 2},
        supersede: true,
      );
      expect((await all(db)).single.state, OutboxState.pending);
      await outbox.flush();

      expect(handler.sentPayloads.last, {'n': 2});
      expect(await all(db), isEmpty);
    });
  });

  group('server wins', () {
    test('a conflict is kept to tell the person, and does not block', () async {
      final db = memoryDb();
      final handler = FakeHandler()
        ..script.add(
          (OutboxEntry e) => const OutboxOutcome.conflict('outranked'),
        );
      final outbox = Outbox(db, handlers: [handler]);
      await outbox.enqueue(kind: 'test.write', entity: 'a', payload: {'n': 1});
      await outbox.enqueue(kind: 'test.write', entity: 'a', payload: {'n': 2});

      final result = await outbox.flush();

      expect(result.conflicts, 1);
      expect(result.accepted, 1);
      final left = (await all(db)).single;
      expect(left.state, OutboxState.conflict);
      expect(left.lastError, 'outranked');

      await outbox.dismiss(left.id);
      expect(await all(db), isEmpty);
    });

    test('the outbox never writes the mirrors', () async {
      final db = memoryDb();
      final outbox = Outbox(db, handlers: [FakeHandler()]);
      await outbox.enqueue(kind: 'test.write', entity: 'a', payload: {});
      await outbox.flush();
      expect(await db.select(db.attendanceMarks).get(), isEmpty);
      expect(await db.select(db.students).get(), isEmpty);
    });
  });

  group('what screens see', () {
    test('an entity is queued, then sending, then gone', () async {
      final db = memoryDb();
      final outbox = Outbox(db, handlers: [FakeHandler()]);
      expect(await outbox.watchEntity('a').first, OutboxEntityStatus.none);

      await outbox.enqueue(kind: 'test.write', entity: 'a', payload: {});
      expect(await outbox.watchEntity('a').first, OutboxEntityStatus.queued);
      final summary = await outbox.watchSummary().first;
      expect(summary.queued, 1);
      expect(summary.oldestQueuedAt, isNotNull);

      await outbox.flush();
      expect(await outbox.watchEntity('a').first, OutboxEntityStatus.none);
      expect((await outbox.watchSummary().first).isEmpty, isTrue);
    });

    test('failed and conflicting entries need attention', () async {
      final db = memoryDb();
      final handler = FakeHandler()
        ..answer = (e) => switch (jsonDecode(e.payload)['n']) {
          1 => const OutboxOutcome.rejected('nope'),
          2 => const OutboxOutcome.conflict('outranked'),
          _ => OutboxOutcome.accepted,
        };
      final outbox = Outbox(db, handlers: [handler]);
      for (final n in [1, 2, 3]) {
        await outbox.enqueue(
          kind: 'test.write',
          entity: 'e$n',
          payload: {'n': n},
        );
      }
      await outbox.flush();

      final summary = await outbox.watchSummary().first;
      expect(summary.failed, 1);
      expect(summary.conflicts, 1);
      expect(summary.needsAttention, 2);
      expect(await outbox.watchAttention().first, hasLength(2));
      expect(await outbox.watchEntity('e1').first, OutboxEntityStatus.failed);
      expect(await outbox.watchEntity('e2').first, OutboxEntityStatus.conflict);
    });
  });

  test('schema 1 to 2: the outbox arrives, and the mirrors are kept', () async {
    final dir = await Directory.systemTemp.createTemp('ais-migrate-');
    addTearDown(() => dir.delete(recursive: true));
    final file = File('${dir.path}/local.sqlite');

    // A phone on S3-MOB-02's build: the same mirrors, no outbox.
    final v1 = LocalDatabase(NativeDatabase(file));
    await v1
        .into(v1.students)
        .insert(
          StudentsCompanion.insert(
            id: 's1',
            branchId: 'b1',
            admissionNo: 'ADM-1',
            fullName: 'Asha Menon',
            status: 'enrolled',
            updatedAt: '2026-10-20T09:00:00Z',
            syncEpoch: 1,
          ),
        );
    await v1.customStatement('DROP TABLE outbox');
    await v1.customStatement('DROP TABLE lesson_tallies');
    await v1.customStatement('PRAGMA user_version = 1');
    await v1.close();

    final v2 = LocalDatabase(NativeDatabase(file));
    addTearDown(v2.close);
    final outbox = Outbox(v2, handlers: [FakeHandler()]);
    await outbox.enqueue(kind: 'test.write', entity: 'a', payload: {});

    expect(await v2.select(v2.students).get(), hasLength(1));
    expect(await all(v2), hasLength(1));
    expect(await v2.select(v2.lessonTallies).get(), isEmpty);
    final version = await v2.customSelect('PRAGMA user_version').getSingle();
    expect(version.data.values.single, v2.schemaVersion);
    // And the step after it: the register drafts table exists too.
    expect(await v2.select(v2.registerDrafts).get(), isEmpty);
  });

  test(
    'schema 2 to 3: register drafts arrive, and the outbox is kept',
    () async {
      final dir = await Directory.systemTemp.createTemp('ais-migrate-');
      addTearDown(() => dir.delete(recursive: true));
      final file = File('${dir.path}/local.sqlite');

      // A phone on S3-MOB-04's build: an outbox with something stuck in it,
      // and no drafts table.
      final v2 = LocalDatabase(NativeDatabase(file));
      final outbox = Outbox(v2, handlers: [FakeHandler()]);
      await outbox.enqueue(kind: 'test.write', entity: 'a', payload: {'n': 1});
      await v2.customStatement('DROP TABLE register_drafts');
      await v2.customStatement('PRAGMA user_version = 2');
      await v2.close();

      final v3 = LocalDatabase(NativeDatabase(file));
      addTearDown(v3.close);

      final kept = await v3.select(v3.outboxEntries).get();
      expect(kept, hasLength(1));
      expect(jsonDecode(kept.single.payload), {'n': 1});
      expect(await v3.select(v3.registerDrafts).get(), isEmpty);
      final version = await v3.customSelect('PRAGMA user_version').getSingle();
      expect(version.data.values.single, v3.schemaVersion);
    },
  );
}

/// Runs [during] while a request is in flight, then answers as [inner] does.
class _Slow extends OutboxHandler {
  _Slow(this.inner, this.during);

  final FakeHandler inner;
  final Future<void> Function() during;

  @override
  String get kind => inner.kind;

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    await during();
    return inner.send(batch, db);
  }
}
