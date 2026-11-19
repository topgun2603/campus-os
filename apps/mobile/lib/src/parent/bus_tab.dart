import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/parent/children.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'bus_live.dart';
import 'bus_requests.dart';
import 'parent_parts.dart';
import '../home/school_drawer.dart';

/// The Bus tab (S4-MOB-17): where the selected child's bus is, as it moves.
///
/// One answer leads, in the Transport band (S4-WEB-32's brand.transport):
/// minutes to the child's stop, at the stop, on the bus, dropped, or not on
/// the road. Under it the route and the stop, and today's boardings. The
/// live view arrives as server-sent events (bus_live.dart); a dropped stream
/// keeps the last view on screen with its time and reconnects by itself.
///
/// With no trip there is no bus at all - not where it last was - because
/// location is shared only while a trip runs (ADR-0028).
class BusTab extends ConsumerWidget {
  const BusTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final child = selectedChildOf(ref);

    final List<Widget> body;
    if (child == null) {
      body = const [_Loading()];
    } else {
      final place = ref.watch(childBusProvider(child.id));
      final watch = ref.watch(busWatchProvider(child.id));
      final name = firstName(child.fullName);
      void retry() {
        ref.invalidate(childBusProvider(child.id));
        ref.invalidate(busWatchProvider(child.id));
      }

      final failure = place.error ?? watch.error;
      if (failure != null && (place.value == null || watch.value == null)) {
        body = [_Failed(failure: SyncFailure.of(failure), onRetry: retry)];
      } else if (place.value == null || watch.value == null) {
        body = const [_Loading()];
      } else if (!place.value!.rides) {
        body = [
          StatePanel(
            key: const Key('bus-no-route'),
            state: ScreenState.empty,
            title: l.busNoRouteTitle(name),
            message: l.busNoRouteBody,
          ),
        ];
      } else {
        final bus = place.value!;
        final w = watch.value!;
        body = [
          if (w.reconnecting && w.heardAt != null)
            StatusPill(
              key: const Key('bus-reconnecting'),
              tone: CosTone.attention,
              icon: Icons.wifi_off_rounded,
              label: l.busReconnecting(_time(context, w.heardAt!)),
            ),
          if (bus.notRiding != 'none')
            BusOffToday(name: name, session: bus.notRiding),
          BusHero(name: name, bus: bus, live: w.live),
          _Place(bus: bus),
          BusRequestsCard(studentId: child.id, name: name),
          _Today(bus: bus),
        ];
      }
    }

