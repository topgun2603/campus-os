import 'dart:async';

import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import '../exams/child_date_sheets.dart';
import '../home/home_parts.dart';
import '../home/school_drawer.dart';
import '../home/school_tabs.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import '../learn/my_courses_card.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_first.dart';
import 'package:campus_os_mobile_core/sync/mirror_banner.dart';
import 'package:campus_os_mobile_core/sync/needs_attention.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'homework_due.dart';
import 'student_failure.dart';
import 'student_insights.dart';
import 'student_models.dart';
import 'student_providers.dart';
import 'student_routes.dart';
import 'student_widgets.dart';

/// The pupil's Today: what is on, what is due, how their learning is going,
/// how their last results went, and what the school said.
///
/// Leads with insight cards (apps/mobile/docs/design.md): each a sentence in
/// the pupil's words, what it is compared with, and a small picture. Every
/// card has its own five states, so a source that is not built yet or not
/// open to a pupil's login shows as itself and the rest of the day still
/// reads.
class StudentTodayTab extends ConsumerStatefulWidget {
  const StudentTodayTab({super.key});

  @override
  ConsumerState<StudentTodayTab> createState() => _StudentTodayTabState();
}

/// Where the last streak celebration is remembered, so a milestone is
/// celebrated once, on the day it is earned.
const celebratedStreakKey = 'student.celebrated_streak';

class _StudentTodayTabState extends ConsumerState<StudentTodayTab> {
  @override
  void initState() {
    super.initState();
    ref.listenManual(learningStreakProvider, (_, next) {
      final streak = next.value;
      if (streak != null) _celebrate(streak);
    }, fireImmediately: true);
  }

  Future<void> _celebrate(LearningStreak streak) async {
    final days = milestoneReached(streak);
    if (days == null) return;
    final store = ref.read(keyValueStoreProvider);
    final now = clock.now();
    final marker =
        '${DateTime(now.year, now.month, now.day).toIso8601String()}:$days';
    if (await store.read(celebratedStreakKey) == marker) return;
    await store.write(celebratedStreakKey, marker);
    if (!mounted) return;
    final l = AppLocalizations.of(context);
    await showCelebration(
      context,
      title: l.studentStreakCelebrateTitle(days),
      message: l.studentStreakCelebrateBody(days),
      icon: Icons.local_fire_department_rounded,
    );
  }

