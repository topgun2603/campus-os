import 'dart:convert';

import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:built_collection/built_collection.dart';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../sync/local_database.dart';
import '../sync/outbox.dart';
import '../sync/sync_failure.dart';

/// Bus crew mode's data (S4-MOB-14, S4-TRA-02): the routes this person crews,
/// today's manifest for one, and the four things a crew's phone sends -
/// Start trip, the bus's positions, End trip, and a pupil boarding or
/// alighting - each through the outbox, so a phone in a dead zone keeps
/// working and a replay is never a second trip or a second tap.
///
/// **One trip is one outbox entity**, `trip:<start key>`. Start, every batch
/// of positions and End share it, and the outbox sends one entity's entries
/// in order and one at a time; so positions never reach the server before
/// the trip they belong to, and End never before the last of them. The trip's
/// id is the server's. Every later entry carries what Start sent
/// ([tripStart]); the id comes from the Start this process saw accepted, or
/// from sending Start again, which the server answers with the same trip. No
/// id is kept on the phone, so nothing can be lost between restarts.

// ------------------------------------------------------------------- models

class CrewRoute {
  const CrewRoute({
    required this.id,
    required this.code,
    required this.name,
    required this.stops,
    this.vehicle,
  });

  final String id;
  final String code;
  final String name;
  final int stops;

  /// The bus's registration, when the route has one.
  final String? vehicle;
}

class CrewPupil {
  const CrewPupil({
    required this.studentId,
    required this.name,
    this.label,
    this.lastToday = 'none',
    this.notRiding = 'none',
  });

  final String studentId;
  final String name;

  /// Class and section, as the manifest says it.
  final String? label;

  /// The server's last event for the pupil today: `board`, `alight` or
  /// `none`. What the crew taps since is drawn over it.
  final String lastToday;

  /// A guardian said so, today: `none`, `morning`, `evening` or `both`. Why is
  /// the desk's. It does not stop a tap: a child who turned up is on the bus.
  final String notRiding;
}

class CrewStop {
  const CrewStop({
    required this.id,
    required this.seq,
    required this.name,
    required this.lat,
    required this.lng,
    required this.radiusM,
    required this.pupils,
    this.pickupAt,
  });

  final String id;
  final int seq;
  final String name;
  final double lat;
  final double lng;
  final int radiusM;
  final String? pickupAt;
  final List<CrewPupil> pupils;
}

class CrewManifest {
  const CrewManifest({
    required this.routeId,
    required this.code,
    required this.name,
    required this.stops,
    this.vehicle,
  });

  final String routeId;
  final String code;
  final String name;
  final String? vehicle;

  /// In the order the bus calls at them.
  final List<CrewStop> stops;
}

/// One position from the phone's location service.
class CrewFix {
  const CrewFix({
    required this.recordedAt,
    required this.lat,
    required this.lng,
    this.speedKmh,
    this.heading,
    this.accuracyM,
  });

  final DateTime recordedAt;
  final double lat;
  final double lng;
  final double? speedKmh;
  final int? heading;
  final int? accuracyM;

  Map<String, Object?> toJson() => {
    'recordedAt': recordedAt.toUtc().toIso8601String(),
    'lat': double.parse(lat.toStringAsFixed(6)),
    'lng': double.parse(lng.toStringAsFixed(6)),
    if (speedKmh != null)
      'speedKmh': double.parse(speedKmh!.clamp(0, 250).toStringAsFixed(1)),
    if (heading != null) 'heading': heading! % 360,
    if (accuracyM != null) 'accuracyM': accuracyM!.clamp(0, 10000),
  };
}

// ------------------------------------------------------------------ gateway

/// What crew mode reads. Behind an interface a test can fake.
/// One thing the crew checks before a trip (S4-TRA-06).
class PreTripItem {
  const PreTripItem({required this.key, required this.label});

  final String key;
  final String label;

  Map<String, Object?> toJson() => {'key': key, 'label': label};

  static PreTripItem fromJson(Map<String, dynamic> j) =>
      PreTripItem(key: j['key'] as String, label: j['label'] as String);
}

