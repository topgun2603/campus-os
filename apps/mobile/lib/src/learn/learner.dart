import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../flavor.dart';
import '../parent/children.dart';
import '../sync/sync_providers.dart';
import 'library/library_gateway.dart';
import 'library/library_models.dart';

/// Whose learning a screen is about: a student record's id, and a name to
/// say it with.
class LearnerRef {
  const LearnerRef({
    required this.studentId,
    required this.name,
    this.className,
    this.sectionName,
  });

  final String studentId;
  final String name;
  final String? className;
  final String? sectionName;

  String get firstName => name.trim().split(RegExp(r'\s+')).first;
}

/// The signed-in pupil's own record (`GET /v1/me/student`), or null when this
/// login is not a pupil's. Kept for the session: it does not change while
/// the app is open, and every learning screen in the student app needs it.
final learnSelfProvider = FutureProvider<StudentRecord?>((ref) {
  // A different person is a different record.
  ref.watch(localIdentityProvider);
  return ref.watch(libraryGatewayProvider).me();
}, retry: (_, _) => null);

/// The learner for [flavor]: the parent's selected child, the pupil
/// themselves, and nobody in the teacher app. Loading while either loads;
/// null for a parent with no child linked, or a student login with no
/// student record.
final learnerProvider = Provider.family<AsyncValue<LearnerRef?>, Flavor>((
  ref,
  flavor,
) {
  return switch (flavor) {
    Flavor.parent =>
      ref
          .watch(selectedChildProvider)
          .whenData(
            (c) => c == null
                ? null
                : LearnerRef(
                    studentId: c.id,
                    name: c.fullName,
                    className: c.className,
                    sectionName: c.sectionName,
                  ),
          ),
    Flavor.student =>
      ref
          .watch(learnSelfProvider)
          .whenData(
            (s) => s == null
                ? null
                : LearnerRef(
                    studentId: s.id,
                    name: s.fullName,
                    className: s.className,
                    sectionName: s.sectionName,
                  ),
          ),
    // An open learner has no student record to read progress by (S3-MOB-21).
    Flavor.teacher || Flavor.learn => const AsyncData(null),
  };
});

/// The signed-in person's user id, as the server's records name them: the
/// author of a chat message, the moderator of a group. From the token's
/// `sub`; null signed out.
final learnUserIdProvider = Provider<String?>(
  (ref) => ref.watch(localIdentityProvider)?.user,
);
