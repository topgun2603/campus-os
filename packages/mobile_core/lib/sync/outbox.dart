import 'dart:convert';
import 'dart:math' as math;

import 'package:clock/clock.dart';
import 'package:drift/drift.dart';

import 'local_database.dart';
import 'sync_failure.dart';

/// What the server made of one entry.
enum OutboxVerdict {
  /// Taken (created, updated, or a replay of something it already had).
  accepted,

  /// Taken, but the server kept something else (an attendance mark a higher
  /// source already set). The server's version stands; the person is told.
  conflict,

  /// Not taken, and asking again will not change that.
  rejected,
}

class OutboxOutcome {
  const OutboxOutcome._(this.verdict, [this.reason]);

  static const accepted = OutboxOutcome._(OutboxVerdict.accepted);
  const OutboxOutcome.conflict(String reason)
    : this._(OutboxVerdict.conflict, reason);
  const OutboxOutcome.rejected(String reason)
    : this._(OutboxVerdict.rejected, reason);

  final OutboxVerdict verdict;
  final String? reason;
}

/// Sends one kind of entry. One per endpoint; see outbox_handlers.dart.
abstract class OutboxHandler {
  const OutboxHandler();

  /// The [OutboxEntries.kind] this sends.
  String get kind;

  /// Groups ready entries into requests. Every entry handed in is for a
  /// different entity. The default is one request per entry.
  List<List<OutboxEntry>> batches(List<OutboxEntry> entries) => [
    for (final e in entries) [e],
  ];

  /// Sends one request. Returns one outcome per entry, in order. Throws
  /// [SyncFailure] - and only that - when the request as a whole failed.
  ///
  /// [db] is for what the answer teaches the phone (the progress handler
  /// keeps the server's higher numbers); the outbox itself does the rest.
  Future<List<OutboxOutcome>> send(List<OutboxEntry> batch, LocalDatabase db);
}

/// How one flush went.
class FlushResult {
  const FlushResult({
    this.accepted = 0,
    this.conflicts = 0,
    this.failed = 0,
    this.failure,
  });

  final int accepted;
  final int conflicts;

  /// Entries that became failed during this flush.
  final int failed;

  /// Why the flush stopped early - offline, signed out, the server unwell.
  /// What was not sent is still pending.
  final SyncFailure? failure;
}

/// What the screens show for one thing that was changed on the phone.
enum OutboxEntityStatus {
  /// Nothing waiting: what the screen shows is the server's.
  none,

  /// Waiting to be sent - "will send when online", a clock on a chat bubble.
  queued,

  /// In a request right now.
  sending,

  /// Needs the person: it was refused, or kept failing.
  failed,

  /// Taken, but the server kept something else; tell the person once.
  conflict,
}

/// Counts for a badge or a banner.
class OutboxSummary {
  const OutboxSummary({
    this.queued = 0,
    this.failed = 0,
    this.conflicts = 0,
    this.oldestQueuedAt,
  });

  /// Pending or sending.
  final int queued;
  final int failed;
  final int conflicts;
  final DateTime? oldestQueuedAt;

  bool get isEmpty => queued == 0 && failed == 0 && conflicts == 0;
  int get needsAttention => failed + conflicts;
}

/// Every change the apps make goes through here (S3-MOB-04, CLAUDE.md's
/// "offline-first mobile"): an attendance mark, a chat message, a lesson's
/// progress. One queue, in the person's local database.
///
/// The rules, and why:
///
/// - **An idempotency key per change, minted on the phone when the change is
///   made**, and sent unchanged on every retry. The server recognises a replay
///   by it (or by the change's natural key) and does nothing twice - so
///   sending again after a lost reply is always safe, and the outbox never has
///   to guess whether something landed.
/// - **The client's timestamp is recorded when the change is made**, not when
///   it is sent, and sent unchanged. The server keeps it as what the device
///   claimed and orders nothing by it.
/// - **Per entity, in order, one at a time.** Only the oldest unsent entry of
///   each entity is ever eligible; a later one waits until the earlier is
///   accepted or the person discards it. Different entities go together.
/// - **Server wins.** The outbox never writes the mirrors. What a screen shows
///   is the server's row with any queued change drawn over it; once the change
///   is accepted the next pull brings the server's row, whatever the server
///   made of it. When the server kept something other than what was sent, the
///   entry is kept as a [OutboxState.conflict] so the person is told.
/// - **Poison surfaces.** A 4xx is not retried: the entry becomes failed and
///   waits for the person (retry or discard). Server failures (5xx, 429,
///   unreadable answers) are retried with the sync's backoff and become
///   failed after [maxServerAttempts]. Being offline never counts.
/// - **It survives restarts and dies with the session**: it is a table in the
///   person's database, which sign-out deletes.
class Outbox {
  Outbox(
    this.db, {
    required List<OutboxHandler> handlers,
    this.maxServerAttempts = 8,
    this.onEnqueued,
  }) : handlers = {for (final h in handlers) h.kind: h};

