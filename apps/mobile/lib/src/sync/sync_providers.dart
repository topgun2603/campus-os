import 'dart:async';

import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../auth/auth_controller.dart';
import 'backoff.dart';
import 'feed.dart';
import 'local_database.dart';
import 'local_database_host.dart';
import 'sync_engine.dart';
import 'sync_failure.dart';

// The providers other features use. See apps/mobile/docs/sync.md.

/// Where database files live. Tests put a temporary directory, or memory,
/// here.
final localDatabaseFilesProvider = Provider<LocalDatabaseFiles>(
  (ref) => DeviceDatabaseFiles(),
);

final localDatabaseHostProvider = Provider<LocalDatabaseHost>((ref) {
  final host = LocalDatabaseHost(ref.watch(localDatabaseFilesProvider));
  ref.onDispose(host.close);
  return host;
});

/// Who is signed in, as far as local data cares. Changes only when the person
/// does - not on every token refresh.
final localIdentityProvider = Provider<LocalIdentity?>(
  (ref) => ref.watch(
    authControllerProvider.select((s) => LocalIdentity.of(s.value)),
  ),
);

/// The signed-in person's local database, or null when nobody is.
///
/// Read it in a feature's provider and watch one of its streams
/// (local_reads.dart). Never keep it past a rebuild: sign-out closes it.
final localDatabaseProvider = Provider<LocalDatabase?>((ref) {
  final identity = ref.watch(localIdentityProvider);
  if (identity == null) return null;
  return ref.watch(localDatabaseHostProvider).open(identity);
});

/// How the feed is fetched. A test puts a fake here, or a FakeHttp on
/// `httpClientAdapterProvider` to run the real one.
final feedGatewayProvider = Provider<FeedGateway>(
  (ref) => DioFeedGateway(ref.watch(apiProvider).dio),
);

final syncEngineProvider = Provider<SyncEngine?>((ref) {
  final db = ref.watch(localDatabaseProvider);
  if (db == null) return null;
  return SyncEngine(db: db, feed: ref.watch(feedGatewayProvider));
});

/// Whether sync runs by itself: at sign-in, when the app comes to the
/// foreground, on a timer while it is there, and after a failure. Off in
/// widget tests that are not about sync, so they never reach for a network.
final syncAutoStartProvider = Provider<bool>((ref) => true);

/// How long sync waits between things. A provider so a test can shorten it.
class SyncTiming {
  const SyncTiming({
    this.refresh = const Duration(minutes: 5),
    this.retryBase = const Duration(seconds: 2),
    this.retryCap = const Duration(minutes: 5),
  });

  /// Between pulls while the app is open and everything is fine. Coming back
  /// to the foreground pulls at once whatever this says.
  final Duration refresh;
  final Duration retryBase;
  final Duration retryCap;
}

final syncTimingProvider = Provider<SyncTiming>((ref) => const SyncTiming());

/// What the sync is doing, for screens.
class SyncStatus {
  const SyncStatus({
    this.running = false,
    this.lastSuccessAt,
    this.lastFailure,
    this.nextAttemptAt,
  });

  final bool running;

  /// When a pull last reached the end of every table.
  final DateTime? lastSuccessAt;

  /// Why the last attempt did not finish. Null after one that did.
  final SyncFailure? lastFailure;

  /// When it will try again by itself, if it will.
  final DateTime? nextAttemptAt;

  /// The last attempt never reached the server. Screens show their offline
  /// state on this, and anything queued shows "will send when online".
  bool get offline => lastFailure?.unreachable ?? false;

  SyncStatus copyWith({
    bool? running,
    DateTime? lastSuccessAt,
    SyncFailure? Function()? lastFailure,
    DateTime? Function()? nextAttemptAt,
  }) => SyncStatus(
    running: running ?? this.running,
    lastSuccessAt: lastSuccessAt ?? this.lastSuccessAt,
    lastFailure: lastFailure == null ? this.lastFailure : lastFailure(),
    nextAttemptAt: nextAttemptAt == null ? this.nextAttemptAt : nextAttemptAt(),
  );
}

/// Runs the sync: now, on a timer, and again after a failure with backoff.
///
/// `ref.read(syncControllerProvider.notifier).syncNow()` from a screen's
/// pull-to-refresh; `ref.watch(syncControllerProvider)` for [SyncStatus].
final syncControllerProvider = NotifierProvider<SyncController, SyncStatus>(
  SyncController.new,
);

class SyncController extends Notifier<SyncStatus> {
  Timer? _timer;
  late Backoff _backoff;
  Future<void>? _running;
  bool _foreground = true;

  @override
  SyncStatus build() {
    final engine = ref.watch(syncEngineProvider);
    final timing = ref.watch(syncTimingProvider);
    _backoff = Backoff(base: timing.retryBase, cap: timing.retryCap);
    ref.onDispose(_cancel);
    // Signed in (or a different person): start at once. Not in build itself
    // - state may not be set while building.
    if (engine != null && ref.watch(syncAutoStartProvider)) {
      _schedule(Duration.zero);
    }
    return const SyncStatus();
  }

  /// Pulls now. Joins a pull already running rather than starting a second.
  Future<void> syncNow() => _running ??= _run().whenComplete(() {
    _running = null;
  });

  /// The app came to the foreground: the moment a person is about to look.
  void resumed() {
    _foreground = true;
    syncNow();
  }

  /// The app went to the background. Timers stop; Android would stop them
  /// anyway, and a timer that fires into a suspended isolate does nothing
  /// but confuse the next resume.
  void paused() {
    _foreground = false;
    _cancel();
    state = state.copyWith(nextAttemptAt: () => null);
  }

  Future<void> _run() async {
    final engine = ref.read(syncEngineProvider);
    if (engine == null) return;
    _cancel();
    state = state.copyWith(running: true, nextAttemptAt: () => null);
    final result = await engine.pull();
    if (!ref.mounted) return;
    final timing = ref.read(syncTimingProvider);
    final failure = result.failure;
    if (failure == null) {
      _backoff.reset();
      state = state.copyWith(
        running: false,
        lastSuccessAt: result.complete ? clock.now() : null,
        lastFailure: () => null,
      );
      _scheduleIfAuto(result.more ? Duration.zero : timing.refresh);
      return;
    }
    state = state.copyWith(running: false, lastFailure: () => failure);
    if (failure.kind == SyncFailureKind.unauthorized) return;
    _scheduleIfAuto(_backoff.next(floor: failure.retryAfter));
  }

  void _scheduleIfAuto(Duration after) {
    if (!ref.read(syncAutoStartProvider)) return;
    _schedule(after);
  }

  void _schedule(Duration after) {
    _cancel();
    if (!_foreground) return;
    _timer = Timer(after, syncNow);
    if (after > Duration.zero) {
      final at = clock.now().add(after);
      Future.microtask(() {
        if (ref.mounted) state = state.copyWith(nextAttemptAt: () => at);
      });
    }
  }

  void _cancel() {
    _timer?.cancel();
    _timer = null;
  }
}

/// Every table's cursor and last error, for the debug screen.
final syncStatesProvider = StreamProvider<List<SyncStateRow>>((ref) {
  final db = ref.watch(localDatabaseProvider);
  if (db == null) return Stream.value(const []);
  return db.watchSyncStates();
});