  Future<void> _refresh() async {
    ref
      ..invalidate(studentSelfProvider)
      ..invalidate(studentWeekProvider)
      ..invalidate(studentResultsProvider)
      ..invalidate(announcementsProvider)
      ..invalidate(learningStreakProvider)
      ..invalidate(studentHomeworkDueProvider);
    unawaited(ref.read(syncControllerProvider.notifier).syncNow());
    await ref
        .read(studentSelfProvider.future)
        .then<void>((_) {}, onError: (Object _) {});
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final me = ref.watch(studentSelfProvider);
    final pupil = me.value;
    final streak = pupil == null
        ? null
        : ref.watch(learningStreakProvider).value;

    final header = CosHomeHeader(
      brand: Flavor.student.title,
      kicker: longDate(context, clock.now()),
      title: pupil == null
          ? greeting(l)
          : l.studentTodayGreeting(greeting(l), pupil.firstName),
      subtitle: pupil == null
          ? l.taglineStudent
          : [?pupil.classLabel, pupil.branchName].join(' · '),
      loading: me.isLoading && !me.hasValue,
      leading: pupil == null
          ? null
          : CosAvatar(name: pupil.fullName, onInk: true),
      menu: const DrawerMenuButton(),
      actions: const [AccountMenu()],
      bottom: streak != null && streak.current > 0
          ? Align(
              alignment: AlignmentDirectional.centerStart,
              child: StreakCounter(
                key: const Key('header-streak'),
                days: streak.current,
              ),
            )
          : null,
    );

    final List<Widget> cards = me.when(
      data: (p) => [
        if (hasStuckChanges(ref)) const NeedsAttentionBanner(),
        _YourDay(pupil: p),
        // Only where the school has homework (smart_lms): Sairam's plan has
        // no LMS, and the card was a "Not available to you" panel.
        if (holds(ref.watch(heldModulesProvider), const {'smart_lms'}))
          _HomeworkCard(pupil: p),
        if (streak != null) _StreakCard(streak: streak),
        // The published exam timetable (S4-MOB-42), before the results.
        ChildDateSheetCard(
          studentId: p.id,
          onOpen: () => context.push(studentExamsPath),
        ),
        const _ResultsCard(),
        const _NoticesSection(),
        // Courses are the LMS too: a school without it has none to show.
        if (holds(ref.watch(heldModulesProvider), const {'smart_lms'}))
          const MyCoursesCard(flavor: Flavor.student),
      ],
      error: (error, _) => [
        StudentFailurePanel(
          key: const Key('today-failure'),
          error: error,
          feature: l.navToday,
          errorTitle: l.studentTodayError,
          onRetry: _refresh,
        ),
        // An open learner has no timetable, but their courses are theirs.
        if (StudentFailure.of(error).kind == StudentFailureKind.notAPupil)
          const MyCoursesCard(flavor: Flavor.student),
      ],
      loading: () => [
        const Shimmer(
          key: Key('state-loading'),
          child: CosStack(
            gap: CosSpace.loose,
            children: [
              SkeletonInsightCard(),
              SkeletonInsightCard(),
              SkeletonInsightCard(visual: false),
            ],
          ),
        ),
      ],
    );

    return CosTabPage(
      header: header,
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: ListView(
          key: const Key('student-today'),
          // Pull to refresh works on a short day too.
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.zero,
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

/// "Science is next, at 10:20" and the day's lessons under it.
class _YourDay extends ConsumerWidget {
  const _YourDay({required this.pupil});

  final StudentSelf pupil;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final week = ref.watch(studentWeekProvider);
    void openWeek() => context.push(studentTimetablePath);
    return CosStack(
      key: const Key('your-day'),
      children: [
        CosSectionHeader(
          title: l.studentYourDay,
          action: week.hasValue ? l.studentFullWeek : null,
          onAction: week.hasValue ? openWeek : null,
        ),
        if (week.hasValue && ref.watch(studentWeekFeedProvider).stale)
          MirrorBanner(
            feed: ref.watch(studentWeekFeedProvider),
            onRetry: () => retryFeed(ref, studentWeekProvider),
          ),
        ...week.when(
          data: (w) => _day(context, w, openWeek),
          error: (error, _) => [
            StudentFailurePanel(
              error: error,
              feature: l.studentTimetableTitle,
              errorTitle: l.studentTimetableError,
              onRetry: () => retryFeed(ref, studentWeekProvider),
              compact: true,
            ),
          ],
          loading: () => [
            const Shimmer(
              key: Key('state-loading'),
              child: SkeletonInsightCard(),
            ),
          ],
        ),
      ],
    );
  }

  List<Widget> _day(BuildContext context, StudentWeek week, VoidCallback open) {
    final l = AppLocalizations.of(context);
    final now = clock.now();
    final plan = planFor(week, now);
    if (week.periods.isEmpty || week.lessons.isEmpty) {
      return [
        StatePanel(
          state: ScreenState.empty,
          title: l.studentTimetableEmptyTitle,
          message: l.studentTimetableEmptyBody,
          compact: true,
        ),
      ];
    }
    String subject(DaySlot s) =>
        s.lesson?.subjectName ?? l.studentLessonUnnamed;
    String where(DaySlot s) =>
        [?s.lesson?.room, ?s.lesson?.teacherName].join(' · ');

    final String sentence;
    final List<String> support;
    final upcoming = nextSchoolDay(week, now);
    final nextDay = upcoming == null
        ? null
        : l.studentNextSchoolDay(
            subject(upcoming.first),
            weekdayName(context, upcoming.date.weekday),
            clockTime(upcoming.first.period.startsAt),
          );
    if (plan.current case final on?) {
      sentence = l.studentNowOn(subject(on), clockTime(on.period.endsAt));
      support = [
        if (where(on).isNotEmpty) where(on),
        if (plan.next case final then?)
          l.studentThenNext(subject(then), clockTime(then.period.startsAt)),
      ];
    } else if (plan.next case final next?) {
      sentence = l.studentNextUp(
        subject(next),
        clockTime(next.period.startsAt),
      );
      support = [
        if (where(next).isNotEmpty) where(next),
        l.studentLessonsLeft(
          plan.lessons.length - plan.done,
          plan.lessons.length,
        ),
      ];
    } else if (plan.over) {
      sentence = l.studentDayDone;
      support = [?nextDay];
    } else {
      sentence = l.studentNoLessonsToday;
      support = [?nextDay];
    }

    final total = plan.lessons.length;
    return [
      InsightCard(
        key: const Key('next-up'),
        label: l.studentDayLabel(weekdayName(context, now.weekday)),
        icon: Icons.schedule_rounded,
        hue: CosHue.academics,
        sentence: sentence,
        support: support.isEmpty ? null : support.join(' · '),
        visual: plan.isSchoolDay
            ? ProgressRing(
                value: total == 0 ? 0 : plan.done / total,
                size: 56,
                center: Text(
                  '${plan.done}/$total',
                  textScaler: TextScaler.noScaling,
                  style: context
                      .style(CosMobileType.label)
                      .copyWith(fontFeatures: tabularFigures),
                ),
                semanticLabel: l.studentDayRing(plan.done, total),
              )
            : null,
        onTap: open,
      ),
      if (plan.isSchoolDay)
        CosListGroup(
          key: const Key('today-lessons'),
          children: [
            for (final s in plan.slots) slotRow(context, s, plan.minute, true),
          ],
        ),
    ];
  }
}

/// A period as a row, shared by Today and the timetable.
Widget slotRow(BuildContext context, DaySlot slot, int minute, bool live) {
  final l = AppLocalizations.of(context);
  final t = context.tokens;
  final p = slot.period;
  final time = clockRange(p.startsAt, p.endsAt);
  final lesson = slot.lesson;
  final when = live ? slotTime(p, minute) : SlotTime.upcoming;
  if (lesson == null) {
    final isBreak = p.kind == PeriodKind.breakTime;
    return CosListRow(
      key: Key('slot-${p.id}'),
      dense: true,
      // Smaller than a lesson's mark, in a lesson's width, so the titles
      // line up down the day (seen on the phone, S3-MOB-18).
      leading: SizedBox.square(
        dimension: 40,
        child: Center(
          child: ModuleMark(
            icon: isBreak ? Icons.free_breakfast_rounded : Icons.spa_rounded,
            tone: CosTone.neutral,
            size: 36,
          ),
        ),
      ),
      title: isBreak ? l.studentBreak : l.studentFreePeriod,
      subtitle: time,
    );
  }
  final subject = lesson.subjectName ?? l.studentLessonUnnamed;
  return CosListRow(
    key: Key('slot-${p.id}'),
    leading: ModuleMark(mark: markOf(subject), seed: subject, size: 40),
    title: subject,
    subtitle: [time, ?lesson.room, ?lesson.teacherName].join(' · '),
    trailing: switch (when) {
      SlotTime.now => StatusPill(label: l.studentNow, tone: CosTone.accent),
      SlotTime.past => Semantics(
        label: l.done,
        child: Icon(
          Icons.check_circle_rounded,
          color: t.colorTextDisabled,
          size: 22,
        ),
      ),
      SlotTime.upcoming => null,
    },
  );
}

/// Homework due, from the learning screens (S3-MOB-17).
class _HomeworkCard extends ConsumerWidget {
  const _HomeworkCard({required this.pupil});

  final StudentSelf pupil;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final due = ref.watch(studentHomeworkDueProvider(pupil.id));
    void open() => CosShellScope.maybeOf(context)?.select('homework');
    return KeyedSubtree(
      key: const Key('homework-card'),
      child: due.when(
        data: (all) {
          final s = HomeworkSummary(all, clock.now());
          if (s.allDone) {
            return InsightCard(
              label: l.studentHomeworkLabel,
              icon: Icons.edit_note_rounded,
              hue: CosHue.exams,
              sentence: l.studentHomeworkAllDone,
              support: s.total == 0
                  ? l.studentHomeworkNothingDue
                  : l.studentHomeworkHandedIn(s.handedIn, s.total),
              delta: StatusPill(
                label: l.studentAllDone,
                tone: CosTone.positive,
                icon: Icons.check_rounded,
              ),
              onTap: open,
            );
          }
          final next = s.soonest!;
          return InsightCard(
            label: l.studentHomeworkLabel,
            icon: Icons.edit_note_rounded,
            hue: CosHue.exams,
            sentence: l.studentHomeworkDue(s.pending.length),
            support: l.studentHomeworkNext(
              next.subjectName,
              next.title,
              dueWords(l, context, next.dueAt),
            ),
            delta: s.overdue > 0
                ? StatusPill(
                    label: l.studentOverdueCount(s.overdue),
                    tone: CosTone.attention,
                  )
                : s.dueToday > 0
                ? StatusPill(
                    label: l.studentDueTodayCount(s.dueToday),
                    tone: CosTone.attention,
                  )
                : null,
            visual: s.total == 0
                ? null
                : ProgressRing(
                    value: s.handedIn / s.total,
                    size: 56,
                    tone: CosTone.positive,
                    center: Text(
                      '${s.handedIn}/${s.total}',
                      textScaler: TextScaler.noScaling,
                      style: context
                          .style(CosMobileType.label)
                          .copyWith(fontFeatures: tabularFigures),
                    ),
                    semanticLabel: l.studentHomeworkHandedIn(
                      s.handedIn,
                      s.total,
                    ),
                  ),
            action: l.studentHomeworkOpen,
            onTap: open,
          );
        },
        // Refused is not the pupil's to act on - the school's plan or role
        // has no homework - so Today leaves the card out rather than
        // telling a child to ask their teacher (owner, 2026-11-19).
        error: (error, _) =>
            StudentFailure.of(error).kind == StudentFailureKind.forbidden
            ? const SizedBox.shrink()
            : StudentFailurePanel(
                error: error,
                feature: l.navHomework,
                errorTitle: l.studentHomeworkError,
                onRetry: () =>
                    ref.invalidate(studentHomeworkDueProvider(pupil.id)),
                compact: true,
              ),
        loading: () => const Shimmer(
          key: Key('state-loading'),
          child: SkeletonInsightCard(),
        ),
      ),
    );
  }
}

/// Days in a row of learning, and the last seven of them.
class _StreakCard extends StatelessWidget {
  const _StreakCard({required this.streak});

  final LearningStreak streak;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final now = clock.now();
    final best = streak.current >= 2 && streak.current >= streak.best;
    final days = [
      for (var i = 6; i >= 0; i--) now.subtract(Duration(days: i)).weekday,
    ];
    return InsightCard(
      key: const Key('streak-card'),
      label: l.studentStreakLabel,
      icon: Icons.local_fire_department_rounded,
      hue: CosHue.finance,
      sentence: l.studentStreakSentence(streak.current),
      support: [
        streak.learnedToday
            ? l.studentStreakTodayDone
            : l.studentStreakKeepGoing,
        if (!best && streak.best > 0) l.studentStreakBest(streak.best),
      ].join(' · '),
      delta: best
          ? StatusPill(
              label: l.studentStreakPersonalBest,
              tone: CosTone.positive,
              icon: Icons.emoji_events_rounded,
            )
          : null,
      visual: Semantics(
        label: l.studentStreakWeek(streak.daysThisWeek),
        excludeSemantics: true,
        child: WeekStrip(
          days: [
            for (var i = 0; i < streak.lastSevenDays.length; i++)
              streak.lastSevenDays[i] ? DayMark.present : DayMark.upcoming,
          ],
          labels: [for (final d in days) weekdayName(context, d, short: true)],
          today: 6,
        ),
      ),
      placement: InsightVisualPlacement.below,
    );
  }
}

/// The latest exam, as a pupil wants to hear it: what went best, and how it
/// compares with the one before.
class _ResultsCard extends ConsumerWidget {
  const _ResultsCard();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final results = ref.watch(studentResultsProvider);
    void open() => context.push(studentResultsPath);
    return KeyedSubtree(
      key: const Key('results-card'),
      child: results.when(
        data: (r) {
          final exam = r.latest;
          if (exam == null) {
            return StatePanel(
              state: ScreenState.empty,
              title: l.studentResultsEmptyTitle,
              message: l.studentResultsEmptyBody,
              compact: true,
            );
          }
          final best = exam.strongest;
          final overall = exam.overall;
          final before = r.before(exam)?.overall;
          final previous = r.before(exam);
          final sat = [
            for (final s in exam.subjects)
              if (s.percentage != null) s,
          ];
          return InsightCard(
            label: l.studentResultsLabel(exam.examName),
            icon: Icons.insights_rounded,
            hue: CosHue.academics,
            sentence: best == null
                ? l.studentResultsOut(exam.examName)
                : l.studentStrongest(best.subjectName, exam.examName),
            support: overall == null
                ? null
                : previous == null || before == null
                ? l.studentOverallOnly(pct(overall), sat.length)
                : l.studentOverallWas(
                    pct(overall),
                    previous.examName,
                    pct(before),
                  ),
            delta: overall == null || before == null
                ? null
                : DeltaChip(
                    label: '${points(overall - before)}%',
                    direction: points(overall - before) == 0
                        ? 0
                        : (overall > before ? 1 : -1),
                    good: overall >= before ? true : null,
                  ),
            visual: sat.length < 2
                ? null
                : MiniBarChart(
                    values: [for (final s in sat) s.percentage!],
                    labels: [for (final s in sat) markOf(s.subjectName)],
                    highlight: best == null ? null : sat.indexOf(best),
                    tone: CosTone.accent,
                    height: 64,
                    semanticLabel: [
                      for (final s in sat)
                        '${s.subjectName} ${pct(s.percentage!)}',
                    ].join(', '),
                  ),
            placement: InsightVisualPlacement.below,
            action: l.studentSeeResults,
            onTap: open,
          );
        },
        error: (error, _) => StudentFailurePanel(
          error: error,
          feature: l.studentResultsTitle,
          errorTitle: l.studentResultsError,
          noPermissionTitle: l.studentResultsNoPermissionTitle,
          noPermissionBody: l.studentResultsNoPermissionBody,
          onRetry: () => retryFeed(ref, studentResultsProvider),
          compact: true,
        ),
        loading: () => const Shimmer(
          key: Key('state-loading'),
          child: SkeletonInsightCard(),
        ),
      ),
    );
  }
}

