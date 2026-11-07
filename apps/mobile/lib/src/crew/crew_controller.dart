import 'dart:async';
import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:drift/drift.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/outbox.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile_core/transport/crew.dart';

import 'location_source.dart';

/// The routes this person crews. A 403 is "none": a person on transport for
/// one school and not the other, or not crew at all, has no bus duty.
final crewRoutesProvider = FutureProvider.autoDispose<List<CrewRoute>>(
  (ref) async {
    try {
      return await ref.watch(crewGatewayProvider).myRoutes();
    } on SyncFailure catch (f) {
      if (f.kind == SyncFailureKind.forbidden) return const [];
      rethrow;
    }
  },
  // Asked again by the person or the next screen, not behind their back:
  // a retry would hold the card in its loading state.
  retry: (_, _) => null,
);

/// What the crew is asked before a trip: the school's list when the phone can
/// reach it, the last one it saw when it cannot, and the preset on a phone that
/// has never had signal. The check must work where a depot has no network.
final crewPreTripItemsProvider = FutureProvider.autoDispose<List<PreTripItem>>((
  ref,
) async {
  final store = ref.read(keyValueStoreProvider);
  try {
    final items = await ref.watch(crewGatewayProvider).preTripItems();
    if (items.isNotEmpty) {
      await store.write(
        StoreKeys.crewPreTripItems,
        jsonEncode([for (final i in items) i.toJson()]),
      );
      return items;
    }
  } on SyncFailure {
    // Offline or refused: the check still happens, from what the phone knows.
  }
  final saved = await store.read(StoreKeys.crewPreTripItems);
  if (saved != null) {
    return [
      for (final i in jsonDecode(saved) as List<dynamic>)
        PreTripItem.fromJson(i as Map<String, dynamic>),
    ];
  }
  return presetPreTripItems;
}, retry: (_, _) => null);

final crewManifestProvider = FutureProvider.autoDispose
    .family<CrewManifest, String>(
      (ref, routeId) => ref.watch(crewGatewayProvider).manifest(routeId),
      // The screen says why it could not load, and offers to try again.
      retry: (_, _) => null,
    );

/// A trip this phone started. Kept on the phone until End, so a crew whose
/// app was closed mid-route comes back to the trip and its sharing.
class CrewTrip {
  const CrewTrip({
    required this.startKey,
    required this.routeId,
    required this.routeCode,
    required this.direction,
    required this.startedAt,
  });

  final String startKey;
  final String routeId;
  final String routeCode;

  /// `to_school` or `from_school`.
  final String direction;
  final DateTime startedAt;

  /// What Start sent, which every later entry of the trip carries.
  Map<String, Object?> get start => tripStart(
    startKey: startKey,
    routeId: routeId,
    direction: direction,
    startedAt: startedAt.toUtc().toIso8601String(),
  );

  Map<String, Object?> toJson() => {
    'startKey': startKey,
    'routeId': routeId,
    'routeCode': routeCode,
    'direction': direction,
    'startedAt': startedAt.toUtc().toIso8601String(),
  };

  static CrewTrip? fromJson(String? raw) {
    if (raw == null) return null;
    try {
      final j = jsonDecode(raw) as Map<String, dynamic>;
      return CrewTrip(
        startKey: j['startKey'] as String,
        routeId: j['routeId'] as String,
        routeCode: j['routeCode'] as String,
        direction: j['direction'] as String,
        startedAt: DateTime.parse(j['startedAt'] as String),
      );
    } on Object {
      return null;
    }
  }
}

/// Whether the bus's position is going out.
enum Sharing {
  /// No trip.
  off,

  /// A trip runs and positions are arriving from the phone.
  on,

  /// A trip runs but the phone has not given a position yet, or stopped.
  waiting,

  /// A trip runs and the phone may not say where it is: the screen asks.
  noPermission,
}

class CrewState {
  const CrewState({
    this.trip,
    this.sharing = Sharing.off,
    this.lastFix,
    this.taps = const {},
    this.loaded = false,
  });

  final CrewTrip? trip;
  final Sharing sharing;
  final CrewFix? lastFix;

  /// What the crew tapped on this phone today, by pupil: `board` or `alight`.
  /// Drawn over the manifest's own answer until the next read brings it.
  final Map<String, String> taps;

  /// The kept trip has been read back.
  final bool loaded;

