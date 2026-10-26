import 'dart:convert';
import 'dart:math' as math;

import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../store.dart';
import '../sync/local_database.dart';
import '../sync/outbox.dart';
import '../sync/outbox_handlers.dart';
import '../sync/outbox_providers.dart';
import '../sync/sync_failure.dart';
import '../sync/sync_providers.dart';

/// How far one child got through one lesson, as this phone knows it.
///
/// A running tally, not a log of events. The server keeps one row per child
/// per lesson and takes the higher of what it has and what it is sent - the
/// furthest point, the time watched, finished - so a packet is the whole tally
/// every time, and resending it is harmless. That is what makes the replay
/// safe: a phone that never saw the reply sends the same numbers again under
/// the same key, and the row does not move.
class LessonTally {
  const LessonTally({
    required this.studentId,
    required this.contentItemId,
    required this.furthestPositionMs,
    required this.watchedMs,
    required this.completed,
    required this.clientTs,
    required this.rev,
    this.unsent = false,
  });

  final String studentId;
  final String contentItemId;
  final int furthestPositionMs;

  /// Time actually spent, which accumulates; it may exceed the lesson's
  /// length (a child who watches the hard part three times spent that time).
  final int watchedMs;
  final bool completed;

  /// When this phone last added to the tally. Recorded by the server, never
  /// trusted by it.
  final DateTime clientTs;

  /// Bumped on every local change. The idempotency key is made from it, so a
  /// retry of the same numbers carries the same key and new numbers a new one.
  final int rev;

  /// The outbox still holds a packet for it.
  final bool unsent;

  String get key => keyOf(studentId, contentItemId);
  String get idempotencyKey => 'progress:$studentId:$contentItemId:$rev';

  static String keyOf(String studentId, String contentItemId) =>
      '$studentId/$contentItemId';

  static LessonTally fromRow(LessonTallyRow row, {required bool unsent}) =>
      LessonTally(
        studentId: row.studentId,
        contentItemId: row.contentItemId,
        furthestPositionMs: row.furthestPositionMs,
        watchedMs: row.watchedMs,
        completed: row.completed,
        clientTs: DateTime.parse(row.clientTs),
        rev: row.rev,
        unsent: unsent,
      );
}

/// What the last attempt to send came to.
enum SyncOutcome {
  /// Nothing was waiting.
  nothingToSend,
  sent,

  /// Kept for later: no network, or the server had a bad moment.
  kept,

  /// Kept, and waiting for the person: the server refused this account
  /// (403) - a guardian without the write S3-API-15 gives, or a child no
  /// longer theirs. A newer tally for the lesson tries again.
  refused,
}

class ProgressQueueState {
  const ProgressQueueState({this.tallies = const {}, this.last});

  final Map<String, LessonTally> tallies;
  final SyncOutcome? last;

  int get unsent => tallies.values.where((t) => t.unsent).length;

  LessonTally? of(String studentId, String contentItemId) =>
      tallies[LessonTally.keyOf(studentId, contentItemId)];
}

/// Watch progress, kept on the phone and sent when it can be.
///
/// Offline-first (CLAUDE.md): each tally lives in the person's local database
/// (`lesson_tallies`), and every change to one queues its packet on the
/// general outbox (S3-MOB-04) in the same transaction - kind
/// `learn.progress`, one entity per child and lesson, a newer tally replacing
/// an unsent older one. So a lesson watched on a bus with no signal is still
/// recorded when the phone next reaches the server, after a restart too, and
/// sign-out deletes both with the database: the next person to sign in on
/// this phone never sends somebody else's child's progress.
///
/// What the server sees is what S3-MOB-12's purpose-built queue sent: the
/// whole tally, under `progress:<child>:<lesson>:<rev>`.
final progressQueueProvider =
    AsyncNotifierProvider<ProgressQueue, ProgressQueueState>(ProgressQueue.new);

class ProgressQueue extends AsyncNotifier<ProgressQueueState> {
  SyncOutcome? _last;

  Outbox? get _outbox => ref.read(outboxProvider);

  @override
  Future<ProgressQueueState> build() async {
    // Rebuilt when the person changes: a new database, their own tallies.
    final outbox = ref.watch(outboxProvider);
    _last = null;
    if (outbox == null) return const ProgressQueueState();
    await _importLegacy(outbox);
    return _read(outbox);
  }

