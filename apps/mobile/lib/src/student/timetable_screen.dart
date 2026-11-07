import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/local_first.dart';
import 'package:campus_os_mobile_core/sync/mirror_banner.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'student_insights.dart';
import 'student_models.dart';
import 'student_providers.dart';
import 'student_widgets.dart';
import 'today_tab.dart';

/// The pupil's week, a day at a time: the school days as chips, and the
/// chosen day's periods in bell order - today's marked against the clock.
class TimetableScreen extends ConsumerStatefulWidget {
  const TimetableScreen({super.key});

  @override
  ConsumerState<TimetableScreen> createState() => _TimetableScreenState();
}

class _TimetableScreenState extends ConsumerState<TimetableScreen> {
  int? _day;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final me = ref.watch(studentSelfProvider).value;
    final week = ref.watch(studentWeekProvider);
    return Scaffold(
      appBar: AisAppBar(
        title: l.studentTimetableTitle,
        subtitle: me?.classLabel,
      ),
      body: ListView(
        key: const Key('timetable'),
        padding: const EdgeInsets.only(
          top: AisSpace.base,
          bottom: AisSpace.section,
        ),
        children: [
          AisContent(
            child: AisStack(
              children: [
                if (week.hasValue && ref.watch(studentWeekFeedProvider).stale)
                  MirrorBanner(
                    feed: ref.watch(studentWeekFeedProvider),
                    onRetry: () => retryFeed(ref, studentWeekProvider),
                  ),
                week.when(
                  data: (w) => _week(context, w),
                  error: (error, _) => StudentFailurePanel(
                    error: error,
                    feature: l.studentTimetableTitle,
                    errorTitle: l.studentTimetableError,
                    onRetry: () => retryFeed(ref, studentWeekProvider),
                  ),
                  loading: () => const Shimmer(
                    key: Key('state-loading'),
                    child: AisStack(
                      children: [
                        SkeletonBox(height: 48),
                        SkeletonInsightCard(visual: false),
                        SkeletonList(rows: 5),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _week(BuildContext context, StudentWeek week) {
    final l = AppLocalizations.of(context);
    final now = clock.now();
    final days = week.schoolDays;
    if (days.isEmpty || week.periods.isEmpty) {
      return StatePanel(
        state: ScreenState.empty,
        title: l.studentTimetableEmptyTitle,
        message: l.studentTimetableEmptyBody,
      );
    }
    final day = _day ?? openingDay(week, now);
    final slots = week.day(day);
    final lessons = slots.where((s) => s.isLesson).toList();
    final live = day == now.weekday;
    return AisStack(
      gap: AisSpace.loose,
      children: [
        Wrap(
          spacing: AisSpace.tight,
          runSpacing: AisSpace.tight,
          children: [
            for (final d in days)
              AisChoiceChip(
                key: Key('day-$d'),
                label: weekdayName(context, d, short: true),
                selected: d == day,
                onTap: () => setState(() => _day = d),
              ),
          ],
        ),
        if (lessons.isEmpty)
          StatePanel(
            state: ScreenState.empty,
            title: l.studentTimetableNoDay(weekdayName(context, day)),
            compact: true,
          )
        else ...[
          AisCard(
            key: const Key('day-summary'),
            kind: AisCardKind.tinted,
            tone: AisTone.accent,
            child: Text(
              l.studentTimetableDay(
                weekdayName(context, day),
                lessons.length,
                clockTime(lessons.first.period.startsAt),
                clockTime(lessons.last.period.endsAt),
              ),
              style: context.style(
                AisMobileType.subtitle,
                AisTone.accent.ink(context.tokens),
              ),
            ),
          ),
          AisListGroup(
            key: Key('day-$day-slots'),
            children: [
              for (final s in slots) slotRow(context, s, minuteOf(now), live),
            ],
          ),
        ],
      ],
    );
  }
}