  CrewState copyWith({
    CrewTrip? trip,
    bool clearTrip = false,
    Sharing? sharing,
    CrewFix? lastFix,
    Map<String, String>? taps,
    bool? loaded,
  }) => CrewState(
    trip: clearTrip ? null : (trip ?? this.trip),
    sharing: sharing ?? this.sharing,
    lastFix: lastFix ?? this.lastFix,
    taps: taps ?? this.taps,
    loaded: loaded ?? this.loaded,
  );
}

/// How often collected positions are queued for sending.
const crewFlushEvery = Duration(seconds: 10);

/// Bus crew mode (S4-MOB-14, ADR-0026): the crew's phone starts a trip,
/// shares where the bus is while it runs, records who boards and alights,
/// and ends it.
///
/// Everything it sends goes through the outbox ([crewOutboxHandlers]), so a
/// dead zone costs nothing but time: Start, the positions and End share one
/// entity and land in order; boardings carry their own keys. Positions are
/// collected as they come and queued every [crewFlushEvery], merged into a
/// batch still waiting rather than queued behind it, so an hour without
/// signal is a few requests, not seven hundred.
///
/// Location is asked for only for a trip, and listened to only while one
/// runs (CLAUDE.md: the crew's position after work is nobody's business).
class CrewController extends Notifier<CrewState> {
  StreamSubscription<CrewFix>? _fixes;
  Timer? _flush;
  final List<CrewFix> _buffer = [];

  /// The notification Android keeps up while sharing, in the person's
  /// language: set by the screen before it starts sharing.
  ({String title, String text}) notification = (
    title: 'Sharing the bus’s position',
    text: 'Until you end the trip',
  );

  @override
  CrewState build() {
    ref.onDispose(_stopSharing);
    unawaited(_resume());
    return const CrewState();
  }

  KeyValueStore get _store => ref.read(keyValueStoreProvider);
  Outbox? get _outbox => ref.read(outboxProvider);

  Future<void> _resume() async {
    final trip = CrewTrip.fromJson(await _store.read(StoreKeys.crewTrip));
    state = state.copyWith(trip: trip, loaded: true);
    if (trip != null) await _startSharing();
  }

  // -------------------------------------------------------------- the trip

  /// Queues the pre-trip check, ahead of the trip it belongs to. A problem on it
  /// does not stop the trip: it reaches the transport desk (S4-TRA-06).
  Future<void> recordCheck(
    CrewRoute route,
    String direction,
    List<Map<String, Object?>> results, {
    List<int>? photo,
  }) async {
    final outbox = _outbox;
    if (outbox == null) return;
    final key = 'check:${newIdempotencyKey()}';
    await outbox.enqueue(
      kind: PreTripCheckHandler.kindName,
      entity: key,
      idempotencyKey: key,
      payload: {
        'routeId': route.id,
        'direction': direction,
        'checkedAt': clock.now().toUtc().toIso8601String(),
        'results': results,
      },
    );
    if (photo != null) {
      await outbox.enqueue(
        kind: PreTripPhotoHandler.kindName,
        entity: key,
        idempotencyKey: 'check-photo:${newIdempotencyKey()}',
        payload: {'checkKey': key, 'photo': base64Encode(photo)},
      );
    }
  }

  /// Starts a trip on [route]. Queued: it works without signal, and the
  /// server learns of it when the phone can tell it.
  Future<void> start(CrewRoute route, String direction) async {
    if (state.trip != null) return;
    final outbox = _outbox;
    if (outbox == null) return;
    final trip = CrewTrip(
      startKey: 'trip:${newIdempotencyKey()}',
      routeId: route.id,
      routeCode: route.code,
      direction: direction,
      startedAt: clock.now().toUtc(),
    );
    await outbox.enqueue(
      kind: TripStartHandler.kindName,
      entity: tripEntity(trip.startKey),
      idempotencyKey: trip.startKey,
      payload: {
        'routeId': trip.routeId,
        'direction': trip.direction,
        'startedAt': trip.startedAt.toUtc().toIso8601String(),
      },
    );
    await _store.write(StoreKeys.crewTrip, jsonEncode(trip.toJson()));
    state = state.copyWith(trip: trip, taps: const {});
    await _startSharing();
  }