  final LocalDatabase db;
  final Map<String, OutboxHandler> handlers;
  final int maxServerAttempts;

  /// Called after [enqueue] with `push: true` - the sync controller sends at
  /// once.
  final void Function()? onEnqueued;

  Future<FlushResult>? _flushing;

  /// Entries left `sending` by an app that died go back to pending, once per
  /// database (not per Outbox: two outboxes on one database must not reset
  /// each other's requests in flight).
  static final _recovered = Expando<bool>('outbox.recovered');

  /// Queues a change.
  ///
  /// [entity] is what it changes; see the handlers for each kind's. With
  /// [supersede], an entry for the same kind and entity that has not gone yet
  /// (pending, or failed) is replaced rather than queued behind - a register
  /// mark changed again before it was sent, a lesson watched further. One in
  /// a request right now is never touched: the new one queues behind it.
  ///
  /// [push] asks for a send now. Off for changes made many times a minute
  /// (watch progress), which go with the next send.
  Future<OutboxEntry> enqueue({
    required String kind,
    required String entity,
    required Map<String, Object?> payload,
    String? idempotencyKey,
    DateTime? at,
    bool supersede = false,
    bool push = true,
  }) async {
    if (!handlers.containsKey(kind)) {
      throw ArgumentError.value(kind, 'kind', 'no handler sends this kind');
    }
    final now = clock.now();
    final key = idempotencyKey ?? '$kind:${newIdempotencyKey()}';
    final clientTs = (at ?? now).toUtc().toIso8601String();
    final body = jsonEncode(payload);
    final entry = await db.transaction(() async {
      if (supersede) {
        final waiting =
            await (db.select(db.outboxEntries)
                  ..where(
                    (o) =>
                        o.kind.equals(kind) &
                        o.entity.equals(entity) &
                        o.state.isInValues([
                          OutboxState.pending,
                          OutboxState.failed,
                        ]),
                  )
                  ..orderBy([
                    (o) =>
                        OrderingTerm(expression: o.id, mode: OrderingMode.desc),
                  ])
                  ..limit(1))
                .getSingleOrNull();
        final latest = await _latestFor(entity);
        // Only the last one for the entity: replacing an earlier one would
        // move this change in front of one made after it.
        if (waiting != null && latest?.id == waiting.id) {
          await (db.update(
            db.outboxEntries,
          )..where((o) => o.id.equals(waiting.id))).write(
            OutboxEntriesCompanion(
              idempotencyKey: Value(key),
              payload: Value(body),
              clientTs: Value(clientTs),
              updatedAt: Value(now),
              state: const Value(OutboxState.pending),
              attempts: const Value(0),
              lastError: const Value(null),
            ),
          );
          return (db.select(
            db.outboxEntries,
          )..where((o) => o.id.equals(waiting.id))).getSingle();
        }
      }
      return db
          .into(db.outboxEntries)
          .insertReturning(
            OutboxEntriesCompanion.insert(
              kind: kind,
              entity: entity,
              idempotencyKey: key,
              payload: body,
              clientTs: clientTs,
              createdAt: now,
              updatedAt: now,
              state: OutboxState.pending,
            ),
          );
    });
    if (push) onEnqueued?.call();
    return entry;
  }

  Future<OutboxEntry?> _latestFor(String entity) =>
      (db.select(db.outboxEntries)
            ..where(
              (o) =>
                  o.entity.equals(entity) &
                  o.state.equalsValue(OutboxState.conflict).not(),
            )
            ..orderBy([
              (o) => OrderingTerm(expression: o.id, mode: OrderingMode.desc),
            ])
            ..limit(1))
          .getSingleOrNull();

  /// Sends what is ready. One flush at a time; a second call joins the first.
  Future<FlushResult> flush() =>
      _flushing ??= _flush().whenComplete(() => _flushing = null);

