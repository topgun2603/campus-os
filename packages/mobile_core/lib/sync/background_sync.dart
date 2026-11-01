import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:workmanager/workmanager.dart';

import '../auth/auth_controller.dart';
import '../auth/session_lock.dart';
import 'outbox_providers.dart';
import 'sync_failure.dart';
import 'sync_providers.dart';

// Sending the outbox while the app is closed (S3-MOB-19). See
// apps/mobile/docs/sync.md, "Background sync".
//
// A register taken in a dead zone, a homework handed in on the bus, a chat
// message typed before the phone went into a bag: each is queued in the
// outbox with its idempotency key, and this asks the OS to run the outbox
// once the phone has a network again, whether or not the app is open. It only
// sends; it does not pull. What it sends is exactly what the app would have
// sent, under the same keys, so a send the app and this both make lands once.

/// The OS's background scheduler, behind an interface so tests never touch a
/// platform channel.
abstract interface class BackgroundSync {
  /// Asks for a send once the phone is online. Calling it again while one is
  /// waiting changes nothing.
  Future<void> schedule();

  /// Forgets the waiting send. Sign-out.
  Future<void> cancel();
}

/// Does nothing: tests, and platforms without a scheduler.
class NoBackgroundSync implements BackgroundSync {
  const NoBackgroundSync();

  @override
  Future<void> schedule() async {}

  @override
  Future<void> cancel() async {}
}

/// Records what was asked. For tests.
class RecordingBackgroundSync implements BackgroundSync {
  int scheduled = 0;
  int cancelled = 0;

  @override
  Future<void> schedule() async => scheduled++;

  @override
  Future<void> cancel() async => cancelled++;
}

/// Android's WorkManager; iOS's background tasks (untested here: see
/// docs/sync.md).
class WorkmanagerBackgroundSync implements BackgroundSync {
  const WorkmanagerBackgroundSync();

  static const uniqueName = 'ais.outbox.push';
  static const taskName = 'outboxPush';

  @override
  Future<void> schedule() => Workmanager().registerOneOffTask(
    uniqueName,
    taskName,
    constraints: Constraints(networkType: NetworkType.connected),
    // One waiting send is enough: it sends everything queued by then.
    existingWorkPolicy: ExistingWorkPolicy.keep,
    backoffPolicy: BackoffPolicy.exponential,
    backoffPolicyDelay: const Duration(seconds: 30),
  );

  @override
  Future<void> cancel() => Workmanager().cancelByUniqueName(uniqueName);
}

final backgroundSyncProvider = Provider<BackgroundSync>(
  (ref) => const NoBackgroundSync(),
);

/// Whether this platform has a background scheduler the app uses.
bool get backgroundSyncSupported =>
    !kIsWeb && (Platform.isAndroid || Platform.isIOS);

/// Registers [backgroundSyncDispatcher] with the OS. Once, from main.
Future<void> initBackgroundSync() async {
  if (!backgroundSyncSupported) return;
  await Workmanager().initialize(backgroundSyncDispatcher);
}

/// Runs in an isolate of its own when the OS starts a send.
@pragma('vm:entry-point')
void backgroundSyncDispatcher() {
  Workmanager().executeTask((task, _) async {
    WidgetsFlutterBinding.ensureInitialized();
    final container = ProviderContainer(overrides: backgroundOverrides);
    try {
      return await backgroundPush(container);
    } on Object {
      // Something unexpected: let the OS try again later rather than lose it.
      return false;
    } finally {
      container.dispose();
    }
  });
}

/// What the background isolate's container differs in from the app's.
final backgroundOverrides = [
  backgroundIsolateProvider.overrideWithValue(true),
  sessionLockProvider.overrideWithValue(FileSessionLock()),
  backgroundSyncProvider.overrideWithValue(const WorkmanagerBackgroundSync()),
  // No timers and no pulls: one push, then the isolate ends.
  syncAutoStartProvider.overrideWithValue(false),
];

/// One background send. True when the OS need not run it again: everything
/// went, or nobody is signed in, or the server said the session is over
/// (the app deals with that when it next opens). False asks the OS to retry
/// with its backoff: offline after all, or the server unwell.
///
/// Every entry keeps the idempotency key it was queued with, so a send cut
/// off half way and retried - here or by the app - is a replay the server
/// recognises, never a second register or a second message.
Future<bool> backgroundPush(ProviderContainer container) async {
  final session = await container.read(authControllerProvider.future);
  if (session == null) return true;
  final outbox = container.read(outboxProvider);
  if (outbox == null) return true;
  final failure = (await outbox.flush()).failure;
  if (failure == null) return true;
  if (failure.kind == SyncFailureKind.unauthorized) return true;
  return false;
}
