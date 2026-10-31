import 'dart:convert';
import 'dart:io';

import 'package:ai_school_mobile_core/api.dart';
import 'package:ai_school_mobile_core/auth/auth_controller.dart';
import 'package:ai_school_mobile_core/auth/auth_gateway.dart';
import 'package:ai_school_mobile_core/auth/session.dart';
import 'package:ai_school_mobile_core/auth/session_lock.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:ai_school_mobile_core/sync/background_sync.dart';
import 'package:ai_school_mobile_core/sync/encrypted_database.dart';
import 'package:ai_school_mobile_core/sync/local_database.dart';
import 'package:ai_school_mobile_core/sync/local_database_host.dart';
import 'package:ai_school_mobile_core/sync/outbox.dart';
import 'package:ai_school_mobile_core/sync/outbox_providers.dart';
import 'package:ai_school_mobile_core/sync/sync_failure.dart';
import 'package:ai_school_mobile_core/sync/sync_providers.dart';
import 'package:clock/clock.dart';
import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sqlite3/sqlite3.dart' as raw;

import 'local_database_host_test.dart' show addStudent, jwt, sessionFor;
import 'outbox_test.dart' show FakeHandler;
import 'support.dart';

// S3-MOB-19: the local database encrypted at rest, the key in secure storage,
// and the outbox sent while the app is closed. The failure paths first.

const _plainHeader = 'SQLite format 3\u0000';

bool isPlaintext(File f) =>
    String.fromCharCodes(f.readAsBytesSync().take(16)) == _plainHeader;

/// A store whose every call throws: a Keystore broken by an OS update.
class BrokenStore implements KeyValueStore {
  @override
  Future<String?> read(String key) => throw Exception('keystore');
  @override
  Future<void> write(String key, String value) => throw Exception('keystore');
  @override
  Future<void> delete(String key) => throw Exception('keystore');
}