/// What a phone that has never had signal asks. The server's preset says the same.
const presetPreTripItems = [
  PreTripItem(key: 'tyres_brakes', label: 'Tyres and brakes'),
  PreTripItem(key: 'first_aid', label: 'First-aid box'),
  PreTripItem(key: 'fire_extinguisher', label: 'Fire extinguisher'),
  PreTripItem(key: 'speed_governor', label: 'Speed governor'),
  PreTripItem(key: 'cctv', label: 'CCTV working'),
  PreTripItem(key: 'woman_attendant', label: 'Woman attendant on board'),
];

abstract interface class CrewGateway {
  /// The active routes this person crews: GET /v1/transport/routes answers a
  /// driver or attendant with their own routes only.
  Future<List<CrewRoute>> myRoutes();

  /// Today's manifest: who boards at each stop.
  Future<CrewManifest> manifest(String routeId);

  /// What the crew is asked before a trip: the school's list, or the preset.
  Future<List<PreTripItem>> preTripItems();
}

class ApiCrewGateway implements CrewGateway {
  ApiCrewGateway(this.client);

  final api.AiSchoolApi client;

  @override
  Future<List<CrewRoute>> myRoutes() async {
    try {
      final list = (await client.getTransportApi().listTransportRoutes()).data;
      return [
        for (final r in list?.items ?? BuiltList<api.RouteView>())
          if (r.status.name == 'active')
            CrewRoute(
              id: r.id,
              code: r.code,
              name: r.name,
              stops: r.stops.length,
              vehicle: r.vehicle?.registrationNo,
            ),
      ];
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
  }

  @override
  Future<List<PreTripItem>> preTripItems() async {
    try {
      final response = await client.dio.get<Map<String, dynamic>>(
        '/v1/transport/pre-trip/items',
      );
      final items = response.data?['items'] as List<dynamic>? ?? const [];
      return [
        for (final i in items) PreTripItem.fromJson(i as Map<String, dynamic>),
      ];
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
  }

  @override
  Future<CrewManifest> manifest(String routeId) async {
    try {
      final m = (await client.getTransportApi().getTransportManifest(
        routeId: routeId,
      )).data!;
      final stops = [
        for (final s in m.stops)
          CrewStop(
            id: s.id,
            seq: s.seq.toInt(),
            name: s.name,
            lat: s.lat.toDouble(),
            lng: s.lng.toDouble(),
            radiusM: s.radiusM.toInt(),
            pickupAt: s.pickupAt,
            pupils: [
              for (final p in s.pupils)
                CrewPupil(
                  studentId: p.studentId,
                  name: p.name,
                  label: p.label,
                  lastToday: p.lastToday.name,
                  notRiding: p.notRiding.name,
                ),
            ],
          ),
      ]..sort((a, b) => a.seq.compareTo(b.seq));
      return CrewManifest(
        routeId: m.routeId,
        code: m.code,
        name: m.name,
        vehicle: m.vehicle?.registrationNo,
        stops: stops,
      );
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
  }
}

final crewGatewayProvider = Provider<CrewGateway>(
  (ref) => ApiCrewGateway(ref.watch(apiProvider)),
);

// ----------------------------------------------------------------- outbox

/// The outbox entity of one trip: Start, positions and End share it.
String tripEntity(String startKey) => 'trip:$startKey';

Map<String, dynamic> _payload(OutboxEntry e) =>
    jsonDecode(e.payload) as Map<String, dynamic>;

/// A 2xx the generated client could not read is still a request that landed.
bool _landed(Object error) {
  if (error is! DioException) return false;
  final status = error.response?.statusCode;
  return error.type == DioExceptionType.unknown &&
      status != null &&
      status >= 200 &&
      status < 300;
}

/// What Start sent, carried by every later entry of the trip so any of them
/// can learn the trip's id: `{key, routeId, direction, startedAt}`.
Map<String, Object?> tripStart({
  required String startKey,
  required String routeId,
  required String direction,
  required String startedAt,
}) => {
  'key': startKey,
  'routeId': routeId,
  'direction': direction,
  'startedAt': startedAt,
};

/// The server's trip ids this process has learned, by start key.
final Map<String, String> _tripIds = {};

/// For tests: a fresh process, which knows no trip ids and must ask again.
@visibleForTesting
void forgetTripIds() => _tripIds.clear();

/// Sends Start, or sends it again: the server answers a start key it has
/// seen with the same trip (`replayed: true`), so this is how any entry of a
/// trip learns its id, whether or not this phone remembers it.
Future<String> _started(
  api.AiSchoolApi client,
  Map<String, dynamic> start,
) async {
  final key = start['key'] as String;
  final known = _tripIds[key];
  if (known != null) return known;
  String? tripId;
  try {
    final started = await client.getTransportApi().startTransportTrip(
      startTrip: api.StartTrip(
        (b) => b
          ..idempotencyKey = key
          ..routeId = start['routeId'] as String
          ..direction = start['direction'] == 'from_school'
              ? api.TripDirection.fromSchool
              : api.TripDirection.toSchool
          ..startedAt = start['startedAt'] as String,
      ),
    );
    tripId = started.data?.id;
  } on Object catch (error) {
    if (!_landed(error)) throw SyncFailure.of(error);
    final data = (error as DioException).response?.data;
    if (data is Map && data['id'] is String) tripId = data['id'] as String;
  }
  if (tripId == null) throw const SyncFailure(SyncFailureKind.server);
  return _tripIds[key] = tripId;
}

/// The trip id for a positions or End entry.
Future<String> _tripIdOf(api.AiSchoolApi client, OutboxEntry e) {
  final start = _payload(e)['start'];
  if (start is! Map<String, dynamic>) {
    // Every entry the app queues carries it; one that does not is not one
    // the server could place, so it waits for the person.
    throw const SyncFailure(SyncFailureKind.rejected);
  }
  return _started(client, start);
}

/// Start trip: `POST /v1/transport/trips`. The entry's idempotency key is the
/// trip's start key, so a Start sent twice is the same trip.
class TripStartHandler extends OutboxHandler {
  const TripStartHandler(this.client);

  final api.AiSchoolApi Function() client;

  static const kindName = 'transport.trip_start';

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final entry = batch.single;
    await _started(client(), {..._payload(entry), 'key': entry.idempotencyKey});
    return const [OutboxOutcome.accepted];
  }
}

/// A batch of positions: `POST /v1/transport/trips/{id}/positions`. The server
/// keeps one row per moment of a trip, so a batch sent twice adds nothing.
class TripFixesHandler extends OutboxHandler {
  const TripFixesHandler(this.client);

  final api.AiSchoolApi Function() client;

  static const kindName = 'transport.trip_fixes';

  /// The server takes at most this many in one request.
  static const maxFixes = 500;

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final entry = batch.single;
    final fixes = (_payload(entry)['fixes'] as List)
        .cast<Map<String, dynamic>>();
    final tripId = await _tripIdOf(client(), entry);
    try {
      await client().getTransportApi().postTransportPositions(
        tripId: tripId,
        postFixes: api.PostFixes(
          (b) => b
            ..fixes = ListBuilder<api.Fix>([
              for (final f in fixes)
                api.Fix(
                  (x) => x
                    ..recordedAt = f['recordedAt'] as String
                    ..lat = f['lat'] as num
                    ..lng = f['lng'] as num
                    ..speedKmh = f['speedKmh'] as num?
                    ..heading = f['heading'] as num?
                    ..accuracyM = f['accuracyM'] as num?,
                ),
            ]),
        ),
      );
    } on Object catch (error) {
      if (!_landed(error)) throw SyncFailure.of(error);
    }
    return const [OutboxOutcome.accepted];
  }
}

/// End trip: `POST /v1/transport/trips/{id}/end`. Ending an ended trip is a
/// replay the server answers, not an error.
class TripEndHandler extends OutboxHandler {
  const TripEndHandler(this.client);

