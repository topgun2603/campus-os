import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';

/// A child's bus, for the parent app (S4-MOB-17, on S4-TRA-02): the route and
/// stop the child rides, today's boardings, and where the bus is now.
///
/// Reached as the child is: the API answers a guardian for their own child
/// and refuses every other. Location exists only while a trip runs, so with
/// no trip there is no bus to draw - not the last place it was.

class BusStop {
  const BusStop({
    required this.name,
    required this.lat,
    required this.lng,
    this.pickupAt,
    this.dropAt,
  });

  final String name;
  final double lat;
  final double lng;
  final String? pickupAt;
  final String? dropAt;
}

class BusEvent {
  const BusEvent({
    required this.kind,
    required this.stopName,
    required this.at,
  });

  /// `board` or `alight`.
  final String kind;
  final String stopName;
  final DateTime at;
}

/// The child's place on transport today. [routeCode] null: no route today.
class ChildBus {
  const ChildBus({
    this.routeCode,
    this.stop,
    this.today = const [],
    this.notRiding = 'none',
  });

  final String? routeCode;
  final BusStop? stop;

  /// A guardian said so, today: `none`, `morning`, `evening` or `both`.
  final String notRiding;

  /// Oldest first.
  final List<BusEvent> today;

  bool get rides => routeCode != null && stop != null;
}

/// A day or days off the bus.
class NotRidingDay {
  const NotRidingDay({
    required this.id,
    required this.from,
    required this.to,
    required this.session,
  });

  factory NotRidingDay.fromJson(Map<String, dynamic> json) => NotRidingDay(
    id: json['id'] as String,
    from: json['from'] as String,
    to: json['to'] as String,
    session: json['session'] as String,
  );

  final String id;
  final String from;
  final String to;

  /// `morning`, `evening` or `both`.
  final String session;
}

/// A new stop asked for, and what became of it.
class StopChange {
  const StopChange({
    required this.id,
    required this.toRouteCode,
    required this.toStopName,
    required this.effectiveFrom,
    required this.status,
    this.weekdays,
    this.decisionReason,
  });

  factory StopChange.fromJson(Map<String, dynamic> json) => StopChange(
    id: json['id'] as String,
    toRouteCode: json['toRouteCode'] as String,
    toStopName: json['toStopName'] as String,
    effectiveFrom: json['effectiveFrom'] as String,
    status: json['status'] as String,
    weekdays: (json['weekdays'] as List<dynamic>?)
        ?.map((d) => (d as num).toInt())
        .toList(),
    decisionReason: json['decisionReason'] as String?,
  );

  final String id;
  final String toRouteCode;
  final String toStopName;
  final String effectiveFrom;

  /// `pending`, `approved`, `rejected`, `withdrawn` or `ended`.
  final String status;

  /// ISO weekdays for a weekly stop, null for a move from a date.
  final List<int>? weekdays;
  final String? decisionReason;
}

class BusStopOption {
  const BusStopOption({required this.id, required this.name, this.pickupAt});

  final String id;
  final String name;
  final String? pickupAt;
}

class BusRouteOption {
  const BusRouteOption({
    required this.id,
    required this.code,
    required this.name,
    required this.stops,
  });

  factory BusRouteOption.fromJson(Map<String, dynamic> json) => BusRouteOption(
    id: json['id'] as String,
    code: json['code'] as String,
    name: json['name'] as String,
    stops: [
      for (final s in json['stops'] as List<dynamic>)
        BusStopOption(
          id: (s as Map<String, dynamic>)['id'] as String,
          name: s['name'] as String,
          pickupAt: s['pickupAt'] as String?,
        ),
    ],
  );

  final String id;
  final String code;
  final String name;
  final List<BusStopOption> stops;
}

/// A child's days off the bus, stop changes, and the routes they could move to.
class BusRiding {
  const BusRiding({
    this.notRiding = const [],
    this.stopChanges = const [],
    this.routes = const [],
  });

  factory BusRiding.fromJson(Map<String, dynamic> json) => BusRiding(
    notRiding: [
      for (final n in json['notRiding'] as List<dynamic>)
        NotRidingDay.fromJson(n as Map<String, dynamic>),
    ],
    stopChanges: [
      for (final c in json['stopChanges'] as List<dynamic>)
        StopChange.fromJson(c as Map<String, dynamic>),
    ],
    routes: [
      for (final r in json['routes'] as List<dynamic>)
        BusRouteOption.fromJson(r as Map<String, dynamic>),
    ],
  );