void main() {
  late Directory dir;
  late MemoryKeyValueStore keys;
  const me = LocalIdentity(tenant: 't', user: 'a');
  File fileOf(LocalIdentity id) =>
      File('${dir.path}/local/ais-${id.key}.sqlite');

  setUp(() async {
    dir = await Directory.systemTemp.createTemp('ais-secure-');
    keys = MemoryKeyValueStore();
    addTearDown(() async {
      if (await dir.exists()) await dir.delete(recursive: true);
    });
  });

  DeviceDatabaseFiles files([KeyValueStore? store]) =>
      DeviceDatabaseFiles(keys: store ?? keys, root: () async => dir);

  /// A database exactly as a build before S3-MOB-19 left it: unencrypted,
  /// with a mirror row and an unsent register mark.
  Future<void> legacyDatabase() async {
    final f = fileOf(me);
    await f.parent.create(recursive: true);
    final db = LocalDatabase(NativeDatabase(f));
    await addStudent(db, 's1');
    await db
        .into(db.outboxEntries)
        .insert(
          OutboxEntriesCompanion.insert(
            kind: 'attendance.mark',
            entity: 'mark:s1:2026-10-27',
            idempotencyKey: 'attendance.mark:kept-key',
            payload: '{"state":"absent"}',
            clientTs: '2026-10-27T03:00:00Z',
            createdAt: DateTime.utc(2026, 10, 27),
            updatedAt: DateTime.utc(2026, 10, 27),
            state: OutboxState.pending,
          ),
        );
    await db.close();
    expect(isPlaintext(f), isTrue);
  }

  group('encryption at rest', () {
    test('a fresh install makes a key and an encrypted file', () async {
      final f = files();
      final host = LocalDatabaseHost(f);
      await addStudent(host.open(me), 's1');
      await host.close();

      expect(f.lastOutcome, DatabaseFileOutcome.fresh);
      expect(keys.values[StoreKeys.databaseKey], matches(r'^[0-9a-f]{64}$'));
      final bytes = fileOf(me).readAsBytesSync();
      expect(isPlaintext(fileOf(me)), isFalse);
      expect(
        utf8.decode(bytes, allowMalformed: true),
        isNot(contains('ADM-s1')),
      );

      // And the same key opens it again.
      final again = files();
      final db = LocalDatabaseHost(again).open(me);
      expect(await db.select(db.students).get(), hasLength(1));
      expect(again.lastOutcome, DatabaseFileOutcome.opened);
      await db.close();
    });

    test('an unencrypted database is encrypted on upgrade, every row kept '
        'and the unsent mark under its own key', () async {
      await legacyDatabase();

      final f = files();
      final db = LocalDatabaseHost(f).open(me);
      final students = await db.select(db.students).get();
      final outbox = await db.select(db.outboxEntries).get();
      await db.close();

      expect(f.lastOutcome, DatabaseFileOutcome.migrated);
      expect(students.single.id, 's1');
      expect(outbox.single.idempotencyKey, 'attendance.mark:kept-key');
      expect(isPlaintext(fileOf(me)), isFalse);
      expect(File('${fileOf(me).path}.encrypting').existsSync(), isFalse);
    });

    test('an upgrade killed half way leaves the original, and the next '
        'launch finishes it', () async {
      await legacyDatabase();
      // What a kill between the copy and the rename leaves behind.
      File('${fileOf(me).path}.encrypting').writeAsStringSync('half a copy');

      final f = files();
      final db = LocalDatabaseHost(f).open(me);
      expect(await db.select(db.outboxEntries).get(), hasLength(1));
      await db.close();
      expect(f.lastOutcome, DatabaseFileOutcome.migrated);
      expect(File('${fileOf(me).path}.encrypting').existsSync(), isFalse);
    });

    test('key missing: the database it opened is started over, '
        'not crashed on', () async {
      final host = LocalDatabaseHost(files());
      await addStudent(host.open(me), 's1');
      await host.close();

      // Secure storage lost the key (a restore, a Keystore reset).
      keys.values.remove(StoreKeys.databaseKey);

      final f = files();
      final db = LocalDatabaseHost(f).open(me);
      expect(await db.select(db.students).get(), isEmpty);
      // Usable: the next pull fills it again.
      await addStudent(db, 's2');
      await db.close();
      expect(f.lastOutcome, DatabaseFileOutcome.discarded);
      expect(keys.values[StoreKeys.databaseKey], isNotNull);
    });

    test('a key in storage that is not a key is replaced', () async {
      keys.values[StoreKeys.databaseKey] = "x'; DROP TABLE outbox; --";
      final f = files();
      final db = LocalDatabaseHost(f).open(me);
      await addStudent(db, 's1');
      await db.close();
      expect(keys.values[StoreKeys.databaseKey], matches(r'^[0-9a-f]{64}$'));
    });

    test('a corrupt database is started over', () async {
      final file = fileOf(me);
      await file.parent.create(recursive: true);
      file.writeAsBytesSync(List.generate(8192, (i) => (i * 31) % 256));

      final f = files();
      final db = LocalDatabaseHost(f).open(me);
      expect(await db.select(db.students).get(), isEmpty);
      await db.close();
      expect(f.lastOutcome, DatabaseFileOutcome.discarded);
    });

    test(
      'a corrupt unencrypted database is started over, not copied',
      () async {
        await legacyDatabase();
        final file = fileOf(me);
        final bytes = file.readAsBytesSync();
        // The header survives; the pages after it do not.
        for (var i = 100; i < bytes.length; i++) {
          bytes[i] = 0xAB;
        }
        file.writeAsBytesSync(bytes);

        final f = files();
        final db = LocalDatabaseHost(f).open(me);
        expect(await db.select(db.students).get(), isEmpty);
        await db.close();
        expect(f.lastOutcome, DatabaseFileOutcome.discarded);
        expect(isPlaintext(fileOf(me)), isFalse);
      },
    );

    test('secure storage that cannot be used keeps the database in memory, '
        'never on disk in the clear', () async {
      final f = files(BrokenStore());
      final db = LocalDatabaseHost(f).open(me);
      await addStudent(db, 's1');
      expect(await db.select(db.students).get(), hasLength(1));
      await db.close();
      expect(f.inMemory, isTrue);
      expect(fileOf(me).existsSync(), isFalse);
    });

    test('the wrong key never reads the rows', () async {
      final host = LocalDatabaseHost(files());
      await addStudent(host.open(me), 's1');
      await host.close();

      final db = raw.sqlite3.open(fileOf(me).path);
      addTearDown(db.close);
      db.execute(keyPragma(newDatabaseKey()));
      expect(
        () => db.select('SELECT * FROM students'),
        throwsA(isA<raw.SqliteException>()),
      );
    });

    test('keyPragma refuses anything but a key', () {
      expect(() => keyPragma("'; --"), throwsArgumentError);
    });
  });

  group('background send', () {
    ProviderContainer containerFor(
      FakeHandler handler, {
      BackgroundSync? background,
    }) {
      final store = MemoryKeyValueStore({
        StoreKeys.session: sessionFor('t-1', 'teacher-a').encode(),
      });
      final c = ProviderContainer(
        overrides: [
          keyValueStoreProvider.overrideWithValue(store),
          authGatewayProvider.overrideWithValue(FakeAuthGateway()),
          apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
          localDatabaseFilesProvider.overrideWithValue(
            DeviceDatabaseFiles(keys: store, root: () async => dir),
          ),
          outboxHandlersProvider.overrideWithValue([handler]),
          syncAutoStartProvider.overrideWithValue(false),
          backgroundIsolateProvider.overrideWithValue(true),
          backgroundSyncProvider.overrideWithValue(
            background ?? const NoBackgroundSync(),
          ),
        ],
      );
      addTearDown(c.dispose);
      return c;
    }

    Future<Outbox> outboxOf(ProviderContainer c) async {
      await c.read(authControllerProvider.future);
      // Kept listened, as a screen would: the outbox lives as long as the test.
      return c.listen(outboxProvider, (_, _) {}).read()!;
    }

    test('queuing asks the OS for a send; sign-out cancels it', () async {
      final background = RecordingBackgroundSync();
      final c = containerFor(FakeHandler(), background: background);
      final outbox = await outboxOf(c);
      await outbox.enqueue(kind: 'test.write', entity: 'e1', payload: {});
      expect(background.scheduled, 1);
      // The send it also started in the foreground, done before sign-out.
      await c.read(syncControllerProvider.notifier).pushNow();

      await c.read(authControllerProvider.notifier).signOut();
      expect(background.cancelled, 1);
    });

    test(
      'nobody signed in: nothing to do, and the OS need not retry',
      () async {
        final c = ProviderContainer(
          overrides: [
            keyValueStoreProvider.overrideWithValue(MemoryKeyValueStore()),
            localDatabaseFilesProvider.overrideWithValue(MemoryDatabaseFiles()),
            syncAutoStartProvider.overrideWithValue(false),
          ],
        );
        addTearDown(c.dispose);
        expect(await backgroundPush(c), isTrue);
      },
    );

    test('a sync failing midway keeps the rest, and the retry replays them '
        'under the keys they were queued with', () async {
      final handler = FakeHandler();
      final c = containerFor(handler);
      final outbox = await outboxOf(c);
      for (final e in ['e1', 'e2', 'e3']) {
        await outbox.enqueue(
          kind: 'test.write',
          entity: e,
          payload: {'e': e},
          push: false,
        );
      }
      final keysBefore = {
        for (final e
            in await c
                .read(localDatabaseProvider)!
                .select(c.read(localDatabaseProvider)!.outboxEntries)
                .get())
          e.entity: e.idempotencyKey,
      };
      // The first request goes through; the signal drops on the second.
      handler.script
        ..add((OutboxEntry _) => OutboxOutcome.accepted)
        ..add(const SyncFailure(SyncFailureKind.offline));

      expect(await backgroundPush(c), isFalse, reason: 'retry later');
      final db = c.read(localDatabaseProvider)!;
      final left = await db.select(db.outboxEntries).get();
      expect(left.map((e) => e.entity), ['e2', 'e3']);
      expect(left.every((e) => e.state == OutboxState.pending), isTrue);
      expect(
        left.every((e) => e.attempts == 0),
        isTrue,
        reason: 'offline is not a failure',
      );

      // Online again: the OS runs it a second time.
      expect(await backgroundPush(c), isTrue);
      expect(await db.select(db.outboxEntries).get(), isEmpty);
      final sent = [
        for (final r in handler.requests)
          for (final e in r) e.key,
      ];
      // e2 went twice (cut off, then again) under one key; e1 once.
      expect(sent.where((k) => k == keysBefore['e1']), hasLength(1));
      expect(sent.where((k) => k == keysBefore['e2']), hasLength(2));
      expect(sent.toSet(), keysBefore.values.toSet());
    });

    test('a replayed item - already landed, its reply lost - is accepted '
        'and sent no more', () async {
      final handler = FakeHandler();
      final c = containerFor(handler);
      final outbox = await outboxOf(c);
      final entry = await outbox.enqueue(
        kind: 'test.write',
        entity: 'mark:s1',
        payload: {'state': 'absent'},
        push: false,
      );
      // The app was killed mid-request: the entry is still `sending`.
      final db = c.read(localDatabaseProvider)!;
      await (db.update(
        db.outboxEntries,
      )..where((o) => o.id.equals(entry.id))).write(
        const OutboxEntriesCompanion(state: Value(OutboxState.sending)),
      );
      // The server already has it under this key and says so (a replay is
      // an acceptance).
      final seen = <String>{entry.idempotencyKey};
      handler.answer = (e) => seen.contains(e.idempotencyKey)
          ? OutboxOutcome.accepted
          : const OutboxOutcome.rejected('unexpected');

      expect(await backgroundPush(c), isTrue);
      expect(handler.requests.single.single.key, entry.idempotencyKey);
      expect(await db.select(db.outboxEntries).get(), isEmpty);

      expect(await backgroundPush(c), isTrue);
      expect(handler.requests, hasLength(1), reason: 'nothing sent twice');
    });

    test('a server failure asks for a retry; a session the server ended '
        'does not, and keeps the outbox', () async {
      final handler = FakeHandler();
      final c = containerFor(handler);
      final outbox = await outboxOf(c);
      await outbox.enqueue(
        kind: 'test.write',
        entity: 'e1',
        payload: {},
        push: false,
      );
      handler.script.add(const SyncFailure(SyncFailureKind.server));
      expect(await backgroundPush(c), isFalse);

      handler.script.add(const SyncFailure(SyncFailureKind.unauthorized));
      expect(await backgroundPush(c), isTrue);
      final db = c.read(localDatabaseProvider)!;
      expect(await db.select(db.outboxEntries).get(), hasLength(1));
    });
  });

  group('one refresh across isolates', () {
    ProviderContainer containerFor(
      MemoryKeyValueStore store,
      FakeAuthGateway gateway, {
      bool background = false,
    }) {
      final c = ProviderContainer(
        overrides: [
          keyValueStoreProvider.overrideWithValue(store),
          authGatewayProvider.overrideWithValue(gateway),
          localDatabaseFilesProvider.overrideWithValue(MemoryDatabaseFiles()),
          syncAutoStartProvider.overrideWithValue(false),
          backgroundIsolateProvider.overrideWithValue(background),
        ],
      );
      addTearDown(c.dispose);
      return c;
    }

    Session expiring(String refresh) => Session(
      tenantSlug: 'greenwood-public',
      accessToken: jwt(tid: 't-1', sub: 'u-1'),
      refreshToken: refresh,
      expiresAt: clock.now().add(const Duration(seconds: 5)),
    );

    test('a pair another isolate already got is adopted, '
        'not refreshed again with the spent token', () async {
      final store = MemoryKeyValueStore({
        StoreKeys.session: expiring('r-old').encode(),
      });
      final gateway = FakeAuthGateway();
      final app = containerFor(store, gateway);
      await app.read(authControllerProvider.future);

      // Meanwhile the background isolate refreshed and stored the new pair.
      final fresh = Session(
        tenantSlug: 'greenwood-public',
        accessToken: jwt(tid: 't-1', sub: 'u-1', sid: 's2'),
        refreshToken: 'r-new',
        expiresAt: clock.now().add(const Duration(minutes: 15)),
      );
      store.values[StoreKeys.session] = fresh.encode();

      final got = await app.read(authControllerProvider.notifier).refresh();
      expect(got?.refreshToken, 'r-new');
      expect(gateway.refreshes, isEmpty, reason: 'r-old is spent');
    });

    test('a refresh refused in the background stops the work '
        'but does not sign the person out', () async {
      final store = MemoryKeyValueStore({
        StoreKeys.session: expiring('r-1').encode(),
      });
      final gateway = FakeAuthGateway()
        ..refreshFailure = const AuthFailure(AuthFailureKind.rejected);
      final bg = containerFor(store, gateway, background: true);
      await bg.read(authControllerProvider.future);

      expect(await bg.read(authControllerProvider.notifier).refresh(), isNull);
      expect(store.values[StoreKeys.session], isNotNull);
    });

    test('FileSessionLock lets one holder in at a time', () async {
      final lock = FileSessionLock(root: () async => dir);
      final order = <String>[];
      Future<void> hold(String who) => lock.run(() async {
        order.add('$who in');
        await Future<void>.delayed(const Duration(milliseconds: 120));
        order.add('$who out');
      });
      await Future.wait([hold('a'), hold('b')]);
      // Whoever went first left before the other came in.
      expect(order[1], '${order[0].split(' ').first} out');
      expect(order[3], '${order[2].split(' ').first} out');
    });
  });
}
