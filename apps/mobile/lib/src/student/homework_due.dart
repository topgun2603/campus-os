import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/learn/homework/homework_providers.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'student_failure.dart';

/// A piece of homework on the pupil's Today, as the learning screens
/// (S3-MOB-17) will hand it over.
class HomeworkDue {
  const HomeworkDue({
    required this.id,
    required this.title,
    required this.subjectName,
    required this.dueAt,
    this.submitted = false,
  });

  final String id;
  final String title;
  final String subjectName;
  final DateTime dueAt;
  final bool submitted;
}

/// What Today needs from the homework screens, and nothing more.
abstract interface class HomeworkDueSource {
  /// The pupil's homework due in the coming week, and what is overdue and not
  /// handed in, soonest first. Throws [StudentFailure].
  Future<List<HomeworkDue>> dueFor(String studentId);
}

/// Reads the learning screens' own list (`studentHomeworkProvider`), so
/// Today and the Homework tab always agree - and a hand-in queued on this
/// phone counts as handed in on both.
class LearnHomeworkDueSource implements HomeworkDueSource {
  LearnHomeworkDueSource(this.ref);

  final Ref ref;

  @override
  Future<List<HomeworkDue>> dueFor(String studentId) async {
    try {
      final all = await ref.read(studentHomeworkProvider(studentId).future);
      final queued = ref.read(queuedSubmissionsProvider(studentId));
      return [
        for (final h in all)
          if (!h.handedIn && !queued.containsKey(h.homework.id))
            HomeworkDue(
              id: h.homework.id,
              title: h.homework.title,
              subjectName: h.homework.subjectName,
              dueAt: h.homework.dueAt,
            ),
      ];
    } on Object catch (error) {
      throw StudentFailure.of(
        error is LearnFailure ? error.cause ?? error : error,
      );
    }
  }
}

final homeworkDueSourceProvider = Provider<HomeworkDueSource>(
  LearnHomeworkDueSource.new,
);

/// [studentId]'s homework due, for Today's card.
final studentHomeworkDueProvider = FutureProvider.autoDispose
    .family<List<HomeworkDue>, String>(
      (ref, studentId) =>
          ref.watch(homeworkDueSourceProvider).dueFor(studentId),
      retry: (_, _) => null,
    );
