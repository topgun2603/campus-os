import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:built_collection/built_collection.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../parent/parent_failure.dart';

/// The events a person can choose how to hear about, in the order the
/// settings screen lists them. The names are the server's wire names. The
/// transport desk is also offered `pre_trip_failed` and `paper_due`, and a guardian
/// `stop_change_decided`, by the server.
const pushEventKinds = [
  'chat_message',
  'notice',
  'homework',
  'fee_due',
  'payment_receipt',
  'absence_alert',
  'pupil_login',
];

/// How one event reaches this person.
class EventChoice {
  const EventChoice({
    required this.kind,
    required this.push,
    required this.whatsapp,
    required this.sms,
  });

  final String kind;
  final bool push;
  final bool whatsapp;
  final bool sms;

  EventChoice with_({bool? push, bool? whatsapp, bool? sms}) => EventChoice(
    kind: kind,
    push: push ?? this.push,
    whatsapp: whatsapp ?? this.whatsapp,
    sms: sms ?? this.sms,
  );

  Map<String, Object?> toJson() => {
    'kind': kind,
    'push': push,
    'whatsapp': whatsapp,
    'sms': sms,
  };

  static EventChoice fromJson(Map<String, Object?> json) => EventChoice(
    kind: json['kind']! as String,
    push: json['push']! as bool,
    whatsapp: json['whatsapp']! as bool,
    sms: json['sms']! as bool,
  );

  @override
  bool operator ==(Object other) =>
      other is EventChoice &&
      other.kind == kind &&
      other.push == push &&
      other.whatsapp == whatsapp &&
      other.sms == sms;

  @override
  int get hashCode => Object.hash(kind, push, whatsapp, sms);
}

/// This person's notification choices (GET /v1/me/notification-preferences).
class NotificationChoices {
  const NotificationChoices({
    required this.quietHours,
    required this.hasPhone,
    required this.events,
  });

  final bool quietHours;

  /// False when the account has no mobile number: WhatsApp and SMS cannot be
  /// chosen, and the screen says why.
  final bool hasPhone;
  final List<EventChoice> events;

  NotificationChoices copyWith({bool? quietHours, List<EventChoice>? events}) =>
      NotificationChoices(
        quietHours: quietHours ?? this.quietHours,
        hasPhone: hasPhone,
        events: events ?? this.events,
      );

  Map<String, Object?> toJson() => {
    'quietHours': quietHours,
    'hasPhone': hasPhone,
    'events': [for (final e in events) e.toJson()],
  };

  static NotificationChoices fromJson(Map<String, Object?> json) =>
      NotificationChoices(
        quietHours: json['quietHours']! as bool,
        hasPhone: json['hasPhone']! as bool,
        events: [
          for (final e in json['events']! as List<Object?>)
            EventChoice.fromJson((e! as Map).cast<String, Object?>()),
        ],
      );
}

/// What the app tells the server about this phone and its choices, behind an
/// interface a test can fake. Throws [ParentFailure] and nothing else (the
/// kinds are the generic ones: offline, forbidden, signed out, server).
abstract interface class PushGateway {
  Future<void> registerDevice({
    required String installationId,
    required String token,
    required String flavour,
    required String locale,
    required String appVersion,
  });

  Future<void> removeDevice(String installationId);

  Future<NotificationChoices> choices();

  /// Changes only what is named; answers the choices as the server now has them.
  Future<NotificationChoices> change({
    bool? quietHours,
    List<EventChoice> events = const [],
  });
}

const _kinds = {
  'chat_message': api.EventPreferenceKind.chatMessage,
  'notice': api.EventPreferenceKind.notice,
  'homework': api.EventPreferenceKind.homework,
  'fee_due': api.EventPreferenceKind.feeDue,
  'payment_receipt': api.EventPreferenceKind.paymentReceipt,
  'absence_alert': api.EventPreferenceKind.absenceAlert,
  'pupil_login': api.EventPreferenceKind.pupilLogin,
  'pre_trip_failed': api.EventPreferenceKind.preTripFailed,
  'stop_change_decided': api.EventPreferenceKind.stopChangeDecided,
  'paper_due': api.EventPreferenceKind.paperDue,
  'library': api.EventPreferenceKind.library_,
};

class ApiPushGateway implements PushGateway {
  ApiPushGateway(this.client);

  final api.CampusOsApi client;

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw ParentFailure.of(error);
    }
  }

  @override
  Future<void> registerDevice({
    required String installationId,
    required String token,
    required String flavour,
    required String locale,
    required String appVersion,
  }) => _guard(() async {
    await client.getNotificationsApi().registerMyDevice(
      registerDevice: api.RegisterDevice(
        (b) => b
          ..installationId = installationId
          ..token = token
          ..platform = api.RegisterDevicePlatform.android
          ..appFlavour = switch (flavour) {
            'student' => api.RegisterDeviceAppFlavour.student,
            'teacher' => api.RegisterDeviceAppFlavour.teacher,
            _ => api.RegisterDeviceAppFlavour.parent,
          }
          ..locale = switch (locale) {
            'ta' => api.RegisterDeviceLocale.ta,
            'hi' => api.RegisterDeviceLocale.hi,
            _ => api.RegisterDeviceLocale.en,
          }
          ..appVersion = appVersion,
      ),
    );
  });

  @override
  Future<void> removeDevice(String installationId) => _guard(() async {
    await client.getNotificationsApi().removeMyDevice(
      installationId: installationId,
    );
  });

  NotificationChoices _choices(api.NotificationPreferences? body) {
    if (body == null) throw const ParentFailure(ParentFailureKind.server);
    return NotificationChoices(
      quietHours: body.quietHours,
      hasPhone: body.hasPhone,
      events: [
        for (final e in body.events)
          EventChoice(
            kind: _kinds.entries.firstWhere((k) => k.value == e.kind).key,
            push: e.push,
            whatsapp: e.whatsapp,
            sms: e.sms,
          ),
      ],
    );
  }

  @override
  Future<NotificationChoices> choices() => _guard(
    () async => _choices(
      (await client.getNotificationsApi().getMyNotificationPreferences()).data,
    ),
  );

  @override
  Future<NotificationChoices> change({
    bool? quietHours,
    List<EventChoice> events = const [],
  }) => _guard(
    () async => _choices(
      (await client.getNotificationsApi().setMyNotificationPreferences(
        setNotificationPreferences: api.SetNotificationPreferences(
          (b) => b
            ..quietHours = quietHours
            ..events = ListBuilder<api.EventPreference>([
              for (final e in events)
                api.EventPreference(
                  (p) => p
                    ..kind = _kinds[e.kind]!
                    ..push = e.push
                    ..whatsapp = e.whatsapp
                    ..sms = e.sms,
                ),
            ]),
        ),
      )).data,
    ),
  );
}

final pushGatewayProvider = Provider<PushGateway>(
  (ref) => ApiPushGateway(ref.watch(apiProvider)),
);
