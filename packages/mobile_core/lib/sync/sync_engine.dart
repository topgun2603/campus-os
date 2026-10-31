import 'dart:math' as math;

import 'package:clock/clock.dart';
import 'package:drift/drift.dart';

import 'feed.dart';
import 'local_database.dart';
import 'sync_failure.dart';
import 'synced_tables.dart';

/// How one table's pull went.
class TablePull {
  const TablePull({
    required this.feed,
    this.pages = 0,
    this.changes = 0,
    this.current = false,
    this.denied = false,
    this.failure,
  });

  final String feed;
  final int pages;
  final int changes;

  /// The last page said `hasMore: false`: the table is up to date.
  final bool current;

  /// 403: the table was dropped.
  final bool denied;
  final SyncFailure? failure;
}

/// How one pull of every table went.
class PullResult {
  const PullResult(this.tables, {this.failure});

  final List<TablePull> tables;

  /// The failure that decides what happens next: the run stopped on it, or a
  /// table failed on it and the rest carried on. Null when every table is
  /// either current or denied.
  final SyncFailure? failure;

  /// Every table got to the end of its feed (or was denied).
  bool get complete =>
      failure == null && tables.every((t) => t.current || t.denied);

  /// A table stopped only because it used its page budget. Pull again soon.
  bool get more => failure == null && !complete;
}

/// The pull half of the sync (ADR 0011): asks each table's feed for what
/// changed since its cursor, and applies it.
///
/// What it promises:
///
/// - **A page is applied whole or not at all.** Its changes, the new cursor
///   and the table's epoch are written in one transaction. The app can be
///   killed at any point and the next pull resumes from the last page that
///   committed; a page that was fetched and not committed is fetched again,
///   which is safe because applying a page twice leaves what applying it once
///   did (upserts replace, deletes of the absent do nothing).
/// - **The cursor is the server's, untouched.** `next` is stored and sent
///   back exactly; even an empty page moves it.
/// - **Leaving reach removes rows.** Tombstones (`delete`, `evict`) remove
///   them as they come; a `reset` starts an epoch and the end of the restart
///   deletes everything not sent again (see [LocalDatabase]).
/// - **One pull at a time.** A second [pull] while one runs joins it.
/// - **Weak signal is expected.** Pages shrink after a timeout and grow back
///   after quick answers; each page commits on its own, so a connection that
///   drops every thirty seconds still makes progress.
///
/// Errors, per table:
///
/// - 400: the cursor is no good any more. Forget it and ask again without
///   one, which the server answers with `reset: true` - a restart, not a loss.
/// - 403: this person may not read the table. Delete its rows (they are no
///   longer theirs to hold), mark it denied, carry on with the other tables.
///   It is asked again next time, since a grant can come back.
/// - 401: the session is gone. Stop.
/// - No network, or a timeout: stop the run; nothing else will get through.
/// - 5xx, 429, or a page that would not parse: record it on the table, carry
///   on with the others, and let the caller back off.
class SyncEngine {
  SyncEngine({
    required this.db,
    required this.feed,
    this.tables = syncedTables,
    this.maxPageSize = 200,
    this.minPageSize = 25,
    this.pageBudget = 50,
    this.slowPage = const Duration(seconds: 4),
  }) : _pageSize = maxPageSize;

  final LocalDatabase db;
  final FeedGateway feed;
  final List<SyncedTable> tables;

  /// The feed's default. Its own maximum is 1000; a phone on 3G does better
  /// with a page that arrives than with one that would have been bigger.
  final int maxPageSize;
  final int minPageSize;

  /// Pages per table per pull. A first sync of a big school stops after this
  /// many and reports [PullResult.more], so the outbox gets a turn in between
  /// rather than waiting behind ten thousand attendance marks.
  final int pageBudget;

  /// A page slower than this does not grow the next one.
  final Duration slowPage;

  int _pageSize;

  /// What the next page will ask for. Visible for the debug screen and tests.
  int get pageSize => _pageSize;

  Future<PullResult>? _running;

  /// Pulls every table. Throws nothing: what went wrong is in the result and
  /// on each table's [SyncStates] row.
  Future<PullResult> pull() =>
      _running ??= _pull().whenComplete(() => _running = null);

  Future<PullResult> _pull() async {
    final done = <TablePull>[];
    SyncFailure? worst;
    for (final table in tables) {
      TablePull result;
      try {
        result = await _pullTable(table);
      } on Object catch (error) {
        // The database itself failed - closed under us by a sign-out, or a
        // disk that is full. Whatever it was, the page did not commit.
        result = TablePull(
          feed: table.feed,
          failure: SyncFailure(SyncFailureKind.server, cause: error),
        );
      }
      done.add(result);
      final failure = result.failure;
      if (failure == null) continue;
      worst = _worse(worst, failure);
      if (failure.unreachable || failure.kind == SyncFailureKind.unauthorized) {
        break;
      }
    }
    return PullResult(done, failure: worst);
  }

  /// The failure that should decide the retry: the one that stops everything
  /// beats one that only cost a table.
  static SyncFailure _worse(SyncFailure? a, SyncFailure b) => worse(a, b)!;

