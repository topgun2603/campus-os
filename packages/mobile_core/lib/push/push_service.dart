import 'dart:math';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../flavor.dart';
import '../locale.dart';
import '../store.dart';
import '../upgrade/upgrade_gate.dart';
import 'push_client.dart';
import 'push_gateway.dart';

/// Registering this phone for push, and asking leave to show notifications
/// (S3-MOB-10).
///
/// Three rules it keeps:
///
/// * **Nothing at launch.** The system prompt (Android 13+) is only ever shown
///   after the person has read why and pressed Allow on our own sheet. A "Not
///   now" is remembered, per person, and the sheet is not shown again; the
///   notification settings screen offers it from then on.
/// * **A phone is registered only once it can show something.** No token goes
///   to the server for a phone that has not allowed notifications.
/// * **Best effort, both ways.** Registering or un-registering never blocks
///   sign-in or sign-out, and a failure just means the next sign-in tries again.
class PushService {
  PushService({
    required this.client,
    required this.gateway,
    required this.store,
    required this.flavor,
    required this.language,
    required this.version,
    Random? random,
  }) : _random = random ?? Random.secure();

  final PushClient client;
  final PushGateway gateway;
  final KeyValueStore store;

  /// Lazy: a container that only signs out never needs to know the flavour.
  final Flavor Function() flavor;

  /// 'en', 'ta' or 'hi', as the app is showing now.
  final String Function() language;
  final Future<String> Function() version;
  final Random _random;

  /// Once per install, kept on the phone (it is the phone's, not the
  /// person's), so the server has one row per phone however often the FCM
  /// token changes.
  Future<String> installationId() async {
    final kept = await store.read(StoreKeys.installationId);
    if (kept != null && kept.isNotEmpty) return kept;
    final bytes = List<int>.generate(16, (_) => _random.nextInt(256));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    String hex(int from, int to) => bytes
        .sublist(from, to)
        .map((b) => b.toRadixString(16).padLeft(2, '0'))
        .join();
    final id =
        '${hex(0, 4)}-${hex(4, 6)}-${hex(6, 8)}-${hex(8, 10)}-${hex(10, 16)}';
    await store.write(StoreKeys.installationId, id);
    return id;
  }

  /// Tells the server about this phone, if it may show notifications.
  /// True when it did.
  Future<bool> syncRegistration([String? freshToken]) async {
    if (!client.available) return false;
    if (await client.permission() != PushPermission.granted) return false;
    final token = freshToken ?? await client.token();
    if (token == null || token.isEmpty) return false;
    await gateway.registerDevice(
      installationId: await installationId(),
      token: token,
      flavour: flavor().name,
      locale: language(),
      appVersion: await version(),
    );
    return true;
  }

  /// Whether to show our own explainer now: push is built in, the system has
  /// not been asked, and this person has not already answered.
  Future<bool> shouldExplain() async {
    if (!client.available) return false;
    if (await store.read(StoreKeys.pushAsked) != null) return false;
    return await client.permission() == PushPermission.notDetermined;
  }

  /// The person's answer to the explainer. "Allow" shows the system prompt and,
  /// if it is granted, registers the phone; anything else is remembered so the
  /// sheet does not come back.
  Future<PushPermission> answerExplainer({required bool allow}) async {
    await store.write(StoreKeys.pushAsked, allow ? 'allowed' : 'declined');
    if (!allow) return client.permission();
    return allowNotifications();
  }

  /// Asks the system, and registers the phone if it says yes. Also what the
  /// settings screen's button does.
  Future<PushPermission> allowNotifications() async {
    final result = await client.requestPermission();
    if (result == PushPermission.granted) {
      try {
        await syncRegistration();
      } on Object {
        // Offline: registered at the next sign-in or token refresh.
      }
    }
    return result;
  }

  /// At sign-out, before the session goes (the call needs it). Best effort,
  /// and short: an offline phone must not hang its own sign-out.
  Future<void> unregister() async {
    if (!client.available) return;
    try {
      final id = await store.read(StoreKeys.installationId);
      if (id == null) return;
      await gateway.removeDevice(id).timeout(const Duration(seconds: 4));
    } on Object {
      // The server stops sending to a token FCM reports dead; and the next
      // person to sign in on this phone takes the row over.
    }
  }
}

final pushServiceProvider = Provider<PushService>(
  (ref) => PushService(
    client: ref.watch(pushClientProvider),
    // Read when used, not when built: signing out with push off must not
    // build the API client.
    gateway: _LazyGateway(() => ref.read(pushGatewayProvider)),
    store: ref.watch(keyValueStoreProvider),
    flavor: () => ref.read(appFlavorProvider),
    language: () {
      final code =
          ref.read(localeProvider).value?.languageCode ??
          WidgetsBinding.instance.platformDispatcher.locale.languageCode;
      return appLanguages.any((l) => l.$1 == code) ? code : 'en';
    },
    version: () async => '${await ref.read(appBuildProvider.future)}',
  ),
);

class _LazyGateway implements PushGateway {
  _LazyGateway(this._get);

  final PushGateway Function() _get;

  @override
  Future<void> registerDevice({
    required String installationId,
    required String token,
    required String flavour,
    required String locale,
    required String appVersion,
  }) => _get().registerDevice(
    installationId: installationId,
    token: token,
    flavour: flavour,
    locale: locale,
    appVersion: appVersion,
  );

  @override
  Future<void> removeDevice(String installationId) =>
      _get().removeDevice(installationId);

  @override
  Future<NotificationChoices> choices() => _get().choices();

  @override
  Future<NotificationChoices> change({
    bool? quietHours,
    List<EventChoice> events = const [],
  }) => _get().change(quietHours: quietHours, events: events);
}