  final List<NotRidingDay> notRiding;
  final List<StopChange> stopChanges;
  final List<BusRouteOption> routes;
}

/// The school said no, and said why: those words are for the parent.
class BusRefused implements Exception {
  const BusRefused(this.message);

  final String message;
}

class BusTrip {
  const BusTrip({
    required this.id,
    required this.direction,
    required this.startedAt,
  });

  final String id;

  /// `to_school` or `from_school`.
  final String direction;
  final DateTime startedAt;
}

class BusPosition {
  const BusPosition({
    required this.lat,
    required this.lng,
    required this.recordedAt,
    required this.stale,
    this.speedKmh,
  });

  final double lat;
  final double lng;
  final double? speedKmh;
  final DateTime recordedAt;

  /// No position for over two minutes: the crew's phone may be out of signal.
  final bool stale;
}

/// Where the child's bus is now: no trip, a trip with no position yet, or
/// a trip and its newest position.
class BusLive {
  const BusLive({this.trip, this.position});

  final BusTrip? trip;
  final BusPosition? position;

  static BusLive fromJson(Map<String, dynamic> j) {
    final t = j['trip'] as Map<String, dynamic>?;
    final p = j['position'] as Map<String, dynamic>?;
    return BusLive(
      trip: t == null
          ? null
          : BusTrip(
              id: t['id'] as String,
              direction: t['direction'] as String,
              startedAt: DateTime.parse(t['startedAt'] as String),
            ),
      position: p == null
          ? null
          : BusPosition(
              lat: (p['lat'] as num).toDouble(),
              lng: (p['lng'] as num).toDouble(),
              speedKmh: (p['speedKmh'] as num?)?.toDouble(),
              recordedAt: DateTime.parse(p['recordedAt'] as String),
              stale: p['stale'] as bool? ?? false,
            ),
    );
  }
}

// ------------------------------------------------------------- the reading

/// Metres between two points: the haversine, as the server's geo_distance_m.
double distanceM(double lat1, double lng1, double lat2, double lng2) {
  const r = 6371008.8;
  double rad(double d) => d * math.pi / 180;
  final h =
      math.pow(math.sin(rad(lat2 - lat1) / 2), 2) +
      math.cos(rad(lat1)) *
          math.cos(rad(lat2)) *
          math.pow(math.sin(rad(lng2 - lng1) / 2), 2);
  return 2 * r * math.asin(math.sqrt(h));
}

/// Roads are not straight lines: a bus covers about this much more.
const _roadFactor = 1.3;

/// A bus stopped at a signal still arrives: the slowest speed an estimate
/// assumes.
const _floorKmh = 15.0;

/// Closer than this, the bus is at the stop, whatever the clock says.
const arrivingM = 150.0;

/// Whole minutes until the bus reaches [stop] from [bus], rounded up: an
/// estimate from the straight-line distance, a road factor and the bus's
/// speed (or a floor when it is crawling). Null when the bus is there.
int? minutesTo(BusPosition bus, BusStop stop) {
  final metres = distanceM(bus.lat, bus.lng, stop.lat, stop.lng);
  if (metres <= arrivingM) return null;
  final kmh = math.max(bus.speedKmh ?? _floorKmh, _floorKmh);
  return math.max(1, (metres * _roadFactor / (kmh * 1000 / 60)).ceil());
}

/// What the parent most needs to know, in one state.
enum BusMoment {
  /// No route today.
  noRoute,

  /// No trip running.
  notRunning,

  /// A trip runs but the crew's phone has not given a position yet.
  starting,

  /// Coming to the child's stop: to pick them up, or to drop them home.
  coming,

  /// At the child's stop now.
  arriving,

  /// The child boarded on this trip, to school.
  onBus,

  /// The child was dropped on this trip.
  dropped,
}

