import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_models.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_providers.dart';

// What the teacher's Today shows that the attendance work does not own: the
// day's lessons (GET /v1/me/timetable) and the homework waiting to be marked
// (the learning screens' `teacherHomeworkProvider`). Behind small interfaces
// so a test hands in its own.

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

/// The signed-in teacher's own day, covers included (`GET /v1/me/timetable`).
class ApiTeacherTimetable implements TeacherTimetable {
  ApiTeacherTimetable(this.client);

  final api.CampusOsApi client;

  @override
  Future<List<TeacherPeriod>?> periodsOn(String date) async {
    final t = (await client.getMeApi().getMyTimetable(date: date)).data;
    if (t == null) return null;
    final lessons = [for (final day in t.days) ...day.lessons]
      ..sort((a, b) => a.startsAt.compareTo(b.startsAt));
    return [
      for (final l in lessons)
        TeacherPeriod(
          periodId: l.periodId,
          name: l.periodName,
          startsAt: l.startsAt,
          endsAt: l.endsAt,
          sectionId: l.sectionId,
          sectionLabel: l.sectionLabel,
          subjectName: l.subjectName,
          room: l.room,
          cover: l.covering,
        ),
    ];
  }
}

final teacherTimetableProvider = Provider<TeacherTimetable>(
  (ref) => ApiTeacherTimetable(ref.watch(apiProvider)),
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

/// What waits for this teacher's marking, from the same list the Homework
/// tab shows. Null when it cannot be read: Today then shows no marking card
/// rather than "0 waiting".
final teacherPendingMarkingProvider =
    FutureProvider.autoDispose<PendingMarking?>((ref) async {
      final List<HomeworkSet> sets;
      try {
        sets = await ref.watch(teacherHomeworkProvider.future);
      } on Object {
        return null;
      }
      final waiting = [
        for (final s in sets)
          if (s.toMark > 0) s,
      ];
      final oldest = [for (final s in waiting) ?s.oldestUnmarkedAt]..sort();
      return PendingMarking(
        submissions: waiting.fold(0, (n, s) => n + s.toMark),
        assignments: waiting.length,
        oldestSubmittedAt: oldest.firstOrNull,
      );
    });
