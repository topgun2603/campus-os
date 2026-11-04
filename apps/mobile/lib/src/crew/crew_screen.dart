import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/sync/outbox_providers.dart';
import 'package:ai_school_mobile_core/sync/sync_failure.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/transport/crew.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';

import 'crew_controller.dart';
import 'location_source.dart';
import 'crew_check_sheet.dart';

String crewPath(String routeId) => '/crew/$routeId';

/// The crew's screens, in the teacher app's route table (router.dart).
final List<RouteBase> crewRoutes = [
  GoRoute(
    path: '/crew/:routeId',
    builder: (context, state) =>
        CrewScreen(routeId: state.pathParameters['routeId']!),
  ),
];

/// One route, for its driver or attendant (S4-MOB-14): start the trip, share
/// where the bus is while it runs, tap who boards and who is dropped at each
/// stop, end it.
///
/// Built for a moving bus: one primary action at a time, large targets, and
/// nothing that needs signal - a trip and its taps are queued and sent when
/// the phone can (crew_controller.dart).
class CrewScreen extends ConsumerWidget {
  const CrewScreen({super.key, required this.routeId});

  final String routeId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final crew = ref.watch(crewControllerProvider);
    final manifest = ref.watch(crewManifestProvider(routeId));
    final routes = ref.watch(crewRoutesProvider).value ?? const [];
    final route = routes.where((r) => r.id == routeId).firstOrNull;
    final title = manifest.value != null
        ? '${manifest.value!.code} · ${manifest.value!.name}'
        : (route != null ? '${route.code} · ${route.name}' : l.crewDutyTitle);
    final onThisRoute = crew.trip?.routeId == routeId;

    final List<Widget> body;
    switch (manifest) {
      case AsyncData(:final value):
        body = [
          _TripCard(route: route, manifest: value, crew: crew),
          if (onThisRoute && crew.sharing == Sharing.noPermission)
            const _LocationAsk(),
          const _Unsent(),
          AisSectionHeader(title: l.crewStops),
          for (final stop in value.stops)
            _StopCard(
              routeId: routeId,
              stop: stop,
              taps: crew.taps,
              running: onThisRoute,
            ),
          if (value.stops.every((s) => s.pupils.isEmpty))
            StatePanel(state: ScreenState.empty, title: l.crewNoPupils),
        ];
      case AsyncError(:final error):
        final failure = SyncFailure.of(error);
        body = [
          if (onThisRoute) _TripCard(route: route, manifest: null, crew: crew),
          switch (failure.kind) {
            SyncFailureKind.forbidden => StatePanel(
              state: ScreenState.noPermission,
              title: l.crewDutyTitle,
              message: l.crewNotYours,
            ),
            SyncFailureKind.offline || SyncFailureKind.timeout => StatePanel(
              state: ScreenState.offline,
              title: l.crewDutyTitle,
              message: l.crewOfflineBody,
              action: l.crewTryAgain,
              onAction: () => ref.invalidate(crewManifestProvider(routeId)),
            ),
            _ => StatePanel(
              state: ScreenState.error,
              title: l.crewFailedTitle,
              message: l.crewFailedBody,
              action: l.crewTryAgain,
              onAction: () => ref.invalidate(crewManifestProvider(routeId)),
            ),
          },
        ];
      default:
        body = const [
          KeyedSubtree(
            key: ValueKey('crew-loading'),
            child: Shimmer(
              child: AisStack(
                gap: AisSpace.loose,
                children: [SkeletonInsightCard(), SkeletonList(rows: 4)],
              ),
            ),
          ),
        ];
    }

