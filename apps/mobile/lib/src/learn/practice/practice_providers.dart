import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../sync/outbox_providers.dart';
import '../learn_files.dart';
import '../learn_outbox.dart';
import '../preview.dart';
import 'practice_gateway.dart';
import 'practice_models.dart';

final practiceSetsProvider = FutureProvider.autoDispose
    .family<List<PracticeSet>, String>(
      (ref, studentId) => ref.watch(practiceGatewayProvider).sets(studentId),
      retry: (_, _) => null,
    );

/// The pupil's practice log, kept on the phone: every attempt, so the streak
/// and the week survive no signal and a closed app.
class PracticeLogController extends AsyncNotifier<PracticeLog> {
  static const _name = 'practice.json';

  @override
  Future<PracticeLog> build() async =>
      PracticeLog.fromJson(await ref.watch(learnFilesProvider).readJson(_name));

  /// Records a finished attempt, and - for a course's checkpoint - queues
  /// its score for the child's progress record.
  Future<void> record(
    PracticeAttempt attempt, {
    String? studentId,
    String? checkpointItemId,
  }) async {
    final log = (state.value ?? await future).add(attempt);
    state = AsyncData(log);
    await ref.read(learnFilesProvider).writeJson(_name, log.toJson());
    if (studentId != null && checkpointItemId != null) {
      await ref
          .read(outboxProvider)
          ?.recordCheckpoint(
            studentId: studentId,
            contentItemId: checkpointItemId,
            scorePercent: attempt.percent,
          );
    }
  }
}

final practiceLogProvider =
    AsyncNotifierProvider<PracticeLogController, PracticeLog>(
      PracticeLogController.new,
    );

/// Practice at a glance, for the student's Today (S3-MOB-07).
class PracticeSummary {
  const PracticeSummary({
    required this.streak,
    required this.practisedToday,
    required this.week,
    required this.rightThisWeek,
    required this.rightLastWeek,
    this.available = true,
  });

  final bool available;

  /// Days in a row.
  final int streak;
  final bool practisedToday;

  /// Monday to Sunday.
  final List<bool> week;
  final int rightThisWeek;
  final int rightLastWeek;
}

/// `practiceSummaryProvider`: the streak, today and the week. Available
/// false where this build has no practice sets to offer.
final practiceSummaryProvider =
    Provider.autoDispose<AsyncValue<PracticeSummary>>((ref) {
      final available = ref.watch(learnPreviewProvider);
      return ref.watch(practiceLogProvider).whenData((log) {
        final right = log.rightAnswers;
        return PracticeSummary(
          available: available,
          streak: log.streak,
          practisedToday: log.practisedToday,
          week: log.thisWeek,
          rightThisWeek: right.thisWeek,
          rightLastWeek: right.lastWeek,
        );
      });
    });
