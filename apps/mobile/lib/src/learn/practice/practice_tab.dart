import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/learn/learn_parts.dart';
import 'package:campus_os_mobile_core/learn/learner.dart';
import 'package:campus_os_mobile_core/learn/preview.dart';
import 'package:campus_os_mobile_core/learn/practice/practice_models.dart';
import 'package:campus_os_mobile_core/learn/practice/practice_providers.dart';
import '../../home/school_drawer.dart';

/// The student's Practice tab: a few minutes a day, made worth coming back
/// to.
///
/// It leads with the streak - days in a row - and the week as seven discs,
/// then what is suggested (and why, in a sentence), then the teachers' sets
/// with the best score on each, then the badges earned. Everything about
/// progress here is the pupil's own and only ever compared with themselves:
/// no rank, no class average.
class PracticeTab extends ConsumerWidget {
  const PracticeTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final learner = ref.watch(learnerProvider(Flavor.student));
    final log = ref.watch(practiceLogProvider).value ?? const PracticeLog();

    return CosTabPage(
      header: CosPageHeader(
        // A top bar in the app's colour (owner, 2026-11-19).
        bar: true,
        leading: const DrawerMenuButton(),

        title: l.navPractice,
        subtitle: l.learnPracticeSubtitle,
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          final id = learner.value?.studentId;
          if (id != null) ref.invalidate(practiceSetsProvider(id));
        },
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            CosContent(
              child: Padding(
                padding: const EdgeInsets.only(bottom: CosSpace.section),
                child: LearnAsync<LearnerRef?>(
                  value: learner,
                  errorTitle: l.learnPracticeErrorTitle,
                  onRetry: () => ref.invalidate(learnSelfProvider),
                  loading: const CosStack(
                    children: [SkeletonInsightCard(), SkeletonList()],
                  ),
                  data: (who) => who == null
                      ? StatePanel(
                          state: ScreenState.noPermission,
                          title: l.learnNoStudentTitle,
                          message: l.learnNoStudentBody,
                        )
                      : _Body(studentId: who.studentId, log: log),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Body extends ConsumerWidget {
  const _Body({required this.studentId, required this.log});

  final String studentId;
  final PracticeLog log;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final sets = ref.watch(practiceSetsProvider(studentId));
    return CosStack(
      children: [
        if (ref.watch(learnPreviewProvider))
          PreviewBanner(message: l.learnPracticePreview),
        LearnAsync<List<PracticeSet>>(
          value: sets,
          errorTitle: l.learnPracticeErrorTitle,
          comingTitle: l.learnPracticeComingTitle,
          comingBody: l.learnPracticeComingBody,
          onRetry: () => ref.invalidate(practiceSetsProvider(studentId)),
          loading: const CosStack(
            children: [SkeletonInsightCard(), SkeletonList()],
          ),
          data: (all) {
            final suggested = [
              for (final s in all)
                if (s.source == PracticeSource.suggested) s,
            ];
            final teachers = [
              for (final s in all)
                if (s.source == PracticeSource.teacher) s,
            ];
            return CosStack(
              children: [
                _StreakCard(
                  log: log,
                  firstSet: suggested.firstOrNull ?? teachers.firstOrNull,
                ),
                _WeekStats(log: log),
                if (suggested.isNotEmpty) ...[
                  CosSectionHeader(title: l.learnPracticeSuggested),
                  for (var i = 0; i < suggested.length; i++)
                    Appear(
                      index: i,
                      child: PracticeSetCard(set: suggested[i], log: log),
                    ),
                ],
                if (teachers.isNotEmpty) ...[
                  CosSectionHeader(title: l.learnPracticeFromTeachers),
                  for (var i = 0; i < teachers.length; i++)
                    Appear(
                      index: i,
                      child: PracticeSetCard(set: teachers[i], log: log),
                    ),
                ],
                if (all.isEmpty)
                  StatePanel(
                    state: ScreenState.empty,
                    title: l.learnPracticeEmptyTitle,
                    message: l.learnPracticeEmptyBody,
                  ),
                CosSectionHeader(title: l.learnPracticeBadges),
                _Badges(log: log),
              ],
            );
          },
        ),
      ],
    );
  }
}

/// The one ink card: the streak, the week, and the next thing to do.
class _StreakCard extends StatelessWidget {
  const _StreakCard({required this.log, required this.firstSet});

  final PracticeLog log;
  final PracticeSet? firstSet;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final streak = log.streak;
    final today = log.practisedToday;
    return CosCard(
      key: const Key('practice-streak'),
      kind: CosCardKind.ink,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // A wrap, not a row: at 200% the counter takes a line of its own.
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: CosSpace.tight,
            runSpacing: CosSpace.tight,
            children: [
              CosOverline(
                l.learnPracticeStreakLabel,
                color: t.colorTextOnInkMuted,
              ),
              // "0-day streak" beside the learning streak's "9-day streak"
              // on Today read as a fault (seen on the phone, S3-MOB-18): no
              // counter until there is something to count.
              if (streak > 0) StreakCounter(days: streak),
            ],
          ),
          const SizedBox(height: CosSpace.tight),
          Text(
            streak == 0
                ? l.learnPracticeStreakStart
                : today
                ? l.learnPracticeStreakKept(streak)
                : l.learnPracticeStreakKeep(streak),
            style: context.style(CosMobileType.title, t.colorTextOnInk),
          ),
          const SizedBox(height: CosSpace.base),
          _PracticeWeek(week: log.thisWeek),
          if (!today && firstSet != null) ...[
            const SizedBox(height: CosSpace.base),
            CosButton(
              key: const Key('practice-now'),
              label: l.learnPracticeNow(firstSet!.minutes),
              icon: Icons.bolt_rounded,
              variant: CosButtonVariant.onInk,
              expand: true,
              onPressed: () =>
                  context.push('/learning/practice/${firstSet!.id}'),
            ),
          ],
        ],
      ),
    );
  }
}

