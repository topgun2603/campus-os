import 'dart:convert';
import 'dart:math' as math;

import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/auth_controller.dart';
import '../store.dart';
import 'learn_failure.dart';
import 'learn_gateway.dart';
import 'learn_models.dart';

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
    this.sentRev = 0,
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

  /// The [rev] the server last accepted. Equal means nothing to send.
  final int sentRev;

  String get key => keyOf(studentId, contentItemId);
  bool get unsent => rev != sentRev;
  String get idempotencyKey => 'progress:$studentId:$contentItemId:$rev';

  static String keyOf(String studentId, String contentItemId) =>
      '$studentId/$contentItemId';

  ProgressPacket toPacket() => ProgressPacket(
    studentId: studentId,
    contentItemId: contentItemId,
    furthestPositionMs: furthestPositionMs,
    watchedMs: watchedMs,
    completed: completed,
    clientTs: clientTs,
    idempotencyKey: idempotencyKey,
  );

  LessonTally copyWith({
    int? furthestPositionMs,
    int? watchedMs,
    bool? completed,
    DateTime? clientTs,
    int? rev,
    int? sentRev,
  }) => LessonTally(
    studentId: studentId,
    contentItemId: contentItemId,
    furthestPositionMs: furthestPositionMs ?? this.furthestPositionMs,
    watchedMs: watchedMs ?? this.watchedMs,
    completed: completed ?? this.completed,
    clientTs: clientTs ?? this.clientTs,
    rev: rev ?? this.rev,
    sentRev: sentRev ?? this.sentRev,
  );

  Map<String, Object?> toJson() => {
    's': studentId,
    'c': contentItemId,
    'f': furthestPositionMs,
    'w': watchedMs,
    'd': completed,
    't': clientTs.toUtc().toIso8601String(),
    'r': rev,
    'x': sentRev,
  };

  static LessonTally fromJson(Map<String, dynamic> json) => LessonTally(
    studentId: json['s'] as String,
    contentItemId: json['c'] as String,
    furthestPositionMs: json['f'] as int,
    watchedMs: json['w'] as int,
    completed: json['d'] as bool,
    clientTs: DateTime.parse(json['t'] as String),
    rev: json['r'] as int,
    sentRev: json['x'] as int,
  );
}

/// What the last attempt to send came to.
enum SyncOutcome {
  /// Nothing was waiting.
  nothingToSend,
  sent,

  /// Kept for later: no network, or the server had a bad moment.
  kept,

  /// Kept for later because the server refused this account: today a parent
  /// holds R on the LMS and the progress endpoint wants W (S3-API-15).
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
/// Offline-first (CLAUDE.md): the tallies live in the key-value store, so a
/// lesson watched on a bus with no signal is still recorded when the phone
/// next reaches the server - after a restart too. They belong to the person
/// and are removed on sign-out (StoreKeys.personal): the next person to sign
/// in on this phone must not send somebody else's child's progress.
///
/// A small purpose-built queue rather than the general outbox, which is
/// S3-MOB-04 and does not exist yet. Progress is the easy case for it - one
/// row per child per lesson, and every packet idempotent by construction -
/// so when the outbox arrives this can move onto it without changing what
/// the server sees.
final progressQueueProvider =
    AsyncNotifierProvider<ProgressQueue, ProgressQueueState>(ProgressQueue.new);

class ProgressQueue extends AsyncNotifier<ProgressQueueState> {
  /// The endpoint takes at most this many packets at once.
  static const batch = 500;

  Future<SyncOutcome>? _flushing;

  KeyValueStore get _store => ref.read(keyValueStoreProvider);

  @override
  Future<ProgressQueueState> build() async {
    // Sign-out removes the stored tallies (StoreKeys.personal); this drops
    // the ones held in memory, so the next person to sign in never sends the
    // last one's. Listened to rather than watched: a rebuild would replace
    // this notifier under a lesson that is writing to it.
    ref.listen(authControllerProvider.select((s) => s.value != null), (
      wasSignedIn,
      isSignedIn,
    ) {
      if (wasSignedIn == true && !isSignedIn) {
        state = const AsyncData(ProgressQueueState());
      }
    });
    return ProgressQueueState(
      tallies: _decode(await _store.read(StoreKeys.learnProgress)),
    );
  }

