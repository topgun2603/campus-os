import 'dart:convert';
import 'dart:io';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/auth/auth_gateway.dart';
import 'package:campus_os_mobile_core/auth/session.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/local_database_host.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

/// An access token shaped like the API's: only the claims matter here.
String jwt({required String tid, required String sub, String sid = 's1'}) {
  String part(Object json) =>
      base64Url.encode(utf8.encode(jsonEncode(json))).replaceAll('=', '');
  return '${part({'alg': 'HS256'})}.${part({'tid': tid, 'sub': sub, 'sid': sid})}.sig';
}

Session sessionFor(String tid, String sub, {String sid = 's1'}) => Session(
  tenantSlug: 'greenwood-public',
  accessToken: jwt(tid: tid, sub: sub, sid: sid),
  refreshToken: 'refresh',
  expiresAt: clock.now().add(const Duration(minutes: 15)),
);

Future<void> addStudent(LocalDatabase db, String id) => db
    .into(db.students)
    .insert(
      StudentsCompanion.insert(
        id: id,
        branchId: 'b1',
        admissionNo: 'ADM-$id',
        fullName: 'Student $id',
        status: 'enrolled',
        updatedAt: '2026-10-20T09:00:00Z',
        syncEpoch: 1,
      ),
    );

Future<List<String>> filesIn(Directory dir) async {
  final local = Directory('${dir.path}/local');
  if (!await local.exists()) return [];
  return [for (final f in await local.list().toList()) f.uri.pathSegments.last]
    ..sort();
}

void main() {
  late Directory dir;
  late MemoryKeyValueStore keys;
  setUp(() async {
    keys = MemoryKeyValueStore();
    dir = await Directory.systemTemp.createTemp('cos-local-');
    addTearDown(() async {
      if (await dir.exists()) await dir.delete(recursive: true);
    });
  });

  group('LocalIdentity', () {
    test('is the school and the person from the token', () {
      final id = LocalIdentity.of(sessionFor('t-1', 'u-1'))!;
      expect(id.tenant, 't-1');
      expect(id.user, 'u-1');
    });

    test('does not change when the token is refreshed', () {
      expect(
        LocalIdentity.of(sessionFor('t-1', 'u-1', sid: 'a')),
        LocalIdentity.of(sessionFor('t-1', 'u-1', sid: 'b')),
      );
    });

    test('differs between two people of one school', () {
      expect(
        LocalIdentity.of(sessionFor('t-1', 'u-1')),
        isNot(LocalIdentity.of(sessionFor('t-1', 'u-2'))),
      );
    });

    test('is null signed out; a token that is not a JWT falls back', () {
      expect(LocalIdentity.of(null), isNull);
      final fallback = LocalIdentity.of(
        Session(
          tenantSlug: 'greenwood-public',
          accessToken: 'opaque',
          refreshToken: 'r',
          expiresAt: clock.now(),
        ),
      );
      expect(fallback!.tenant, 'greenwood-public');
    });

    test('makes a safe file name of anything', () {
      const id = LocalIdentity(tenant: '../../etc', user: 'a/b\\c');
      expect(id.key, 'etc_abc');
    });
  });

  group('files', () {
    test('one file per person; opening one deletes every other', () async {
      final files = DeviceDatabaseFiles(keys: keys, root: () async => dir);
      final host = LocalDatabaseHost(files);
      const a = LocalIdentity(tenant: 't', user: 'a');
      const b = LocalIdentity(tenant: 't', user: 'b');

      await addStudent(host.open(a), 's1');
      expect(await filesIn(dir), contains('cos-t_a.sqlite'));
      await host.close();

      final dbB = host.open(b);
      expect(await dbB.select(dbB.students).get(), isEmpty);
      final names = await filesIn(dir);
      expect(names, contains('cos-t_b.sqlite'));
      expect(names.where((n) => n.startsWith('cos-t_a')), isEmpty);
      await host.close();
    });

    test('the same person gets their rows back after a restart', () async {
      const a = LocalIdentity(tenant: 't', user: 'a');
      final first = LocalDatabaseHost(
        DeviceDatabaseFiles(keys: keys, root: () async => dir),
      );
      await addStudent(first.open(a), 's1');
      await first.close();

      final second = LocalDatabaseHost(
        DeviceDatabaseFiles(keys: keys, root: () async => dir),
      );
      final db = second.open(a);
      expect(await db.select(db.students).get(), hasLength(1));
      await second.close();
    });

    test('wipe closes the database and deletes the file', () async {
      final host = LocalDatabaseHost(
        DeviceDatabaseFiles(keys: keys, root: () async => dir),
      );
      await addStudent(
        host.open(const LocalIdentity(tenant: 't', user: 'a')),
        's1',
      );

      await host.wipe();

      expect(await filesIn(dir), isEmpty);
    });
  });

  group('sign-in and sign-out', () {
    ProviderContainer containerWith(Session session, {FakeAuthGateway? auth}) {
      final container = ProviderContainer(
        overrides: [
          keyValueStoreProvider.overrideWithValue(
            MemoryKeyValueStore({StoreKeys.session: session.encode()}),
          ),
          authGatewayProvider.overrideWithValue(auth ?? FakeAuthGateway()),
          apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
          localDatabaseFilesProvider.overrideWithValue(
            DeviceDatabaseFiles(keys: keys, root: () async => dir),
          ),
        ],
      );
      addTearDown(container.dispose);
      return container;
    }

    test(
      'sign-out deletes the database; the next person starts empty',
      () async {
        final c = containerWith(sessionFor('t-1', 'parent-a'));
        await c.read(authControllerProvider.future);
        final dbA = c.read(localDatabaseProvider)!;
        await addStudent(dbA, 'a-child');
        expect(await filesIn(dir), isNotEmpty);

        await c.read(authControllerProvider.notifier).signOut();

        expect(c.read(localDatabaseProvider), isNull);
        expect(await filesIn(dir), isEmpty);

        await c
            .read(authControllerProvider.notifier)
            .signedIn('greenwood-public', (
              accessToken: jwt(tid: 't-1', sub: 'parent-b'),
              refreshToken: 'r2',
              expiresIn: 900,
            ));
        final dbB = c.read(localDatabaseProvider)!;
        expect(identical(dbA, dbB), isFalse);
        expect(await dbB.select(dbB.students).get(), isEmpty);
      },
    );

    test('a token refresh keeps the same open database', () async {
      final c = containerWith(
        sessionFor('t-1', 'parent-a'),
        auth: _JwtAuthGateway('t-1', 'parent-a'),
      );
      await c.read(authControllerProvider.future);
      final before = c.read(localDatabaseProvider);

      await c.read(authControllerProvider.notifier).refresh();

      expect(identical(c.read(localDatabaseProvider), before), isTrue);
    });
  });
}

/// Issues real-shaped tokens for one person, as the API does on refresh.
class _JwtAuthGateway extends FakeAuthGateway {
  _JwtAuthGateway(this.tid, this.sub);

  final String tid;
  final String sub;
  int _n = 0;

  @override
  TokenPair issue() => (
    accessToken: jwt(tid: tid, sub: sub, sid: 'sid-${++_n}'),
    refreshToken: 'refresh-$_n',
    expiresIn: 900,
  );
}
