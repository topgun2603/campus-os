import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import '../exams/child_date_sheets.dart';
import '../learn/my_courses_card.dart';
import 'package:campus_os_mobile_core/sync/needs_attention.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'attendance_math.dart';
import 'child_day.dart';
import 'child_switcher.dart';
import 'package:campus_os_mobile_core/parent/children.dart';
import 'homework_due.dart';
import 'nps_card.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'parent_models.dart';
import 'parent_parts.dart';
import 'parent_providers.dart';
import 'parent_routes.dart';
import '../home/school_tabs.dart';
import 'bus_live.dart';
import 'bus_tab.dart';

/// The parent app's home (S3-MOB-06): the screen a parent opens a few times a
/// week for a few seconds.
///
/// It answers four questions about the selected child, one card each, in
/// this order: is my child OK (attendance this week), what do I owe (fees,
/// with the pay button on the card), how are they doing (the latest results
/// and their trend), and who messaged me. Then the way into the detail.
///
/// Attendance comes from the phone's mirror, so it is there with no signal.
/// Fees, results and notices come from the API and stay on screen through a
/// failed refresh, with the time they were saved. Every child's results are
/// fetched as the home opens, so the switcher swaps instantly.
class ParentHomeTab extends ConsumerWidget {
  const ParentHomeTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final selected = ref.watch(selectedChildProvider);
    final child = selected.value;
    final children = ref.watch(childrenProvider).value ?? const <Child>[];
    // Every child's results, kept warm: switching child is then a redraw.
    for (final c in children) {
      ref.watch(childResultsProvider(c.id));
    }

    Future<void> refresh() async {
      ref.invalidate(unreadMessagesProvider);
      await Future.wait([
        ref.read(feesProvider.notifier).refresh(),
        ref.read(noticesProvider.notifier).refresh(),
        for (final c in children)
          ref.read(childResultsProvider(c.id).notifier).refresh(),
        ref.read(syncControllerProvider.notifier).syncNow(),
      ]);
    }

    final cards = child == null
        ? [
            if (selected.isLoading)
              // The family is loading: the cards' own frames, so nothing
              // shifts when the first child lands.
              const Shimmer(
                key: Key('home-loading'),
                child: CosStack(
                  gap: CosSpace.loose,
                  children: [SkeletonInsightCard(), SkeletonInsightCard()],
                ),
              )
            else
              const ParentChildState(),
          ]
        : [
            const _OfflineStrip(),
            if (hasStuckChanges(ref)) const NeedsAttentionBanner(),
            // Cross-fades on a switch: the four answers belong to one child.
            Swap(
              child: KeyedSubtree(
                key: ValueKey('home-${child.id}'),
                child: _ChildCards(child: child),
              ),
            ),
            if (holds(
              ref.watch(heldModulesProvider),
              ParentCardModules.courses,
            ))
              const MyCoursesCard(flavor: Flavor.parent),
            // The quarter's recommend-us question (S4-PLT-41); nothing at all
            // unless the server says to ask.
            const NpsCard(),
          ];

