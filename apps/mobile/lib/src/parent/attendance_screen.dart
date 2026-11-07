import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'attendance_math.dart';
import 'child_switcher.dart';
import 'package:campus_os_mobile_core/parent/children.dart';
import 'parent_parts.dart';
import 'parent_providers.dart';

/// The selected child's attendance: this month against last, the month as a
/// calendar, and every absence, late arrival and part day with its note.
///
/// Read from the phone's mirror of the attendance feed, so it opens with no
/// signal. The comparison is with the child's own last month: the class's
/// figure is not something a parent's login can read (see the item report).
class AttendanceScreen extends ConsumerStatefulWidget {
  const AttendanceScreen({super.key});

  @override
  ConsumerState<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends ConsumerState<AttendanceScreen> {
  DateTime? _month;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final child = ref.watch(selectedChildProvider).value;
    final today = dayOnly(clock.now());
    final thisMonth = DateTime(today.year, today.month);
    final month = _month ?? thisMonth;

    return Scaffold(
      appBar: CosAppBar(
        title: l.parentAttendanceTitle,
        subtitle: child?.fullName,
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.read(syncControllerProvider.notifier).syncNow(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.only(bottom: CosSpace.section),
          children: [
            CosContent(
              child: child == null
                  ? const ParentChildStateOrSkeleton()
                  : _body(context, l, child, today, thisMonth, month),
            ),
          ],
        ),
      ),
    );
  }

