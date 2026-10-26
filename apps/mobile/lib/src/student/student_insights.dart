import 'homework_due.dart';
import 'student_models.dart';

/// The arithmetic behind Today's sentences, apart from any widget so a test
/// can hold it to the minute.

/// Where a lesson stands against the clock.
enum SlotTime { past, now, upcoming }

SlotTime slotTime(SchoolPeriod p, int minute) => minute >= p.endsAt
    ? SlotTime.past
    : minute >= p.startsAt
    ? SlotTime.now
    : SlotTime.upcoming;

/// One day of the pupil's timetable, read at a moment.
class DayPlan {
  DayPlan({required this.weekday, required this.slots, required this.minute})
    : lessons = [
        for (final s in slots)
          if (s.isLesson) s,
      ];

  final int weekday;

  /// Every period from the first lesson to the last, breaks included.
  final List<DaySlot> slots;
  final List<DaySlot> lessons;

  /// Minutes after midnight when this was read.
  final int minute;

  bool get isSchoolDay => lessons.isNotEmpty;

  /// The lesson on now, if one is.
  DaySlot? get current => lessons
      .where((s) => slotTime(s.period, minute) == SlotTime.now)
      .firstOrNull;

  /// The next lesson to start.
  DaySlot? get next => lessons
      .where((s) => slotTime(s.period, minute) == SlotTime.upcoming)
      .firstOrNull;

  int get done =>
      lessons.where((s) => slotTime(s.period, minute) == SlotTime.past).length;

  bool get over => isSchoolDay && done == lessons.length;

  int? get firstBell => isSchoolDay ? lessons.first.period.startsAt : null;
  int? get lastBell => isSchoolDay ? lessons.last.period.endsAt : null;
}

int minuteOf(DateTime at) => at.hour * 60 + at.minute;

DayPlan planFor(StudentWeek week, DateTime at) => DayPlan(
  weekday: at.weekday,
  slots: week.day(at.weekday),
  minute: minuteOf(at),
);

/// The next school day after [at]'s date, within a week, and its first
/// lesson - "Monday, 8:40" on a Sunday.
({DateTime date, DaySlot first})? nextSchoolDay(StudentWeek week, DateTime at) {
  final today = DateTime(at.year, at.month, at.day);
  for (var i = 1; i <= 7; i++) {
    final date = today.add(Duration(days: i));
    final lessons = week.day(date.weekday).where((s) => s.isLesson);
    if (lessons.isNotEmpty) return (date: date, first: lessons.first);
  }
  return null;
}

/// The day a timetable screen should open on: today if it is a school day,
/// otherwise the next one, otherwise the first.
int openingDay(StudentWeek week, DateTime at) {
  final days = week.schoolDays;
  if (days.isEmpty) return at.weekday;
  if (days.contains(at.weekday)) return at.weekday;
  for (var i = 1; i <= 7; i++) {
    final d = (at.weekday - 1 + i) % 7 + 1;
    if (days.contains(d)) return d;
  }
  return days.first;
}

/// Today's homework card, from the list the learning screens hand over.
class HomeworkSummary {
  HomeworkSummary(List<HomeworkDue> all, DateTime at)
    : pending = [
        for (final h in all)
          if (!h.submitted) h,
      ]..sort((a, b) => a.dueAt.compareTo(b.dueAt)),
      handedIn = all.where((h) => h.submitted).length,
      total = all.length,
      _today = DateTime(at.year, at.month, at.day);

  final List<HomeworkDue> pending;
  final int handedIn;
  final int total;
  final DateTime _today;

  DateTime _day(DateTime d) => DateTime(d.year, d.month, d.day);

  int get dueToday => pending.where((h) => _day(h.dueAt) == _today).length;
  int get overdue =>
      pending.where((h) => _day(h.dueAt).isBefore(_today)).length;
  bool get allDone => pending.isEmpty;
  HomeworkDue? get soonest => pending.firstOrNull;
}

/// Streak lengths worth a celebration. Only when reached today: a streak is
/// celebrated the day it is earned, not every day after.
const streakMilestones = [3, 7, 14, 30, 50, 100];

int? milestoneReached(LearningStreak s) =>
    s.learnedToday && streakMilestones.contains(s.current) ? s.current : null;

/// Whole percentage points, for a sentence ("up 6%").
int points(double value) => value.abs().round();