/// The moment, from the child's place, today's events and the live view.
BusMoment momentOf(ChildBus child, BusLive live) {
  if (!child.rides) return BusMoment.noRoute;
  final trip = live.trip;
  if (trip == null) return BusMoment.notRunning;
  final since = [
    for (final e in child.today)
      if (!e.at.isBefore(trip.startedAt)) e.kind,
  ];
  if (trip.direction == 'to_school' && since.contains('board')) {
    return BusMoment.onBus;
  }
  if (trip.direction == 'from_school' && since.contains('alight')) {
    return BusMoment.dropped;
  }
  final position = live.position;
  if (position == null) return BusMoment.starting;
  return minutesTo(position, child.stop!) == null
      ? BusMoment.arriving
      : BusMoment.coming;
}

// --------------------------------------------------------------- gateway

/// What the Bus tab reads. Behind an interface a test can fake.
abstract interface class BusGateway {
  Future<ChildBus> child(String studentId);
  Future<BusLive> live(String studentId);

  /// Every live view the server sends for the child until cancelled. Ends
  /// when the server closes the stream; throws [SyncFailure] when it cannot
  /// be opened.
  Stream<BusLive> watch(String studentId);

  /// Days off the bus and stop changes (S4-TRA-07).
  Future<BusRiding> riding(String studentId);
  Future<void> markNotRiding(
    String studentId, {
    required String key,
    required String from,
    required String to,
    required String session,
    required String reason,
  });
  Future<void> cancelNotRiding(String studentId, String id);
  Future<void> askStopChange(
    String studentId, {
    required String key,
    required String toStopId,
    required String effectiveFrom,
    required List<int>? weekdays,
    required String reason,
  });
  Future<void> withdrawStopChange(String studentId, String id);
}

class ApiBusGateway implements BusGateway {
  ApiBusGateway(this.client);

  final api.CampusOsApi client;

