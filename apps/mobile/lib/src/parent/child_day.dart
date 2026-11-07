import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import '../student/student_widgets.dart' show clockTime;
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/parent/children.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'parent_parts.dart';
import 'parent_providers.dart';

/// "Kavya has 6 lessons today" (S3-MOB-25): the selected child's day, from
/// `GET /v1/me/children/{id}/timetable`, on the parent home.
///
/// One card in the insight frame, words only, so the skeleton that stands in
/// for it is the same height and nothing moves when the day lands. A school
/// holiday or closure is said in place of the lessons; an exam or event is
/// said beside them.
class ChildDayCard extends ConsumerWidget {
  const ChildDayCard({super.key, required this.child});

  final Child child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final day = ref.watch(childDayProvider(child.id));
    final name = firstName(child.fullName);

    final fetched = day.value;
    if (fetched == null) {
      if (day.error case final ParentFailure failure) {
        if (failure.offline) {
          return StatePanel(
            key: const Key('day-offline'),
            state: ScreenState.offline,
            title: l.parentDayLabel,
            message: l.parentDayOffline,
            action: l.retry,
            onAction: () =>
                ref.read(childDayProvider(child.id).notifier).refresh(),
            compact: true,
          );
        }
        return failurePanel(
          context,
          failure,
          compact: true,
          forbidden: l.parentDayNotShared,
          onRetry: () =>
              ref.read(childDayProvider(child.id).notifier).refresh(),
        );
      }
      return const Shimmer(
        key: Key('day-loading'),
        child: SkeletonInsightCard(visual: false),
      );
    }

    final d = fetched.value;
    final closure = d.closure;
    final also = d.happenings.firstOrNull;
    if (closure != null) {
      return InsightCard(
        key: const Key('insight-day'),
        label: l.parentDayLabel,
        icon: Icons.calendar_today_rounded,
        hue: CosHue.academics,
        tone: CosTone.attention,
        sentence: l.parentDayClosed(closure.title),
        support: l.parentDayClosedSupport(name),
      );
    }
    if (d.lessons.isEmpty) {
      return InsightCard(
        key: const Key('insight-day'),
        label: l.parentDayLabel,
        icon: Icons.calendar_today_rounded,
        hue: CosHue.academics,
        sentence: l.parentDayNone(name),
        support: also == null
            ? l.parentDayNoneSupport
            : l.parentDayAlso(also.title),
      );
    }

    final first = d.lessons.first;
    final from = clockTime(first.startsAt);
    final to = clockTime(d.lessons.last.endsAt);
    final subject = first.subjectName;
    final hours = subject == null
        ? l.parentDayHours(from, to)
        : l.parentDayStarts(from, to, subject);
    return InsightCard(
      key: const Key('insight-day'),
      label: l.parentDayLabel,
      icon: Icons.calendar_today_rounded,
      hue: CosHue.academics,
      sentence: l.parentDayLessons(name, d.lessons.length),
      support: also == null ? hours : '$hours · ${l.parentDayAlso(also.title)}',
    );
  }
}
