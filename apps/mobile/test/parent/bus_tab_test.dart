import 'dart:convert';

import 'package:campus_os_mobile/src/parent/bus_live.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../bus_fakes.dart';
import '../parent_fakes.dart';
import '../support.dart';

/// The parent's Bus tab (S4-MOB-17, on S4-TRA-02): one answer in the
/// Transport band - minutes to the stop, at the stop, on the bus, dropped,
/// or not on the road - then the stop and today's boardings; live as the bus
/// moves, the last view kept while the stream reconnects; the five states;
/// and the bus card on Home, for a child who rides.
void main() {
  group('the reading', () {
    test(
      'minutes to the stop: distance, a road factor, the speed or a floor',
      () {
        // ~1.22 km at 30 km/h, by road ~1.59 km: about 4 minutes.
        expect(minutesTo(near(), gandhiPark), 4);
        // Crawling at 5 km/h counts as 15.
        expect(minutesTo(near(kmh: 5), gandhiPark), 7);
        // No speed: the floor too.
        expect(minutesTo(near(kmh: null), gandhiPark), 7);
        // Within 150 m: there.
        expect(minutesTo(near(lat: 11.0090), gandhiPark), isNull);
      },
    );

    test('the moment: no route, not running, starting, coming, at the stop, '
        'on the bus, dropped', () {
      final start = DateTime.utc(2026, 10, 22, 2);
      BusEvent at(String kind, int minute) => BusEvent(
        kind: kind,
        stopName: 'Gandhi Park',
        at: start.add(Duration(minutes: minute)),
      );
      expect(momentOf(const ChildBus(), const BusLive()), BusMoment.noRoute);
      expect(momentOf(ridesSeven(), const BusLive()), BusMoment.notRunning);
      expect(momentOf(ridesSeven(), tripLive()), BusMoment.starting);
      expect(
        momentOf(ridesSeven(), tripLive(position: near())),
        BusMoment.coming,
      );
      expect(
        momentOf(ridesSeven(), tripLive(position: near(lat: 11.0085))),
        BusMoment.arriving,
      );
      expect(
        momentOf(
          ridesSeven(today: [at('board', 12)]),
          tripLive(position: near()),
        ),
        BusMoment.onBus,
      );
      // A boarding from before this trip is not this trip's.
      expect(
        momentOf(
          ridesSeven(today: [at('board', -300)]),
          tripLive(position: near()),
        ),
        BusMoment.coming,
      );
      expect(
        momentOf(
          ridesSeven(today: [at('board', -300), at('alight', 20)]),
          tripLive(direction: 'from_school', position: near()),
        ),
        BusMoment.dropped,
      );
    });

    test(
      'the stream: live events past pings and split chunks, the rest skipped',
      () async {
        final chunks = [
          ': ping\n\nevent: li',
          've\ndata: {"routeId":"r","trip":null,"position":null}\n\n',
          'event: live\ndata: {broken\n\nevent: other\ndata: {}\n\n',
        ];
        final views = await eventsOf(
          Stream.fromIterable([for (final c in chunks) utf8.encode(c)]),
        ).toList();
        expect(views, hasLength(1));
        expect(views.single.trip, isNull);
      },
    );
  });

  group('the tab', () {
    late FakeBusGateway bus;

    setUp(() => bus = FakeBusGateway(bus: ridesSeven(), live: const BusLive()));

    Future<void> openBus(WidgetTester tester) async {
      phoneSized(tester);
      await pumpApp(
        tester,
        Flavor.parent,
        store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
        family: FakeFamilyGateway([kavya]),
        parent: fullParent(),
        bus: bus,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('nav-bus')));
      await tester.pumpAndSettle();
    }

    testWidgets('not on the road: says so, with the next pickup', (
      tester,
    ) async {
      await openBus(tester);
      expect(find.byKey(const Key('bus-moment-notRunning')), findsOneWidget);
      expect(find.text('The bus is not on the road'), findsOneWidget);
      expect(find.text('Pickup at Gandhi Park, 07:56'), findsWidgets);
      expect(find.byKey(const Key('bus-live-dot')), findsNothing);
    });

    testWidgets('coming: minutes to the stop, then closer as it moves', (
      tester,
    ) async {
      bus.liveValue = tripLive(position: near());
      await openBus(tester);
      expect(find.byKey(const Key('bus-moment-coming')), findsOneWidget);
      expect(find.text('4 min'), findsOneWidget);
      expect(find.text('to Gandhi Park'), findsOneWidget);
      expect(find.textContaining('1.2 km away'), findsOneWidget);
      expect(find.textContaining('30 km/h'), findsOneWidget);

      bus.push(tripLive(position: near(lat: 11.0085)));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('bus-moment-arriving')), findsOneWidget);
      expect(find.text('At Gandhi Park now'), findsOneWidget);
    });

    testWidgets('on the bus once boarded on this trip; today lists it', (
      tester,
    ) async {
      bus
        ..bus = ridesSeven(
          today: [
            BusEvent(
              kind: 'board',
              stopName: 'Gandhi Park',
              at: DateTime.utc(2026, 10, 22, 2, 5),
            ),
          ],
        )
        ..liveValue = tripLive(position: near());
      await openBus(tester);
      expect(find.text('Kavya is on the bus'), findsOneWidget);
      expect(find.byKey(const Key('bus-event-board')), findsOneWidget);
    });

    testWidgets('a silent phone: the last position, said to be old', (
      tester,
    ) async {
      bus.liveValue = tripLive(position: near(stale: true));
      await openBus(tester);
      expect(find.byKey(const Key('bus-stale')), findsOneWidget);
      expect(find.byKey(const Key('bus-live-dot')), findsNothing);
    });

    testWidgets('the stream drops: the last view stays, with its time', (
      tester,
    ) async {
      bus.liveValue = tripLive(position: near());
      await openBus(tester);
      expect(bus.watching, isTrue);
      await bus.drop();
      await tester.pump();
      expect(find.byKey(const Key('bus-reconnecting')), findsOneWidget);
      expect(find.text('4 min'), findsOneWidget, reason: 'nothing blanks');
      // It opens again by itself.
      await tester.pump(const Duration(seconds: 2));
      expect(bus.watches, 2);
    });

    testWidgets('the trip ends: no bus at all, not where it last was', (
      tester,
    ) async {
      bus.liveValue = tripLive(position: near());
      await openBus(tester);
      bus.push(const BusLive());
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('bus-moment-notRunning')), findsOneWidget);
      expect(find.textContaining('km away'), findsNothing);
    });

    testWidgets('no route today: says so, in the school’s words', (
      tester,
    ) async {
      bus.bus = const ChildBus();
      await openBus(tester);
      expect(find.byKey(const Key('bus-no-route')), findsOneWidget);
      expect(find.text('Kavya is not on a bus route'), findsOneWidget);
    });

    testWidgets('refused: no permission, and nothing about the bus', (
      tester,
    ) async {
      bus.childFailure = const SyncFailure(
        SyncFailureKind.forbidden,
        status: 403,
      );
      await openBus(tester);
      expect(find.byKey(const Key('bus-no-permission')), findsOneWidget);
      expect(find.textContaining('Gandhi Park'), findsNothing);
    });

    testWidgets('offline, then back: try again reads it', (tester) async {
      bus.childFailure = const SyncFailure(SyncFailureKind.offline);
      await openBus(tester);
      expect(find.byKey(const Key('bus-offline')), findsOneWidget);
      bus.childFailure = null;
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('bus-moment-notRunning')), findsOneWidget);
    });

    testWidgets('a server failure: nothing changed, try again', (tester) async {
      bus.liveFailure = const SyncFailure(SyncFailureKind.server, status: 500);
      await openBus(tester);
      expect(find.byKey(const Key('bus-error')), findsOneWidget);
    });

    testWidgets(
      'Home leads with the bus for a child who rides; it opens the tab',
      (tester) async {
        bus.liveValue = tripLive(position: near());
        phoneSized(tester);
        await pumpApp(
          tester,
          Flavor.parent,
          store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
          family: FakeFamilyGateway([kavya]),
          parent: fullParent(),
          bus: bus,
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('home-bus')), findsOneWidget);
        expect(find.text('4 min'), findsOneWidget);
        await tester.tap(find.byKey(const Key('home-bus')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('bus-tab')), findsOneWidget);
      },
    );

    testWidgets('a child on no route: no bus card on Home', (tester) async {
      bus.bus = const ChildBus();
      phoneSized(tester);
      await pumpApp(
        tester,
        Flavor.parent,
        store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
        family: FakeFamilyGateway([kavya]),
        parent: fullParent(),
        bus: bus,
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('home-bus')), findsNothing);
    });
  });
}
