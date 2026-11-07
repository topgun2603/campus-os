import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database_host.dart';
import 'package:campus_os_mobile_core/sync/sync_debug_screen.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/sync/synced_tables.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';
import 'sync_fakes.dart';

const quick = SyncTiming(
  refresh: Duration(hours: 1),
  // The first retry comes 100 to 200 ms after a failure: long enough to see
  // the failure on a loaded machine, short enough for a test.
  retryBase: Duration(milliseconds: 200),
  retryCap: Duration(milliseconds: 400),
);

Future<ProviderContainer> signedInWith(
  FakeFeed feed, {
  bool autoStart = true,
}) async {
  final container = ProviderContainer(
    overrides: [
      keyValueStoreProvider.overrideWithValue(
        MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      ),
      authGatewayProvider.overrideWithValue(FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      localDatabaseFilesProvider.overrideWithValue(MemoryDatabaseFiles()),
      feedGatewayProvider.overrideWithValue(feed),
      syncTimingProvider.overrideWithValue(quick),
      syncAutoStartProvider.overrideWithValue(autoStart),
    ],
  );
  addTearDown(container.dispose);
  await container.read(authControllerProvider.future);
  container.listen(syncControllerProvider, (_, _) {});
  return container;
}

Future<void> settle([int ms = 30]) =>
    Future<void>.delayed(Duration(milliseconds: ms));

/// Waits for [condition], polling, for up to five seconds.
Future<void> until(bool Function() condition) async {
  final deadline = DateTime.now().add(const Duration(seconds: 5));
  while (!condition()) {
    if (DateTime.now().isAfter(deadline)) fail('timed out waiting');
    await settle(2);
  }
}

void main() {
  test('signing in starts a sync by itself', () async {
    final feed = FakeFeed();
    final c = await signedInWith(feed);

    await until(() => c.read(syncControllerProvider).lastSuccessAt != null);

    expect({
      for (final a in feed.asked) a.feed,
    }, hasLength(syncedTables.length));
    expect(c.read(syncControllerProvider).lastSuccessAt, isNotNull);
  });

  test(
    'a failure is retried by itself, with backoff, and then clears',
    () async {
      final feed = FakeFeed()
        ..script('classes', [const SyncFailure(SyncFailureKind.offline)]);
      final c = await signedInWith(feed);

      await until(() => c.read(syncControllerProvider).lastFailure != null);
      final failed = c.read(syncControllerProvider);
      expect(failed.offline, isTrue);
      expect(failed.lastFailure?.kind, SyncFailureKind.offline);
      expect(failed.nextAttemptAt, isNotNull);

      await until(() => c.read(syncControllerProvider).lastSuccessAt != null);
      final after = c.read(syncControllerProvider);
      expect(after.lastFailure, isNull);
      expect(after.offline, isFalse);
      expect(feed.sinces('classes'), hasLength(2));
    },
  );

  test('401 is not retried: the person is being signed out', () async {
    final feed = FakeFeed()
      ..script('classes', [
        const SyncFailure(SyncFailureKind.unauthorized, status: 401),
      ]);
    final c = await signedInWith(feed);

    await until(() => c.read(syncControllerProvider).lastFailure != null);
    await settle(500);

    expect(feed.asked, hasLength(1));
    expect(c.read(syncControllerProvider).nextAttemptAt, isNull);
  });

  test('without auto start, nothing runs until asked', () async {
    final feed = FakeFeed();
    final c = await signedInWith(feed, autoStart: false);

    await settle();
    expect(feed.asked, isEmpty);

    await c.read(syncControllerProvider.notifier).syncNow();
    expect(feed.asked, hasLength(syncedTables.length));
  });

  test(
    'in the background nothing is retried; coming back pulls at once',
    () async {
      final feed = FakeFeed()
        ..script('classes', [const SyncFailure(SyncFailureKind.offline)]);
      final c = await signedInWith(feed);
      await until(() => c.read(syncControllerProvider).lastFailure != null);
      c.read(syncControllerProvider.notifier).paused();

      await settle(500);
      expect(feed.sinces('classes'), hasLength(1));

      c.read(syncControllerProvider.notifier).resumed();
      await until(() => c.read(syncControllerProvider).lastSuccessAt != null);
      expect(feed.sinces('classes'), hasLength(2));
    },
  );

  testWidgets('the debug screen shows cursors, counts, the queue and the '
      'last error', (tester) async {
    // Tall enough for every card without scrolling.
    tester.view
      ..physicalSize = const Size(1080, 4000)
      ..devicePixelRatio = 2;
    addTearDown(tester.view.reset);
    final feed = FakeFeed()
      ..script('students', [
        page(
          [upsertStudent('s1'), upsertStudent('s2')],
          next: 'cursor-students-0001',
          reset: true,
        ),
      ])
      ..script('attendance-marks', [
        const SyncFailure(SyncFailureKind.server, status: 503),
      ]);
    final c = await tester.runAsync(() => signedInWith(feed, autoStart: false));
    await tester.runAsync(
      () => c!.read(syncControllerProvider.notifier).syncNow(),
    );

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: c!,
        child: const MaterialApp(
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: SyncDebugScreen(),
        ),
      ),
    );
    await tester.runAsync(() => settle());
    await tester.pump();

    final students = find.byKey(const ValueKey('sync-table-students'));
    expect(
      find.descendant(
        of: students,
        matching: find.text('2 rows on this phone'),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: students,
        matching: find.text('Cursor cursor-stude…'),
      ),
      findsOneWidget,
    );
    final marks = find.byKey(const ValueKey('sync-table-attendance-marks'));
    expect(
      find.descendant(
        of: marks,
        matching: find.text('Last error: server (503)'),
      ),
      findsOneWidget,
    );
    expect(find.text('Last error: server (503)'), findsNWidgets(2));
    expect(
      find.descendant(
        of: find.byKey(const ValueKey('sync-outbox')),
        matching: find.text('Nothing waiting'),
      ),
      findsOneWidget,
    );
  });
}