  @override
  Future<ChildBus> child(String studentId) async {
    try {
      final p = (await client.getTransportApi().getPupilTransport(
        studentId: studentId,
      )).data!;
      final s = p.stop;
      return ChildBus(
        routeCode: p.routeCodeToday ?? p.assignment?.routeCode,
        notRiding: p.notRidingToday.name,
        stop: s == null
            ? null
            : BusStop(
                name: s.name,
                lat: s.lat.toDouble(),
                lng: s.lng.toDouble(),
                pickupAt: s.pickupAt,
                dropAt: s.dropAt,
              ),
        today: [
          for (final e in p.today)
            BusEvent(
              kind: e.kind.name,
              stopName: e.stopName,
              at: DateTime.parse(e.occurredAt),
            ),
        ]..sort((a, b) => a.at.compareTo(b.at)),
      );
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
  }

  @override
  Future<BusLive> live(String studentId) async {
    try {
      final r = await client.dio.get<Map<String, dynamic>>(
        '/v1/transport/students/$studentId/live',
      );
      return BusLive.fromJson(r.data!);
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
  }

  @override
  Stream<BusLive> watch(String studentId) async* {
    final Response<ResponseBody> response;
    try {
      response = await client.dio.get<ResponseBody>(
        '/v1/transport/students/$studentId/live/stream',
        options: Options(
          responseType: ResponseType.stream,
          headers: {'accept': 'text/event-stream'},
          // The server pings every 25 s; the client's usual 20 s would cut a
          // quiet stream off between pings.
          receiveTimeout: const Duration(minutes: 2),
        ),
      );
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
    yield* eventsOf(response.data!.stream);
  }

  @override
  Future<BusRiding> riding(String studentId) async {
    try {
      final r = await client.dio.get<Map<String, dynamic>>(
        '/v1/transport/students/$studentId/riding',
      );
      return BusRiding.fromJson(r.data!);
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
  }

  Future<void> _post(String path, [Map<String, dynamic>? body]) async {
    try {
      await client.dio.post<Map<String, dynamic>>(path, data: body);
    } on DioException catch (error) {
      final said = error.response?.data;
      final status = error.response?.statusCode ?? 0;
      if (status >= 400 && status < 500 && said is Map && said['message'] is String) {
        throw BusRefused(said['message'] as String);
      }
      throw SyncFailure.of(error);
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
  }

  @override
  Future<void> markNotRiding(
    String studentId, {
    required String key,
    required String from,
    required String to,
    required String session,
    required String reason,
  }) => _post('/v1/transport/students/$studentId/not-riding', {
    'idempotencyKey': key,
    'from': from,
    'to': to,
    'session': session,
    if (reason.isNotEmpty) 'reason': reason,
  });

  @override
  Future<void> cancelNotRiding(String studentId, String id) =>
      _post('/v1/transport/students/$studentId/not-riding/$id/cancel');

  @override
  Future<void> askStopChange(
    String studentId, {
    required String key,
    required String toStopId,
    required String effectiveFrom,
    required List<int>? weekdays,
    required String reason,
  }) => _post('/v1/transport/students/$studentId/stop-changes', {
    'idempotencyKey': key,
    'toStopId': toStopId,
    'kind': weekdays == null ? 'from_date' : 'recurring',
    'effectiveFrom': effectiveFrom,
    'weekdays': ?weekdays,
    if (reason.isNotEmpty) 'reason': reason,
  });

  @override
  Future<void> withdrawStopChange(String studentId, String id) =>
      _post('/v1/transport/students/$studentId/stop-changes/$id/withdraw');
}

/// The `live` events of a server-sent event stream, past pings and split
/// chunks.
Stream<BusLive> eventsOf(Stream<List<int>> bytes) async* {
  var type = 'message';
  final data = <String>[];
  await for (final line
      in bytes
          .cast<List<int>>()
          .transform(utf8.decoder)
          .transform(const LineSplitter())) {
    if (line.isEmpty) {
      if (type == 'live' && data.isNotEmpty) {
        try {
          yield BusLive.fromJson(
            jsonDecode(data.join('\n')) as Map<String, dynamic>,
          );
        } on FormatException {
          // An unreadable event is skipped; the next one carries the whole view.
        }
      }
      type = 'message';
      data.clear();
    } else if (line.startsWith(':')) {
      continue;
    } else if (line.startsWith('event:')) {
      type = line.substring(6).trim();
    } else if (line.startsWith('data:')) {
      data.add(line.substring(5).trimLeft());
    }
  }
}

final busGatewayProvider = Provider<BusGateway>(
  (ref) => ApiBusGateway(ref.watch(apiProvider)),
);

/// The child's route, stop and today's events. Asked again when a trip ends,
/// since that is when the day's last event has landed.
final childBusProvider = FutureProvider.autoDispose.family<ChildBus, String>(
  (ref, studentId) => ref.watch(busGatewayProvider).child(studentId),
  retry: (_, _) => null,
);

/// The live view and whether it is current: the first answer, then every
/// event, and on a dropped stream the last view kept with [BusWatch.reconnecting].
class BusWatch {
  const BusWatch({required this.live, this.reconnecting = false, this.heardAt});

  final BusLive live;
  final bool reconnecting;

  /// When the phone last heard from the server.
  final DateTime? heardAt;
}

/// How long to wait before opening a dropped stream again, by attempt.
const busRetry = [
  Duration(seconds: 1),
  Duration(seconds: 3),
  Duration(seconds: 10),
  Duration(seconds: 30),
];

final busWatchProvider = StreamProvider.autoDispose.family<BusWatch, String>((
  ref,
  studentId,
) async* {
  final gateway = ref.watch(busGatewayProvider);
  var live = await gateway.live(studentId);
  var heardAt = clock.now();
  yield BusWatch(live: live, heardAt: heardAt);
  var tries = 0;
  var stopped = false;
  ref.onDispose(() => stopped = true);
  while (!stopped) {
    try {
      await for (final next in gateway.watch(studentId)) {
        if (stopped) return;
        tries = 0;
        final ended = live.trip != null && next.trip == null;
        live = next;
        heardAt = clock.now();
        yield BusWatch(live: live, heardAt: heardAt);
        // The trip just ended: its last boardings are in; read them.
        if (ended) ref.invalidate(childBusProvider(studentId));
      }
    } on SyncFailure catch (f) {
      // Not this person's child any more: asking again will not change it.
      if (f.kind == SyncFailureKind.forbidden ||
          f.kind == SyncFailureKind.unauthorized) {
        rethrow;
      }
    }
    if (stopped) return;
    yield BusWatch(live: live, reconnecting: true, heardAt: heardAt);
    await Future<void>.delayed(busRetry[math.min(tries, busRetry.length - 1)]);
    tries++;
  }
}, retry: (_, _) => null);