  final api.AiSchoolApi Function() client;

  static const kindName = 'transport.trip_end';

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final entry = batch.single;
    final tripId = await _tripIdOf(client(), entry);
    try {
      await client().getTransportApi().endTransportTrip(
        tripId: tripId,
        endTrip: api.EndTrip(
          (b) => b..endedAt = _payload(entry)['endedAt'] as String,
        ),
      );
    } on Object catch (error) {
      if (!_landed(error)) throw SyncFailure.of(error);
    }
    return const [OutboxOutcome.accepted];
  }
}

/// A pupil boarding or alighting: `POST /v1/transport/boardings`. Entity: the
/// pupil, so one child's taps land in the order they were made.
class BoardingHandler extends OutboxHandler {
  const BoardingHandler(this.client);

  final api.AiSchoolApi Function() client;

  static const kindName = 'transport.boarding';

  static String entityOf(String studentId) => 'boarding:$studentId';

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final entry = batch.single;
    final p = _payload(entry);
    try {
      await client().getTransportApi().recordTransportBoarding(
        recordBoarding: api.RecordBoarding(
          (b) => b
            ..idempotencyKey = entry.idempotencyKey
            ..routeId = p['routeId'] as String
            ..stopId = p['stopId'] as String
            ..studentId = p['studentId'] as String
            ..kind = p['kind'] == 'alight'
                ? api.BoardingViewKind.alight
                : api.BoardingViewKind.board
            ..occurredAt = p['occurredAt'] as String
            ..lat = p['lat'] as num?
            ..lng = p['lng'] as num?,
        ),
      );
    } on Object catch (error) {
      if (!_landed(error)) throw SyncFailure.of(error);
    }
    return const [OutboxOutcome.accepted];
  }
}

