import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../sync/local_database.dart';
import '../../sync/outbox_providers.dart';
import '../learn_outbox.dart';
import '../preview.dart';
import 'homework_gateway.dart';
import 'homework_models.dart';

/// Everything set for one pupil, soonest due first and done work last.
final studentHomeworkProvider = FutureProvider.autoDispose
    .family<List<StudentHomework>, String>((ref, studentId) async {
      final all = await ref
          .watch(homeworkGatewayProvider)
          .forStudent(studentId);
      return sortHomework(all);
    }, retry: (_, _) => null);

/// Overdue first, then by due date; handed-in work after, newest first.
List<StudentHomework> sortHomework(List<StudentHomework> all) {
  final open = all.where((h) => !h.handedIn).toList()
    ..sort((a, b) => a.homework.dueAt.compareTo(b.homework.dueAt));
  final done = all.where((h) => h.handedIn).toList()
    ..sort((a, b) => b.homework.dueAt.compareTo(a.homework.dueAt));
  return [...open, ...done];
}

/// Hand-ins waiting on this phone, by homework id: drawn over the server's
/// list as "handed in · will send when online".
final queuedSubmissionsProvider = Provider.autoDispose
    .family<Map<String, OutboxEntry>, String>((ref, studentId) {
      final unsent =
          ref
              .watch(outboxUnsentProvider(HomeworkSubmitHandler.kindName))
              .value ??
          const [];
      return {
        for (final e in unsent)
          if (_field(e, 'studentId') == studentId)
            _field(e, 'homeworkId') ?? '': e,
      };
    });

/// Marks waiting on this phone, by submission id.
final queuedMarksProvider = Provider.autoDispose<Map<String, OutboxEntry>>((
  ref,
) {
  final unsent =
      ref.watch(outboxUnsentProvider(HomeworkMarkHandler.kindName)).value ??
      const [];
  return {for (final e in unsent) _field(e, 'submissionId') ?? '': e};
});

/// New homework waiting on this phone.
final queuedNewHomeworkProvider = Provider.autoDispose<List<NewHomework>>((
  ref,
) {
  final unsent =
      ref.watch(outboxUnsentProvider(HomeworkCreateHandler.kindName)).value ??
      const [];
  return [
    for (final e in unsent)
      NewHomework.fromJson((jsonDecode(e.payload) as Map).cast()),
  ];
});

String? _field(OutboxEntry e, String name) {
  try {
    return (jsonDecode(e.payload) as Map)[name] as String?;
  } on Object {
    return null;
  }
}

// ------------------------------------------------------ for the homes

/// What a pupil has due, for a home's insight card (S3-MOB-06, S3-MOB-07).
class HomeworkDue {
  const HomeworkDue({
    this.open = const [],
    this.available = true,
    this.recentlyMarked = const [],
  });

  /// The school's server does not serve homework yet: say "coming", not
  /// "nothing due".
  const HomeworkDue.unavailable()
    : open = const [],
      recentlyMarked = const [],
      available = false;

  final bool available;

  /// Not handed in (or sent back), soonest due first.
  final List<StudentHomework> open;

  /// Marked work, newest first.
  final List<StudentHomework> recentlyMarked;

  int get overdue => open.where((h) => h.due() == Due.overdue).length;
  int get dueToday => open.where((h) => h.due() == Due.today).length;

  /// Due from now to the end of the seventh day, overdue not included.
  int get dueThisWeek => open
      .where(
        (h) => switch (h.due()) {
          Due.today || Due.tomorrow || Due.thisWeek => true,
          _ => false,
        },
      )
      .length;

  StudentHomework? get next =>
      open.where((h) => h.due() != Due.overdue).firstOrNull;

  /// The average score of marked work, 0 to 1; null with none scored.
  double? get averageScore {
    final scores = [
      for (final h in recentlyMarked)
        if (h.score != null) h.score!,
    ];
    if (scores.isEmpty) return null;
    return scores.reduce((a, b) => a + b) / scores.length;
  }
}

/// `homeworkDueProvider(studentId)`: what [studentId] has due, done and
/// scored. Loading, then a [HomeworkDue] - [HomeworkDue.available] false
/// when the server does not serve homework yet - or the failure.
final homeworkDueProvider = Provider.autoDispose
    .family<AsyncValue<HomeworkDue>, String>((ref, studentId) {
      final all = ref.watch(studentHomeworkProvider(studentId));
      final queued = ref.watch(queuedSubmissionsProvider(studentId));
      return switch (all) {
        AsyncError(:final error) when error is FeatureUnavailable =>
          const AsyncData(HomeworkDue.unavailable()),
        AsyncError(:final error, :final stackTrace) => AsyncError(
          error,
          stackTrace,
        ),
        AsyncData(:final value) => AsyncData(
          HomeworkDue(
            open: [
              for (final h in value)
                if (!h.handedIn && !queued.containsKey(h.homework.id)) h,
            ],
            recentlyMarked:
                [
                  for (final h in value)
                    if (h.submission.state == SubmissionState.marked) h,
                ]..sort(
                  (a, b) => (b.submission.markedAt ?? b.homework.dueAt)
                      .compareTo(a.submission.markedAt ?? a.homework.dueAt),
                ),
          ),
        ),
        _ => const AsyncLoading(),
      };
    });

/// What the signed-in teacher set.
final teacherHomeworkProvider = FutureProvider.autoDispose<List<HomeworkSet>>((
  ref,
) async {
  final sets = await ref.watch(homeworkGatewayProvider).forTeacher();
  return sets..sort((a, b) => b.homework.dueAt.compareTo(a.homework.dueAt));
}, retry: (_, _) => null);

/// Hand-ins waiting to be marked, for the teacher's Today (S3-MOB-08).
class PendingMarking {
  const PendingMarking({this.sets = const [], this.available = true});

  const PendingMarking.unavailable() : sets = const [], available = false;

  final bool available;

  /// Homework with hand-ins to mark, most waiting first.
  final List<HomeworkSet> sets;

  int get count => sets.fold(0, (n, s) => n + s.toMark);
}

/// `pendingMarkingProvider`: how many hand-ins wait for the signed-in
/// teacher, and on which homework.
final pendingMarkingProvider = Provider.autoDispose<AsyncValue<PendingMarking>>(
  (ref) => switch (ref.watch(teacherHomeworkProvider)) {
    AsyncError(:final error) when error is FeatureUnavailable =>
      const AsyncData(PendingMarking.unavailable()),
    AsyncError(:final error, :final stackTrace) => AsyncError(
      error,
      stackTrace,
    ),
    AsyncData(:final value) => AsyncData(
      PendingMarking(
        sets: [
          for (final s in value)
            if (s.toMark > 0) s,
        ]..sort((a, b) => b.toMark.compareTo(a.toMark)),
      ),
    ),
    _ => const AsyncLoading(),
  },
);

/// The hand-ins for one piece of homework, in the order they came.
final markingStackProvider = FutureProvider.autoDispose
    .family<List<MarkingSubmission>, String>(
      (ref, homeworkId) =>
          ref.watch(homeworkGatewayProvider).submissions(homeworkId),
      retry: (_, _) => null,
    );

/// When [at] is, relative to now, in whole days: 0 today, 1 tomorrow, -1
/// yesterday.
int daysFromToday(DateTime at) {
  final now = clock.now();
  final today = DateTime(now.year, now.month, now.day);
  return DateTime(at.year, at.month, at.day).difference(today).inDays;
}