  Future<FlushResult> _flush() async {
    if (_recovered[db] != true) {
      await (db.update(
        db.outboxEntries,
      )..where((o) => o.state.equalsValue(OutboxState.sending))).write(
        const OutboxEntriesCompanion(state: Value(OutboxState.pending)),
      );
      _recovered[db] = true;
    }
    var accepted = 0;
    var conflicts = 0;
    var failed = 0;
    FlushResult result({SyncFailure? failure}) => FlushResult(
      accepted: accepted,
      conflicts: conflicts,
      failed: failed,
      failure: failure,
    );

    // Each round sends the head of every entity; what was behind an accepted
    // head is the head of the next round. Bounded, so a server that accepts
    // everything instantly still cannot keep this loop going forever.
    for (var round = 0; round < 100; round++) {
      final heads = await _claimHeads();
      if (heads.isEmpty) break;
      final requests = <List<OutboxEntry>>[];
      final byKind = <String, List<OutboxEntry>>{};
      for (final e in heads) {
        if (e.solo) {
          requests.add([e]);
        } else {
          (byKind[e.kind] ??= []).add(e);
        }
      }
      byKind.forEach((kind, entries) {
        requests.addAll(handlers[kind]!.batches(entries));
      });

      for (var i = 0; i < requests.length; i++) {
        final batch = requests[i];
        final handler = handlers[batch.first.kind]!;
        List<OutboxOutcome> outcomes;
        try {
          outcomes = await handler.send(batch, db);
          if (outcomes.length != batch.length) {
            throw SyncFailure(
              SyncFailureKind.server,
              cause: StateError(
                '${outcomes.length} outcomes for ${batch.length}',
              ),
            );
          }
        } on Object catch (error) {
          final failure = SyncFailure.of(error);
          final rest = [for (final b in requests.skip(i + 1)) ...b];
          if (failure.unreachable ||
              failure.kind == SyncFailureKind.unauthorized) {
            await _release([...batch, ...rest]);
            return result(failure: failure);
          }
          if (failure.transient) {
            failed += await _serverFailed(batch, failure);
            await _release(rest);
            return result(failure: failure);
          }
          // Refused for good. One entry: it is the one. Several: the server
          // refuses some batches whole (a register naming a child outside
          // this teacher's classes), so send each on its own to find out.
          if (batch.length == 1) {
            await _setState(batch, OutboxState.failed, failure.summary);
            failed++;
          } else {
            await (db.update(
              db.outboxEntries,
            )..where((o) => o.id.isIn([for (final e in batch) e.id]))).write(
              OutboxEntriesCompanion(
                state: const Value(OutboxState.pending),
                solo: const Value(true),
                updatedAt: Value(clock.now()),
              ),
            );
          }
          continue;
        }

        for (var j = 0; j < batch.length; j++) {
          final entry = batch[j];
          final outcome = outcomes[j];
          switch (outcome.verdict) {
            case OutboxVerdict.accepted:
              await (db.delete(
                db.outboxEntries,
              )..where((o) => o.id.equals(entry.id))).go();
              accepted++;
            case OutboxVerdict.conflict:
              await _setState([entry], OutboxState.conflict, outcome.reason);
              conflicts++;
            case OutboxVerdict.rejected:
              await _setState([entry], OutboxState.failed, outcome.reason);
              failed++;
          }
        }
      }
    }
    return result();
  }

  /// The oldest unsent entry of every entity that has nothing ahead of it,
  /// marked sending in the same transaction - so an [enqueue] with supersede
  /// either changed it before it was read or queues behind it.
  Future<List<OutboxEntry>> _claimHeads() => db.transaction(() async {
    final kinds = handlers.keys.toList();
    final rows = await db
        .customSelect(
          'SELECT o.* FROM outbox o '
          "WHERE o.state = 'pending' "
          'AND o.kind IN (${List.filled(kinds.length, '?').join(', ')}) '
          'AND NOT EXISTS (SELECT 1 FROM outbox p '
          'WHERE p.entity = o.entity AND p.id < o.id '
          "AND p.state IN ('pending', 'sending', 'failed')) "
          'ORDER BY o.id LIMIT 1000',
          variables: [for (final k in kinds) Variable<String>(k)],
          readsFrom: {db.outboxEntries},
        )
        .get();
    final heads = [for (final r in rows) db.outboxEntries.map(r.data)];
    if (heads.isNotEmpty) {
      await _setState(heads, OutboxState.sending, null, keepError: true);
    }
    return heads;
  });

  Future<void> _release(List<OutboxEntry> entries) async {
    if (entries.isEmpty) return;
    await _setState(entries, OutboxState.pending, null, keepError: true);
  }

  /// A 5xx, a 429, or an answer that would not read: counts against the
  /// entries, and those that have had enough become failed.
  Future<int> _serverFailed(
    List<OutboxEntry> batch,
    SyncFailure failure,
  ) async {
    var gaveUp = 0;
    for (final e in batch) {
      final attempts = e.attempts + 1;
      final done = attempts >= maxServerAttempts;
      if (done) gaveUp++;
      await (db.update(
        db.outboxEntries,
      )..where((o) => o.id.equals(e.id))).write(
        OutboxEntriesCompanion(
          attempts: Value(attempts),
          state: Value(done ? OutboxState.failed : OutboxState.pending),
          lastError: Value(failure.summary),
          updatedAt: Value(clock.now()),
        ),
      );
    }
    return gaveUp;
  }

