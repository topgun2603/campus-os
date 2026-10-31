import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'homework/homework_providers.dart';
import 'learn_gateway.dart';
import 'learn_models.dart';
import 'learn_providers.dart';

/// One course a child is on, and how far through.
class ChildCourse {
  const ChildCourse({required this.course, this.progress, this.bought = false});

  final Course course;

  /// Null for a course held by a purchase that the progress report does not
  /// list yet (it lists enrolments).
  final ChildProgress? progress;
  final bool bought;

  double get share {
    final p = progress;
    if (p == null || p.requiredTotal == 0) return p?.finished == true ? 1 : 0;
    return (p.requiredComplete / p.requiredTotal).clamp(0.0, 1.0);
  }

  bool get finished => progress?.finished ?? false;
  bool get started =>
      (progress?.requiredComplete ?? 0) > 0 || (progress?.watchedMs ?? 0) > 0;
}

/// The courses [studentId] is on - enrolled by the school or bought - with
/// their progress (S3-API-15). Read across the published catalogue: the
/// progress report of each course names the children this person reaches,
/// which for a parent is their own and for a pupil is themselves. A
/// school's catalogue is a page long, so this is a handful of requests, a
/// few at a time.
final childCoursesProvider = FutureProvider.autoDispose
    .family<List<ChildCourse>, String>((ref, studentId) async {
      final gateway = ref.watch(learnGatewayProvider);
      final catalogue = await ref.watch(catalogueProvider.future);
      final owned = await ref
          .watch(entitlementsProvider.future)
          .then<List<Entitlement>>((e) => e, onError: (Object _) => const []);
      final bought = {
        for (final e in owned)
          if (e.active && (e.studentId == null || e.studentId == studentId))
            e.courseId,
      };
      final out = <ChildCourse>[];
      const batch = 4;
      final courses = catalogue.courses;
      for (var i = 0; i < courses.length; i += batch) {
        final slice = courses.skip(i).take(batch).toList();
        final rows = await Future.wait([
          for (final c in slice)
            gateway
                .progress(c.id)
                .then<List<ChildProgress>>(
                  (r) => r,
                  // One course that will not answer leaves that course out,
                  // not the child's whole learning.
                  onError: (Object _) => const <ChildProgress>[],
                ),
        ]);
        for (var k = 0; k < slice.length; k++) {
          final mine = rows[k]
              .where((r) => r.studentId == studentId)
              .firstOrNull;
          if (mine != null || bought.contains(slice[k].id)) {
            out.add(
              ChildCourse(
                course: slice[k],
                progress: mine,
                bought: bought.contains(slice[k].id),
              ),
            );
          }
        }
      }
      // Started and unfinished first, then not started, then finished.
      int rank(ChildCourse c) => c.finished ? 2 : (c.started ? 0 : 1);
      return out..sort((a, b) => rank(a).compareTo(rank(b)));
    }, retry: (_, _) => null);

/// What a child has due, done and scored, and how their courses go: for the
/// parent's Home and Learn (S3-MOB-06) and the student's Today (S3-MOB-07).
class LearningSummary {
  const LearningSummary({required this.homework, required this.courses});

  /// [HomeworkDue.available] false where homework is not served yet; null
  /// when it could not be read (offline, an error) while the courses could.
  final HomeworkDue? homework;
  final List<ChildCourse> courses;

  int get coursesInProgress =>
      courses.where((c) => c.started && !c.finished).length;
  int get coursesFinished => courses.where((c) => c.finished).length;

  /// Required lessons done across every course, and their total.
  ({int done, int total}) get lessons => (
    done: courses.fold(0, (n, c) => n + (c.progress?.requiredComplete ?? 0)),
    total: courses.fold(0, (n, c) => n + (c.progress?.requiredTotal ?? 0)),
  );
}

/// `learningSummaryProvider(studentId)`: homework and courses together.
/// Loading until both are; homework that is not served yet does not hold
/// the courses back (it reads as unavailable), and a homework failure is
/// the summary's failure only when the courses failed too.
final learningSummaryProvider = Provider.autoDispose
    .family<AsyncValue<LearningSummary>, String>((ref, studentId) {
      final homework = ref.watch(homeworkDueProvider(studentId));
      final courses = ref.watch(childCoursesProvider(studentId));
      if (homework.isLoading || courses.isLoading) return const AsyncLoading();
      if (courses.hasError && homework.hasError) {
        return AsyncError(
          courses.error!,
          courses.stackTrace ?? StackTrace.empty,
        );
      }
      return AsyncData(
        LearningSummary(
          homework: homework.value,
          courses: courses.value ?? const [],
        ),
      );
    });