  /// The worse of two failures, either of which may be null.
  static SyncFailure? worse(SyncFailure? a, SyncFailure? b) {
    if (a == null) return b;
    if (b == null) return a;
    int rank(SyncFailure f) => switch (f.kind) {
      SyncFailureKind.unauthorized => 3,
      SyncFailureKind.offline || SyncFailureKind.timeout => 2,
      SyncFailureKind.throttled => 1,
      _ => 0,
    };
    return rank(b) > rank(a) ? b : a;
  }

  Future<TablePull> _pullTable(SyncedTable table) async {
    var pages = 0;
    var changes = 0;
    var retriedCursor = false;
    while (pages < pageBudget) {
      final state = await db.syncStateOf(table.feed);
      final FeedPage page;
      final watch = Stopwatch()..start();
      try {
        page = await feed.page(
          table.feed,
          since: state?.cursor,
          limit: _pageSize,
        );
      } on SyncFailure catch (failure) {
        if (failure.kind == SyncFailureKind.timeout) {
          _pageSize = math.max(minPageSize, _pageSize ~/ 2);
        }
        if (failure.kind == SyncFailureKind.badRequest &&
            state?.cursor != null &&
            !retriedCursor) {
          // A cursor the feed no longer takes. Start the table over; the
          // rows stay until the restart says which have gone.
          retriedCursor = true;
          await db.forgetCursor(table.feed, failure.summary);
          continue;
        }
        if (failure.kind == SyncFailureKind.forbidden) {
          await db.transaction(() async {
            await table.clear(db);
            await db.markDenied(table.feed);
          });
          return TablePull(feed: table.feed, pages: pages, denied: true);
        }
        await db.recordError(table.feed, failure.summary);
        return TablePull(
          feed: table.feed,
          pages: pages,
          changes: changes,
          failure: failure,
        );
      }
      watch.stop();
      if (watch.elapsed < slowPage) {
        _pageSize = math.min(maxPageSize, _pageSize * 2);
      }

      try {
        await _apply(table, page);
      } on SyncFailure catch (failure) {
        // A row that would not read: the page is rolled back and asked for
        // again later. Nothing of it was kept, so nothing is half-applied.
        await db.recordError(table.feed, failure.summary);
        return TablePull(
          feed: table.feed,
          pages: pages,
          changes: changes,
          failure: failure,
        );
      }
      pages++;
      changes += page.changes.length;
      if (!page.hasMore) {
        return TablePull(
          feed: table.feed,
          pages: pages,
          changes: changes,
          current: true,
        );
      }
    }
    return TablePull(feed: table.feed, pages: pages, changes: changes);
  }

  /// One page, in one transaction: the changes, then the end of a restart if
  /// this page ends one, then the cursor.
  Future<void> _apply(SyncedTable table, FeedPage page) =>
      db.transaction(() async {
        final state = await db.syncStateOf(table.feed);
        var epoch = state?.epoch ?? 0;
        var resetting = state?.resetting ?? false;
        if (page.reset) {
          epoch++;
          resetting = true;
        }
        await table.apply(db, page.changes, epoch);
        final now = clock.now();
        if (resetting && !page.hasMore) {
          await table.deleteStale(db, epoch);
          resetting = false;
        }
        await db
            .into(db.syncStates)
            .insertOnConflictUpdate(
              SyncStatesCompanion(
                feed: Value(table.feed),
                cursor: Value(page.next),
                epoch: Value(epoch),
                resetting: Value(resetting),
                denied: const Value(false),
                lastPulledAt: Value(now),
                currentAt: page.hasMore ? const Value.absent() : Value(now),
                lastError: const Value(null),
              ),
            );
      });
}

/// The engine's bookkeeping on [SyncStates].
extension SyncStateStore on LocalDatabase {
  Future<SyncStateRow?> syncStateOf(String feed) =>
      (select(syncStates)..where((s) => s.feed.equals(feed))).getSingleOrNull();

  Stream<List<SyncStateRow>> watchSyncStates() => (select(
    syncStates,
  )..orderBy([(s) => OrderingTerm(expression: s.feed)])).watch();

  Future<void> recordError(String feed, String error) =>
      into(syncStates).insertOnConflictUpdate(
        SyncStatesCompanion(feed: Value(feed), lastError: Value(error)),
      );

  /// The next pull asks without a cursor and gets a restart. The epoch and
  /// the rows stay: the restart decides which rows have gone.
  Future<void> forgetCursor(String feed, String why) =>
      into(syncStates).insertOnConflictUpdate(
        SyncStatesCompanion(
          feed: Value(feed),
          cursor: const Value(null),
          lastError: Value(why),
        ),
      );

  Future<void> markDenied(String feed) =>
      into(syncStates).insertOnConflictUpdate(
        SyncStatesCompanion(
          feed: Value(feed),
          cursor: const Value(null),
          resetting: const Value(false),
          denied: const Value(true),
          lastError: const Value('forbidden (403)'),
        ),
      );
}
