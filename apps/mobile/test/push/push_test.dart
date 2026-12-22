import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile/src/parent/attendance_screen.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile/src/parent/parent_routes.dart';
import 'package:campus_os_mobile_core/push/push_client.dart';
import 'package:campus_os_mobile/src/push/push_explainer.dart';
import 'package:campus_os_mobile_core/push/push_gateway.dart';
import 'package:campus_os_mobile/src/push/push_routes.dart';
import 'package:campus_os_mobile_core/push/push_service.dart';
import 'package:campus_os_mobile_core/push/settings_controller.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../push_fakes.dart';
import '../support.dart';

const channelId = '3f2c1a9e-5b7d-4c11-9a0e-aaaaaaaaaaaa';
const studentId = '7d1e0c55-1d2b-4e5f-8a9b-bbbbbbbbbbbb';
const homeworkId = '9a8b7c6d-0e1f-4a2b-b3c4-cccccccccccc';

void main() {
  group('routeForPush', () {
    test('each event leads where the brief says', () {
      expect(
        routeForPush(Flavor.parent, {
          'kind': 'chat_message',
          'channelId': channelId,
        }),
        '/messages/$channelId',
      );
      expect(
        routeForPush(Flavor.parent, {'kind': 'notice', 'channelId': channelId}),
        ParentPaths.notices,
      );
      expect(
        routeForPush(Flavor.student, {'kind': 'notice'}),
        '/student/notices',
      );
      expect(routeForPush(Flavor.teacher, {'kind': 'notice'}), '/messages');
      expect(
        routeForPush(Flavor.student, {
          'kind': 'homework',
          'homeworkId': homeworkId,
        }),
        '/learning/homework/$homeworkId',
      );
      for (final kind in ['fee_due', 'payment_receipt']) {
        expect(
          routeForPush(Flavor.parent, {'kind': kind, 'studentId': studentId}),
          '/parent/fees/$studentId',
        );
      }
      expect(
        routeForPush(Flavor.parent, {
          'kind': 'absence_alert',
          'studentId': studentId,
        }),
        ParentPaths.attendance,
      );
      expect(routeForPush(Flavor.parent, {'kind': 'pupil_login'}), '/');
      // A library notice: the pupil's own books, a guardian's child's (S4-MOB-50).
      expect(
        routeForPush(Flavor.student, {'kind': 'library', 'loanId': homeworkId}),
        '/student/library',
      );
      expect(
        routeForPush(Flavor.parent, {
          'kind': 'library',
          'studentId': studentId,
        }),
        '/parent/library/$studentId',
      );
      expect(routeForPush(Flavor.parent, {'kind': 'library'}), isNull);
      expect(routeForPush(Flavor.teacher, {'kind': 'library'}), isNull);
    });

    test('anything unrecognised or garbled is null, never a throw', () {
      expect(routeForPush(Flavor.parent, {}), isNull);
      expect(routeForPush(Flavor.parent, {'kind': 'from_the_future'}), isNull);
      expect(routeForPush(Flavor.parent, {'kind': 'chat_message'}), isNull);
      expect(
        routeForPush(Flavor.parent, {
          'kind': 'chat_message',
          'channelId': '../../etc',
        }),
        isNull,
      );
      expect(
        routeForPush(Flavor.parent, {'kind': 'homework', 'homeworkId': ''}),
        isNull,
      );
    });

    test('a route the flavour does not have is null, not a dead link', () {
      expect(
        routeForPush(Flavor.teacher, {
          'kind': 'fee_due',
          'studentId': studentId,
        }),
        isNull,
      );
      expect(routeForPush(Flavor.student, {'kind': 'absence_alert'}), isNull);
    });
  });

  group('PushService', () {
    PushService make(
      FakePushClient client,
      FakePushGateway gateway,
      MemoryKeyValueStore store,
    ) => PushService(
      client: client,
      gateway: gateway,
      store: store,
      flavor: () => Flavor.parent,
      language: () => 'hi',
      version: () async => '42',
    );

    test(
      'registers a granted phone with its install, flavour and language',
      () async {
        final gateway = FakePushGateway();
        final service = make(
          FakePushClient(permissionNow: PushPermission.granted),
          gateway,
          MemoryKeyValueStore(),
        );
        expect(await service.syncRegistration(), isTrue);
        final sent = gateway.registrations.single;
        expect(sent['token'], 'fcm-token-1');
        expect(sent['flavour'], 'parent');
        expect(sent['locale'], 'hi');
        expect(sent['appVersion'], '42');
        expect(sent['installationId'], matches(RegExp(r'^[0-9a-f-]{36}$')));
        // The same install every time.
        await service.syncRegistration('fcm-token-2');
        expect(
          gateway.registrations.last['installationId'],
          sent['installationId'],
        );
        expect(gateway.registrations.last['token'], 'fcm-token-2');
      },
    );

    test(
      'a phone that has not allowed notifications is not registered',
      () async {
        final gateway = FakePushGateway();
        for (final p in [PushPermission.notDetermined, PushPermission.denied]) {
          final service = make(
            FakePushClient(permissionNow: p),
            gateway,
            MemoryKeyValueStore(),
          );
          expect(await service.syncRegistration(), isFalse);
        }
        expect(gateway.registrations, isEmpty);
      },
    );

    test('a build with no Firebase does nothing at all', () async {
      final gateway = FakePushGateway();
      final service = make(
        FakePushClient(
          isAvailable: false,
          permissionNow: PushPermission.granted,
        ),
        gateway,
        MemoryKeyValueStore(),
      );
      expect(await service.syncRegistration(), isFalse);
      expect(await service.shouldExplain(), isFalse);
      await service.unregister();
      expect(gateway.registrations, isEmpty);
      expect(gateway.removals, isEmpty);
    });

    test(
      'the explainer is offered once, and a "not now" is remembered',
      () async {
        final client = FakePushClient();
        final store = MemoryKeyValueStore();
        final service = make(client, FakePushGateway(), store);
        expect(await service.shouldExplain(), isTrue);

        await service.answerExplainer(allow: false);
        expect(
          client.asked,
          0,
          reason: 'declining never shows the system prompt',
        );
        expect(await service.shouldExplain(), isFalse);
        // A fresh service on the same store (the next launch) does not nag.
        expect(
          await make(client, FakePushGateway(), store).shouldExplain(),
          isFalse,
        );
      },
    );

    test('Allow shows the system prompt and registers the phone', () async {
      final client = FakePushClient();
      final gateway = FakePushGateway();
      final service = make(client, gateway, MemoryKeyValueStore());
      expect(
        await service.answerExplainer(allow: true),
        PushPermission.granted,
      );
      expect(client.asked, 1);
      expect(gateway.registrations, hasLength(1));
      expect(await service.shouldExplain(), isFalse);
    });

    test('a system "no" registers nothing', () async {
      final client = FakePushClient(grantsWhenAsked: false);
      final gateway = FakePushGateway();
      final service = make(client, gateway, MemoryKeyValueStore());
      expect(await service.answerExplainer(allow: true), PushPermission.denied);
      expect(gateway.registrations, isEmpty);
    });

    test(
      'a phone already decided in the system is never explained to',
      () async {
        final service = make(
          FakePushClient(permissionNow: PushPermission.denied),
          FakePushGateway(),
          MemoryKeyValueStore(),
        );
        expect(await service.shouldExplain(), isFalse);
      },
    );

    test(
      'unregister swallows a failure: sign-out must not be blocked',
      () async {
        final gateway = FakePushGateway()
          ..removeFailure = const ParentFailure(ParentFailureKind.offline);
        final store = MemoryKeyValueStore({StoreKeys.installationId: 'abc'});
        final service = make(FakePushClient(), gateway, store);
        await service.unregister();
        expect(gateway.removals, isEmpty);
      },
    );
  });

  group('in the app', () {
    Future<(ProviderContainer, FakePushClient, FakePushGateway)> open(
      WidgetTester tester, {
      PushPermission permission = PushPermission.granted,
      MemoryKeyValueStore? store,
    }) async {
      final client = FakePushClient(permissionNow: permission);
      final gateway = FakePushGateway();
      final container = await pumpApp(
        tester,
        Flavor.parent,
        store:
            store ?? MemoryKeyValueStore({StoreKeys.session: storedSession()}),
        family: FakeFamilyGateway([kavya]),
        overrides: [
          pushClientProvider.overrideWithValue(client),
          pushGatewayProvider.overrideWithValue(gateway),
        ],
      );
      return (container, client, gateway);
    }

    testWidgets(
      'signing in registers the phone; token rotation updates it; sign-out removes it',
      (tester) async {
        final (container, client, gateway) = await open(tester);
        expect(gateway.registrations, hasLength(1));

        client.rotate('fcm-token-2');
        await tester.pumpAndSettle();
        expect(gateway.registrations, hasLength(2));
        expect(gateway.registrations.last['token'], 'fcm-token-2');
        expect(
          gateway.registrations.last['installationId'],
          gateway.registrations.first['installationId'],
        );

        await container.read(authControllerProvider.notifier).signOut();
        await tester.pumpAndSettle();
        // Removed with the install's id, before the session was cleared.
        expect(gateway.removals, [
          gateway.registrations.first['installationId'],
        ]);
      },
    );

    testWidgets('sign-out still completes when the server cannot be told', (
      tester,
    ) async {
      final (container, _, gateway) = await open(tester);
      gateway.removeFailure = const ParentFailure(ParentFailureKind.offline);
      await container.read(authControllerProvider.notifier).signOut();
      await tester.pumpAndSettle();
      expect(container.read(authControllerProvider).value, isNull);
    });

    testWidgets(
      'a first sign-in shows the explainer, not the system prompt; "Not now" is final',
      (tester) async {
        final store = MemoryKeyValueStore({StoreKeys.session: storedSession()});
        final (_, client, gateway) = await open(
          tester,
          permission: PushPermission.notDetermined,
          store: store,
        );
        await tester.pump(const Duration(seconds: 1));
        await tester.pumpAndSettle();
        expect(find.byType(PushExplainerBody), findsOneWidget);
        expect(client.asked, 0);
        expect(gateway.registrations, isEmpty);

        await tester.tap(find.byKey(const Key('push-later')));
        await tester.pumpAndSettle();
        expect(find.byType(PushExplainerBody), findsNothing);
        expect(client.asked, 0);
        expect(store.values[StoreKeys.pushAsked], 'declined');
      },
    );

    testWidgets('"Allow" shows the system prompt once and registers', (
      tester,
    ) async {
      final (_, client, gateway) = await open(
        tester,
        permission: PushPermission.notDetermined,
      );
      await tester.pump(const Duration(seconds: 1));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('push-allow')));
      await tester.pumpAndSettle();
      expect(client.asked, 1);
      expect(gateway.registrations, hasLength(1));
    });

    testWidgets(
      'a tap on a notification opens its screen; a garbled one leaves home alone',
      (tester) async {
        final (_, client, _) = await open(tester);
        client.tap({'kind': 'absence_alert', 'studentId': studentId});
        await tester.pumpAndSettle();
        expect(find.byType(AttendanceScreen), findsOneWidget);
      },
    );

    testWidgets('a garbled notification does not crash', (tester) async {
      final (_, client, _) = await open(tester);
      client.tap({'kind': 'chat_message', 'channelId': '<script>'});
      client.tap({});
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });

    testWidgets('a push while the app is open shows our own generic line', (
      tester,
    ) async {
      final (_, client, _) = await open(tester);
      client.arrive({'kind': 'homework', 'homeworkId': homeworkId});
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('New homework'), findsOneWidget);
      expect(find.text('Open'), findsOneWidget);
    });
  });

  group('settings controller', () {
    ProviderContainer container(
      FakePushGateway gateway, [
      MemoryKeyValueStore? store,
    ]) {
      final c = ProviderContainer(
        overrides: [
          pushGatewayProvider.overrideWithValue(gateway),
          keyValueStoreProvider.overrideWithValue(
            store ?? MemoryKeyValueStore(),
          ),
        ],
      );
      addTearDown(c.dispose);
      return c;
    }

    test('a toggle shows at once and is kept when the server agrees', () async {
      final gateway = FakePushGateway()..changeGate = null;
      final c = container(gateway);
      await c.read(notificationSettingsProvider.future);
      final notifier = c.read(notificationSettingsProvider.notifier);

      final saving = notifier.setChannel('homework', whatsapp: true);
      // Optimistic: already on, before the server has answered.
      expect(
        c
            .read(notificationSettingsProvider)
            .value!
            .choices
            .events
            .firstWhere((e) => e.kind == 'homework')
            .whatsapp,
        isTrue,
      );
      expect(await saving, isTrue);
      expect(gateway.changes.single.events.single.kind, 'homework');
    });

    test('a failed save puts only that toggle back', () async {
      final gateway = FakePushGateway();
      final c = container(gateway);
      await c.read(notificationSettingsProvider.future);
      final notifier = c.read(notificationSettingsProvider.notifier);

      await notifier.setChannel('notice', sms: true);
      gateway.changeFailure = const ParentFailure(ParentFailureKind.server);
      expect(await notifier.setChannel('homework', push: false), isFalse);

      final events = c.read(notificationSettingsProvider).value!.choices.events;
      expect(events.firstWhere((e) => e.kind == 'homework').push, isTrue);
      // The earlier, saved change is untouched by the later rollback.
      expect(events.firstWhere((e) => e.kind == 'notice').sms, isTrue);
    });

    test('quiet hours roll back the same way', () async {
      final gateway = FakePushGateway()
        ..changeFailure = const ParentFailure(ParentFailureKind.offline);
      final c = container(gateway);
      await c.read(notificationSettingsProvider.future);
      expect(
        await c
            .read(notificationSettingsProvider.notifier)
            .setQuietHours(false),
        isFalse,
      );
      expect(
        c.read(notificationSettingsProvider).value!.choices.quietHours,
        isTrue,
      );
    });

    test(
      'offline, the last saved copy is shown and cannot be changed',
      () async {
        final store = MemoryKeyValueStore();
        final gateway = FakePushGateway();
        final first = container(gateway, store);
        await first.read(notificationSettingsProvider.future);

        gateway.choicesFailure = const ParentFailure(ParentFailureKind.offline);
        final second = container(gateway, store);
        final view = await second.read(notificationSettingsProvider.future);
        expect(view.offlineCopy, isTrue);
        expect(
          await second
              .read(notificationSettingsProvider.notifier)
              .setChannel('notice', push: false),
          isFalse,
        );
        expect(gateway.changes, isEmpty);
      },
    );

    test(
      'offline with nothing saved is an error the screen can name',
      () async {
        final gateway = FakePushGateway()
          ..choicesFailure = const ParentFailure(ParentFailureKind.offline);
        final c = container(gateway);
        await expectLater(
          c.read(notificationSettingsProvider.future),
          throwsA(isA<ParentFailure>()),
        );
      },
    );
  });
}
