import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../flavor.dart';
import '../learn_app/learner_switch.dart';
import '../parent/children.dart';
import 'learn_gateway.dart';
import 'learn_models.dart';

/// Who the store is buying for and recording progress against.
///
/// In the parent app, the selected child: one login per family, and every
/// parent screen follows the switcher. In the student app, the signed-in
/// person - an open learner buying for themselves, or a pupil.
class Learner {
  const Learner.child({
    required String this.studentId,
    required String this.name,
    this.className,
  });

  const Learner.self() : studentId = null, name = null, className = null;

  /// The child the seat and the progress are for; null for the signed-in
  /// person's own.
  final String? studentId;
  final String? name;
  final String? className;

  bool get isChild => studentId != null;

  /// Whether [e] is a seat this learner holds on [courseId].
  bool holds(Entitlement e, String courseId) =>
      e.active &&
      e.courseId == courseId &&
      (studentId == null || e.studentId == studentId);
}

/// The learner for [flavor]: loading while the parent's children load, null
/// for a parent with no child linked.
AsyncValue<Learner?> watchLearner(WidgetRef ref, Flavor flavor) {
  // The learning app: the parent, or the child chosen in the switcher.
  if (flavor == Flavor.learn) return AsyncData(openLearner(ref));
  if (flavor != Flavor.parent) return const AsyncData(Learner.self());
  return ref
      .watch(selectedChildProvider)
      .whenData(
        (child) => child == null
            ? null
            : Learner.child(
                studentId: child.id,
                name: child.fullName,
                className: child.className,
              ),
      );
}

/// Every screen here is autoDispose with no automatic retry: the screen says
/// what went wrong and offers "Try again", like the children list.
final catalogueProvider = FutureProvider.autoDispose<Catalogue>(
  (ref) => ref.watch(learnGatewayProvider).catalogue(),
  retry: (_, _) => null,
);

final courseProvider = FutureProvider.autoDispose.family<CourseDetail, String>(
  (ref, id) => ref.watch(learnGatewayProvider).course(id),
  retry: (_, _) => null,
);

/// Null when the course is not for sale.
final priceProvider = FutureProvider.autoDispose.family<Price?, String>(
  (ref, courseId) => ref.watch(learnGatewayProvider).price(courseId),
  retry: (_, _) => null,
);

final entitlementsProvider = FutureProvider.autoDispose<List<Entitlement>>(
  (ref) => ref.watch(learnGatewayProvider).entitlements(),
  retry: (_, _) => null,
);

final courseProgressProvider = FutureProvider.autoDispose
    .family<List<ChildProgress>, String>(
      (ref, courseId) => ref.watch(learnGatewayProvider).progress(courseId),
      retry: (_, _) => null,
    );

/// [learner]'s row in a progress report. A pupil reaches only themselves, so
/// with no child id the one row there is is theirs.
ChildProgress? progressFor(List<ChildProgress> rows, Learner learner) =>
    learner.studentId == null
    ? (rows.length == 1 ? rows.single : null)
    : rows.where((r) => r.studentId == learner.studentId).firstOrNull;