  Future<void> _setState(
    List<OutboxEntry> entries,
    OutboxState state,
    String? error, {
    bool keepError = false,
  }) =>
      (db.update(
        db.outboxEntries,
      )..where((o) => o.id.isIn([for (final e in entries) e.id]))).write(
        OutboxEntriesCompanion(
          state: Value(state),
          lastError: keepError ? const Value.absent() : Value(error),
          updatedAt: Value(clock.now()),
        ),
      );

  /// A failed entry, back in the queue: the person tapped "try again".
  Future<void> retry(int id) =>
      (db.update(db.outboxEntries)..where(
            (o) => o.id.equals(id) & o.state.equalsValue(OutboxState.failed),
          ))
          .write(
            OutboxEntriesCompanion(
              state: const Value(OutboxState.pending),
              attempts: const Value(0),
              solo: const Value(true),
              updatedAt: Value(clock.now()),
            ),
          );

  /// Throws away a change that has not been accepted: the person chose to.
  /// Whatever waited behind it goes next.
  Future<void> discard(int id) =>
      (db.delete(db.outboxEntries)..where(
            (o) =>
                o.id.equals(id) &
                o.state.isInValues([OutboxState.pending, OutboxState.failed]),
          ))
          .go();

  /// The person has seen that the server kept its own version.
  Future<void> dismiss(int id) =>
      (db.delete(db.outboxEntries)..where(
            (o) => o.id.equals(id) & o.state.equalsValue(OutboxState.conflict),
          ))
          .go();

  Stream<OutboxSummary> watchSummary() => db
      .customSelect(
        'SELECT state, COUNT(*) AS n, MIN(created_at) AS oldest '
        'FROM outbox GROUP BY state',
        readsFrom: {db.outboxEntries},
      )
      .watch()
      .map((rows) {
        var queued = 0, failed = 0, conflicts = 0;
        DateTime? oldest;
        for (final r in rows) {
          final n = r.read<int>('n');
          switch (r.read<String>('state')) {
            case 'pending' || 'sending':
              queued += n;
              final at = r.readNullable<DateTime>('oldest');
              if (at != null && (oldest == null || at.isBefore(oldest))) {
                oldest = at;
              }
            case 'failed':
              failed += n;
            case 'conflict':
              conflicts += n;
          }
        }
        return OutboxSummary(
          queued: queued,
          failed: failed,
          conflicts: conflicts,
          oldestQueuedAt: oldest,
        );
      });

  /// The worst state of anything waiting for [entity].
  Stream<OutboxEntityStatus> watchEntity(String entity) =>
      (db.select(
        db.outboxEntries,
      )..where((o) => o.entity.equals(entity))).watch().map((rows) {
        final states = {for (final r in rows) r.state};
        if (states.contains(OutboxState.failed)) {
          return OutboxEntityStatus.failed;
        }
        if (states.contains(OutboxState.conflict)) {
          return OutboxEntityStatus.conflict;
        }
        if (states.contains(OutboxState.sending)) {
          return OutboxEntityStatus.sending;
        }
        if (states.contains(OutboxState.pending)) {
          return OutboxEntityStatus.queued;
        }
        return OutboxEntityStatus.none;
      });

  /// Everything not yet accepted, oldest first, optionally of one [kind]: what
  /// a screen draws over the server's rows (a register's unsent marks, a
  /// thread's unsent messages). Read [OutboxEntry.payload] as JSON.
  Stream<List<OutboxEntry>> watchUnsent({String? kind}) {
    final q = db.select(db.outboxEntries)
      ..where(
        (o) => o.state.isInValues([
          OutboxState.pending,
          OutboxState.sending,
          OutboxState.failed,
        ]),
      );
    if (kind != null) q.where((o) => o.kind.equals(kind));
    q.orderBy([(o) => OrderingTerm(expression: o.id)]);
    return q.watch();
  }

  /// Failed and conflicting entries: the person's to look at.
  Stream<List<OutboxEntry>> watchAttention() =>
      (db.select(db.outboxEntries)
            ..where(
              (o) => o.state.isInValues([
                OutboxState.failed,
                OutboxState.conflict,
              ]),
            )
            ..orderBy([(o) => OrderingTerm(expression: o.id)]))
          .watch();
}

final _random = math.Random.secure();

/// A random (version 4) UUID, from the platform's secure generator. The
/// default idempotency key: unique per change, so two changes are never
/// mistaken for a replay of one.
String newIdempotencyKey() {
  final b = List<int>.generate(16, (_) => _random.nextInt(256));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  String hex(int from, int to) => [
    for (final x in b.sublist(from, to)) x.toRadixString(16).padLeft(2, '0'),
  ].join();
  return '${hex(0, 4)}-${hex(4, 6)}-${hex(6, 8)}-${hex(8, 10)}-${hex(10, 16)}';
}