    return CosTabPage(
      header: const ParentHeader(),
      body: RefreshIndicator(
        onRefresh: refresh,
        child: ListView(
          key: const Key('parent-home'),
          padding: EdgeInsets.zero,
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            CosContent(
              child: Padding(
                padding: const EdgeInsets.only(
                  top: CosSpace.loose,
                  bottom: CosSpace.section,
                ),
                child: CosStack(
                  gap: CosSpace.loose,
                  children: [
                    for (var i = 0; i < cards.length; i++)
                      Appear(index: i, child: cards[i]),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// "Offline · showing what was saved at 8:12": when the phone could not
/// reach the server, over whatever the home is showing.
class _OfflineStrip extends ConsumerWidget {
  const _OfflineStrip();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sync = ref.watch(syncControllerProvider);
    final fees = ref.watch(feesProvider).value;
    final feed = ref.watch(attendanceFeedProvider);
    final offline = sync.offline || (fees?.offline ?? false);
    final at = fees?.at ?? feed.savedAt ?? sync.lastSuccessAt;
    return ParentOfflineBanner(
      offline: offline && at != null,
      savedAt: at == null ? '' : savedAt(context, at),
      onRetry: () => ref.read(syncControllerProvider.notifier).syncNow(),
    );
  }
}

class _ChildCards extends ConsumerWidget {
  const _ChildCards({required this.child});

  final Child child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    // Only the cards of what the school holds (S4-MOB-13): a Transport-only
    // school sold no register, fees or results to show.
    final held = ref.watch(heldModulesProvider);
    final bus = holds(held, ParentCardModules.bus)
        ? ref.watch(childBusProvider(child.id)).value
        : null;
    final homework = holds(held, ParentCardModules.homework)
        ? ref.watch(homeworkDueProvider(child.id)).value
        : null;
    return CosStack(
      gap: CosSpace.loose,
      children: [
        // The bus first while the child rides one (S4-MOB-17): it is the
        // card with a clock on it.
        if (bus != null && bus.rides) BusInsight(child: child, bus: bus),
        if (holds(held, ParentCardModules.attendance))
          AttendanceInsight(child: child),
        if (holds(held, ParentCardModules.fees)) FeesInsight(child: child),
        if (holds(held, ParentCardModules.results)) ...[
          // The published exam timetable (S4-MOB-42), beside the results.
          ChildDateSheetCard(
            studentId: child.id,
            childName: firstName(child.fullName),
            onOpen: () => context.push(ParentPaths.childExams(child.id)),
          ),
          ResultsInsight(child: child),
        ],
        if (holds(held, ParentCardModules.messages)) const MessagesInsight(),
        if (holds(held, ParentCardModules.day)) ChildDayCard(child: child),
        if (homework != null) _HomeworkInsight(child: child, due: homework),
        CosSectionHeader(title: l.parentForChild(firstName(child.fullName))),
        _ChildLinks(child: child, homework: homework != null, held: held),
      ],
    );
  }
}

// ------------------------------------------------------------------ attendance

/// "Kavya was at school every day this week", with the week's discs.
class AttendanceInsight extends ConsumerWidget {
  const AttendanceInsight({super.key, required this.child});

  final Child child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final feed = ref.watch(attendanceFeedProvider);
    final history = ref.watch(childAttendanceProvider(child.id));
    final name = firstName(child.fullName);
    void open() => context.push(ParentPaths.attendance);

    if (feed.denied) {
      return StatePanel(
        state: ScreenState.noPermission,
        title: l.parentAttendanceLabel,
        message: l.parentAttendanceNotShared,
        compact: true,
      );
    }
    final h = history.value;
    if (h == null || (h.isEmpty && !feed.current)) {
      if (feed.offline) {
        return StatePanel(
          state: ScreenState.offline,
          title: l.parentAttendanceLabel,
          message: l.parentAttendanceOffline,
          compact: true,
        );
      }
      if (feed.failed) {
        return StatePanel(
          state: ScreenState.error,
          title: l.parentAttendanceLabel,
          message: '${l.errUnknown} ${l.nothingWritten}',
          action: l.retry,
          onAction: () => ref.read(syncControllerProvider.notifier).syncNow(),
          compact: true,
        );
      }
      return const Shimmer(
        key: Key('attendance-loading'),
        child: SkeletonInsightCard(),
      );
    }

    final today = dayOnly(clock.now());
    if (h.isEmpty) {
      return InsightCard(
        key: const Key('insight-attendance'),
        label: l.parentAttendanceLabel,
        icon: Icons.event_available_rounded,
        hue: CosHue.academics,
        sentence: l.parentAttendanceNone(name),
        support: l.parentAttendanceNoneSupport,
        onTap: open,
      );
    }

    final week = h.weekOf(today);
    final days = [for (final d in week) h.dayOf(d, today)];
    final now = h.thisWeek(today);
    final before = h.lastWeek(today);
    final month = h.month(today, today);
    final lastMonth = h.previousMonth(today);

    final sentence = switch (now) {
      Tally(marked: 0) => l.parentAttendanceWeekNone,
      Tally(absent: final n) when n > 0 => l.parentAttendanceWeekMissed(
        name,
        n,
      ),
      Tally(partial: final n) when n > 0 => l.parentAttendanceWeekPartial(
        name,
        n,
      ),
      Tally(late: final n) when n > 0 => l.parentAttendanceWeekLate(name, n),
      _ => l.parentAttendanceWeekAll(name),
    };

    final monthRate = month.rate;
    final classRate = ref.watch(classAttendanceProvider(child.id)).value;
    final support = [
      if (now.marked > 0)
        l.parentAttendanceDaysMarked(now.attended.round(), now.marked)
      else if (before.marked > 0)
        l.parentAttendanceLastWeek(before.attended.round(), before.marked),
      if (monthRate != null)
        lastMonth.rate == null
            ? l.parentAttendanceMonth(percentText(monthRate))
            : l.parentAttendanceMonthVs(
                percentText(monthRate),
                percentText(lastMonth.rate!),
              ),
      if (classRate != null) l.parentAttendanceClass(percentText(classRate)),
    ].join(' · ');

    // This month against last: a week is too few days for a percentage
    // to mean much, and the support line already says the week in days.
    Widget? delta;
    if (monthRate != null && lastMonth.rate != null) {
      final diff = (monthRate - lastMonth.rate!).round();
      if (diff != 0) {
        delta = Semantics(
          label: l.parentVsLastMonth,
          child: DeltaChip(
            label: '${diff.abs()}%',
            direction: diff.sign,
            good: diff > 0,
          ),
        );
      }
    }

    final todayIndex = week.indexWhere((d) => d == today);
    return InsightCard(
      key: const Key('insight-attendance'),
      label: l.parentAttendanceLabel,
      icon: Icons.event_available_rounded,
      hue: CosHue.academics,
      sentence: sentence,
      support: support.isEmpty ? null : support,
      delta: delta,
      visual: AttendanceWeek(
        days: days,
        labels: weekdayLabels(context, count: days.length),
        today: todayIndex < 0 ? null : todayIndex,
      ),
      placement: InsightVisualPlacement.below,
      action: l.parentSeeAttendance,
      onTap: open,
    );
  }
}

// ------------------------------------------------------------------ fees

/// "₹4,200 to pay for Kavya", with the year's paid share and the pay button.
class FeesInsight extends ConsumerWidget {
  const FeesInsight({super.key, required this.child});

  final Child child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final fees = ref.watch(feesProvider);
    final name = firstName(child.fullName);
    void open() => CosShellScope.maybeOf(context)?.select('fees');

    final fetched = fees.value;
    if (fetched == null) {
      if (fees.error case final ParentFailure failure) {
        return failurePanel(
          context,
          failure,
          compact: true,
          forbidden: l.parentFeesNotShared,
          onRetry: () => ref.read(feesProvider.notifier).refresh(),
        );
      }
      return const Shimmer(
        key: Key('fees-loading'),
        child: SkeletonInsightCard(),
      );
    }

    final overview = fetched.value;
    final dues = overview.duesFor(child.id);
    final yearLine = l.parentFeesYear(
      overview.collected.display,
      overview.billed.display,
      overview.academicYear,
    );
    final share = SegmentBar(
      semanticLabel: yearLine,
      segments: [
        (value: overview.collected.paise.toDouble(), tone: CosTone.positive),
        if (overview.outstanding.paise > 0)
          (
            value: overview.outstanding.paise.toDouble(),
            // This child's card: red only when this child is late.
            tone: dues?.overdue ?? false ? CosTone.alert : CosTone.attention,
          ),
      ],
    );

    if (dues == null) {
      return InsightCard(
        key: const Key('insight-fees'),
        label: l.parentFeesLabel,
        icon: Icons.account_balance_wallet_rounded,
        hue: CosHue.finance,
        sentence: l.parentFeesClear(name),
        support: overview.billed.isZero ? l.parentFeesNoneBilled : yearLine,
        visual: overview.billed.isZero ? null : share,
        placement: InsightVisualPlacement.below,
        action: l.parentSeeFees,
        onTap: open,
      );
    }

    final invoices = ref.watch(childInvoicesProvider(child.id)).value;
    final next = invoices
        ?.where((i) => i.payable)
        .fold<DateTime?>(
          null,
          (soonest, i) =>
              soonest == null || i.dueOn.isBefore(soonest) ? i.dueOn : soonest,
        );
    // The summary has one figure, everything owed. When only part of it is
    // past its date the sentence names that part - "₹4,200 overdue", not the
    // ₹8,400 that includes next month's bill - and says the rest beside it.
    // Until the bills arrive, the summary is all there is.
    final late = invoices
        ?.where((i) => i.overdueOn(clock.now()))
        .fold<int>(0, (sum, i) => sum + i.owed.paise);
    final partlyLate =
        late != null && late > 0 && late < dues.outstanding.paise;
    final overdueAmount = partlyLate
        ? rupeesFromPaise(late)
        : dues.outstanding.display;
    final bills = invoices?.where((i) => i.payable).length ?? dues.invoices;
    return InsightCard(
      key: const Key('insight-fees'),
      label: l.parentFeesLabel,
      icon: Icons.account_balance_wallet_rounded,
      hue: CosHue.finance,
      tone: dues.overdue ? CosTone.alert : null,
      sentence: dues.overdue
          ? l.parentFeesOverdue(overdueAmount, name)
          : l.parentFeesDue(dues.outstanding.display, name),
      support: [
        if (dues.overdue)
          l.parentFeesOverdueDays(dues.overdueDays)
        else if (next != null)
          l.parentFeesDueBy(shortDate(context, next))
        else
          l.parentFeesNothingOverdue,
        if (dues.overdue && partlyLate)
          l.parentFeesOwedInAll(dues.outstanding.display),
        l.parentFeesBills(bills),
      ].join(' · '),
      visual: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          share,
          const SizedBox(height: 6),
          Text(
            yearLine,
            style: context.style(
              CosMobileType.caption,
              context.tokens.colorTextMuted,
            ),
          ),
          const SizedBox(height: CosSpace.base),
          PayAction(child: child, amount: dues.outstanding.display),
        ],
      ),
      placement: InsightVisualPlacement.below,
      action: l.parentSeeFees,
      onTap: open,
    );
  }
}

// ------------------------------------------------------------------ results

/// "Kavya scored 82% in Term 2", with the trend across exams.
class ResultsInsight extends ConsumerWidget {
  const ResultsInsight({super.key, required this.child});

  final Child child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final results = ref.watch(childResultsProvider(child.id));
    final name = firstName(child.fullName);
    void open() => context.push(ParentPaths.results);

    final fetched = results.value;
    if (fetched == null) {
      if (results.error case final ParentFailure failure) {
        return failurePanel(
          context,
          failure,
          compact: true,
          forbidden: l.parentResultsNotShared,
          onRetry: () =>
              ref.read(childResultsProvider(child.id).notifier).refresh(),
        );
      }
      return const Shimmer(
        key: Key('results-loading'),
        child: SkeletonInsightCard(),
      );
    }

    final reports = fetched.value;
    if (reports.isEmpty) {
      return InsightCard(
        key: const Key('insight-results'),
        label: l.parentResultsLabel,
        icon: Icons.insights_rounded,
        hue: CosHue.exams,
        sentence: l.parentResultsNone(name),
        support: l.parentResultsNoneSupport,
      );
    }

    final latest = reports.last;
    final previous = reports.length > 1 ? reports[reports.length - 2] : null;
    final percent = latest.percent;
    final classAverage = ref
        .watch(classExamAveragesProvider(child.id))
        .value?[latest.examId];
    final best = latest.best;
    final trend = [
      for (final r in reports)
        if (r.percent != null) r.percent!,
    ];

    Widget? delta;
    if (percent != null && previous?.percent != null) {
      final diff = (percent - previous!.percent!).round();
      if (diff != 0) {
        delta = Semantics(
          label: l.parentSinceExam(previous.examName),
          child: DeltaChip(
            label: '${diff.abs()}%',
            direction: diff.sign,
            good: diff > 0,
          ),
        );
      }
    }

    return InsightCard(
      key: const Key('insight-results'),
      label: l.parentResultsLabelExam(latest.examName),
      icon: Icons.insights_rounded,
      hue: CosHue.exams,
      tone: latest.notPassed > 0 ? CosTone.attention : null,
      sentence: percent == null
          ? l.parentResultsOut(name, latest.examName)
          : l.parentResultsScored(name, percentText(percent), latest.examName),
      support: [
        if (latest.notPassed > 0)
          l.parentResultsNeedsSupport(latest.notPassed)
        else if (best != null)
          l.parentResultsBest(
            best.subjectName,
            best.grade ?? percentText(best.percentage!),
          ),
        if (previous?.percent != null)
          l.parentResultsWas(previous!.examName, percentText(previous.percent!))
        else
          l.parentResultsSubjects(latest.subjects.length),
        if (classAverage != null)
          l.parentResultsClass(percentText(classAverage)),
      ].join(' · '),
      delta: delta,
      visual: trend.length < 2
          ? null
          : Sparkline(
              values: trend,
              height: 44,
              minSpan: Sparkline.percentSpan,
              semanticLabel: l.parentResultsTrend(
                trend.map(percentText).join(', '),
              ),
            ),
      placement: InsightVisualPlacement.below,
      action: l.parentSeeResults,
      onTap: open,
    );
  }
}

// ------------------------------------------------------------------ messages

/// Unread messages, from S3-MOB-16's count when it lands.
class MessagesInsight extends ConsumerWidget {
  const MessagesInsight({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final unread = ref.watch(unreadMessagesProvider);
    // Unknown is said by saying nothing: "0 unread" would be a guess.
    final count = unread.value;
    if (count == null) return const SizedBox.shrink();
    return InsightCard(
      key: const Key('insight-messages'),
      label: l.parentMessagesLabel,
      icon: Icons.chat_bubble_rounded,
      hue: CosHue.operations,
      sentence: count == 0 ? l.parentMessagesNone : l.chatUnread(count),
      support: count == 0
          ? l.parentMessagesNoneSupport
          : l.parentMessagesSupport,
      visual: count == 0 ? null : CountBadge(count: count),
      action: l.parentOpenMessages,
      onTap: () => CosShellScope.maybeOf(context)?.select('messages'),
    );
  }
}

// ------------------------------------------------------------------ homework

class _HomeworkInsight extends StatelessWidget {
  const _HomeworkInsight({required this.child, required this.due});

