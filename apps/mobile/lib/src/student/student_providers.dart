import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'student_gateway.dart';
import 'student_models.dart';

/// The student app's reads. Each is autoDispose with no automatic retry: the
/// screen says what went wrong and offers "Try again", as the parent's
/// children list does. The shell keeps a tab alive once opened, so moving
/// between Today and Class does not ask twice.

/// The pupil this login is.
final studentSelfProvider = FutureProvider.autoDispose<StudentSelf>(
  (ref) => ref.watch(studentGatewayProvider).me(),
  retry: (_, _) => null,
);

final studentWeekProvider = FutureProvider.autoDispose<StudentWeek>((
  ref,
) async {
  final me = await ref.watch(studentSelfProvider.future);
  return ref.watch(studentGatewayProvider).week(me);
}, retry: (_, _) => null);

final studentResultsProvider = FutureProvider.autoDispose<StudentResults>((
  ref,
) async {
  final me = await ref.watch(studentSelfProvider.future);
  return StudentResults(await ref.watch(studentGatewayProvider).results(me.id));
}, retry: (_, _) => null);

final gradingScaleProvider = FutureProvider.autoDispose
    .family<GradingScale, String>(
      (ref, id) => ref.watch(studentGatewayProvider).gradingScale(id),
      retry: (_, _) => null,
    );

final announcementsProvider = FutureProvider.autoDispose<List<Announcement>>((
  ref,
) async {
  final me = await ref.watch(studentSelfProvider.future);
  return ref.watch(studentGatewayProvider).announcements(me);
}, retry: (_, _) => null);

final learningStreakProvider = FutureProvider.autoDispose<LearningStreak>((
  ref,
) async {
  final me = await ref.watch(studentSelfProvider.future);
  return ref.watch(studentGatewayProvider).streak(me.id);
}, retry: (_, _) => null);
