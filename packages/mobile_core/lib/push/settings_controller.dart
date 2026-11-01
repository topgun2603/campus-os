import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../parent/parent_failure.dart';
import '../store.dart';
import 'push_client.dart';
import 'push_gateway.dart';

/// The choices on screen, and whether they are the server's or only the last
/// copy this phone kept (offline).
class SettingsView {
  const SettingsView(this.choices, {this.offlineCopy = false});

  final NotificationChoices choices;

  /// Fetched earlier; the server has not been reached. Toggles are off: a
  /// change made now would not be saved, and the screen does not pretend.
  final bool offlineCopy;
}

final notificationSettingsProvider =
    AsyncNotifierProvider<NotificationSettingsController, SettingsView>(
      NotificationSettingsController.new,
      // No automatic retry: a failure is shown, with a button, not hidden
      // behind a spinner that quietly tries again.
      retry: (_, _) => null,
    );

/// What the phone's system says about showing notifications; null when this
/// build has no push at all.
final pushPermissionProvider = FutureProvider.autoDispose<PushPermission?>((
  ref,
) async {
  final client = ref.watch(pushClientProvider);
  return client.available ? client.permission() : null;
});

class NotificationSettingsController extends AsyncNotifier<SettingsView> {
  PushGateway get _gateway => ref.read(pushGatewayProvider);
  KeyValueStore get _store => ref.read(keyValueStoreProvider);

  @override
  Future<SettingsView> build() async {
    try {
      final fetched = await _gateway.choices();
      await _keep(fetched);
      return SettingsView(fetched);
    } on ParentFailure catch (failure) {
      if (failure.offline) {
        final kept = await _kept();
        if (kept != null) return SettingsView(kept, offlineCopy: true);
      }
      rethrow;
    }
  }

  Future<void> _keep(NotificationChoices choices) async {
    try {
      await _store.write(StoreKeys.pushChoices, jsonEncode(choices.toJson()));
    } on Object {
      // A copy that could not be kept is just not there offline.
    }
  }

  Future<NotificationChoices?> _kept() async {
    try {
      final raw = await _store.read(StoreKeys.pushChoices);
      if (raw == null) return null;
      return NotificationChoices.fromJson(
        (jsonDecode(raw) as Map).cast<String, Object?>(),
      );
    } on Object {
      return null;
    }
  }

  Future<void> retry() async {
    state = const AsyncLoading();
    ref.invalidateSelf();
    await future.then((_) {}, onError: (_) {});
  }

  /// The quiet-hours switch. True when it was saved; false when it was put
  /// back because the server refused or could not be reached.
  Future<bool> setQuietHours(bool on) async {
    final view = state.value;
    if (view == null || view.offlineCopy) return false;
    final before = view.choices.quietHours;
    if (before == on) return true;
    state = AsyncData(SettingsView(view.choices.copyWith(quietHours: on)));
    try {
      await _gateway.change(quietHours: on);
      return true;
    } on Object {
      _put((c) => c.copyWith(quietHours: before));
      return false;
    }
  }

  /// One event's channel, flipped at once and sent; put back if it fails.
  /// Only that event is sent and only that event is reverted, so two quick
  /// taps on different rows do not undo each other. True when saved.
  Future<bool> setChannel(
    String kind, {
    bool? push,
    bool? whatsapp,
    bool? sms,
  }) async {
    final view = state.value;
    if (view == null || view.offlineCopy) return false;
    final was = view.choices.events.firstWhere((e) => e.kind == kind);
    final now = was.with_(push: push, whatsapp: whatsapp, sms: sms);
    if (now == was) return true;
    _put((c) => _replace(c, now));
    try {
      final saved = await _gateway.change(events: [now]);
      // The server's word for this event; the rest as they are on screen.
      final mine = saved.events.firstWhere(
        (e) => e.kind == kind,
        orElse: () => now,
      );
      _put((c) => _replace(c, mine));
      await _keep(state.value!.choices);
      return true;
    } on Object {
      _put((c) => _replace(c, was));
      return false;
    }
  }

  NotificationChoices _replace(NotificationChoices c, EventChoice e) =>
      c.copyWith(events: [for (final x in c.events) x.kind == e.kind ? e : x]);

  void _put(NotificationChoices Function(NotificationChoices) change) {
    final view = state.value;
    if (view == null) return;
    state = AsyncData(SettingsView(change(view.choices)));
  }
}
