import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../sync/local_reads.dart';
import '../sync/sync_providers.dart';
import 'attendance_math.dart';
import 'parent_failure.dart';
import 'parent_gateway.dart';
import 'parent_models.dart';

/// What a screen last fetched, when, and whether the latest try to refresh
/// it failed - so a parent with no signal still reads what was there, with
/// the time it was saved, instead of a blank screen.
class Fetched<T> {
  const Fetched(this.value, this.at, {this.failure});

  final T value;

  /// When [value] arrived from the server.
  final DateTime at;

  /// Why the last refresh did not replace [value]; null when it did.
  final ParentFailure? failure;

  bool get offline => failure?.offline ?? false;
}

/// Fetches once, then keeps the last good answer through a failed refresh.
///
/// Fees, results and notices are not in the change feed yet (S3-MOB-13
/// brings results; fees have no feed item), so they are not on the phone
/// between launches. This is the next best thing for a parent walking in and
/// out of signal: within a session nothing they have seen disappears.
abstract class SnapshotNotifier<T> extends AsyncNotifier<Fetched<T>> {
  Future<T> fetch();

  @override
  Future<Fetched<T>> build() async => Fetched(await fetch(), clock.now());

  /// Pull-to-refresh. Keeps what is shown if the refresh fails.
  Future<void> refresh() async {
    final old = state.value;
    if (old == null) {
      state = const AsyncLoading();
      state = await AsyncValue.guard(build);
      return;
    }
    try {
      final fresh = await fetch();
      if (!ref.mounted) return;
      state = AsyncData(Fetched(fresh, clock.now()));
    } on ParentFailure catch (failure) {
      if (!ref.mounted) return;
      state = AsyncData(Fetched(old.value, old.at, failure: failure));
    }
  }
}

// ------------------------------------------------------------------ fees

final feesProvider =
    AsyncNotifierProvider.autoDispose<FeesNotifier, Fetched<FeesOverview>>(
      FeesNotifier.new,
      retry: (_, _) => null,
    );

class FeesNotifier extends SnapshotNotifier<FeesOverview> {
  @override
  Future<FeesOverview> fetch() => ref.read(parentGatewayProvider).fees();
}

final childInvoicesProvider = FutureProvider.autoDispose
    .family<List<Invoice>, String>(
      (ref, studentId) => ref.watch(parentGatewayProvider).invoices(studentId),
      retry: (_, _) => null,
    );

final childReceiptsProvider = FutureProvider.autoDispose
    .family<List<Receipt>, String>(
      (ref, studentId) => ref.watch(parentGatewayProvider).receipts(studentId),
      retry: (_, _) => null,
    );

// ------------------------------------------------------------------ results

final childResultsProvider = AsyncNotifierProvider.autoDispose
    .family<ResultsNotifier, Fetched<List<ExamReport>>, String>(
      ResultsNotifier.new,
      retry: (_, _) => null,
    );

class ResultsNotifier extends SnapshotNotifier<List<ExamReport>> {
  ResultsNotifier(this.studentId);

  final String studentId;

  @override
  Future<List<ExamReport>> fetch() async =>
      reportsOf(await ref.read(parentGatewayProvider).results(studentId));
}

// ------------------------------------------------------------------ the day

/// A child's day today (S3-MOB-25), kept through a failed refresh like the
/// other snapshots so a parent in a lift still reads this morning's lessons.
final childDayProvider = AsyncNotifierProvider.autoDispose
    .family<ChildDayNotifier, Fetched<ChildDay>, String>(
      ChildDayNotifier.new,
      retry: (_, _) => null,
    );

class ChildDayNotifier extends SnapshotNotifier<ChildDay> {
  ChildDayNotifier(this.studentId);

  final String studentId;

  @override
  Future<ChildDay> fetch() =>
      ref.read(parentGatewayProvider).childDay(studentId, dayOnly(clock.now()));
}

// ------------------------------------------------------------ class compare

/// The child's class's attendance this month, or null when the school
/// withholds it or it could not be read - the card then simply says less.
final classAttendanceProvider = FutureProvider.autoDispose
    .family<double?, String>((ref, studentId) async {
      try {
        return await ref
            .watch(parentGatewayProvider)
            .classAttendance(studentId);
      } on ParentFailure {
        return null;
      }
    }, retry: (_, _) => null);

