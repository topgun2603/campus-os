import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/sync/sync_providers.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'teacher_data.dart';

// Pieces the teacher's three tabs share: the mirror's states said kindly,
// a mark drawn as a pill, and dates and times in the reader's language.

/// Dates in Indian English (22 October, not October 22) or in Hindi.
String _locale(BuildContext context) {
  final language = Localizations.localeOf(context).languageCode;
  return language == 'en' ? 'en_IN' : language;
}

/// "Thursday, 22 October".
String longDay(BuildContext context, String day) =>
    DateFormat.MMMMEEEEd(_locale(context)).format(parseDay(day));

/// "Thu 22 Oct".
String shortDay(BuildContext context, String day) =>
    DateFormat.MMMEd(_locale(context)).format(parseDay(day));

/// "2 March 2014".
String fullDate(BuildContext context, String day) =>
    DateFormat.yMMMMd(_locale(context)).format(parseDay(day));

/// "Thu".
String weekday(BuildContext context, DateTime d) =>
    DateFormat.E(_locale(context)).format(d);

/// "9:12" in the phone's own time, 24-hour - the sync debug screen's rule.
String clockTime(BuildContext context, DateTime at) =>
    MaterialLocalizations.of(context).formatTimeOfDay(
      TimeOfDay.fromDateTime(at.toLocal()),
      alwaysUse24HourFormat: true,
    );

int percentOf(double share) => (share * 100).round();

/// A state as a pill: a word and an icon, never colour alone.
class MarkPill extends StatelessWidget {
  const MarkPill({super.key, required this.state});

  final MarkState state;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return switch (state) {
      MarkState.present => StatusPill(
        label: l.dayPresent,
        tone: AisTone.positive,
        icon: Icons.check_rounded,
      ),
      MarkState.absent => StatusPill(
        label: l.dayAbsent,
        tone: AisTone.alert,
        icon: Icons.close_rounded,
      ),
      MarkState.late => StatusPill(
        label: l.dayLate,
        tone: AisTone.attention,
        icon: Icons.schedule_rounded,
      ),
    };
  }
}

String markWord(AppLocalizations l, MarkState s) => switch (s) {
  MarkState.present => l.dayPresent,
  MarkState.absent => l.dayAbsent,
  MarkState.late => l.dayLate,
};

/// The four states a teacher screen draws instead of its content - loading
/// is the screen's own skeleton - for a mirror that has nothing to show.
///
/// Null when [status] is ready: draw the content (or its empty state).
Widget? mirrorState(
  BuildContext context,
  WidgetRef ref,
  MirrorStatus status, {
  required Widget loading,
}) {
  final l = AppLocalizations.of(context);
  void retry() => ref.read(syncControllerProvider.notifier).syncNow();
  return switch (status.readiness) {
    MirrorReadiness.ready => null,
    MirrorReadiness.loading => loading,
    MirrorReadiness.offline => StatePanel(
      state: ScreenState.offline,
      title: l.offlineTitle,
      message: l.teacherOfflineBody,
      action: l.retry,
      onAction: retry,
    ),
    MirrorReadiness.error => StatePanel(
      state: ScreenState.error,
      title: l.teacherErrorTitle,
      message: l.teacherErrorBody,
      action: l.retry,
      onAction: retry,
    ),
    MirrorReadiness.denied => StatePanel(
      state: ScreenState.noPermission,
      title: l.noPermissionTitle,
      message: l.teacherNoPermissionBody,
    ),
  };
}

/// The offline strip over content that is on the phone.
class TeacherOfflineBanner extends ConsumerWidget {
  const TeacherOfflineBanner({
    super.key,
    required this.status,
    this.queued = 0,
  });

  final MirrorStatus status;
  final int queued;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sync = ref.watch(teacherSyncProvider);
    final at = status.savedAt;
    return OfflineBanner(
      offline: sync.offline,
      savedAt: at == null ? '—' : clockTime(context, at),
      queued: queued,
      onRetry: () => ref.read(syncControllerProvider.notifier).syncNow(),
    );
  }
}

/// A section's mark: two letters on the section's own hue.
class SectionMark extends StatelessWidget {
  const SectionMark({super.key, required this.section, this.size = 40});

  final TeacherSection section;
  final double size;

  @override
  Widget build(BuildContext context) {
    final cls = section.className ?? '';
    final digits = RegExp(r'\d+').firstMatch(cls)?.group(0);
    final mark = '${digits ?? initialsOf(cls)}${section.section.name}';
    return ModuleMark(
      mark: mark.length > 4 ? mark.substring(0, 4) : mark,
      seed: section.id,
      size: size,
    );
  }
}

/// Skeleton rows the shape of a roster.
class RosterSkeleton extends StatelessWidget {
  const RosterSkeleton({super.key, this.rows = 6});

  final int rows;

  @override
  Widget build(BuildContext context) => KeyedSubtree(
    key: const ValueKey('state-loading'),
    child: Shimmer(
      child: AisCard(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Column(
          children: [
            for (var i = 0; i < rows; i++)
              SkeletonListRow(titleWidth: 0.5 + (i % 3) * 0.1),
          ],
        ),
      ),
    ),
  );
}
