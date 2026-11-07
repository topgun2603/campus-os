import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/learn/homework/homework_models.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_providers.dart';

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
abstract interface class HomeworkSource {
  /// Null when homework could not be read - which the home says plainly
  /// rather than drawing "0 due".
  Future<HomeworkDue?> due(String studentId);
}

/// The learning screens' list for the child (`studentHomeworkProvider`), so
/// the home and the Learn tab never disagree.
class LearnHomeworkSource implements HomeworkSource {
  LearnHomeworkSource(this.ref);

  final Ref ref;

  @override
  Future<HomeworkDue?> due(String studentId) async {
    final List<StudentHomework> all;
    try {
      all = await ref.read(studentHomeworkProvider(studentId).future);
    } on Object {
      return null;
    }
    final open = [
      for (final h in all)
        if (!h.handedIn) h,
    ]..sort((a, b) => a.homework.dueAt.compareTo(b.homework.dueAt));
    final upcoming = open.where((h) => h.due() != Due.overdue).toList();
    return HomeworkDue(
      due: open.length,
      overdue: open.length - upcoming.length,
      nextTitle: upcoming.firstOrNull?.homework.title,
      nextDueOn: upcoming.firstOrNull?.homework.dueAt,
    );
  }
}

final homeworkSourceProvider = Provider<HomeworkSource>(
  LearnHomeworkSource.new,
);

final homeworkDueProvider = FutureProvider.autoDispose
    .family<HomeworkDue?, String>(
      (ref, studentId) => ref.watch(homeworkSourceProvider).due(studentId),
      retry: (_, _) => null,
    );