/// The newest notices, pinned first, and the way to the rest.
class _NoticesSection extends ConsumerWidget {
  const _NoticesSection();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final notices = ref.watch(announcementsProvider);
    final list = notices.value;
    return CosStack(
      key: const Key('notices'),
      children: [
        CosSectionHeader(
          title: l.studentNoticesTitle,
          action: list != null && list.length > 3 ? l.studentSeeAll : null,
          onAction: () => context.push(studentNoticesPath),
        ),
        notices.when(
          data: (all) => all.isEmpty
              ? StatePanel(
                  state: ScreenState.empty,
                  title: l.studentNoticesEmptyTitle,
                  message: l.studentNoticesEmptyBody,
                  compact: true,
                )
              : CosListGroup(
                  children: [
                    for (final a in pinnedFirst(all).take(3))
                      noticeRow(context, a),
                  ],
                ),
          error: (error, _) => StudentFailurePanel(
            error: error,
            feature: l.studentNoticesTitle,
            errorTitle: l.studentNoticesError,
            onRetry: () => ref.invalidate(announcementsProvider),
            compact: true,
          ),
          loading: () => const Shimmer(
            key: Key('state-loading'),
            child: SkeletonList(rows: 2),
          ),
        ),
      ],
    );
  }
}

/// Pinned notices first, then newest first.
List<Announcement> pinnedFirst(List<Announcement> all) =>
    [...all]..sort((a, b) {
      if (a.pinned != b.pinned) return a.pinned ? -1 : 1;
      return b.postedAt.compareTo(a.postedAt);
    });

/// A notice as a row: who, when, and the title.
Widget noticeRow(BuildContext context, Announcement a) {
  final l = AppLocalizations.of(context);
  return CosListRow(
    key: Key('notice-${a.id}'),
    leading: ModuleMark(
      icon: a.pinned ? Icons.push_pin_rounded : Icons.campaign_rounded,
      hue: CosHue.operations,
    ),
    title: a.title,
    // Pinned in words as well as the pin: a pill at the end of the row
    // squeezed the title out at large text.
    subtitle: [
      if (a.pinned) l.studentPinned,
      l.studentNoticeFrom(a.from, postedWords(l, context, a.postedAt)),
    ].join(' · '),
    onTap: () => context.push(studentNoticesPath),
  );
}
