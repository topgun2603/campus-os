import 'dart:async';

import 'package:ai_school_mobile_core/parent/parent_failure.dart';
import 'package:ai_school_mobile_core/push/push_client.dart';
import 'package:ai_school_mobile_core/push/push_gateway.dart';

/// Firebase, faked: the system's answer, a token, and streams a test pushes
/// notifications down.
class FakePushClient implements PushClient {
  FakePushClient({
    this.permissionNow = PushPermission.notDetermined,
    this.tokenValue = 'fcm-token-1',
    this.isAvailable = true,
    this.grantsWhenAsked = true,
  });

  PushPermission permissionNow;
  String? tokenValue;
  bool isAvailable;

  /// What the system prompt answers when the person is asked.
  bool grantsWhenAsked;
  PushData? launch;
  int asked = 0;

  final _refreshes = StreamController<String>.broadcast();
  final _opened = StreamController<PushData>.broadcast();
  final _foreground = StreamController<PushData>.broadcast();

  void rotate(String token) => _refreshes.add(token);
  void tap(PushData data) => _opened.add(data);
  void arrive(PushData data) => _foreground.add(data);

  @override
  bool get available => isAvailable;

  @override
  Future<PushPermission> permission() async => permissionNow;

  @override
  Future<PushPermission> requestPermission() async {
    asked++;
    permissionNow = grantsWhenAsked
        ? PushPermission.granted
        : PushPermission.denied;
    return permissionNow;
  }

  @override
  Future<String?> token() async => tokenValue;

  @override
  Stream<String> get tokenRefreshes => _refreshes.stream;

  @override
  Stream<PushData> get opened => _opened.stream;

  @override
  Stream<PushData> get foreground => _foreground.stream;

  @override
  Future<PushData?> launchedBy() async => launch;
}

/// The push API, faked.
class FakePushGateway implements PushGateway {
  FakePushGateway({NotificationChoices? choices})
    : current = choices ?? defaultChoices();

  NotificationChoices current;
  ParentFailure? choicesFailure;
  ParentFailure? changeFailure;
  ParentFailure? registerFailure;
  ParentFailure? removeFailure;

  /// How long a change takes to come back, so a test can look mid-flight.
  Completer<void>? changeGate;

  /// Holds the first fetch, to look at the loading state.
  Completer<void>? choicesGate;

  final registrations = <Map<String, String>>[];
  final removals = <String>[];
  final changes = <({bool? quietHours, List<EventChoice> events})>[];
  int fetches = 0;

  @override
  Future<void> registerDevice({
    required String installationId,
    required String token,
    required String flavour,
    required String locale,
    required String appVersion,
  }) async {
    if (registerFailure != null) throw registerFailure!;
    registrations.add({
      'installationId': installationId,
      'token': token,
      'flavour': flavour,
      'locale': locale,
      'appVersion': appVersion,
    });
  }

  @override
  Future<void> removeDevice(String installationId) async {
    if (removeFailure != null) throw removeFailure!;
    removals.add(installationId);
  }

  @override
  Future<NotificationChoices> choices() async {
    fetches++;
    if (choicesGate != null) await choicesGate!.future;
    if (choicesFailure != null) throw choicesFailure!;
    return current;
  }

  @override
  Future<NotificationChoices> change({
    bool? quietHours,
    List<EventChoice> events = const [],
  }) async {
    changes.add((quietHours: quietHours, events: events));
    if (changeGate != null) await changeGate!.future;
    if (changeFailure != null) throw changeFailure!;
    current = current.copyWith(
      quietHours: quietHours,
      events: [
        for (final e in current.events)
          events.firstWhere((x) => x.kind == e.kind, orElse: () => e),
      ],
    );
    return current;
  }
}

NotificationChoices defaultChoices({bool hasPhone = true}) =>
    NotificationChoices(
      quietHours: true,
      hasPhone: hasPhone,
      events: [
        for (final kind in pushEventKinds)
          EventChoice(kind: kind, push: true, whatsapp: false, sms: false),
      ],
    );
