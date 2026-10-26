import 'package:flutter_riverpod/flutter_riverpod.dart';

/// What a child has due, as the parent's home needs it.
class HomeworkDue {
  const HomeworkDue({
    required this.due,
    required this.overdue,
    this.nextTitle,
    this.nextDueOn,
  });

  /// Set and not yet handed in.
  final int due;

  /// Past its date and not handed in.
  final int overdue;

  /// The soonest due piece, "Fractions worksheet".
  final String? nextTitle;
  final DateTime? nextDueOn;
}

/// Where the home reads homework from.
///
/// Homework belongs to S3-MOB-17, which builds the parent's Learn tab and
/// exposes providers for the homes; it has not landed, and the API has no
/// homework route yet. So this is a small interface the home reads through,
/// and S3-MOB-17 overrides [homeworkSourceProvider] with its own (or the home
/// switches to its provider) when it lands.
abstract interface class HomeworkSource {
  /// Null when there is nothing to read homework from yet - which the home
  /// says plainly rather than drawing "0 due".
  Future<HomeworkDue?> due(String studentId);
}

/// Today's source: none.
class NoHomeworkYet implements HomeworkSource {
  const NoHomeworkYet();

  @override
  Future<HomeworkDue?> due(String studentId) async => null;
}

final homeworkSourceProvider = Provider<HomeworkSource>(
  (ref) => const NoHomeworkYet(),
);

final homeworkDueProvider = FutureProvider.autoDispose
    .family<HomeworkDue?, String>(
      (ref, studentId) => ref.watch(homeworkSourceProvider).due(studentId),
      retry: (_, _) => null,
    );