/// Monday to Sunday: a flame for a day practised, a ring for today, a
/// quiet dot for the rest.
class _PracticeWeek extends StatelessWidget {
  const _PracticeWeek({required this.week});

  final List<bool> week;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final now = clock.now();
    final monday = DateTime(now.year, now.month, now.day - (now.weekday - 1));
    final locale = Localizations.localeOf(context).toLanguageTag();
    final todayIndex = now.weekday - 1;
    return Row(
      children: [
        for (var i = 0; i < 7; i++)
          Expanded(
            child: Builder(
              builder: (context) {
                final day = DateTime(monday.year, monday.month, monday.day + i);
                final name = DateFormat.E(locale).format(day);
                final done = week[i];
                final isToday = i == todayIndex;
                return Semantics(
                  label: done
                      ? l.learnPracticeDayDone(
                          DateFormat.EEEE(locale).format(day),
                        )
                      : l.learnPracticeDayNot(
                          DateFormat.EEEE(locale).format(day),
                        ),
                  excludeSemantics: true,
                  child: Column(
                    children: [
                      Container(
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: done ? t.colorAccentLime : null,
                          border: done
                              ? null
                              : Border.all(
                                  color: isToday
                                      ? t.colorAccentLime
                                      : t.colorBorderOnInk,
                                  width: isToday ? 2 : 1,
                                ),
                        ),
                        child: done
                            ? PopIn(
                                child: Icon(
                                  Icons.local_fire_department_rounded,
                                  size: 20,
                                  color: t.colorSurfaceInk,
                                ),
                              )
                            : null,
                      ),
                      const SizedBox(height: 4),
                      Text(
                        name,
                        maxLines: 1,
                        overflow: TextOverflow.clip,
                        style: CosMobileType.caption.copyWith(
                          fontSize: 12,
                          color: isToday
                              ? t.colorTextOnInk
                              : t.colorTextOnInkMuted,
                          fontWeight: isToday
                              ? CosWeight.bold
                              : CosWeight.medium,
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
      ],
    );
  }
}

/// Right answers this week against last week.
class _WeekStats extends StatelessWidget {
  const _WeekStats({required this.log});

  final PracticeLog log;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final r = log.rightAnswers;
    final diff = r.thisWeek - r.lastWeek;
    return InsightCard(
      key: const Key('practice-week'),
      label: l.learnPracticeWeekLabel,
      icon: Icons.insights_rounded,
      hue: CosHue.exams,
      sentence: r.thisWeek == 0
          ? l.learnPracticeWeekNone
          : l.learnPracticeWeekRight(r.thisWeek),
      support: r.lastWeek == 0 && r.thisWeek == 0
          ? l.learnPracticeWeekHint
          : l.learnPracticeWeekVs(r.lastWeek),
      delta: r.lastWeek == 0 && r.thisWeek == 0
          ? null
          : DeltaChip(
              label: diff == 0 ? l.deltaSame : '${diff.abs()}',
              direction: diff.sign,
              good: diff >= 0,
            ),
    );
  }
}

/// One practice set: its subject, how long, and the best score so far.
class PracticeSetCard extends StatelessWidget {
  const PracticeSetCard({super.key, required this.set, required this.log});

  final PracticeSet set;
  final PracticeLog log;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final best = log.bestFor(set.id);
    void start() => context.push('/learning/practice/${set.id}');
    return CosCard(
      key: Key('practice-${set.id}'),
      onTap: start,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SubjectMark(subject: set.subjectName),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    CosOverline([set.subjectName, ?set.topic].join(' · ')),
                    const SizedBox(height: 2),
                    Text(
                      set.title,
                      style: context.style(CosMobileType.subtitle),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      l.learnPracticeSize(set.questions.length, set.minutes),
                      style: context.style(
                        CosMobileType.caption,
                        t.colorTextMuted,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: CosSpace.tight),
              if (best == null)
                StatusPill(label: l.learnPracticeNew, tone: CosTone.accent)
              else
                ProgressRing(
                  value: best.score,
                  size: 48,
                  tone: best.score >= 0.8
                      ? CosTone.positive
                      : best.score >= 0.5
                      ? CosTone.accent
                      : CosTone.attention,
                  semanticLabel: l.learnPracticeBest(best.percent),
                  center: Text(
                    '${best.percent}',
                    style: context
                        .style(CosMobileType.caption)
                        .copyWith(
                          fontWeight: CosWeight.bold,
                          fontFeatures: tabularFigures,
                        ),
                  ),
                ),
            ],
          ),
          if (set.reason != null) ...[
            const SizedBox(height: CosSpace.tight),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  Icons.auto_awesome_rounded,
                  size: 16,
                  color: t.colorTextMuted,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    set.reason!,
                    style: context.style(
                      CosMobileType.caption,
                      t.colorTextSecondary,
                    ),
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: CosSpace.base),
          CosButton(
            label: best == null ? l.learnPracticeStart : l.learnPracticeAgain,
            icon: best == null
                ? Icons.play_arrow_rounded
                : Icons.replay_rounded,
            variant: CosButtonVariant.tonal,
            size: CosButtonSize.small,
            onPressed: start,
          ),
        ],
      ),
    );
  }
}

/// What has been earned, and what is next to earn - greyed, never hidden.
class _Badges extends StatelessWidget {
  const _Badges({required this.log});

  final PracticeLog log;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final streak = log.streak;
    final best = log.attempts.isEmpty
        ? 0
        : log.attempts.map((a) => a.percent).reduce((a, b) => a > b ? a : b);
    return Wrap(
      spacing: CosSpace.base,
      runSpacing: CosSpace.base,
      children: [
        AchievementBadge(
          label: l.learnBadgeFirst,
          icon: Icons.flag_rounded,
          earned: log.attempts.isNotEmpty,
          hue: CosHue.academics,
        ),
        AchievementBadge(
          label: l.learnBadgeStreak3,
          icon: Icons.local_fire_department_rounded,
          earned: streak >= 3,
          hue: CosHue.finance,
        ),
        AchievementBadge(
          label: l.learnBadgePerfect,
          icon: Icons.workspace_premium_rounded,
          earned: best == 100,
          hue: CosHue.exams,
        ),
        AchievementBadge(
          label: l.learnBadgeStreak7,
          icon: Icons.emoji_events_rounded,
          earned: streak >= 7,
          hue: CosHue.operations,
        ),
      ],
    );
  }
}
