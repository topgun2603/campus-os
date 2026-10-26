import 'package:flutter_riverpod/flutter_riverpod.dart';

// What the teacher's Today shows that this item does not own, behind small
// interfaces so the screen is built now and wired later:
//
// - the teacher's periods today come from the timetable (S3-API-01 builds
//   the endpoints; nothing yet answers "my day" for the signed-in teacher,
//   and the timetable is not in the change feed - S3-MOB-13);
// - homework waiting to be marked comes from the learning screens
//   (S3-MOB-17, `pendingMarkingProvider`).
//
// Until each lands its provider answers null - "not available in this
// build" - and Today leaves that part out rather than inventing it. Wiring
// one is a single override of the provider below.

/// One lesson in the teacher's day.
class TeacherPeriod {
  const TeacherPeriod({
    required this.periodId,
    required this.name,
    required this.startsAt,
    required this.endsAt,
    required this.sectionId,
    required this.sectionLabel,
    this.subjectName,
    this.room,
    this.cover = false,
  });

  /// The bell-schedule period (`Period.id`), which a period's register names.
  final String periodId;

  /// "Period 2".
  final String name;

  /// `HH:mm`, the school's wall clock (`Period.startsAt`).
  final String startsAt;
  final String endsAt;
  final String sectionId;

  /// "9-B", as the grid prints it.
  final String sectionLabel;
  final String? subjectName;
  final String? room;

  /// Covering for an absent colleague (a substitution), not the teacher's
  /// own lesson.
  final bool cover;
}

/// The signed-in teacher's lessons on a day.
abstract interface class TeacherTimetable {
  /// The lessons on [date] (`yyyy-mm-dd`) in time order, or null when this
  /// build cannot know them.
  Future<List<TeacherPeriod>?> periodsOn(String date);
}

/// The timetable is not reachable from the phone yet: see the note above.
class TimetableNotConnected implements TeacherTimetable {
  const TimetableNotConnected();

  @override
  Future<List<TeacherPeriod>?> periodsOn(String date) async => null;
}

final teacherTimetableProvider = Provider<TeacherTimetable>(
  (ref) => const TimetableNotConnected(),
);

/// The teacher's lessons on a day; null when not available.
final teacherPeriodsProvider = FutureProvider.autoDispose
    .family<List<TeacherPeriod>?, String>(
      (ref, date) => ref.watch(teacherTimetableProvider).periodsOn(date),
      retry: (_, _) => null,
    );

/// Homework waiting for this teacher's marking.
class PendingMarking {
  const PendingMarking({
    required this.submissions,
    required this.assignments,
    this.oldestSubmittedAt,
  });

  /// Submissions not yet marked.
  final int submissions;

  /// Across how many pieces of homework.
  final int assignments;
  final DateTime? oldestSubmittedAt;
}

/// What S3-MOB-17's `pendingMarkingProvider` will answer. Null until it is
/// wired in: Today then shows no marking card at all.
final teacherPendingMarkingProvider =
    FutureProvider.autoDispose<PendingMarking?>((ref) async => null);
