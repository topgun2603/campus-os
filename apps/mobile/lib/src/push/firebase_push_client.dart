import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';

import 'push_client.dart';

/// Firebase configuration from `--dart-define`s, never from a committed file.
/// Empty when the build was made without them, and push is then off.
abstract final class FirebaseDefines {
  static const apiKey = String.fromEnvironment('FIREBASE_API_KEY');
  static const appId = String.fromEnvironment('FIREBASE_APP_ID');
  static const senderId = String.fromEnvironment(
    'FIREBASE_MESSAGING_SENDER_ID',
  );
  static const projectId = String.fromEnvironment('FIREBASE_PROJECT_ID');

  static bool get configured =>
      apiKey.isNotEmpty &&
      appId.isNotEmpty &&
      senderId.isNotEmpty &&
      projectId.isNotEmpty;
}

/// Firebase Cloud Messaging on Android (S3-MOB-10).
///
/// Built with [create], which returns null (push off) when the build has no
/// Firebase configuration or Firebase will not start - a phone without Play
/// services must still open the app. No google-services.json and no Gradle
/// plugin: the options come from the defines.
class FirebasePushClient implements PushClient {
  FirebasePushClient._(this._messaging);

  final FirebaseMessaging _messaging;

  static Future<FirebasePushClient?> create() async {
    if (!FirebaseDefines.configured) return null;
    try {
      await Firebase.initializeApp(
        options: const FirebaseOptions(
          apiKey: FirebaseDefines.apiKey,
          appId: FirebaseDefines.appId,
          messagingSenderId: FirebaseDefines.senderId,
          projectId: FirebaseDefines.projectId,
        ),
      );
      return FirebasePushClient._(FirebaseMessaging.instance);
    } on Object {
      return null;
    }
  }

  @override
  bool get available => true;

  PushPermission _of(AuthorizationStatus status) => switch (status) {
    AuthorizationStatus.authorized ||
    AuthorizationStatus.provisional => PushPermission.granted,
    AuthorizationStatus.notDetermined => PushPermission.notDetermined,
    AuthorizationStatus.denied ||
    AuthorizationStatus.deniedPermanently => PushPermission.denied,
  };

  @override
  Future<PushPermission> permission() async =>
      _of((await _messaging.getNotificationSettings()).authorizationStatus);

  @override
  Future<PushPermission> requestPermission() async =>
      _of((await _messaging.requestPermission()).authorizationStatus);

  @override
  Future<String?> token() => _messaging.getToken();

  @override
  Stream<String> get tokenRefreshes => _messaging.onTokenRefresh;

  /// Only strings travel in a push's data; anything else is dropped.
  static PushData _data(RemoteMessage message) => {
    for (final e in message.data.entries)
      if (e.value is String) e.key: e.value as String,
  };

  @override
  Stream<PushData> get opened =>
      FirebaseMessaging.onMessageOpenedApp.map(_data);

  @override
  Stream<PushData> get foreground => FirebaseMessaging.onMessage.map(_data);

  @override
  Future<PushData?> launchedBy() async {
    final message = await _messaging.getInitialMessage();
    return message == null ? null : _data(message);
  }
}
