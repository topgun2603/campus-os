/// Practice sets and the pupil's practice log.
library;

import 'package:clock/clock.dart';

class PracticeQuestion {
  const PracticeQuestion({
    required this.id,
    required this.prompt,
    required this.options,
    this.answer,
    this.explanation,
  });

  final String id;
  final String prompt;
  final List<String> options;

  /// The index of the right option; null while the server has not revealed
  /// it. The server serves a set without its answers and returns them, with
  /// the explanations, only once an attempt is recorded.
  final int? answer;

  /// Why the answer is right: shown the moment a pupil answers, right or
  /// wrong - instant feedback is the point of practice.
  final String? explanation;
}

/// Why a set is offered: the teacher set it, or the AI suggested it from
/// the pupil's weak topics (and a teacher approved the questions - the AI
/// proposes, a human commits).
enum PracticeSource { teacher, suggested }

class PracticeSet {
  const PracticeSet({
    required this.id,
    required this.title,
    required this.subjectName,
    required this.questions,
    this.topic,
    this.source = PracticeSource.teacher,
    this.reason,
    this.checkpointItemId,
  });

  final String id;
  final String title;
  final String subjectName;
  final String? topic;
  final List<PracticeQuestion> questions;
  final PracticeSource source;

  /// For a suggested set: why, in a sentence ("You missed 3 of 5 on
  /// fractions last week").
  final String? reason;

  /// When the set is a course's checkpoint, its library item: the score is
  /// recorded on the pupil's progress (`POST /v1/learning/progress/checkpoint`).
  final String? checkpointItemId;

  /// About 40 seconds a question, rounded up.
  int get minutes => (questions.length * 40 / 60).ceil().clamp(1, 60);
}

/// What the server made of one attempt: it marked the choices against the
/// bank and returns every question with its answer and explanation.
class PracticeResult {
  const PracticeResult({
    required this.correct,
    required this.total,
    required this.revealed,
  });

  final int correct;
  final int total;

  /// The set's questions, now with answers and explanations.
  final List<PracticeQuestion> revealed;
}

/// One go at one set.
class PracticeAttempt {
  const PracticeAttempt({
    required this.setId,
    required this.at,
    required this.correct,
    required this.total,
  });

  final String setId;
  final DateTime at;
  final int correct;
  final int total;

  double get score => total == 0 ? 0 : correct / total;
  int get percent => (score * 100).round();

  Map<String, Object?> toJson() => {
    'setId': setId,
    'at': at.toUtc().toIso8601String(),
    'correct': correct,
    'total': total,
  };

  static PracticeAttempt? fromJson(Object? j) {
    if (j is! Map) return null;
    final at = DateTime.tryParse('${j['at']}');
    final setId = j['setId'];
    if (at == null || setId is! String) return null;
    return PracticeAttempt(
      setId: setId,
      at: at.toLocal(),
      correct: (j['correct'] as num?)?.toInt() ?? 0,
      total: (j['total'] as num?)?.toInt() ?? 0,
    );
  }
}

/// Every attempt this pupil made on this phone, oldest first, and what they
/// add up to: the streak, the week, each set's best.
class PracticeLog {
  const PracticeLog([this.attempts = const []]);

  final List<PracticeAttempt> attempts;

  PracticeLog add(PracticeAttempt a) => PracticeLog([...attempts, a]);

  static DateTime _day(DateTime t) => DateTime(t.year, t.month, t.day);

  Set<DateTime> get _days => {for (final a in attempts) _day(a.at)};

  /// Days in a row with practice, ending today - or yesterday, so a streak
  /// is not lost before today's practice is done.
  int get streak {
    final days = _days;
    var day = _day(clock.now());
    if (!days.contains(day)) day = day.subtract(const Duration(days: 1));
    var n = 0;
    while (days.contains(day)) {
      n++;
      day = DateTime(day.year, day.month, day.day - 1);
    }
    return n;
  }

  bool get practisedToday => _days.contains(_day(clock.now()));

  /// Monday to Sunday of this week: whether there was practice that day.
  List<bool> get thisWeek {
    final today = _day(clock.now());
    final monday = today.subtract(Duration(days: today.weekday - 1));
    final days = _days;
    return [
      for (var i = 0; i < 7; i++)
        days.contains(DateTime(monday.year, monday.month, monday.day + i)),
    ];
  }

  /// Questions answered right in the last seven days, and last week's.
  ({int thisWeek, int lastWeek}) get rightAnswers {
    final today = _day(clock.now());
    final weekAgo = today.subtract(const Duration(days: 6));
    final twoWeeksAgo = today.subtract(const Duration(days: 13));
    var now = 0;
    var before = 0;
    for (final a in attempts) {
      final d = _day(a.at);
      if (!d.isBefore(weekAgo)) {
        now += a.correct;
      } else if (!d.isBefore(twoWeeksAgo)) {
        before += a.correct;
      }
    }
    return (thisWeek: now, lastWeek: before);
  }

  PracticeAttempt? bestFor(String setId) {
    PracticeAttempt? best;
    for (final a in attempts.where((a) => a.setId == setId)) {
      if (best == null || a.score > best.score) best = a;
    }
    return best;
  }

  PracticeAttempt? lastFor(String setId) =>
      attempts.where((a) => a.setId == setId).lastOrNull;

  /// Sets finished with every answer right.
  int get perfectSets => {
    for (final a in attempts)
      if (a.total > 0 && a.correct == a.total) a.setId,
  }.length;

  Map<String, Object?> toJson() => {
    'attempts': [for (final a in attempts) a.toJson()],
  };

  static PracticeLog fromJson(Object? j) {
    if (j is! Map) return const PracticeLog();
    return PracticeLog([
      for (final a in (j['attempts'] as List? ?? []))
        ?PracticeAttempt.fromJson(a),
    ]);
  }
}