/// A pre-trip check: `POST /v1/transport/pre-trip/checks`. The entry's key is the
/// check's, so one sent twice is one check. Called through Dio rather than the
/// generated client: the phone sends exactly the JSON it queued, as it was asked.
class PreTripCheckHandler extends OutboxHandler {
  const PreTripCheckHandler(this.client);

  final api.AiSchoolApi Function() client;

  static const kindName = 'transport.pre_trip_check';

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final entry = batch.single;
    try {
      await client().dio.post<Object?>(
        '/v1/transport/pre-trip/checks',
        data: {..._payload(entry), 'idempotencyKey': entry.idempotencyKey},
      );
    } on Object catch (error) {
      if (!_landed(error)) throw SyncFailure.of(error);
    }
    return const [OutboxOutcome.accepted];
  }
}

/// The photo of the empty bus (S4-TRA-10). Queued in the check's own entity, so it
/// goes after the check however long the phone had no signal. The bytes sit in the
/// entry: a small photo, and it needs no file to outlive the app. A refusal is the
/// end of it: the check itself is already in.
class PreTripPhotoHandler extends OutboxHandler {
  const PreTripPhotoHandler(this.client);

  final api.AiSchoolApi Function() client;

  static const kindName = 'transport.pre_trip_photo';

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final payload = _payload(batch.single);
    try {
      await client().dio.post<Object?>(
        '/v1/transport/pre-trip/check-photo',
        data: FormData.fromMap({
          'checkKey': payload['checkKey'] as String,
          'photo': MultipartFile.fromBytes(
            base64Decode(payload['photo'] as String),
            filename: 'bus.jpg',
          ),
        }),
      );
    } on DioException catch (error) {
      final status = error.response?.statusCode ?? 0;
      if (status >= 400 && status < 500 && status != 401 && status != 408) {
        return [OutboxOutcome.rejected('The photo was refused ($status).')];
      }
      if (!_landed(error)) throw SyncFailure.of(error);
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
    return const [OutboxOutcome.accepted];
  }
}

/// Crew mode's handlers, for the outbox's list.
List<OutboxHandler> crewOutboxHandlers(api.AiSchoolApi Function() client) => [
  PreTripCheckHandler(client),
  PreTripPhotoHandler(client),
  TripStartHandler(client),
  TripFixesHandler(client),
  TripEndHandler(client),
  BoardingHandler(client),
];
