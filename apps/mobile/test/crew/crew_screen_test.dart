import 'dart:convert';
import 'dart:typed_data';

import 'package:ai_school_mobile/src/crew/crew_check_sheet.dart';
import 'package:ai_school_mobile_core/sync/sync_failure.dart';
import 'package:ai_school_mobile/src/crew/location_source.dart';
import 'package:ai_school_mobile/src/crew/crew_controller.dart';
import 'package:ai_school_mobile_core/auth/my_access.dart';
import 'package:ai_school_mobile_core/sync/sync_providers.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:ai_school_mobile_core/transport/crew.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../student_fakes.dart';
import '../support.dart';
import '../teacher/teacher_support.dart';
import 'crew_fakes.dart';

/// Bus crew mode on the screen (S4-MOB-14): Bus duty on the teacher's Today
/// for a person who crews a route and for nobody else; the route's stops and
/// pupils; Start, then the taps, then End; the explainer before the system
/// prompt; and the five states of the manifest.
void main() {
  setUp(forgetTripIds);

  late FakeCrewGateway gateway;
  late FakeLocationSource location;
  late List<RecordingCrewHandler> sent;
  Uint8List? cameraBytes;
  late ProviderContainer container;
  final log = <String>[];

  setUp(() {
    log.clear();
    gateway = FakeCrewGateway();
    location = FakeLocationSource();
    sent = recordingCrewHandlers(log);
  });

  List<Map<String, dynamic>> payloads(String kind) =>
      sent.firstWhere((h) => h.kind == kind).payloads;

  Future<void> open(WidgetTester tester, {Map<String, String>? modules}) async {
    phoneSized(tester);
    container = await pumpTeacher(
      tester,
      extraHandlers: sent,
      overrides: [
        crewGatewayProvider.overrideWithValue(gateway),
        busPhotoCameraProvider.overrideWithValue(() async => cameraBytes),
        locationSourceProvider.overrideWithValue(location),
        if (modules != null)
          accessGatewayProvider.overrideWithValue(FakeAccessGateway(modules)),
      ],
    );
    await tester.pumpAndSettle();
  }

  Future<void> openRoute(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('crew-route-route-7')));
    await tester.pumpAndSettle();
  }

  testWidgets('a person who crews a route sees Bus duty first on Today', (
    tester,
  ) async {
    await open(tester);
    expect(find.byKey(const Key('crew-duty')), findsOneWidget);
    expect(find.text('R-7 · Saibaba Colony'), findsOneWidget);
    expect(find.text('1 route today'), findsOneWidget);
  });

  testWidgets('a teacher with no route has no Bus duty card', (tester) async {
    gateway.routes = const [];
    await open(tester);
    expect(find.byKey(const Key('crew-duty')), findsNothing);
  });

  testWidgets('a driver with no class sees only Bus duty, not the registers', (
    tester,
  ) async {
    await open(tester, modules: const {'transport': 'W'});
    expect(find.byKey(const Key('crew-duty')), findsOneWidget);
    expect(find.textContaining('register'), findsNothing);
  });

  testWidgets('the route: its stops and pupils, and no taps before a trip', (
    tester,
  ) async {
    await open(tester);
    await openRoute(tester);
    expect(find.text('Gandhi Park'), findsOneWidget);
    expect(find.text('Aarav K'), findsOneWidget);
    // Meera boarded earlier today, as the server says.
    expect(
      find.byKey(const Key('crew-last-pupil-meera-board')),
      findsOneWidget,
    );
    expect(find.byKey(const Key('crew-board-pupil-aarav')), findsNothing);
    expect(find.byKey(const Key('crew-start')), findsOneWidget);
  });

  testWidgets('Start, a position, a tap and End: each queued, in order', (
    tester,
  ) async {
    await open(tester);
    await openRoute(tester);

    await tester.tap(find.byKey(const Key('crew-from-school')));
    await startThroughTheCheck(tester);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('crew-sharing-waiting')), findsOneWidget);
    expect(location.listening, isTrue);

    location.push(
      CrewFix(
        recordedAt: DateTime.utc(2026, 10, 22, 2),
        lat: 11.0081,
        lng: 76.9641,
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('crew-sharing-on')), findsOneWidget);

    await tester.ensureVisible(find.byKey(const Key('crew-board-pupil-aarav')));
    await tester.tap(find.byKey(const Key('crew-board-pupil-aarav')));
    await tester.pumpAndSettle();
    expect(
      find.byKey(const Key('crew-last-pupil-aarav-board')),
      findsOneWidget,
    );

    await tester.scrollUntilVisible(
      find.byKey(const Key('crew-end')),
      -200,
      scrollable: find.byType(Scrollable).last,
    );
    await tester.tap(find.byKey(const Key('crew-end')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('crew-end-confirm')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('crew-start')), findsOneWidget);
    expect(location.listening, isFalse);

    // Sent as queued: the trip's own entries in order. The boarding is its
    // own entity and may go alongside them.
    await tester.pumpAndSettle();
    expect(
      [
        for (final k in log)
          if (k != BoardingHandler.kindName) k,
      ],
      [
        PreTripCheckHandler.kindName,
        TripStartHandler.kindName,
        TripFixesHandler.kindName,
        TripEndHandler.kindName,
      ],
    );
    expect(
      payloads(BoardingHandler.kindName).single['studentId'],
      'pupil-aarav',
    );
    expect(
      payloads(TripStartHandler.kindName).single['direction'],
      'from_school',
    );
    final fixes = payloads(TripFixesHandler.kindName).single;
    expect((fixes['fixes'] as List).single['lat'], 11.0081);
    expect((fixes['start'] as Map)['direction'], 'from_school');
    final db = container.read(localDatabaseProvider)!;
    expect(await db.select(db.outboxEntries).get(), isEmpty);
  });

  testWidgets('without location: our explainer, then the system prompt', (
    tester,
  ) async {
    location = FakeLocationSource(
      current: LocationAccess.askable,
      onRequest: LocationAccess.granted,
    );
    await open(tester);
    await openRoute(tester);
    await startThroughTheCheck(tester);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('crew-location-ask')), findsOneWidget);
    expect(location.requests, 0, reason: 'never the prompt before the reason');

    await tester.tap(find.text('Allow location'));
    await tester.pumpAndSettle();
    expect(location.requests, 1);
    expect(find.byKey(const Key('crew-location-ask')), findsNothing);
    expect(location.listening, isTrue);
    // The trip would share until End; end it, so no timer outlives the test.
    await container.read(crewControllerProvider.notifier).end();
    await tester.pumpAndSettle();
  });

  testWidgets('location refused for good: the way to the settings', (
    tester,
  ) async {
    location = FakeLocationSource(current: LocationAccess.blocked);
    await open(tester);
    await openRoute(tester);
    await startThroughTheCheck(tester);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Open settings'));
    await tester.pumpAndSettle();
    expect(location.settingsOpened, 1);
    expect(location.requests, 0);
  });

  testWidgets('a child marked off says so on the list, and can still be tapped', (
    tester,
  ) async {
    final stop = manifestSeven.stops.first;
    gateway.manifestValue = CrewManifest(
      routeId: manifestSeven.routeId,
      code: manifestSeven.code,
      name: manifestSeven.name,
      vehicle: manifestSeven.vehicle,
      stops: [
        CrewStop(
          id: stop.id,
          seq: stop.seq,
          name: stop.name,
          lat: stop.lat,
          lng: stop.lng,
          radiusM: stop.radiusM,
          pickupAt: stop.pickupAt,
          pupils: const [
            CrewPupil(
              studentId: 'pupil-aarav',
              name: 'Aarav K',
              notRiding: 'morning',
            ),
            CrewPupil(studentId: 'pupil-meera', name: 'Meera P'),
          ],
        ),
      ],
    );
    await open(tester);
    await openRoute(tester);
    expect(find.text('Not riding this morning'), findsOneWidget);
    expect(find.byKey(const Key('crew-not-riding-pupil-meera')), findsNothing);
  });

  testWidgets('the photo is optional: taken, it follows the check, under the check’s key', (
    tester,
  ) async {
    // A one-pixel PNG, so the preview has something real to draw.
    cameraBytes = base64Decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    );
    await open(tester);
    await openRoute(tester);
    await tester.tap(find.byKey(const Key('crew-start')));
    await tester.pumpAndSettle();
    for (final key in ['first_aid', 'cctv']) {
      await tester.tap(find.byKey(Key('crew-check-$key-ok')));
      await tester.pump();
    }
    await tester.ensureVisible(find.byKey(const Key('crew-check-photo')));
    await tester.tap(find.byKey(const Key('crew-check-photo')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('crew-check-photo-preview')), findsOneWidget);
    await tester.tap(find.byKey(const Key('crew-check-start')));
    await tester.pumpAndSettle();

    final photos = payloads(PreTripPhotoHandler.kindName);
    expect(photos, hasLength(1));
    expect(base64Decode(photos.single['photo'] as String), cameraBytes);
    expect(photos.single['checkKey'], isA<String>());
    expect(payloads(PreTripCheckHandler.kindName), hasLength(1));
    expect(
      log.indexOf(PreTripCheckHandler.kindName),
      lessThan(log.indexOf(PreTripPhotoHandler.kindName)),
      reason: 'the check goes first',
    );
    await tester.scrollUntilVisible(
      find.byKey(const Key('crew-end')),
      -200,
      scrollable: find.byType(Scrollable).last,
    );
    await tester.tap(find.byKey(const Key('crew-end')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('crew-end-confirm')));
    await tester.pumpAndSettle();
  });

  testWidgets('with no photo, nothing about a photo is queued', (tester) async {
    cameraBytes = null;
    await open(tester);
    await openRoute(tester);
    await startThroughTheCheck(tester);
    await tester.pumpAndSettle();
    expect(payloads(PreTripCheckHandler.kindName), hasLength(1));
    expect(payloads(PreTripPhotoHandler.kindName), isEmpty);
    await tester.scrollUntilVisible(
      find.byKey(const Key('crew-end')),
      -200,
      scrollable: find.byType(Scrollable).last,
    );
    await tester.tap(find.byKey(const Key('crew-end')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('crew-end-confirm')));
    await tester.pumpAndSettle();
  });

  testWidgets('the manifest offline: what is kept still works, and says so', (
    tester,
  ) async {
    gateway.manifestFailure = offline;
    await open(tester);
    await openRoute(tester);
    expect(
      find.textContaining('The pupils show once the phone has connected'),
      findsOneWidget,
    );
    gateway.manifestFailure = null;
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('Aarav K'), findsOneWidget);
  });

  testWidgets('a route that is not theirs: refused, with nothing shown', (
    tester,
  ) async {
    gateway.manifestFailure = forbidden;
    await open(tester);
    await openRoute(tester);
    expect(
      find.textContaining('This route is not yours today'),
      findsOneWidget,
    );
    expect(find.text('Aarav K'), findsNothing);
    expect(find.byKey(const Key('crew-start')), findsNothing);
  });

  testWidgets('the manifest failing: nothing changed, try again', (
    tester,
  ) async {
    gateway.manifestFailure = StateError('boom');
    await open(tester);
    await openRoute(tester);
    expect(find.text('Could not load the route'), findsOneWidget);
  });

  testWidgets('a route with no pupils says so', (tester) async {
    gateway.manifestValue = CrewManifest(
      routeId: 'route-7',
      code: 'R-7',
      name: 'Saibaba Colony',
      stops: [manifestSeven.stops.last],
    );
    await open(tester);
    await openRoute(tester);
    expect(find.text('No pupils board here'), findsWidgets);
  });

  testWidgets('Start waits for every item, and a problem goes in the check and does not stop the trip', (tester) async {
    await open(tester);
    await openRoute(tester);
    await tester.tap(find.byKey(const Key('crew-start')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('crew-check-sheet')), findsOneWidget);

    // Not every item is answered: Start on the list does nothing.
    await tester.tap(find.byKey(const Key('crew-check-start')));
    await tester.pump();
    expect(find.byKey(const Key('crew-check-sheet')), findsOneWidget);

    await tester.tap(find.byKey(const Key('crew-check-first_aid-problem')));
    await tester.pump();
    expect(find.byKey(const Key('crew-check-problem-note')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('crew-check-first_aid-note')), 'Box is empty');
    await tester.tap(find.byKey(const Key('crew-check-cctv-ok')));
    await tester.pump();
    await tester.tap(find.byKey(const Key('crew-check-start')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('crew-check-sheet')), findsNothing);
    expect(find.byKey(const Key('crew-start')), findsNothing, reason: 'the trip started');
    final check = payloads(PreTripCheckHandler.kindName).single;
    expect(check['routeId'], isNotEmpty);
    expect(check['results'], [
      {'key': 'first_aid', 'label': 'First-aid box', 'passed': false, 'note': 'Box is empty'},
      {'key': 'cctv', 'label': 'CCTV working', 'passed': true},
    ]);
    // The check goes ahead of the trip it belongs to.
    expect(log.indexOf(PreTripCheckHandler.kindName), lessThan(log.indexOf(TripStartHandler.kindName)));

    await tester.scrollUntilVisible(find.byKey(const Key('crew-end')), -200, scrollable: find.byType(Scrollable).last);
    await tester.tap(find.byKey(const Key('crew-end')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('crew-end-confirm')));
    await tester.pumpAndSettle();
  });

  testWidgets('Walking away from the list starts nothing and sends nothing', (tester) async {
    await open(tester);
    await openRoute(tester);
    await tester.tap(find.byKey(const Key('crew-start')));
    await tester.pumpAndSettle();
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('crew-check-sheet')), findsNothing);
    expect(find.byKey(const Key('crew-start')), findsOneWidget);
    expect(payloads(PreTripCheckHandler.kindName), isEmpty);
    expect(payloads(TripStartHandler.kindName), isEmpty);
  });

  testWidgets('With no signal the check still happens, from the preset', (tester) async {
    gateway.preTripFailure = const SyncFailure(SyncFailureKind.offline);
    await open(tester);
    await openRoute(tester);
    await tester.tap(find.byKey(const Key('crew-start')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('crew-check-sheet')), findsOneWidget);
    expect(find.byKey(const Key('crew-check-woman_attendant')), findsOneWidget);
  });
}
