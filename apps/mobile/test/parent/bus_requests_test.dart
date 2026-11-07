import 'package:campus_os_mobile/src/parent/bus_live.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/ui/buttons.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../bus_fakes.dart';
import '../parent_fakes.dart';
import '../support.dart';

/// Telling the bus (S4-TRA-07): a day off at once, a new stop for the desk, what the
/// school said back, and a refusal or a dropped connection that loses nothing.
void main() {
  late FakeBusGateway bus;

  setUp(
    () => bus = FakeBusGateway(
      bus: ridesSeven(),
      riding: const BusRiding(
        routes: [
          BusRouteOption(
            id: 'route-9',
            code: 'R-9',
            name: 'Velachery loop',
            stops: [BusStopOption(id: 'stop-9', name: 'Guindy Estate')],
          ),
        ],
      ),
    ),
  );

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

  Future<void> showAndTap(WidgetTester tester, Key key) async {
    await tester.ensureVisible(find.byKey(key));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(key));
    await tester.pumpAndSettle();
  }

  testWidgets('not riding: one press, one key, and the card shows it', (
    tester,
  ) async {
    await openBus(tester);
    expect(find.byKey(const Key('bus-off-today')), findsNothing);
    await showAndTap(tester, const Key('bus-not-riding'));
    expect(find.byKey(const Key('bus-not-riding-sheet')), findsOneWidget);
    await tester.tap(find.byKey(const Key('bus-session-morning')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('bus-off-reason')), 'Fever');
    await showAndTap(tester, const Key('bus-off-send'));

    expect(find.byKey(const Key('bus-not-riding-sheet')), findsNothing);
    expect(bus.marks, hasLength(1));
    expect(bus.marks.single['session'], 'morning');
    expect(bus.marks.single['reason'], 'Fever');
    expect(find.byKey(const Key('bus-off-today')), findsOneWidget);
    expect(find.textContaining('not riding this morning'), findsOneWidget);
  });

  testWidgets('riding after all takes the mark back', (tester) async {
    bus.ridingValue = const BusRiding(
      notRiding: [
        NotRidingDay(
          id: 'off-1',
          from: '2026-11-10',
          to: '2026-11-10',
          session: 'both',
        ),
      ],
    );
    await openBus(tester);
    await showAndTap(tester, const Key('bus-riding-after-all-off-1'));
    expect(bus.cancelled, ['off-1']);
    expect(find.byKey(const Key('bus-off-off-1')), findsNothing);
  });

  testWidgets('a refused mark stays open and says the school’s words', (
    tester,
  ) async {
    bus.refuse = const BusRefused('Some of those days are already marked.');
    await openBus(tester);
    await showAndTap(tester, const Key('bus-not-riding'));
    await showAndTap(tester, const Key('bus-off-send'));
    expect(find.byKey(const Key('bus-not-riding-sheet')), findsOneWidget);
    expect(find.text('Some of those days are already marked.'), findsOneWidget);
  });

  testWidgets('a lost connection stays open, says so, and the retry keeps its key', (
    tester,
  ) async {
    bus.failure = StateError('no signal');
    await openBus(tester);
    await showAndTap(tester, const Key('bus-not-riding'));
    await showAndTap(tester, const Key('bus-off-send'));
    expect(find.byKey(const Key('bus-sheet-failed')), findsOneWidget);
    final first = bus.keys.single;

    bus.failure = null;
    await showAndTap(tester, const Key('bus-off-send'));
    expect(bus.keys, [first, first]);
    expect(find.byKey(const Key('bus-not-riding-sheet')), findsNothing);
  });

  testWidgets('a new stop needs a stop before it can be sent, and then waits', (
    tester,
  ) async {
    await openBus(tester);
    await showAndTap(tester, const Key('bus-change-stop'));
    await tester.ensureVisible(find.byKey(const Key('bus-stop-send')));
    await tester.tap(find.byKey(const Key('bus-stop-send')), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(bus.asks, isEmpty);

    await tester.tap(find.byKey(const Key('bus-stop-route')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('R-9 · Velachery loop').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('bus-stop-stop-route-9')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Guindy Estate').last);
    await tester.pumpAndSettle();
    await showAndTap(tester, const Key('bus-stop-send'));

    expect(bus.asks.single['toStopId'], 'stop-9');
    expect(bus.asks.single['weekdays'], isNull);
    expect(
      find.byKey(const Key('bus-change-status-pending')),
      findsOneWidget,
    );
    final change = tester.widget<AisButton>(find.byKey(const Key('bus-change-stop')));
    expect(change.onPressed, isNull, reason: 'one question at a time');
  });

  testWidgets('certain days need a day chosen', (tester) async {
    await openBus(tester);
    await showAndTap(tester, const Key('bus-change-stop'));
    await tester.tap(find.byKey(const Key('bus-stop-route')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('R-9 · Velachery loop').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('bus-stop-stop-route-9')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Guindy Estate').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('bus-stop-some-days')));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const Key('bus-stop-send')));
    await tester.tap(find.byKey(const Key('bus-stop-send')), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(bus.asks, isEmpty);

    await tester.ensureVisible(find.byKey(const Key('bus-weekday-5')));
    await tester.tap(find.byKey(const Key('bus-weekday-5')));
    await tester.pumpAndSettle();
    await showAndTap(tester, const Key('bus-stop-send'));
    expect(bus.asks.single['weekdays'], [5]);
  });

  testWidgets('a declined change shows what the desk said, with nothing to press', (
    tester,
  ) async {
    bus.ridingValue = const BusRiding(
      stopChanges: [
        StopChange(
          id: 'c-1',
          toRouteCode: 'R-9',
          toStopName: 'Guindy Estate',
          effectiveFrom: '2026-11-10',
          status: 'rejected',
          decisionReason: 'That route is full until December.',
        ),
      ],
    );
    await openBus(tester);
    expect(find.text('That route is full until December.'), findsOneWidget);
    expect(find.byKey(const Key('bus-change-close-c-1')), findsNothing);
  });

  testWidgets('a card that cannot load says so and leaves the bus on screen', (
    tester,
  ) async {
    bus.ridingFailure = StateError('no signal');
    await openBus(tester);
    expect(find.byKey(const Key('bus-requests-failed')), findsOneWidget);
    expect(find.byKey(const Key('bus-moment-notRunning')), findsOneWidget);
  });
}