  final Child child;
  final HomeworkDue due;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final name = firstName(child.fullName);
    return InsightCard(
      key: const Key('insight-homework'),
      label: l.parentHomeworkLabel,
      icon: Icons.edit_note_rounded,
      hue: CosHue.academics,
      tone: due.overdue > 0 ? CosTone.attention : null,
      sentence: due.due == 0
          ? l.parentHomeworkNone(name)
          : l.parentHomeworkDue(name, due.due),
      support: [
        if (due.overdue > 0) l.parentHomeworkOverdue(due.overdue),
        if (due.nextTitle != null && due.nextDueOn != null)
          l.parentHomeworkNext(
            due.nextTitle!,
            shortDate(context, due.nextDueOn!),
          ),
      ].join(' · '),
      onTap: () => CosShellScope.maybeOf(context)?.select('learn'),
    );
  }
}

// ------------------------------------------------------------------ the way in

/// The detail, one tap each: attendance, results, notices, and homework
/// (greyed, saying why, until it can be read).
class _ChildLinks extends ConsumerWidget {
  const _ChildLinks({
    required this.child,
    required this.homework,
    required this.held,
  });

  final Child child;
  final bool homework;

  /// What the school holds, or null when not known (heldModulesProvider).
  final Set<String>? held;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final notices = ref.watch(noticesProvider).value?.value;
    final latest = notices?.notices
        .where((n) => !n.withdrawn && n.body != null)
        .firstOrNull;
    final unreadNotices = notices?.unread ?? 0;

