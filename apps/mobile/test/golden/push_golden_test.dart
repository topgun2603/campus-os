@Tags(['golden'])
library;

import 'dart:async';
import 'dart:convert';

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/parent/parent_failure.dart';
import 'package:ai_school_mobile_core/push/notification_settings_screen.dart';
import 'package:ai_school_mobile_core/push/push_client.dart';
import 'package:ai_school_mobile_core/push/push_gateway.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../push_fakes.dart';
import '../support.dart';
import 'golden_support.dart';

/// The notification settings screen (S3-MOB-10), pinned as a phone shows it:
/// 360 x 780, light, dark and Hindi, in each of its five states.
void main() {
  void screen(
    String name,
    Future<void> Function(WidgetTester tester, Look look) open,
  ) {
    for (final look in Look.values) {
      testWidgets('$name · ${look.name}', (tester) async {
        tester.view
          ..physicalSize = const Size(720, 1560)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = look.brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        await withClock(
          Clock.fixed(DateTime(2026, 10, 22, 9)),
          () => open(tester, look),
        );
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/push/$name.${look.name}.png'),
        );
      });
    }
  }

  Future<void> settings(
    WidgetTester tester,
    Look look,
    FakePushGateway gateway, {
    PushPermission permission = PushPermission.granted,
    MemoryKeyValueStore? store,
  }) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store:
          store ??
          MemoryKeyValueStore({
            StoreKeys.session: storedSession(),
            StoreKeys.pushAsked: 'declined',
          }),
      family: FakeFamilyGateway([kavya]),
      locale: Locale(look.language),
      overrides: [
        pushGatewayProvider.overrideWithValue(gateway),
        pushClientProvider.overrideWithValue(
          FakePushClient(permissionNow: permission),
        ),
      ],
    );
    GoRouter.of(
      tester.element(find.byType(Scaffold).first),
    ).push(notificationSettingsPath);
    await tester.pumpAndSettle();
  }

  screen('notification-settings', (tester, look) async {
    await settings(tester, look, FakePushGateway());
  });

  // The phone's own setting is off, and the account has no number.
  screen('notification-settings.permission-off', (tester, look) async {
    await settings(
      tester,
      look,
      FakePushGateway(choices: defaultChoices(hasPhone: false)),
      permission: PushPermission.notDetermined,
    );
  });

  // Further down: the lower cards, scrolled under the pinned header.
  screen('notification-settings.scrolled', (tester, look) async {
    await settings(
      tester,
      look,
      FakePushGateway(
        choices: NotificationChoices(
          quietHours: false,
          hasPhone: true,
          events: [
            for (final kind in pushEventKinds)
              EventChoice(
                kind: kind,
                push: kind != 'notice',
                whatsapp: kind == 'fee_due' || kind == 'payment_receipt',
                sms: kind == 'fee_due',
              ),
          ],
        ),
      ),
    );
    await tester.drag(
      find.byKey(const Key('notification-settings')),
      const Offset(0, -700),
    );
    await tester.pumpAndSettle();
  });

  screen('notification-settings.loading', (tester, look) async {
    final gateway = FakePushGateway()..choicesGate = Completer<void>();
    await settings(tester, look, gateway);
    await tester.pump(const Duration(milliseconds: 100));
  });

  screen('notification-settings.empty', (tester, look) async {
    await settings(
      tester,
      look,
      FakePushGateway(
        choices: const NotificationChoices(
          quietHours: true,
          hasPhone: true,
          events: [],
        ),
      ),
    );
  });

  screen('notification-settings.offline', (tester, look) async {
    await settings(
      tester,
      look,
      FakePushGateway()
        ..choicesFailure = const ParentFailure(ParentFailureKind.offline),
      store: MemoryKeyValueStore({
        StoreKeys.session: storedSession(),
        StoreKeys.pushAsked: 'declined',
        StoreKeys.pushChoices: jsonEncode(defaultChoices().toJson()),
      }),
    );
  });

  screen('notification-settings.error', (tester, look) async {
    await settings(
      tester,
      look,
      FakePushGateway()
        ..choicesFailure = const ParentFailure(ParentFailureKind.server),
    );
  });

  screen('notification-settings.no-permission', (tester, look) async {
    await settings(
      tester,
      look,
      FakePushGateway()
        ..choicesFailure = const ParentFailure(ParentFailureKind.forbidden),
    );
  });

  // The sheet that comes before the system's prompt.
  screen('push-explainer', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      family: FakeFamilyGateway([kavya]),
      locale: Locale(look.language),
      overrides: [
        pushGatewayProvider.overrideWithValue(FakePushGateway()),
        pushClientProvider.overrideWithValue(FakePushClient()),
      ],
    );
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
  });
}