  static Map<String, LessonTally> _decode(String? raw) {
    if (raw == null || raw.isEmpty) return {};
    try {
      final list = jsonDecode(raw) as List<dynamic>;
      final tallies = [
        for (final row in list)
          LessonTally.fromJson(row as Map<String, dynamic>),
      ];
      return {for (final t in tallies) t.key: t};
    } on Object {
      // A corrupt entry costs the unsent tallies, not the app. The server
      // still has everything it accepted.
      return {};
    }
  }

  Future<void> _save(ProgressQueueState next) async {
    state = AsyncData(next);
    await _store.write(
      StoreKeys.learnProgress,
      jsonEncode([for (final t in next.tallies.values) t.toJson()]),
    );
  }

  /// Adds to the tally for one child and one lesson.
  ///
  /// [positionMs] is where the player is; the tally keeps the furthest. A
  /// lesson once finished stays finished.
  Future<void> record({
    required String studentId,
    required String contentItemId,
    required int positionMs,
    int watchedDeltaMs = 0,
    bool completed = false,
  }) async {
    final current = await future;
    final key = LessonTally.keyOf(studentId, contentItemId);
    final before = current.tallies[key];
    final furthest = math.max(before?.furthestPositionMs ?? 0, positionMs);
    final watched = (before?.watchedMs ?? 0) + math.max<int>(0, watchedDeltaMs);
    final done = (before?.completed ?? false) || completed;
    if (before != null &&
        before.furthestPositionMs == furthest &&
        before.watchedMs == watched &&
        before.completed == done) {
      return;
    }
    final tally = LessonTally(
      studentId: studentId,
      contentItemId: contentItemId,
      furthestPositionMs: furthest,
      watchedMs: watched,
      completed: done,
      clientTs: clock.now(),
      rev: (before?.rev ?? 0) + 1,
      sentRev: before?.sentRev ?? 0,
    );
    await _save(
      ProgressQueueState(
        tallies: {...current.tallies, key: tally},
        last: current.last,
      ),
    );
  }

  /// Sends whatever is unsent. One send at a time: a second call while one is
  /// in flight waits for it rather than sending the same packets twice.
  Future<SyncOutcome> flush() =>
      _flushing ??= _flush().whenComplete(() => _flushing = null);

  Future<SyncOutcome> _flush() async {
    final current = await future;
    final sending = current.tallies.values
        .where((t) => t.unsent)
        .take(batch)
        .toList();
    if (sending.isEmpty) return _finish(SyncOutcome.nothingToSend);

    final List<StoredProgress> stored;
    try {
      stored = await ref.read(learnGatewayProvider).syncProgress([
        for (final t in sending) t.toPacket(),
      ]);
    } on LearnFailure catch (failure) {
      return _finish(switch (failure.kind) {
        LearnFailureKind.forbidden => SyncOutcome.refused,
        _ => SyncOutcome.kept,
      });
    }

    // Recorded while the request was out: those tallies moved on and are
    // still unsent. The rest are marked sent at the rev that went.
    final now = (await future).tallies;
    final next = {...now};
    for (final sent in sending) {
      final tally = now[sent.key];
      if (tally == null) continue;
      next[sent.key] = tally.copyWith(
        sentRev: tally.rev == sent.rev ? sent.rev : tally.sentRev,
      );
    }
    // The server's numbers can be higher than ours - another phone, or a
    // tally this phone lost. Taking them keeps the next packet from being one
    // the server would only clamp back up.
    for (final row in stored) {
      final key = LessonTally.keyOf(row.studentId, row.contentItemId);
      final tally = next[key];
      if (tally == null) continue;
      next[key] = tally.copyWith(
        furthestPositionMs: math.max(
          tally.furthestPositionMs,
          row.furthestPositionMs,
        ),
        watchedMs: math.max(tally.watchedMs, row.watchedMs),
        completed: tally.completed || row.completed,
      );
    }
    await _save(ProgressQueueState(tallies: next, last: SyncOutcome.sent));
    return SyncOutcome.sent;
  }

  Future<SyncOutcome> _finish(SyncOutcome outcome) async {
    final current = await future;
    state = AsyncData(
      ProgressQueueState(tallies: current.tallies, last: outcome),
    );
    return outcome;
  }
}