    return Scaffold(
      appBar: AisAppBar(title: title),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(crewManifestProvider(routeId).future),
        child: ListView(
          key: const Key('crew-screen'),
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            AisContent(
              child: Padding(
                padding: const EdgeInsets.only(
                  top: AisSpace.loose,
                  bottom: AisSpace.section,
                ),
                child: AisStack(gap: AisSpace.loose, children: body),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ------------------------------------------------------------------- trip

class _TripCard extends ConsumerStatefulWidget {
  const _TripCard({
    required this.route,
    required this.manifest,
    required this.crew,
  });

  final CrewRoute? route;
  final CrewManifest? manifest;
  final CrewState crew;

  @override
  ConsumerState<_TripCard> createState() => _TripCardState();
}

class _TripCardState extends ConsumerState<_TripCard> {
  String _direction = 'to_school';
  bool _busy = false;

  CrewRoute? get _route =>
      widget.route ??
      (widget.manifest == null
          ? null
          : CrewRoute(
              id: widget.manifest!.routeId,
              code: widget.manifest!.code,
              name: widget.manifest!.name,
              stops: widget.manifest!.stops.length,
              vehicle: widget.manifest!.vehicle,
            ));

  Future<void> _start() async {
    final route = _route;
    if (route == null) return;
    final l = AppLocalizations.of(context);
    final controller = ref.read(crewControllerProvider.notifier)
      ..notification = (
        title: l.crewNotificationTitle,
        text: l.crewNotificationText,
      );
    setState(() => _busy = true);
    final List<PreTripItem> items;
    try {
      items = await ref.read(crewPreTripItemsProvider.future);
    } on Object {
      // The provider answers from what the phone knows; this is only a safeguard.
      if (mounted) setState(() => _busy = false);
      return;
    }
    if (!mounted) return;
    setState(() => _busy = false);
    final done = await showModalBottomSheet<PreTripSheetResult>(
      context: context,
      isScrollControlled: true,
      builder: (_) => CrewCheckSheet(items: items),
    );
    // Dismissed: no check and no trip, and nothing was queued.
    if (done == null || !mounted) return;
    setState(() => _busy = true);
    await controller.recordCheck(route, _direction, [
      for (final a in done.answers) a.toJson(),
    ], photo: done.photo);
    await controller.start(route, _direction);
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _end() async {
    final l = AppLocalizations.of(context);
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(l.crewEndTitle),
        content: Text(l.crewEndBody),
        actions: [
          TextButton(
            key: const Key('crew-keep-going'),
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(l.crewKeepGoing),
          ),
          TextButton(
            key: const Key('crew-end-confirm'),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l.crewEnd),
          ),
        ],
      ),
    );
    if (sure != true) return;
    setState(() => _busy = true);
    await ref.read(crewControllerProvider.notifier).end();
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final trip = widget.crew.trip;
    final route = _route;
    final here = trip != null && trip.routeId == route?.id;
    final onInk = TextStyle(color: t.colorTextOnInk);

    if (trip != null && !here) {
      // One trip per phone: this one is running elsewhere.
      return StatePanel(
        key: const Key('crew-other-trip'),
        state: ScreenState.empty,
        title: l.crewDutyRunning(trip.routeCode),
      );
    }

    return AisCard(
      key: const Key('crew-trip'),
      kind: AisCardKind.ink,
      child: AisStack(
        gap: AisSpace.base,
        children: [
          if (route?.vehicle != null)
            Text(
              route!.vehicle!,
              style: context
                  .style(AisMobileType.overline, t.colorTextOnInk)
                  .merge(onInk),
            ),
          if (!here) ...[
            Text(
              l.crewWhichWay,
              style: context.style(AisMobileType.title, t.colorTextOnInk),
            ),
            Wrap(
              spacing: AisSpace.tight,
              runSpacing: AisSpace.tight,
              children: [
                AisChoiceChip(
                  key: const Key('crew-to-school'),
                  label: l.crewToSchool,
                  selected: _direction == 'to_school',
                  onTap: () => setState(() => _direction = 'to_school'),
                ),
                AisChoiceChip(
                  key: const Key('crew-from-school'),
                  label: l.crewFromSchool,
                  selected: _direction == 'from_school',
                  onTap: () => setState(() => _direction = 'from_school'),
                ),
              ],
            ),
            AisButton(
              key: const Key('crew-start'),
              label: l.crewStart,
              icon: Icons.play_arrow_rounded,
              size: AisButtonSize.large,
              expand: true,
              busy: _busy,
              onPressed: route == null ? null : _start,
            ),
          ] else ...[
            // A line that wraps, not a pill: "Waiting for the phone's
            // position…" in Tamil is longer than a pill on a small phone.
            Row(
              key: Key('crew-sharing-${widget.crew.sharing.name}'),
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  widget.crew.sharing == Sharing.on
                      ? Icons.my_location_rounded
                      : Icons.location_searching_rounded,
                  color: widget.crew.sharing == Sharing.on
                      ? t.colorAccentLime
                      : t.colorTextOnInk,
                ),
                const SizedBox(width: AisSpace.tight),
                Expanded(
                  child: Text(
                    widget.crew.sharing == Sharing.on
                        ? l.crewSharingOn
                        : l.crewSharingWaiting,
                    style: context.style(
                      AisMobileType.label,
                      widget.crew.sharing == Sharing.on
                          ? t.colorAccentLime
                          : t.colorTextOnInk,
                    ),
                  ),
                ),
              ],
            ),
            Text(
              trip.direction == 'from_school'
                  ? l.crewFromSchool
                  : l.crewToSchool,
              style: context.style(AisMobileType.headline, t.colorTextOnInk),
            ),
            AisButton(
              key: const Key('crew-end'),
              label: l.crewEnd,
              icon: Icons.stop_rounded,
              variant: AisButtonVariant.tonal,
              size: AisButtonSize.large,
              expand: true,
              busy: _busy,
              onPressed: _end,
            ),
          ],
        ],
      ),
    );
  }
}

/// Our explainer before the system prompt, or the way to the settings when
/// the prompt can no longer be shown.
class _LocationAsk extends ConsumerStatefulWidget {
  const _LocationAsk();

  @override
  ConsumerState<_LocationAsk> createState() => _LocationAskState();
}

class _LocationAskState extends ConsumerState<_LocationAsk> {
  LocationAccess? _access;