    return CosTabPage(
      header: CosPageHeader(
        // A top bar in the app's colour (owner, 2026-11-19).
        bar: true,
        leading: const DrawerMenuButton(),
        title: l.navBus,
        subtitle: child?.fullName,
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          if (child == null) return;
          ref.invalidate(childBusProvider(child.id));
          ref.invalidate(busWatchProvider(child.id));
          ref.invalidate(busRidingProvider(child.id));
        },
        child: ListView(
          key: const Key('bus-tab'),
          padding: EdgeInsets.zero,
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            CosContent(
              child: Padding(
                padding: const EdgeInsets.only(
                  top: CosSpace.loose,
                  bottom: CosSpace.section,
                ),
                child: CosStack(gap: CosSpace.loose, children: body),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

String _time(BuildContext context, DateTime at) => MaterialLocalizations.of(
  context,
).formatTimeOfDay(TimeOfDay.fromDateTime(at.toLocal()));

/// The one answer, in the Transport band: how far, or where the child is.
class BusHero extends StatelessWidget {
  const BusHero({
    super.key,
    required this.name,
    required this.bus,
    required this.live,
    this.compact = false,
  });

  final String name;
  final ChildBus bus;
  final BusLive live;

  /// The home card's size: the answer and one line.
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final brand = CosBrands.transport.of(Theme.of(context).brightness);
    final look = brand.look!;
    final stop = bus.stop!;
    final moment = momentOf(bus, live);
    final position = live.position;
    final trip = live.trip;
    final boarded = bus.today.where((e) => e.kind == 'board').lastOrNull;
    final dropped = bus.today.where((e) => e.kind == 'alight').lastOrNull;

    final (String big, String? line) = switch (moment) {
      BusMoment.coming => (
        l.busMinutes(minutesTo(position!, stop)!),
        trip!.direction == 'from_school'
            ? l.busToDrop(stop.name)
            : l.busToStop(stop.name),
      ),
      BusMoment.arriving => (l.busArriving(stop.name), null),
      BusMoment.onBus => (
        l.busOnBus(name),
        boarded == null
            ? null
            : l.busBoardedAt(boarded.stopName, _time(context, boarded.at)),
      ),
      BusMoment.dropped => (
        l.busDropped(name),
        dropped == null
            ? null
            : l.busDroppedAt(dropped.stopName, _time(context, dropped.at)),
      ),
      BusMoment.starting => (l.busStartingTitle, l.busStartingBody),
      _ => (l.busNotRunningTitle, _nextTime(l, bus)),
    };

    final running = trip != null && position != null;
    final details = [
      if (running && moment == BusMoment.coming)
        l.busAway(
          (distanceM(position.lat, position.lng, stop.lat, stop.lng) / 1000)
              .toStringAsFixed(1),
        ),
      if (running && position.speedKmh != null)
        l.busSpeed(position.speedKmh!.round().toString()),
      if (running) l.busHeard(_time(context, position.recordedAt)),
    ];

    return Container(
      key: Key('bus-moment-${moment.name}'),
      padding: EdgeInsets.all(
        compact ? CosMobileLayout.cardPadding : CosMobileLayout.gutter,
      ),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(CosBrands.transport.shape!.card),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [look.heroFrom, look.heroTo],
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                Icons.directions_bus_rounded,
                color: running ? look.cta : look.onHero,
                size: 20,
              ),
              const SizedBox(width: CosSpace.tight),
              Expanded(
                child: Text(
                  l.busRoute(bus.routeCode!),
                  style: context.style(CosMobileType.label, look.onHero),
                ),
              ),
              if (running && !position.stale)
                Container(
                  key: const Key('bus-live-dot'),
                  width: 10,
                  height: 10,
                  decoration: BoxDecoration(
                    color: context.tokens.colorSemanticLive,
                    shape: BoxShape.circle,
                  ),
                ),
            ],
          ),
          SizedBox(height: compact ? CosSpace.tight : CosSpace.base),
          Text(
            big,
            key: const Key('bus-answer'),
            style: context.style(
              moment == BusMoment.coming && !compact
                  ? CosMobileType.display
                  : CosMobileType.headline,
              look.onHero,
            ),
          ),
          if (line != null)
            Text(line, style: context.style(CosMobileType.body, look.onHero)),
          if (!compact && details.isNotEmpty) ...[
            const SizedBox(height: CosSpace.base),
            Text(
              details.join(' · '),
              key: const Key('bus-details'),
              style: context.style(CosMobileType.caption, look.onHero),
            ),
          ],
          if (running && position.stale) ...[
            const SizedBox(height: CosSpace.base),
            Container(
              key: const Key('bus-stale'),
              padding: const EdgeInsets.all(CosSpace.base),
              decoration: BoxDecoration(
                color: look.highlight,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Text(
                l.busStale,
                style: context.style(CosMobileType.caption, look.highlightInk),
              ),
            ),
          ],
          if (!compact && moment == BusMoment.notRunning) ...[
            const SizedBox(height: CosSpace.tight),
            Text(
              l.busNotRunningBody,
              style: context.style(CosMobileType.caption, look.onHero),
            ),
          ],
        ],
      ),
    );
  }

  /// The next time the bus calls at the child's stop: the drop once they
  /// boarded today and were not dropped, else the pickup.
  static String? _nextTime(AppLocalizations l, ChildBus bus) {
    final stop = bus.stop!;
    final boarded = bus.today.any((e) => e.kind == 'board');
    final dropped = bus.today.any((e) => e.kind == 'alight');
    if (boarded && !dropped && stop.dropAt != null) {
      return l.busDropAt(stop.name, stop.dropAt!);
    }
    if (stop.pickupAt != null) return l.busPickupAt(stop.name, stop.pickupAt!);
    return null;
  }
}