  Widget _body(
    BuildContext context,
    AppLocalizations l,
    Child child,
    DateTime today,
    DateTime thisMonth,
    DateTime month,
  ) {
    final feed = ref.watch(attendanceFeedProvider);
    final history = ref.watch(childAttendanceProvider(child.id)).value;
    // The home card says "Class: 95%" when the school shares it; this page
    // must not then say the class's figure is not shared (seen on the phone).
    final classRate = ref.watch(classAttendanceProvider(child.id)).value;
    final name = firstName(child.fullName);
    void sync() => ref.read(syncControllerProvider.notifier).syncNow();

    final banner = ParentOfflineBanner(
      offline: feed.offline && feed.savedAt != null,
      savedAt: feed.savedAt == null ? '' : savedAt(context, feed.savedAt!),
      onRetry: sync,
    );

    Widget only(Widget panel) => Padding(
      padding: const EdgeInsets.only(top: CosSpace.loose),
      child: panel,
    );

    if (feed.denied) {
      return only(
        StatePanel(
          state: ScreenState.noPermission,
          title: l.noPermissionTitle,
          message: l.parentAttendanceNotShared,
        ),
      );
    }
    if (history == null || (history.isEmpty && !feed.current)) {
      if (feed.offline) {
        return only(
          StatePanel(
            state: ScreenState.offline,
            title: l.offlineTitle,
            message: l.parentAttendanceOffline,
            action: l.retry,
            onAction: sync,
          ),
        );
      }
      if (feed.failed) {
        return only(
          StatePanel(
            state: ScreenState.error,
            title: l.parentErrorTitle,
            message: '${l.errUnknown} ${l.nothingWritten}',
            action: l.retry,
            onAction: sync,
          ),
        );
      }
      return const _Skeleton();
    }
    if (history.isEmpty) {
      return only(
        StatePanel(
          state: ScreenState.empty,
          title: l.parentAttendanceNone(name),
          message: l.parentAttendanceNoneSupport,
        ),
      );
    }

    final first = history.firstDay!;
    final earliest = DateTime(first.year, first.month);
    final shownMonth = month.isBefore(earliest) ? earliest : month;
    final tally = history.month(shownMonth, today);
    final previous = history.previousMonth(shownMonth);
    final week = history.thisWeek(today);
    final noted = history.worthNoting(shownMonth);
    final isThisMonth = shownMonth == thisMonth;

    Widget? delta;
    if (tally.rate != null && previous.rate != null) {
      final diff = (tally.rate! - previous.rate!).round();
      if (diff != 0) {
        delta = DeltaChip(
          label: '${diff.abs()}%',
          direction: diff.sign,
          good: diff > 0,
        );
      }
    }

    return Padding(
      padding: const EdgeInsets.only(top: CosSpace.loose),
      child: CosStack(
        gap: CosSpace.loose,
        children: [
          banner,
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: StatTile(
                  key: const Key('stat-month'),
                  label: isThisMonth
                      ? l.parentThisMonth
                      : monthYear(context, shownMonth),
                  value: tally.rate == null ? '–' : percentText(tally.rate!),
                  note: [
                    l.parentAttendanceDaysMarked(
                      tally.attended.round(),
                      tally.marked,
                    ),
                    if (previous.rate != null)
                      l.parentLastMonthWas(percentText(previous.rate!)),
                  ].join(' · '),
                  delta: delta,
                ),
              ),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: StatTile(
                  key: const Key('stat-week'),
                  label: l.parentThisWeek,
                  value: week.marked == 0
                      ? '–'
                      : '${week.attended.round()}/${week.marked}',
                  note: week.marked == 0
                      ? l.parentAttendanceWeekNone
                      : l.parentDaysAtSchool,
                ),
              ),
            ],
          ),
          CosCard(
            key: const Key('attendance-month'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                Row(
                  children: [
                    CosIconButton(
                      key: const Key('month-back'),
                      icon: Icons.chevron_left_rounded,
                      tooltip: l.parentPreviousMonth,
                      onPressed: shownMonth.isAfter(earliest)
                          ? () => setState(
                              () => _month = DateTime(
                                shownMonth.year,
                                shownMonth.month - 1,
                              ),
                            )
                          : null,
                    ),
                    Expanded(
                      child: Text(
                        monthYear(context, shownMonth),
                        key: const Key('month-label'),
                        textAlign: TextAlign.center,
                        style: context.style(CosMobileType.subtitle),
                      ),
                    ),
                    CosIconButton(
                      key: const Key('month-next'),
                      icon: Icons.chevron_right_rounded,
                      tooltip: l.parentNextMonth,
                      onPressed: shownMonth.isBefore(thisMonth)
                          ? () => setState(
                              () => _month = DateTime(
                                shownMonth.year,
                                shownMonth.month + 1,
                              ),
                            )
                          : null,
                    ),
                  ],
                ),
                const SizedBox(height: CosSpace.tight),
                Swap(
                  child: AttendanceMonth(
                    key: ValueKey(shownMonth),
                    month: shownMonth,
                    dayOf: (d) => history.dayOf(d, today),
                    weekdayLabels: weekdayLabels(context),
                    dateLabel: (d) => longDate(context, d),
                  ),
                ),
                const SizedBox(height: CosSpace.base),
                const AttendanceLegend(),
              ],
            ),
          ),
          CosSectionHeader(
            title: l.parentAttendanceToNote(monthYear(context, shownMonth)),
          ),
          if (noted.isEmpty)
            InlineNotice(
              key: const Key('nothing-to-note'),
              message: tally.marked == 0
                  ? l.parentAttendanceMonthEmpty
                  : l.parentAttendanceAllPresent(name),
              tone: CosTone.positive,
            )
          else
            CosCard(
              padding: EdgeInsets.zero,
              child: CosListGroup(
                inset: CosMobileLayout.cardPadding,
                children: [
                  for (final r in noted)
                    CosListRow(
                      key: ValueKey('noted-${r.date.toIso8601String()}'),
                      leading: AttendanceDisc(r.status),
                      title: dayDate(context, r.date),
                      // The state in words first (the disc is its
                      // picture), then the teacher's note.
                      subtitle: [
                        r.status.word(l),
                        if (r.notes.isEmpty) l.parentNoNote else ...r.notes,
                      ].join(' · '),
                    ),
                ],
              ),
            ),
          Text(
            classRate == null
                ? l.parentAttendanceComparedNote
                : l.parentAttendanceComparedClass(percentText(classRate)),
            style: context.style(
              CosMobileType.caption,
              context.tokens.colorTextMuted,
            ),
          ),
        ],
      ),
    );
  }
}

class _Skeleton extends StatelessWidget {
  const _Skeleton();

  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.only(top: CosSpace.loose),
    child: Shimmer(
      key: Key('state-loading'),
      child: CosStack(
        gap: CosSpace.loose,
        children: [
          Row(
            children: [
              Expanded(child: SkeletonStatTile()),
              SizedBox(width: CosSpace.base),
              Expanded(child: SkeletonStatTile()),
            ],
          ),
          SkeletonInsightCard(),
          SkeletonList(rows: 3),
        ],
      ),
    ),
  );
}

/// A pushed parent screen with no child to show: the same words as the
/// home's, or a skeleton while the family loads.
class ParentChildStateOrSkeleton extends ConsumerWidget {
  const ParentChildStateOrSkeleton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final selected = ref.watch(selectedChildProvider);
    if (selected.isLoading) return const _Skeleton();
    return const Padding(
      padding: EdgeInsets.only(top: CosSpace.loose),
      child: ParentChildState(),
    );
  }
}
