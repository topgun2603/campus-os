import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Where the phone stands on showing notifications.
enum PushPermission {
  /// Android 13+, never asked.
  notDetermined,
  granted,
  denied,
}

/// What a push carries to the app: the event kind and ids, as strings. The
/// server puts nothing else in one (services/api notifications/events.ts), and
/// the title and body are resource names the phone localises itself.
typedef PushData = Map<String, String>;

/// Everything the app needs from Firebase Cloud Messaging, behind one
/// interface so no test touches a platform channel.
///
/// [FirebasePushClient] is the real one; [UnavailablePushClient] is what a
/// build with no Firebase configuration gets, and push is simply off.
abstract interface class PushClient {
  /// False when this build has no Firebase configuration (no dart-defines).
  bool get available;

  /// Without asking.
  Future<PushPermission> permission();

  /// Shows the system prompt (Android 13+); a no-op that answers granted on
  /// earlier versions.
  Future<PushPermission> requestPermission();

  /// This install's FCM token, or null if it could not be had.
  Future<String?> token();

  /// A new token, when FCM rotates it.
  Stream<String> get tokenRefreshes;

  /// A notification was tapped while the app was in the background.
  Stream<PushData> get opened;

  /// A push arrived while the app is open.
  Stream<PushData> get foreground;

  /// The notification that launched the app from terminated, if one did.
  Future<PushData?> launchedBy();
}

/// No Firebase here: every answer is "nothing".
class UnavailablePushClient implements PushClient {
  const UnavailablePushClient();

  @override
  bool get available => false;

  @override
  Future<PushPermission> permission() async => PushPermission.denied;

  @override
  Future<PushPermission> requestPermission() async => PushPermission.denied;

  @override
  Future<String?> token() async => null;

  @override
  Stream<String> get tokenRefreshes => const Stream.empty();

  @override
  Stream<PushData> get opened => const Stream.empty();

  @override
  Stream<PushData> get foreground => const Stream.empty();

  @override
  Future<PushData?> launchedBy() async => null;
}

/// Overridden in main.dart when Firebase is configured, and in tests.
final pushClientProvider = Provider<PushClient>(
  (ref) => const UnavailablePushClient(),
);
