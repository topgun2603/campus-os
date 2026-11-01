import 'dart:async';
import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:drift/drift.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show ProviderOrFamily;

import 'local_database.dart';
import 'sync_providers.dart';

// Reading the phone's own copy first (S3-MOB-27). The screens that used to
// ask the API now watch a mirror of the change feed; the feed refreshes the
// mirror in the background (SyncController) and the screen redraws when it
// lands. See apps/mobile/docs/sync.md, "Screens read the mirror".

/// The feeds the mirrors fill, by the path segment under `/v1/sync/`.
const timetableFeed = 'timetable-entries';
const examResultsFeed = 'exam-results';
const contentItemsFeed = 'content-items';
const contentProgressFeed = 'content-progress';
const chatChannelsFeed = 'chat-channels';
const chatMessagesFeed = 'chat-messages';

/// Where one or more feeds stand on this phone, for a screen's states.
class FeedCondition {
  const FeedCondition({
    this.denied = false,
    this.current = false,
    this.offline = false,
    this.failed = false,
    this.resetting = false,
    this.savedAt,
  });

  /// The server said 403 for this feed: the school has not shared it with
  /// this login.
  final bool denied;

  /// The feed has reached its end at least once, so an empty mirror is empty
  /// and not "still arriving".
  final bool current;

  /// The last sync never reached the server.
  final bool offline;

  /// The last page of this feed failed for a reason other than the network.
  final bool failed;

  /// A restart is under way: the mirror still holds the rows of before, and
  /// the end of the restart deletes whichever the server did not send again.
  /// Until then a row's absence from a screen proves nothing.
  final bool resetting;

  /// When the feed was last current.
  final DateTime? savedAt;

  /// Current, and not part-way through a restart: what the mirror holds is
  /// the whole of what the server would send.
  bool get settled => current && !resetting;

  /// The data on screen is older than the server's: offline, or the last
  /// refresh failed. The screen says when it was last updated.
  bool get stale => offline || failed;
}

/// A feed or several, joined with commas: a family key that is equal when the
/// feeds are.
String feedKey(Iterable<String> feeds) => (feeds.toList()..sort()).join(',');

/// The condition of the feeds in [key] (see [feedKey]): denied if any is,
/// current when all are, as old as the oldest.
final feedConditionProvider = Provider.autoDispose
    .family<FeedCondition, String>((ref, key) {
      final feeds = key.split(',');
      final status = ref.watch(syncControllerProvider);
      final rows = ref.watch(syncStatesProvider).value ?? const [];
      final mine = [
        for (final f in feeds) rows.where((r) => r.feed == f).firstOrNull,
      ];
      DateTime? oldest;
      var allSaved = true;
      for (final r in mine) {
        final at = r?.currentAt ?? r?.lastPulledAt;
        if (at == null) {
          allSaved = false;
        } else if (oldest == null || at.isBefore(oldest)) {
          oldest = at;
        }
      }
      return FeedCondition(
        denied: mine.any((r) => r?.denied ?? false),
        current: mine.every((r) => r?.currentAt != null),
        offline: status.offline,
        failed:
            mine.any((r) => r?.lastError != null && !(r?.denied ?? false)) &&
            !status.running,
        resetting: mine.any((r) => r?.resetting ?? false),
        savedAt: allSaved ? oldest : null,
      );
    });

/// Why a screen has nothing to show from the mirror.
enum MirrorMiss {
  /// 403: not shared with this login.
  denied,

  /// Nothing held, and the phone cannot reach the server.
  offline,

  /// Nothing held, and the feed is failing.
  failed,
}

/// The condition of [feeds], read from the database now. [offline] is the
/// sync controller's word, which the database does not hold.
Future<FeedCondition> feedConditionOf(
  LocalDatabase db,
  List<String> feeds, {
  required bool offline,
}) async {
  final rows = await (db.select(
    db.syncStates,
  )..where((s) => s.feed.isIn(feeds))).get();
  final mine = [
    for (final f in feeds) rows.where((r) => r.feed == f).firstOrNull,
  ];
  DateTime? oldest;
  var allSaved = true;
  for (final r in mine) {
    final at = r?.currentAt ?? r?.lastPulledAt;
    if (at == null) {
      allSaved = false;
    } else if (oldest == null || at.isBefore(oldest)) {
      oldest = at;
    }
  }
  return FeedCondition(
    denied: mine.any((r) => r?.denied ?? false),
    current: mine.every((r) => r?.currentAt != null),
    offline: offline,
    failed: mine.any((r) => r?.lastError != null && !(r?.denied ?? false)),
    resetting: mine.any((r) => r?.resetting ?? false),
    savedAt: allSaved ? oldest : null,
  );
}