/// The class's average in each exam the child sat, by exam id; empty when
/// withheld or unreadable.
final classExamAveragesProvider = FutureProvider.autoDispose
    .family<Map<String, double>, String>((ref, studentId) async {
      try {
        return await ref
            .watch(parentGatewayProvider)
            .classExamAverages(studentId);
      } on ParentFailure {
        return const {};
      }
    }, retry: (_, _) => null);

// ------------------------------------------------------------------ notices

final noticesProvider =
    AsyncNotifierProvider.autoDispose<NoticesNotifier, Fetched<NoticeBoard>>(
      NoticesNotifier.new,
      retry: (_, _) => null,
    );

class NoticesNotifier extends SnapshotNotifier<NoticeBoard> {
  @override
  Future<NoticeBoard> fetch() => ref.read(parentGatewayProvider).notices();
}

// ------------------------------------------------------------------ messages

/// Unread messages across the parent's conversations, for the home.
///
/// A seam for S3-MOB-16, which owns Messages: it may replace this with its
/// own count (from the socket, say) by overriding the provider. Until then
/// it is the sum of `unreadCount` over `GET /v1/chat/channels`. Null when it
/// could not be read - the home then says nothing rather than "0".
final unreadMessagesProvider = FutureProvider.autoDispose<int?>((ref) async {
  try {
    return await ref.watch(parentGatewayProvider).unreadMessages();
  } on ParentFailure {
    return null;
  }
}, retry: (_, _) => null);

// ------------------------------------------------------------------ attendance

/// Where a child's marks come from: the phone's mirror of the attendance
/// feed. A seam so a widget test can hand marks in without a database.
abstract interface class AttendanceSource {
  /// [studentId]'s marks, as they change.
  Stream<List<MarkInput>> marks(String studentId);
}

class MirrorAttendanceSource implements AttendanceSource {
  MirrorAttendanceSource(this.ref);

  final Ref ref;

  @override
  Stream<List<MarkInput>> marks(String studentId) {
    final db = ref.watch(localDatabaseProvider);
    if (db == null) return const Stream.empty();
    return db
        .watchMarksForStudent(studentId)
        .map(
          (rows) => [
            for (final r in rows)
              (
                date: r.attendanceDate,
                state: r.state,
                periodId: r.periodId,
                note: r.note,
              ),
          ],
        );
  }
}

final attendanceSourceProvider = Provider.autoDispose<AttendanceSource>(
  MirrorAttendanceSource.new,
);

/// The days the school is closed, from the calendar (`GET /v1/calendar`),
/// across the months a parent can page back through. Empty when it cannot be
/// read: a closed day then shows as it did before, a gap, never wrongly as
/// attended.
final closedDaysProvider = FutureProvider.autoDispose<Set<DateTime>>((
  ref,
) async {
  final today = dayOnly(clock.now());
  try {
    return await ref
        .watch(parentGatewayProvider)
        .closedDays(
          DateTime(today.year, today.month - 5),
          DateTime(today.year, today.month + 1, 0),
        );
  } on ParentFailure {
    return const {};
  }
}, retry: (_, _) => null);

final childAttendanceProvider = StreamProvider.autoDispose
    .family<AttendanceHistory, String>((ref, studentId) {
      final closed = ref.watch(closedDaysProvider).value ?? const {};
      return ref
          .watch(attendanceSourceProvider)
          .marks(studentId)
          .map((marks) => AttendanceHistory.fold(marks, closed: closed));
    });

/// Where the attendance feed stands on this phone, for the screen's states.
class FeedCondition {
  const FeedCondition({
    this.denied = false,
    this.current = false,
    this.offline = false,
    this.failed = false,
    this.savedAt,
  });

  /// The server said 403 for this feed: the school has not shared
  /// attendance with this login.
  final bool denied;

  /// The feed has reached its end at least once, so an empty register is
  /// empty and not "still arriving".
  final bool current;

  /// The last sync never reached the server.
  final bool offline;

  /// The last page of this feed failed for a reason other than the network.
  final bool failed;

  /// When the feed was last current.
  final DateTime? savedAt;
}

const attendanceFeed = 'attendance-marks';

final attendanceFeedProvider = Provider.autoDispose<FeedCondition>((ref) {
  final status = ref.watch(syncControllerProvider);
  final row = ref
      .watch(syncStatesProvider)
      .value
      ?.where((s) => s.feed == attendanceFeed)
      .firstOrNull;
  return FeedCondition(
    denied: row?.denied ?? false,
    current: row?.currentAt != null,
    offline: status.offline,
    failed: row?.lastError != null && !status.running,
    savedAt: row?.currentAt ?? row?.lastPulledAt,
  );
});
