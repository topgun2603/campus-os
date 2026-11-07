import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'dart:async';
import 'dart:convert';

import 'package:campus_os_mobile/src/crew/location_source.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/outbox.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile_core/transport/crew.dart';

/// The phone's location, scripted: a test grants or refuses it and pushes
/// positions into the stream crew mode listens to.
class FakeLocationSource implements LocationSource {
  FakeLocationSource({this.current = LocationAccess.granted, this.onRequest});

  LocationAccess current;

  /// What the system prompt answers; [current] if unset.
  LocationAccess? onRequest;

  int requests = 0;
  int watches = 0;
  int settingsOpened = 0;
  StreamController<CrewFix>? _fixes;

  /// Whether crew mode is listening now.
  bool get listening => _fixes != null && _fixes!.hasListener;

  void push(CrewFix fix) => _fixes?.add(fix);

  @override
  Future<LocationAccess> access() async => current;

  @override
  Future<LocationAccess> request() async {
    requests++;
    current = onRequest ?? current;
    return current;
  }

  @override
  Future<void> openSettings() async => settingsOpened++;

  @override
  Stream<CrewFix> watch({
    required String notificationTitle,
    required String notificationText,
  }) {
    watches++;
    _fixes = StreamController<CrewFix>(onCancel: () => _fixes = null);
    return _fixes!.stream;
  }
}

const routeSeven = CrewRoute(
  id: 'route-7',
  code: 'R-7',
  name: 'Saibaba Colony',
  stops: 2,
  vehicle: 'TN37BX4410',
);

const manifestSeven = CrewManifest(
  routeId: 'route-7',
  code: 'R-7',
  name: 'Saibaba Colony',
  vehicle: 'TN37BX4410',
  stops: [
    CrewStop(
      id: 'stop-1',
      seq: 1,
      name: 'Gandhi Park',
      lat: 11.0081,
      lng: 76.9641,
      radiusM: 120,
      pickupAt: '07:56',
      pupils: [
        CrewPupil(studentId: 'pupil-aarav', name: 'Aarav K', label: '2-A'),
        CrewPupil(
          studentId: 'pupil-meera',
          name: 'Meera P',
          label: '4-B',
          lastToday: 'board',
        ),
      ],
    ),
    CrewStop(
      id: 'stop-2',
      seq: 2,
      name: 'School gate',
      lat: 10.9998,
      lng: 76.9771,
      radiusM: 150,
      pickupAt: '08:15',
      pupils: [],
    ),
  ],
);

/// The routes and manifest, scripted.
class FakeCrewGateway implements CrewGateway {
  FakeCrewGateway({
    this.routes = const [routeSeven],
    this.manifestValue = manifestSeven,
  });

  List<CrewRoute> routes;
  CrewManifest manifestValue;
  Object? routesFailure;
  Object? manifestFailure;
  int manifestCalls = 0;
  List<PreTripItem> preTrip = const [
    PreTripItem(key: 'first_aid', label: 'First-aid box'),
    PreTripItem(key: 'cctv', label: 'CCTV working'),
  ];
  Object? preTripFailure;

  @override
  Future<List<PreTripItem>> preTripItems() async {
    if (preTripFailure != null) throw preTripFailure!;
    return preTrip;
  }

  @override
  Future<List<CrewRoute>> myRoutes() async {
    if (routesFailure != null) throw routesFailure!;
    return routes;
  }

  @override
  Future<CrewManifest> manifest(String routeId) async {
    manifestCalls++;
    if (manifestFailure != null) throw manifestFailure!;
    return manifestValue;
  }
}

const offline = SyncFailure(SyncFailureKind.offline);
const forbidden = SyncFailure(SyncFailureKind.forbidden, status: 403);

/// One crew kind of the outbox, faked: accepts each entry, and remembers its
/// payload and, in [log], the order the kinds went in.
class RecordingCrewHandler extends OutboxHandler {
  RecordingCrewHandler(this.kind, [List<String>? log]) : log = log ?? [];

  @override
  final String kind;
  final List<String> log;
  final payloads = <Map<String, dynamic>>[];

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    for (final e in batch) {
      log.add(kind);
      payloads.add(jsonDecode(e.payload) as Map<String, dynamic>);
    }
    return [for (final _ in batch) OutboxOutcome.accepted];
  }
}

/// Crew mode's four kinds, each accepting, sharing one [log].
List<RecordingCrewHandler> recordingCrewHandlers([List<String>? log]) {
  final shared = log ?? <String>[];
  return [
    for (final kind in [
      PreTripCheckHandler.kindName,
      PreTripPhotoHandler.kindName,
      TripStartHandler.kindName,
      TripFixesHandler.kindName,
      TripEndHandler.kindName,
      BoardingHandler.kindName,
    ])
      RecordingCrewHandler(kind, shared),
  ];
}

/// Press Start, answer every item OK, and press Start on the list.
Future<void> startThroughTheCheck(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('crew-start')));
  await tester.pumpAndSettle();
  for (final key in ['first_aid', 'cctv']) {
    await tester.tap(find.byKey(Key('crew-check-$key-ok')));
    await tester.pump();
  }
  await tester.tap(find.byKey(const Key('crew-check-start')));
}