  @override
  void initState() {
    super.initState();
    ref.read(locationSourceProvider).access().then((a) {
      if (mounted) setState(() => _access = a);
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final access = _access;
    if (access == null) return const SizedBox.shrink();
    final settings = access != LocationAccess.askable;
    return StatePanel(
      key: const Key('crew-location-ask'),
      state: ScreenState.noPermission,
      title: l.crewExplainTitle,
      message: switch (access) {
        LocationAccess.blocked => l.crewBlocked,
        LocationAccess.serviceOff => l.crewServiceOff,
        _ => l.crewExplainBody,
      },
      action: settings ? l.crewOpenSettings : l.crewAllow,
      onAction: () async {
        if (settings) {
          await ref.read(locationSourceProvider).openSettings();
          return;
        }
        final now = await ref
            .read(crewControllerProvider.notifier)
            .allowLocation();
        if (mounted) setState(() => _access = now);
      },
    );
  }
}

/// "3 changes not sent yet": the crew can see that a dead zone is holding
/// their taps, and that nothing is lost.
class _Unsent extends ConsumerWidget {
  const _Unsent();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final queued = ref.watch(outboxSummaryProvider).value?.queued ?? 0;
    if (queued == 0) return const SizedBox.shrink();
    return StatusPill(
      key: const Key('crew-unsent'),
      tone: AisTone.attention,
      icon: Icons.cloud_upload_outlined,
      label: l.crewQueued(queued),
    );
  }
}

// ------------------------------------------------------------------ stops

class _StopCard extends ConsumerWidget {
  const _StopCard({
    required this.routeId,
    required this.stop,
    required this.taps,
    required this.running,
  });

  final String routeId;
  final CrewStop stop;
  final Map<String, String> taps;

  /// Taps are for a trip running on this route.
  final bool running;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return AisCard(
      key: Key('crew-stop-${stop.id}'),
      child: AisStack(
        gap: AisSpace.base,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  stop.name,
                  style: context.style(AisMobileType.title, t.colorTextPrimary),
                ),
              ),
              if (stop.pickupAt != null)
                Text(
                  stop.pickupAt!,
                  style: context.style(AisMobileType.caption, t.colorTextMuted),
                ),
            ],
          ),
          if (stop.pupils.isEmpty)
            Text(
              l.crewNoPupils,
              style: context.style(AisMobileType.caption, t.colorTextMuted),
            ),
          for (final pupil in stop.pupils)
            _PupilRow(
              routeId: routeId,
              stop: stop,
              pupil: pupil,
              last: taps[pupil.studentId] ?? pupil.lastToday,
              running: running,
            ),
        ],
      ),
    );
  }
}

class _PupilRow extends ConsumerWidget {
  const _PupilRow({
    required this.routeId,
    required this.stop,
    required this.pupil,
    required this.last,
    required this.running,
  });

  final String routeId;
  final CrewStop stop;
  final CrewPupil pupil;

  /// `board`, `alight` or `none`: this phone's last tap, else the server's.
  final String last;
  final bool running;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    void tap(String kind) => ref
        .read(crewControllerProvider.notifier)
        .tap(routeId: routeId, stop: stop, pupil: pupil, kind: kind);
    // Name above, the two taps below at full width: a 360dp phone, a thumb,
    // a bus that is moving, and a Tamil or Hindi label longer than "Boarded".
    return Column(
      key: Key('crew-pupil-${pupil.studentId}'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            AisAvatar(name: pupil.name),
            const SizedBox(width: AisSpace.base),
            Expanded(
              child: Text(
                pupil.name,
                style: context.style(
                  AisMobileType.subtitle,
                  t.colorTextPrimary,
                ),
              ),
            ),
            if (last != 'none')
              StatusPill(
                key: Key('crew-last-${pupil.studentId}-$last'),
                tone: last == 'board' ? AisTone.positive : AisTone.info,
                label: last == 'board' ? l.crewBoard : l.crewAlight,
              )
            else if (pupil.label != null)
              Text(
                pupil.label!,
                style: context.style(AisMobileType.caption, t.colorTextMuted),
              ),
          ],
        ),
        if (pupil.notRiding != 'none') ...[
          const SizedBox(height: AisSpace.tight),
          Align(
            alignment: Alignment.centerLeft,
            child: StatusPill(
              key: Key('crew-not-riding-${pupil.studentId}'),
              tone: AisTone.attention,
              icon: Icons.event_busy_rounded,
              label: switch (pupil.notRiding) {
                'morning' => l.crewNotRidingMorning,
                'evening' => l.crewNotRidingEvening,
                _ => l.crewNotRidingToday,
              },
            ),
          ),
        ],
        if (running) ...[
          const SizedBox(height: AisSpace.tight),
          Row(
            children: [
              Expanded(
                child: AisButton(
                  key: Key('crew-board-${pupil.studentId}'),
                  label: l.crewBoard,
                  expand: true,
                  variant: last == 'board'
                      ? AisButtonVariant.tonal
                      : AisButtonVariant.primary,
                  onPressed: () => tap('board'),
                ),
              ),
              const SizedBox(width: AisSpace.tight),
              Expanded(
                child: AisButton(
                  key: Key('crew-alight-${pupil.studentId}'),
                  label: l.crewAlight,
                  expand: true,
                  variant: AisButtonVariant.secondary,
                  onPressed: () => tap('alight'),
                ),
              ),
            ],
          ),
        ],
      ],
    );
  }
}
