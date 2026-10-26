import 'package:drift/drift.dart' show Variable;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import 'local_database.dart';
import 'outbox.dart';
import 'outbox_providers.dart';
import 'sync_providers.dart';
import 'synced_tables.dart';

/// Rows held per feed, for the debug screen.
final syncRowCountsProvider = StreamProvider<Map<String, int>>((ref) {
  final db = ref.watch(localDatabaseProvider);
  if (db == null) return Stream.value(const {});
  return db
      .customSelect(
        'SELECT ? AS feed, COUNT(*) AS n FROM students '
        'UNION ALL SELECT ?, COUNT(*) FROM sections '
        'UNION ALL SELECT ?, COUNT(*) FROM classes '
        'UNION ALL SELECT ?, COUNT(*) FROM attendance_marks',
        variables: [
          Variable(const StudentsTable().feed),
          Variable(const SectionsTable().feed),
          Variable(const ClassesTable().feed),
          Variable(const AttendanceMarksTable().feed),
        ],
        readsFrom: {
          db.students,
          db.sections,
          db.schoolClasses,
          db.attendanceMarks,
        },
      )
      .watch()
      .map(
        (rows) => {
          for (final r in rows) r.read<String>('feed'): r.read<int>('n'),
        },
      );
});

/// What the sync is doing, for whoever is debugging it: each table's cursor,
/// how many rows it holds and the last thing that went wrong. Counts and
/// cursors only - never a row - so it is safe to show over a shoulder or in
/// a screenshot sent to support.
///
/// `/debug/sync` in every app.
class SyncDebugScreen extends ConsumerWidget {
  const SyncDebugScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final status = ref.watch(syncControllerProvider);
    final states = ref.watch(syncStatesProvider).value ?? const [];
    final counts = ref.watch(syncRowCountsProvider).value ?? const {};
    final byFeed = {for (final s in states) s.feed: s};

    return Scaffold(
      appBar: AppBar(title: Text(l.syncDebugTitle)),
      body: ListView(
        padding: const EdgeInsets.all(AisSpace.loose),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(AisSpace.loose),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    status.running ? l.syncDebugRunning : l.syncDebugIdle,
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const SizedBox(height: AisSpace.tight),
                  Text(
                    l.syncDebugLastComplete(
                      _time(context, status.lastSuccessAt) ?? l.syncDebugNever,
                    ),
                  ),
                  if (_time(context, status.nextAttemptAt) case final at?)
                    Text(l.syncDebugNextAttempt(at)),
                  if (status.lastFailure case final failure?)
                    Text(l.syncDebugLastError(failure.summary)),
                  const SizedBox(height: AisSpace.base),
                  FilledButton.icon(
                    key: const ValueKey('sync-now'),
                    onPressed: status.running
                        ? null
                        : () => ref
                              .read(syncControllerProvider.notifier)
                              .syncNow(),
                    icon: const Icon(Icons.sync),
                    label: Text(l.syncDebugNow),
                  ),
                ],
              ),
            ),
          ),
          const _OutboxCard(),
          for (final table in syncedTables)
            _TableCard(
              feed: table.feed,
              state: byFeed[table.feed],
              rows: counts[table.feed] ?? 0,
            ),
        ],
      ),
    );
  }
}

/// The outbox: how much is waiting, and what went wrong with what failed -
/// its kind and the error, never its payload.
class _OutboxCard extends ConsumerWidget {
  const _OutboxCard();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final summary =
        ref.watch(outboxSummaryProvider).value ?? const OutboxSummary();
    final attention = ref.watch(outboxAttentionProvider).value ?? const [];
    return Card(
      key: const ValueKey('sync-outbox'),
      child: ListTile(
        title: Text(l.syncDebugOutbox),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(l.syncDebugQueued(summary.queued)),
            if (summary.needsAttention > 0)
              Text(l.syncDebugNeedsAttention(summary.needsAttention)),
            for (final e in attention.take(5))
              Text('${e.kind} · ${e.state.name} · ${e.lastError ?? ''}'),
          ],
        ),
      ),
    );
  }
}

class _TableCard extends StatelessWidget {
  const _TableCard({
    required this.feed,
    required this.state,
    required this.rows,
  });

  final String feed;
  final SyncStateRow? state;
  final int rows;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final s = state;
    final cursor = s?.cursor;
    return Card(
      key: ValueKey('sync-table-$feed'),
      child: ListTile(
        title: Text(feed),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(l.syncDebugRows(rows)),
            Text(
              cursor == null
                  ? l.syncDebugNoCursor
                  // The head of it: enough to see it move, and opaque anyway.
                  : l.syncDebugCursor(
                      cursor.length > 12
                          ? '${cursor.substring(0, 12)}…'
                          : cursor,
                    ),
            ),
            if (_time(context, s?.lastPulledAt) case final at?)
              Text(l.syncDebugPulledAt(at)),
            if (s?.resetting ?? false) Text(l.syncDebugRestarting),
            if (s?.denied ?? false) Text(l.syncDebugDenied),
            if (s?.lastError case final error?)
              Text(l.syncDebugLastError(error)),
          ],
        ),
      ),
    );
  }
}

String? _time(BuildContext context, DateTime? at) {
  if (at == null) return null;
  final local = at.toLocal();
  return MaterialLocalizations.of(
    context,
  ).formatTimeOfDay(TimeOfDay.fromDateTime(local), alwaysUse24HourFormat: true);
}
