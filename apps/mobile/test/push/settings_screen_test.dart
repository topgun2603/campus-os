import 'dart:async';
import 'dart:convert';

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/parent/parent_failure.dart';
import 'package:ai_school_mobile_core/push/notification_settings_screen.dart';
import 'package:ai_school_mobile_core/push/push_client.dart';
import 'package:ai_school_mobile_core/push/push_gateway.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../push_fakes.dart';
import '../support.dart';

/// The notification settings screen (S3-MOB-10), in all five states.
Future<void> openSettings(
  WidgetTester tester, {
  required FakePushGateway gateway,
  FakePushClient? client,
  MemoryKeyValueStore? store,
  Locale? locale,
}) async {
  await pumpApp(
    tester,
    Flavor.parent,
    store: store ?? MemoryKeyValueStore({StoreKeys.session: storedSession()}),
    family: FakeFamilyGateway([kavya]),
    locale: locale,
    overrides: [
      pushGatewayProvider.overrideWithValue(gateway),
      pushClientProvider.overrideWithValue(
        client ?? FakePushClient(permissionNow: PushPermission.granted),
      ),
    ],
  );
  GoRouter.of(
    tester.element(find.byType(Scaffold).first),
  ).push(notificationSettingsPath);
  await tester.pump();
}

Finder switchOf(String key) => find.descendant(
  of: find.byKey(ValueKey(key)),
  matching: find.byType(Switch),
);

void main() {
  testWidgets('loading: a skeleton in the shape of the cards', (tester) async {
    final gateway = FakePushGateway()..choicesGate = Completer<void>();
    await openSettings(tester, gateway: gateway);
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.byKey(const Key('state-loading')), findsOneWidget);
    expect(find.text('Notifications'), findsOneWidget);

    gateway.choicesGate!.complete();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('state-loading')), findsNothing);
    expect(find.text('Quiet hours'), findsOneWidget);
  });

  testWidgets('content: friendly names, one card per event, defaults shown', (
    tester,
  ) async {
    await openSettings(tester, gateway: FakePushGateway());
    await tester.pumpAndSettle();
    for (final name in [
      'Messages',
      'Notices',
      'Homework',
      'Fee reminders',
      'Payment receipts',
      'Absence alerts',
      'Child sign-ins',
    ]) {
      await tester.scrollUntilVisible(
        find.text(name),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text(name), findsOneWidget);
    }
    expect(find.byKey(const Key('needs-phone')), findsNothing);
  });

  testWidgets('a toggle is saved; a refused one is put back and says so', (
    tester,
  ) async {
    final gateway = FakePushGateway();
    await openSettings(tester, gateway: gateway);
    await tester.pumpAndSettle();

    final whatsapp = find.byKey(const ValueKey('chat_message-whatsapp'));
    await tester.ensureVisible(whatsapp);
    await tester.tap(whatsapp);
    await tester.pumpAndSettle();
    expect(gateway.changes.single.events.single.whatsapp, isTrue);
    expect(
      tester.widget<Switch>(switchOf('chat_message-whatsapp')).value,
      isTrue,
    );

    gateway.changeFailure = const ParentFailure(ParentFailureKind.server);
    final sms = find.byKey(const ValueKey('chat_message-sms'));
    await tester.ensureVisible(sms);
    await tester.tap(sms);
    await tester.pumpAndSettle();
    expect(tester.widget<Switch>(switchOf('chat_message-sms')).value, isFalse);
    expect(
      find.text('That change could not be saved, so it was put back.'),
      findsOneWidget,
    );
  });

  testWidgets('no mobile number: WhatsApp and SMS are off, and it says why', (
    tester,
  ) async {
    await openSettings(
      tester,
      gateway: FakePushGateway(choices: defaultChoices(hasPhone: false)),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('needs-phone')), findsOneWidget);
    await tester.ensureVisible(
      find.byKey(const ValueKey('chat_message-whatsapp')),
    );
    expect(
      tester.widget<Switch>(switchOf('chat_message-whatsapp')).onChanged,
      isNull,
    );
    expect(
      tester.widget<Switch>(switchOf('chat_message-push')).onChanged,
      isNotNull,
    );
  });

  testWidgets('the system has notifications off: a banner with Allow', (
    tester,
  ) async {
    final client = FakePushClient();
    // Declined the explainer at sign-in; the settings screen offers it again.
    await openSettings(
      tester,
      gateway: FakePushGateway(),
      client: client,
      store: MemoryKeyValueStore({
        StoreKeys.session: storedSession(),
        StoreKeys.pushAsked: 'declined',
      }),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('permission-off')), findsOneWidget);
    await tester.tap(find.byKey(const Key('permission-allow')));
    await tester.pumpAndSettle();
    expect(client.asked, 1);
    expect(find.byKey(const Key('permission-off')), findsNothing);
  });

  testWidgets('empty: no events to choose', (tester) async {
    await openSettings(
      tester,
      gateway: FakePushGateway(
        choices: const NotificationChoices(
          quietHours: true,
          hasPhone: true,
          events: [],
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('state-empty')), findsOneWidget);
    expect(find.text('Nothing to choose yet'), findsOneWidget);
  });

  testWidgets('offline with a saved copy: shown, switches off, honest notice', (
    tester,
  ) async {
    final store = MemoryKeyValueStore({
      StoreKeys.session: storedSession(),
      StoreKeys.pushChoices: jsonEncode(defaultChoices().toJson()),
    });
    final gateway = FakePushGateway()
      ..choicesFailure = const ParentFailure(ParentFailureKind.offline);
    await openSettings(tester, gateway: gateway, store: store);
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('notice-offline')), findsOneWidget);
    expect(tester.widget<Switch>(switchOf('quiet-hours')).onChanged, isNull);
  });

  testWidgets('offline with nothing saved: the offline panel and Try again', (
    tester,
  ) async {
    final gateway = FakePushGateway()
      ..choicesFailure = const ParentFailure(ParentFailureKind.offline);
    await openSettings(tester, gateway: gateway);
    await tester.pumpAndSettle();
    expect(find.text('You are offline'), findsOneWidget);

    gateway.choicesFailure = null;
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('Quiet hours'), findsOneWidget);
  });

  testWidgets('error: says nothing was written and offers Try again', (
    tester,
  ) async {
    final gateway = FakePushGateway()
      ..choicesFailure = const ParentFailure(ParentFailureKind.server);
    await openSettings(tester, gateway: gateway);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('state-error')), findsOneWidget);
    expect(find.text('Try again'), findsOneWidget);
  });

  testWidgets('no permission: a kind refusal, no controls', (tester) async {
    final gateway = FakePushGateway()
      ..choicesFailure = const ParentFailure(ParentFailureKind.forbidden);
    await openSettings(tester, gateway: gateway);
    await tester.pumpAndSettle();
    expect(find.text('Not available to you'), findsOneWidget);
    expect(
      find.text('Notification choices are not available to this login.'),
      findsOneWidget,
    );
    expect(find.byType(Switch), findsNothing);
  });

  testWidgets('Hindi, and the title stays pinned while the cards scroll', (
    tester,
  ) async {
    await openSettings(
      tester,
      gateway: FakePushGateway(),
      locale: const Locale('hi'),
    );
    await tester.pumpAndSettle();
    expect(find.text('सूचनाएँ'), findsWidgets);
    await tester.drag(
      find.byKey(const Key('notification-settings')),
      const Offset(0, -900),
    );
    await tester.pumpAndSettle();
    expect(find.text('सूचनाएँ'), findsWidgets);
    expect(find.byType(AppBar), findsOneWidget);
  });
}