/// The route and the stop.
class _Place extends StatelessWidget {
  const _Place({required this.bus});

  final ChildBus bus;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final stop = bus.stop!;
    return CosCard(
      key: const Key('bus-place'),
      padding: EdgeInsets.zero,
      child: CosListGroup(
        children: [
          CosListRow(
            leading: const ModuleMark(
              icon: Icons.place_rounded,
              hue: CosHue.operations,
              size: 40,
            ),
            title: stop.name,
            subtitle: [
              if (stop.pickupAt != null) l.busPickupTime(stop.pickupAt!),
              if (stop.dropAt != null) l.busDropTime(stop.dropAt!),
            ].join(' · '),
          ),
        ],
      ),
    );
  }
}

/// Today's boardings and drops, oldest first.
class _Today extends StatelessWidget {
  const _Today({required this.bus});

  final ChildBus bus;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return CosCard(
      key: const Key('bus-today'),
      child: CosStack(
        gap: CosSpace.base,
        children: [
          Text(l.busToday, style: context.style(CosMobileType.title)),
          if (bus.today.isEmpty)
            Text(
              l.busNothingToday,
              style: context.style(CosMobileType.body, t.colorTextMuted),
            ),
          for (final e in bus.today)
            Row(
              key: Key('bus-event-${e.kind}'),
              children: [
                Icon(
                  e.kind == 'board'
                      ? Icons.login_rounded
                      : Icons.logout_rounded,
                  color: e.kind == 'board'
                      ? t.colorSemanticSuccess
                      : t.colorAccentIndigo,
                ),
                const SizedBox(width: CosSpace.base),
                Expanded(
                  child: Text(
                    e.kind == 'board'
                        ? l.busTodayBoard(e.stopName)
                        : l.busTodayAlight(e.stopName),
                    style: context.style(CosMobileType.body),
                  ),
                ),
                Text(
                  _time(context, e.at),
                  style: context.style(CosMobileType.caption, t.colorTextMuted),
                ),
              ],
            ),
        ],
      ),
    );
  }
}

class _Loading extends StatelessWidget {
  const _Loading();

  @override
  Widget build(BuildContext context) => const KeyedSubtree(
    key: Key('bus-loading'),
    child: Shimmer(
      child: CosStack(
        gap: CosSpace.loose,
        children: [SkeletonInsightCard(), SkeletonList(rows: 2)],
      ),
    ),
  );
}

class _Failed extends StatelessWidget {
  const _Failed({required this.failure, required this.onRetry});

  final SyncFailure failure;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return switch (failure.kind) {
      SyncFailureKind.forbidden => StatePanel(
        key: const Key('bus-no-permission'),
        state: ScreenState.noPermission,
        title: l.navBus,
        message: l.busNoPermission,
      ),
      SyncFailureKind.offline || SyncFailureKind.timeout => StatePanel(
        key: const Key('bus-offline'),
        state: ScreenState.offline,
        title: l.navBus,
        message: l.busOfflineBody,
        action: l.retry,
        onAction: onRetry,
      ),
      _ => StatePanel(
        key: const Key('bus-error'),
        state: ScreenState.error,
        title: l.busErrorTitle,
        message: l.busErrorBody,
        action: l.retry,
        onAction: onRetry,
      ),
    };
  }
}

/// The bus on the parent's Home (S4-MOB-17): the same answer as the Bus tab,
/// smaller, opening it. Only while the child rides a route - the home asks.
class BusInsight extends ConsumerWidget {
  const BusInsight({super.key, required this.child, required this.bus});

  final Child child;
  final ChildBus bus;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final live = ref.watch(busWatchProvider(child.id)).value?.live;
    return Semantics(
      button: true,
      label: l.navBus,
      child: Pressable(
        key: const Key('home-bus'),
        onTap: () => CosShellScope.maybeOf(context)?.select('bus'),
        borderRadius: BorderRadius.circular(CosBrands.transport.shape!.card),
        child: BusHero(
          name: firstName(child.fullName),
          bus: bus,
          live: live ?? const BusLive(),
          compact: true,
        ),
      ),
    );
  }
}