/// Turns a read of the mirrors into what a screen draws, under one rule:
///
/// - denied: [miss] says so (the no-permission state);
/// - rows held, or the feed has been current and says there are none: the
///   value - **a cache is shown whatever state the network is in**;
/// - nothing held and not yet current: offline or failing says so (the
///   offline and error states), otherwise nothing is emitted and the screen
///   stays on its skeleton.
///
/// [read] runs again whenever a table in [tables] or a feed's bookkeeping
/// changes, so a pull that lands redraws the screen. [miss] builds the error
/// the screen's own failure panel understands. [build] may return null for
/// rows that cannot be drawn yet (the timetable needs its bell schedule): the
/// screen then stays on its skeleton, and [build] may throw to say why not.
Stream<T> watchMirror<T, R>(
  LocalDatabase db, {
  required List<String> feeds,
  required bool offline,
  required List<TableInfo<Table, Object?>> tables,
  required Future<R> Function() read,
  required bool Function(R) isEmpty,
  required FutureOr<T?> Function(R rows, FeedCondition feed) build,
  required Object Function(MirrorMiss miss) miss,
}) => db
    .watchAny<({R rows, FeedCondition feed})>(
      [...tables, db.syncStates],
      () async {
        final rows = await read();
        return (
          rows: rows,
          feed: await feedConditionOf(db, feeds, offline: offline),
        );
      },
    )
    .asyncExpand((v) async* {
      if (v.feed.denied) throw miss(MirrorMiss.denied);
      if (isEmpty(v.rows) && !v.feed.current) {
        if (v.feed.offline) throw miss(MirrorMiss.offline);
        if (v.feed.failed) throw miss(MirrorMiss.failed);
        return;
      }
      final built = await build(v.rows, v.feed);
      if (built != null) yield built;
    });

/// A read that runs again whenever one of [tables] changes: the shape of a
/// screen's query when it joins a mirror to the read cache, or to another
/// mirror.
extension WatchAny on LocalDatabase {
  Stream<T> watchAny<T>(
    List<TableInfo<Table, Object?>> tables,
    Future<T> Function() read,
  ) async* {
    yield await read();
    await for (final _ in tableUpdates(TableUpdateQuery.onAllTables(tables))) {
      yield await read();
    }
  }
}

/// What the API last said, kept on the phone to dress the mirrors (see
/// [ReadCaches]).
extension ReadCacheStore on LocalDatabase {
  Future<({Object? json, DateTime savedAt})?> readCached(String key) async {
    final row = await (select(
      readCaches,
    )..where((c) => c.key.equals(key))).getSingleOrNull();
    if (row == null) return null;
    try {
      return (json: jsonDecode(row.json), savedAt: row.savedAt);
    } on FormatException {
      return null;
    }
  }

  Stream<Object?> watchCached(String key) =>
      (select(
        readCaches,
      )..where((c) => c.key.equals(key))).watchSingleOrNull().map((row) {
        if (row == null) return null;
        try {
          return jsonDecode(row.json);
        } on FormatException {
          return null;
        }
      });

  Future<void> writeCached(String key, Object? json) =>
      into(readCaches).insertOnConflictUpdate(
        ReadCachesCompanion.insert(
          key: key,
          json: jsonEncode(json),
          savedAt: clock.now(),
        ),
      );
}

/// A screen's "Try again": the phone's copy is refreshed by the feed, so
/// retrying asks the feed to pull now, and draws the screen again.
void retryFeed(WidgetRef ref, ProviderOrFamily provider) {
  unawaited(ref.read(syncControllerProvider.notifier).syncNow());
  ref.invalidate(provider);
}
