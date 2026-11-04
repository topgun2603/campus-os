import 'dart:async';

import 'package:ai_school_mobile/src/parent/bus_live.dart';

/// The child's bus, scripted (S4-MOB-17): where they ride, today's events,
/// the live view, and a stream a test pushes into or breaks.
class FakeBusGateway implements BusGateway {
  FakeBusGateway({ChildBus? bus, BusLive? live, BusRiding? riding})
    : bus = bus ?? const ChildBus(),
      liveValue = live ?? const BusLive(),
      ridingValue = riding ?? const BusRiding();

  ChildBus bus;
  BusLive liveValue;
  Object? childFailure;
  Object? liveFailure;

  // Telling the bus (S4-TRA-07).
  BusRiding ridingValue;
  Object? ridingFailure;
  BusRefused? refuse;
  Object? failure;
  final marks = <Map<String, Object?>>[];
  final asks = <Map<String, Object?>>[];
  final cancelled = <String>[];
  final withdrawn = <String>[];
  final keys = <String>[];
  int watches = 0;
  StreamController<BusLive>? _stream;

  bool get watching => _stream != null && _stream!.hasListener;

  /// A new live view, as the server would send it.
  void push(BusLive live) => _stream?.add(live);

  /// The stream drops, as on a lost connection.
  Future<void> drop() async {
    final s = _stream;
    _stream = null;
    await s?.close();
  }

  @override
  Future<ChildBus> child(String studentId) async {
    if (childFailure != null) throw childFailure!;
    return bus;
  }

  @override
  Future<BusLive> live(String studentId) async {
    if (liveFailure != null) throw liveFailure!;
    return liveValue;
  }

  @override
  Stream<BusLive> watch(String studentId) {
    watches++;
    _stream = StreamController<BusLive>();
    return _stream!.stream;
  }

  @override
  Future<BusRiding> riding(String studentId) async {
    if (ridingFailure != null) throw ridingFailure!;
    return ridingValue;
  }

  void _sending(String key) {
    keys.add(key);
    if (refuse != null) throw refuse!;
    if (failure != null) throw failure!;
  }

  void _unchanged({List<NotRidingDay>? notRiding, List<StopChange>? changes}) {
    ridingValue = BusRiding(
      notRiding: notRiding ?? ridingValue.notRiding,
      stopChanges: changes ?? ridingValue.stopChanges,
      routes: ridingValue.routes,
    );
  }

  @override
  Future<void> markNotRiding(
    String studentId, {
    required String key,
    required String from,
    required String to,
    required String session,
    required String reason,
  }) async {
    _sending(key);
    marks.add({'from': from, 'to': to, 'session': session, 'reason': reason});
    _unchanged(
      notRiding: [
        ...ridingValue.notRiding,
        NotRidingDay(id: 'off-new', from: from, to: to, session: session),
      ],
    );
    bus = ChildBus(
      routeCode: bus.routeCode,
      stop: bus.stop,
      today: bus.today,
      notRiding: session,
    );
  }

  @override
  Future<void> cancelNotRiding(String studentId, String id) async {
    cancelled.add(id);
    _unchanged(
      notRiding: ridingValue.notRiding.where((n) => n.id != id).toList(),
    );
  }

  @override
  Future<void> askStopChange(
    String studentId, {
    required String key,
    required String toStopId,
    required String effectiveFrom,
    required List<int>? weekdays,
    required String reason,
  }) async {
    _sending(key);
    asks.add({'toStopId': toStopId, 'weekdays': weekdays, 'reason': reason});
    _unchanged(
      changes: [
        StopChange(
          id: 'change-new',
          toRouteCode: 'R-9',
          toStopName: 'Guindy Estate',
          effectiveFrom: effectiveFrom,
          status: 'pending',
          weekdays: weekdays,
        ),
      ],
    );
  }

  @override
  Future<void> withdrawStopChange(String studentId, String id) async {
    withdrawn.add(id);
  }
}

/// Kavya rides route R-7 from Gandhi Park.
const gandhiPark = BusStop(
  name: 'Gandhi Park',
  lat: 11.0081,
  lng: 76.9641,
  pickupAt: '07:56',
  dropAt: '16:10',
);

ChildBus ridesSeven({List<BusEvent> today = const []}) =>
    ChildBus(routeCode: 'R-7', stop: gandhiPark, today: today);

BusLive tripLive({
  String direction = 'to_school',
  DateTime? startedAt,
  BusPosition? position,
}) => BusLive(
  trip: BusTrip(
    id: 'trip-1',
    direction: direction,
    startedAt: startedAt ?? DateTime.utc(2026, 10, 22, 2),
  ),
  position: position,
);

/// About 1.2 km north of Gandhi Park, moving at 30 km/h.
BusPosition near({bool stale = false, double lat = 11.019, double? kmh = 30}) =>
    BusPosition(
      lat: lat,
      lng: 76.9641,
      speedKmh: kmh,
      recordedAt: DateTime.utc(2026, 10, 22, 2, 10),
      stale: stale,
    );