  /// S3-MOB-12 kept tallies in the key-value store. Moved into the database
  /// once, unsent ones queued, and the key removed.
  Future<void> _importLegacy(Outbox outbox) async {
    final store = ref.read(keyValueStoreProvider);
    final raw = await store.read(StoreKeys.learnProgress);
    if (raw == null) return;
    try {
      for (final row in jsonDecode(raw) as List<dynamic>) {
        final json = row as Map<String, dynamic>;
        final rev = json['r'] as int;
        final tally = LessonTallyRow(
          studentId: json['s'] as String,
          contentItemId: json['c'] as String,
          furthestPositionMs: json['f'] as int,
          watchedMs: json['w'] as int,
          completed: json['d'] as bool,
          clientTs: json['t'] as String,
          rev: rev,
        );
        if (rev != json['x']) {
          await recordTally(outbox, tally);
        } else {
          await outbox.db
              .into(outbox.db.lessonTallies)
              .insertOnConflictUpdate(tally);
        }
      }
    } on Object {
      // A corrupt entry costs the unsent tallies, not the app. The server
      // still has everything it accepted.
    }
    await store.delete(StoreKeys.learnProgress);
  }

  Future<ProgressQueueState> _read(Outbox outbox) async {
    final unsent = {
      for (final e in await outbox.db.select(outbox.db.outboxEntries).get())
        if (e.kind == LearnProgressHandler.kindName &&
            e.state != OutboxState.conflict)
          e.entity,
    };
    return ProgressQueueState(
      tallies: {
        for (final row in await outbox.db.allTallies())
          LessonTally.keyOf(
            row.studentId,
            row.contentItemId,
          ): LessonTally.fromRow(
            row,
            unsent: unsent.contains(
              LearnProgressHandler.entityOf(row.studentId, row.contentItemId),
            ),
          ),
      },
      last: _last,
    );
  }

  Future<void> _refresh(Outbox outbox) async {
    if (!ref.mounted) return;
    final next = await _read(outbox);
    if (ref.mounted) state = AsyncData(next);
  }

  /// Adds to the tally for one child and one lesson, and queues it.
  ///
  /// [positionMs] is where the player is; the tally keeps the furthest. A
  /// lesson once finished stays finished. It is sent with the next [flush]
  /// or the next sync, not at once: this is called every few seconds while a
  /// lesson plays.
  Future<void> record({
    required String studentId,
    required String contentItemId,
    required int positionMs,
    int watchedDeltaMs = 0,
    bool completed = false,
  }) async {
    await future;
    final outbox = _outbox;
    if (outbox == null) return;
    final before = await outbox.db.tallyOf(studentId, contentItemId);
    final furthest = math.max(before?.furthestPositionMs ?? 0, positionMs);
    final watched = (before?.watchedMs ?? 0) + math.max<int>(0, watchedDeltaMs);
    final done = (before?.completed ?? false) || completed;
    if (before != null &&
        before.furthestPositionMs == furthest &&
        before.watchedMs == watched &&
        before.completed == done) {
      return;
    }
    await recordTally(
      outbox,
      LessonTallyRow(
        studentId: studentId,
        contentItemId: contentItemId,
        furthestPositionMs: furthest,
        watchedMs: watched,
        completed: done,
        clientTs: clock.now().toUtc().toIso8601String(),
        rev: (before?.rev ?? 0) + 1,
      ),
    );
    await _refresh(outbox);
  }

  /// Sends whatever is waiting - on the general outbox, so whatever else is
  /// queued goes too. One send at a time: a second call while one is in
  /// flight joins it.
  Future<SyncOutcome> flush() async {
    await future;
    final outbox = _outbox;
    if (outbox == null) return SyncOutcome.nothingToSend;
    final before = (await _read(outbox)).unsent;
    // Through the sync controller, so a send that fails is tried again with
    // its backoff rather than waiting for the next lesson.
    await ref.read(syncControllerProvider.notifier).pushNow();
    final progress = [
      for (final e in await outbox.db.select(outbox.db.outboxEntries).get())
        if (e.kind == LearnProgressHandler.kindName) e,
    ];
    final refused = progress.any(
      (e) =>
          e.state == OutboxState.failed &&
          (e.lastError?.startsWith(SyncFailureKind.forbidden.name) ?? false),
    );
    final SyncOutcome outcome;
    if (refused) {
      outcome = SyncOutcome.refused;
    } else if (progress.any((e) => e.state != OutboxState.conflict)) {
      outcome = SyncOutcome.kept;
    } else if (before == 0) {
      outcome = SyncOutcome.nothingToSend;
    } else {
      outcome = SyncOutcome.sent;
    }
    _last = outcome;
    await _refresh(outbox);
    return outcome;
  }
}
