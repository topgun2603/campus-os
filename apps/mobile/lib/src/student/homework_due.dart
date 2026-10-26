import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'student_failure.dart';
import 'student_gateway.dart';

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
///
/// S3-MOB-17 owns homework - the list, submission, marks - and exposes small
/// providers for the homes (`homeworkDueProvider(studentId)` in its words).
/// It had not landed when this was built, so Today reads through this seam:
/// when it does, its provider is wired in here, in one place, and no screen
/// changes. Until then a pupil sees the "coming" card that names it.
abstract interface class HomeworkDueSource {
  /// The pupil's homework due in the coming week, and what is overdue and not
  /// handed in, soonest first. Throws [StudentFailure].
  Future<List<HomeworkDue>> dueFor(String studentId);
}

class _NotBuiltYet implements HomeworkDueSource {
  const _NotBuiltYet();

  @override
  Future<List<HomeworkDue>> dueFor(String studentId) =>
      Future.error(const StudentFailure.notYet(StudentSources.homework));
}

final homeworkDueSourceProvider = Provider<HomeworkDueSource>(
  (ref) => const _NotBuiltYet(),
);

/// [studentId]'s homework due, for Today's card.
final studentHomeworkDueProvider = FutureProvider.autoDispose
    .family<List<HomeworkDue>, String>(
      (ref, studentId) =>
          ref.watch(homeworkDueSourceProvider).dueFor(studentId),
      retry: (_, _) => null,
    );
