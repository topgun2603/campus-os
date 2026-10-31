@Tags(['golden'])
library;

import 'package:ai_school_mobile/src/crew/crew_controller.dart';
import 'package:ai_school_mobile/src/crew/location_source.dart';
import 'package:ai_school_mobile_core/transport/crew.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../crew/crew_fakes.dart';
import '../teacher/teacher_support.dart';
import 'golden_support.dart';

/// Bus crew mode (S4-MOB-14) as a driver's phone shows it, 360 x 780: the
/// route before a trip, a trip running with one pupil boarded, and our
/// explainer before the system's location prompt. Light, dark and Hindi.
void main() {
  setUp(forgetTripIds);

  void screen(
    String name,
    Future<void> Function(WidgetTester tester, FakeLocationSource location)
    open, {
    LocationAccess access = LocationAccess.granted,
  }) {
    for (final look in Look.values) {
      testWidgets('$name · ${look.name}', (tester) async {
        tester.view
          ..physicalSize = const Size(720, 1560)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = look.brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        final location = FakeLocationSource(current: access);
        final container = await pumpTeacher(
          tester,
          locale: Locale(look.language),
          extraHandlers: recordingCrewHandlers(),
          overrides: [
            crewGatewayProvider.overrideWithValue(FakeCrewGateway()),
            locationSourceProvider.overrideWithValue(location),
          ],
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('crew-route-route-7')));
        await tester.pumpAndSettle();
        await open(tester, location);
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/crew/$name.${look.name}.png'),
        );
        // A running trip shares until End: end it, so no timer is left.
        await container.read(crewControllerProvider.notifier).end();
        await tester.pumpAndSettle();
      });
    }
  }

  screen('route', (tester, location) async {});

  screen('running', (tester, location) async {
    await tester.tap(find.byKey(const Key('crew-start')));
    await tester.pumpAndSettle();
    location.push(
      CrewFix(
        recordedAt: DateTime.utc(2026, 10, 22, 2),
        lat: 11.0081,
        lng: 76.9641,
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('crew-board-pupil-aarav')));
    await tester.pumpAndSettle();
  });

  screen('location-ask', (tester, location) async {
    await tester.tap(find.byKey(const Key('crew-start')));
    await tester.pumpAndSettle();
  }, access: LocationAccess.askable);
}
