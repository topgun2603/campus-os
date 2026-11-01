import 'dart:async';

import 'package:ai_school_mobile/src/parent/bus_live.dart';

/// The child's bus, scripted (S4-MOB-17): where they ride, today's events,
/// the live view, and a stream a test pushes into or breaks.
class FakeBusGateway implements BusGateway {
  FakeBusGateway({ChildBus? bus, BusLive? live})
    : bus = bus ?? const ChildBus(),
      liveValue = live ?? const BusLive();

  ChildBus bus;
  BusLive liveValue;
  Object? childFailure;
  Object? liveFailure;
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
