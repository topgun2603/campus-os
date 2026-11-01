@Tags(['golden'])
library;

import 'package:ai_school_mobile/src/parent/bus_live.dart';
import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../bus_fakes.dart';
import '../parent_fakes.dart';
import '../support.dart';
import 'golden_support.dart';

/// The parent's bus (S4-MOB-17) as a phone shows it, 360 x 780: coming to
/// the stop, on the bus, not on the road, and the bus on Home. Light, dark
/// and Hindi.
void main() {
  void screen(String name, FakeBusGateway Function() bus, {bool home = false}) {
    for (final look in Look.values) {
      testWidgets('$name · ${look.name}', (tester) async {
        tester.view
          ..physicalSize = const Size(720, 1560)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = look.brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        await withClock(
          Clock.fixed(DateTime.utc(2026, 10, 22, 2, 10)),
          () async {
            await pumpApp(
              tester,
              Flavor.parent,
              store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
              family: FakeFamilyGateway([kavya]),
              parent: fullParent(),
              bus: bus(),
              locale: Locale(look.language),
            );
            await tester.pumpAndSettle();
            if (!home) {
              await tester.tap(find.byKey(const Key('nav-bus')));
              await tester.pumpAndSettle();
            }
          },
        );
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/bus/$name.${look.name}.png'),
        );
      });
    }
  }

  screen(
    'coming',
    () => FakeBusGateway(
      bus: ridesSeven(),
      live: tripLive(position: near()),
    ),
  );
  screen(
    'on-bus',
    () => FakeBusGateway(
      bus: ridesSeven(
        today: [
          BusEvent(
            kind: 'board',
            stopName: 'Gandhi Park',
            at: DateTime.utc(2026, 10, 22, 2, 6),
          ),
        ],
      ),
      live: tripLive(position: near(lat: 11.0)),
    ),
  );
  screen('not-running', () => FakeBusGateway(bus: ridesSeven()));
  screen(
    'home',
    () => FakeBusGateway(
      bus: ridesSeven(),
      live: tripLive(position: near()),
    ),
    home: true,
  );
}
