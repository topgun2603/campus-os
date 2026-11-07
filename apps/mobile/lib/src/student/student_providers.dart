import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/sync/local_first.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'student_failure.dart';
import 'student_gateway.dart';
import 'student_mirror.dart';
import 'student_models.dart';

/// The student app's reads. Each is autoDispose with no automatic retry: the
/// screen says what went wrong and offers "Try again", as the parent's
/// children list does. The shell keeps a tab alive once opened, so moving
/// between Today and Class does not ask twice.

const _selfKey = 'student.self';

/// The pupil this login is. Kept on the phone after the API answers, and
/// read from there when the API cannot be reached: the week and the results
/// are asked about this pupil, so without it nothing offline could be shown.
final studentSelfProvider = FutureProvider.autoDispose<StudentSelf>((
  ref,
) async {
  final db = ref.watch(localDatabaseProvider);
  try {
    final me = await ref.watch(studentGatewayProvider).me();
    await db?.writeCached(_selfKey, {
      'id': me.id,
      'fullName': me.fullName,
      'admissionNo': me.admissionNo,
      'branchName': me.branchName,
      'className': me.className,
      'sectionName': me.sectionName,
    });
    return me;
  } on StudentFailure catch (failure) {
    if (failure.kind != StudentFailureKind.offline &&
        failure.kind != StudentFailureKind.server) {
      rethrow;
    }
    final kept = (await db?.readCached(_selfKey))?.json;
    if (kept is Map && kept['id'] is String && kept['fullName'] is String) {
      return StudentSelf(
        id: kept['id'] as String,
        fullName: kept['fullName'] as String,
        admissionNo: (kept['admissionNo'] as String?) ?? '',
        branchName: (kept['branchName'] as String?) ?? '',
        className: kept['className'] as String?,
        sectionName: kept['sectionName'] as String?,
      );
    }
    rethrow;
  }
}, retry: (_, _) => null);

/// The pupil's week and results are the phone's own copy of the change feed
/// (S3-MOB-27), so they are there with no signal; the feed refreshes them in
/// the background and they redraw when it lands.
final studentWeekProvider = StreamProvider.autoDispose<StudentWeek>((
  ref,
) async* {
  final me = await ref.watch(studentSelfProvider.future);
  yield* ref.watch(studentSourceProvider).week(me);
}, retry: (_, _) => null);

final studentResultsProvider = StreamProvider.autoDispose<StudentResults>((
  ref,
) async* {
  final me = await ref.watch(studentSelfProvider.future);
  yield* ref.watch(studentSourceProvider).results(me);
}, retry: (_, _) => null);

/// How current the phone's copy is, for the "last updated" line.
final studentWeekFeedProvider = Provider.autoDispose<FeedCondition>(
  (ref) => ref.watch(feedConditionProvider(timetableFeed)),
);

final studentResultsFeedProvider = Provider.autoDispose<FeedCondition>(
  (ref) => ref.watch(feedConditionProvider(examResultsFeed)),
);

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