  /// Ends the trip: the positions still held go first, then End.
  Future<void> end() async {
    final trip = state.trip;
    final outbox = _outbox;
    if (trip == null || outbox == null) return;
    _stopSharing();
    await _queueFixes();
    await outbox.enqueue(
      kind: TripEndHandler.kindName,
      entity: tripEntity(trip.startKey),
      payload: {
        'start': trip.start,
        'endedAt': clock.now().toUtc().toIso8601String(),
      },
    );
    await _store.delete(StoreKeys.crewTrip);
    state = state.copyWith(clearTrip: true, sharing: Sharing.off);
  }

  /// After the explainer: asks the phone, and shares if it may.
  Future<LocationAccess> allowLocation() async {
    final access = await ref.read(locationSourceProvider).request();
    if (access == LocationAccess.granted) await _startSharing();
    return access;
  }

  // ---------------------------------------------------------------- taps

  /// A pupil boards or alights at [stop]. Queued with its own key; the
  /// position is the bus's last, so the server can say whether it was at
  /// the stop.
  Future<void> tap({
    required String routeId,
    required CrewStop stop,
    required CrewPupil pupil,
    required String kind,
  }) async {
    final outbox = _outbox;
    if (outbox == null) return;
    final fix = state.lastFix;
    await outbox.enqueue(
      kind: BoardingHandler.kindName,
      entity: BoardingHandler.entityOf(pupil.studentId),
      payload: {
        'routeId': routeId,
        'stopId': stop.id,
        'studentId': pupil.studentId,
        'kind': kind,
        'occurredAt': clock.now().toUtc().toIso8601String(),
        if (fix != null) 'lat': double.parse(fix.lat.toStringAsFixed(6)),
        if (fix != null) 'lng': double.parse(fix.lng.toStringAsFixed(6)),
      },
    );
    state = state.copyWith(taps: {...state.taps, pupil.studentId: kind});
  }

  // ------------------------------------------------------------- sharing

  Future<void> _startSharing() async {
    if (_fixes != null) return;
    final source = ref.read(locationSourceProvider);
    final access = await source.access();
    if (state.trip == null) return;
    if (access != LocationAccess.granted) {
      state = state.copyWith(sharing: Sharing.noPermission);
      return;
    }
    state = state.copyWith(sharing: Sharing.waiting);
    _fixes = source
        .watch(
          notificationTitle: notification.title,
          notificationText: notification.text,
        )
        .listen(
          (fix) {
            _buffer.add(fix);
            state = state.copyWith(lastFix: fix, sharing: Sharing.on);
          },
          onError: (Object _) {
            state = state.copyWith(sharing: Sharing.waiting);
          },
        );
    _flush = Timer.periodic(crewFlushEvery, (_) => unawaited(_queueFixes()));
  }

  void _stopSharing() {
    _fixes?.cancel();
    _fixes = null;
    _flush?.cancel();
    _flush = null;
  }

  /// Queues what was collected: into the trip's batch still waiting, if
  /// there is one with room, else as a new batch.
  /// For tests: what the timer does every [crewFlushEvery], now.
  @visibleForTesting
  Future<void> queueFixesNow() => _queueFixes();

  Future<void> _queueFixes() async {
    final trip = state.trip;
    final outbox = _outbox;
    if (trip == null || outbox == null || _buffer.isEmpty) return;
    final fresh = [for (final f in _buffer) f.toJson()];
    _buffer.clear();

    final entity = tripEntity(trip.startKey);
    final waiting =
        await (outbox.db.select(outbox.db.outboxEntries)
              ..where(
                (o) =>
                    o.entity.equals(entity) &
                    o.kind.equals(TripFixesHandler.kindName) &
                    o.state.equalsValue(OutboxState.pending),
              )
              ..orderBy([(o) => OrderingTerm.desc(o.id)])
              ..limit(1))
            .getSingleOrNull();
    final held = waiting == null
        ? const <Object?>[]
        : (jsonDecode(waiting.payload)['fixes'] as List);
    final merge =
        waiting != null &&
        held.length + fresh.length <= TripFixesHandler.maxFixes;
    await outbox.enqueue(
      kind: TripFixesHandler.kindName,
      entity: entity,
      supersede: merge,
      payload: {
        'start': trip.start,
        'fixes': [if (merge) ...held, ...fresh],
      },
    );
  }
}

/// The phone's one crew controller: kept while the app runs, so a trip goes
/// on behind every screen.
final crewControllerProvider = NotifierProvider<CrewController, CrewState>(
  CrewController.new,
);