    Widget mark(IconData icon, CosHue hue) =>
        ModuleMark(icon: icon, hue: hue, size: 40);

    return CosCard(
      padding: EdgeInsets.zero,
      child: CosListGroup(
        children: [
          if (holds(held, ParentCardModules.attendance))
            CosListRow(
              key: const Key('open-attendance'),
              leading: mark(Icons.event_available_rounded, CosHue.academics),
              title: l.parentAttendanceTitle,
              subtitle: l.parentAttendanceRowSub,
              onTap: () => context.push(ParentPaths.attendance),
            ),
          if (holds(held, ParentCardModules.results))
            CosListRow(
              key: const Key('open-results'),
              leading: mark(Icons.insights_rounded, CosHue.exams),
              title: l.parentResultsTitle,
              subtitle: l.parentResultsRowSub,
              onTap: () => context.push(ParentPaths.results),
            ),
          CosListRow(
            key: const Key('open-notices'),
            leading: mark(Icons.campaign_rounded, CosHue.operations),
            title: l.parentNoticesTitle,
            subtitle: latest == null ? l.parentNoticesRowSub : _preview(latest),
            trailing: unreadNotices > 0
                ? CountBadge(count: unreadNotices)
                : null,
            onTap: () => context.push(ParentPaths.notices),
          ),
          CosListRow(
            key: const Key('open-kit'),
            leading: mark(Icons.menu_book_rounded, CosHue.academics),
            title: l.kitTitle,
            subtitle: l.kitRowSub,
            onTap: () => context.push(ParentPaths.childKit(child.id)),
          ),
          CosListRow(
            key: const Key('open-library'),
            leading: mark(Icons.local_library_rounded, CosHue.academics),
            title: l.booksTitle,
            subtitle: l.booksRowSub,
            onTap: () => context.push(ParentPaths.childLibrary(child.id)),
          ),
          CosListRow(
            key: const Key('open-reading'),
            leading: mark(Icons.auto_awesome_rounded, CosHue.exams),
            title: l.readingTitle,
            subtitle: l.readingRowSub,
            onTap: () => context.push(ParentPaths.childReading(child.id)),
          ),
          if (!homework && holds(held, ParentCardModules.homework))
            CosListRow(
              key: const Key('homework-coming'),
              leading: mark(Icons.edit_note_rounded, CosHue.finance),
              title: l.parentHomeworkLabel,
              subtitle: l.parentHomeworkComing,
              enabled: false,
            ),
        ],
      ),
    );
  }

  static String _preview(Notice n) {
    final line = n.body!.split('\n').first.trim();
    return line.length <= 80 ? line : '${line.substring(0, 79)}…';
  }
}
