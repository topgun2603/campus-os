import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import '../home/home_parts.dart';
import '../home/school_drawer.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/needs_attention.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'attendance_tab.dart';
import 'exam_marks.dart';
import 'exam_marks_screens.dart';
import 'exam_timetable.dart';
import 'school_week.dart';
import '../crew/crew_controller.dart';
import '../crew/crew_duty_card.dart';
import '../home/school_tabs.dart';
import 'teacher_data.dart';
import 'teacher_routes.dart';
import 'teacher_sources.dart';
import 'teacher_widgets.dart';

/// One section's register today, as Today and the class list show it.
class SectionToday {
  const SectionToday({required this.section, required this.view});

  final TeacherSection section;
  final RegisterView view;

  int get size => view.size;
  int get marked => view.lines.where((l) => l.recorded != null).length;
  bool get taken => view.taken;
}

/// What Today says, worked out from the mirror and the outbox.
class TodayInsights {
  const TodayInsights({
    required this.sections,
    required this.todayShare,
    required this.trend,
    required this.trendDays,
    required this.runs,
    required this.failed,
    required this.conflicts,
    required this.waiting,
  });

  final List<SectionToday> sections;

  /// The share of today's marked children who are in the room, or null when
  /// nobody is marked yet.
  final double? todayShare;

  /// The share in the room on each of the last school days, oldest first.
  final List<double> trend;
  final List<String> trendDays;
  final List<AbsenceRun> runs;
  final int failed;
  final int conflicts;
  final int waiting;

  double? get trendAverage => trend.isEmpty
      ? null
      : trend.fold<double>(0, (a, b) => a + b) / trend.length;
}

/// How many school days the trend looks back over.
const trendLength = 5;

/// Builds a register for every section from rows already loaded - the same
/// join as [registerProvider], for many sections at once.
List<SectionToday> sectionsToday(
  List<TeacherSection> sections,
  List<LocalStudent> students,
  List<LocalAttendanceMark> marks,
  List<QueuedMark> queued,
  String date,
) {
  final server = {
    for (final m in marks)
      if (m.attendanceDate == date && m.periodId == null) m.studentId: m,
  };
  final mine = <String, QueuedMark>{
    for (final q in queued)
      if (q.date == date && q.periodId == null) q.studentId: q,
  };
  final bySection = <String, List<LocalStudent>>{};
  for (final s in students) {
    final id = s.sectionId;
    if (id != null) (bySection[id] ??= []).add(s);
  }
  return [
    for (final section in sections)
      SectionToday(
        section: section,
        view: RegisterView(
          lines: [
            for (final s in bySection[section.id] ?? const <LocalStudent>[])
              RegisterLine(
                student: s,
                server: server[s.id],
                queued: mine[s.id],
              ),
          ],
        ),
      ),
  ];
}

final todayInsightsProvider = Provider.autoDispose<AsyncValue<TodayInsights>>((
  ref,
) {
  final sections = ref.watch(teacherSectionsProvider);
  final students = ref.watch(teacherStudentsProvider);
  final marks = ref.watch(recentMarksProvider);
  final queued = ref.watch(queuedMarksProvider);
  final today = ref.watch(teacherTodayProvider);
  // The campuses' real calendar. While it loads, or if it never comes, the
  // assumed week stands in, and a register still proves a day open.
  final weeks =
      ref.watch(schoolWeeksProvider).value ?? const SchoolWeeks.none();
  for (final v in [sections, students, marks, queued]) {
    if (v is AsyncError) {
      return AsyncError(v.error!, v.stackTrace ?? StackTrace.empty);
    }
  }
  final s = sections.value, st = students.value, m = marks.value;
  final q = queued.value;
  if (s == null || st == null || m == null || q == null) {
    return const AsyncLoading();
  }
  final todays = sectionsToday(s, st, m, q, today);
  var marked = 0, attended = 0;
  for (final sec in todays) {
    for (final line in sec.view.lines) {
      final r = line.recorded;
      if (r == null) continue;
      marked++;
      if (r.attended) attended++;
    }
  }
  final branchOf = {for (final x in st) x.id: x.branchId};
  final open = [
    for (final mark in dayMarks(m))
      if (weeks.forBranch(branchOf[mark.studentId] ?? '').known
          ? weeks
                .forBranch(branchOf[mark.studentId] ?? '')
                .isSchoolDay(mark.attendanceDate)
          : true)
        mark,
  ];
  final days = schoolDaysBefore(
    open,
    today,
  ).take(trendLength).toList().reversed;
  final byDay = <String, List<LocalAttendanceMark>>{};
  for (final mark in open) {
    (byDay[mark.attendanceDate] ??= []).add(mark);
  }
  final trend = <double>[];
  final trendDays = <String>[];
  for (final d in days) {
    final share = attendedShare(byDay[d] ?? const []);
    if (share == null) continue;
    trend.add(share);
    trendDays.add(d);
  }
  return AsyncData(
    TodayInsights(
      sections: todays,
      todayShare: marked == 0 ? null : attended / marked,
      trend: trend,
      trendDays: trendDays,
      runs: absenceRuns(st, m, today: today, weeks: weeks),
      failed: q.where((x) => x.status == OutboxState.failed).length,
      conflicts: q.where((x) => x.status == OutboxState.conflict).length,
      waiting: q.where((x) => x.waiting).length,
    ),
  );
});

/// The teacher's home: what today holds and what needs them, in a glance
/// between two classes.
///
/// Leads with the registers (taken, and which are still to take), how many
/// children are in against the last few school days, and homework waiting
/// to be marked; then anything that needs a look - a child absent several
/// days running, a mark that did not send - and the day's periods.
class TodayTab extends ConsumerWidget {
  const TodayTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final today = ref.watch(teacherTodayProvider);
    final insights = ref.watch(todayInsightsProvider);
    final sections = insights.value?.sections ?? const <SectionToday>[];
    final status = watchMirror(
      ref,
      registerFeeds,
      hasRows: sections.isNotEmpty,
    );

    final header = CosHomeHeader(
      brand: Flavor.teacher.title,
      title: greeting(l),
      subtitle: longDay(context, today),
      menu: const DrawerMenuButton(),
      actions: const [AccountMenu()],
    );

    const skeleton = KeyedSubtree(
      key: ValueKey('state-loading'),
      child: Shimmer(
        child: CosStack(
          gap: CosSpace.loose,
          children: [
            SkeletonInsightCard(),
            SkeletonInsightCard(),
            SkeletonList(rows: 3),
          ],
        ),
      ),
    );

    final held = ref.watch(heldModulesProvider);
    // Exam papers waiting for this teacher's marks (S4-MOB-40): only for a
    // teacher who may enter them, and only once the list has come - a 403 or
    // a failure leaves no card rather than a wrong one.
    final papers = holds(held, examMarksModules)
        ? ref.watch(myMarkingProvider).value?.value
        : null;

    final gate = mirrorState(context, ref, status, loading: skeleton);
    final List<Widget> cards;
    if (gate != null) {
      cards = [gate];
    } else {
      cards = switch (insights) {
        AsyncData(:final value) when value.sections.isEmpty => [
          StatePanel(
            state: ScreenState.empty,
            title: l.teacherNoSectionsTitle,
            message: l.teacherNoSectionsBody,
          ),
        ],
        AsyncData(:final value) => [
          TeacherOfflineBanner(status: status, queued: value.waiting),
          if (hasStuckChanges(ref)) const NeedsAttentionBanner(),
          _RegistersCard(insights: value),
          ?_attendanceCard(context, value),
          const _MarkingCard(),
          if (papers != null && papers.isNotEmpty)
            ExamMarksCard(papers: papers),
          // The newest published exam's timetable (S4-MOB-41).
          if (papers != null)
            if (teacherTimetables(papers).firstOrNull case final exam?)
              ExamTimetableCard(exam: exam),
          ..._alerts(context, ref, value),
          _Periods(today: today, sections: value.sections),
        ],
        AsyncError() => [
          StatePanel(
            state: ScreenState.error,
            title: l.teacherErrorTitle,
            message: l.teacherErrorBody,
            action: l.retry,
            onAction: () => ref.invalidate(todayInsightsProvider),
          ),
        ],
        _ => [skeleton],
      };
    }
    // Bus duty first (S4-MOB-14). A driver or attendant with no class has
    // only it: the registers' panels would only say "not for you".
    final crews =
        (ref.watch(crewRoutesProvider).value?.isNotEmpty ?? false) ||
        ref.watch(crewControllerProvider).trip != null;
    final teaches = holds(held, const {'attendance', 'student_records'});
    // Only for crew: an empty slot would still take a gap in the stack.
    final shown = [
      if (crews) const CrewDutyCard(),
      if (!crews || teaches) ...cards,
      // The teacher's own kit and what they hold (S4-MOB-29).
      CosCard(
        padding: EdgeInsets.zero,
        child: CosListRow(
          key: const Key('open-my-items'),
          leading: ModuleMark(
            icon: Icons.inventory_2_rounded,
            hue: CosHue.operations,
            size: 40,
          ),
          title: l.kitMineTitle,
          subtitle: l.kitMineRowSub,
          onTap: () => context.push(myItemsPath),
        ),
      ),
    ];

    return CosTabPage(
      header: header,
      body: ListView(
        key: const Key('today-scroll'),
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
                  for (var i = 0; i < shown.length; i++)
                    Appear(index: i, child: shown[i]),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget? _attendanceCard(BuildContext context, TodayInsights v) {
    final l = AppLocalizations.of(context);
    final today = v.todayShare;
    final average = v.trendAverage;
    if (today == null && average == null) return null;
    final trend = v.trend;
    final open = v.sections.where((s) => s.size > 0);
    // Until every register is in, today's share is of the children marked so
    // far - early in the day, one class. Said so, and not set against the
    // usual as if it were the day's.
    final complete = open.every((s) => s.taken);
    final marked = open.fold<int>(0, (a, s) => a + s.marked);
    final children = open.fold<int>(0, (a, s) => a + s.size);
    final sentence = today == null
        ? l.teacherAttendanceLastDay(percentOf(trend.last))
        : complete
        ? l.teacherAttendanceToday(percentOf(today))
        : l.teacherAttendanceSoFar(percentOf(today));
    final support = [
      if (today != null && !complete) l.teacherChildrenMarked(marked, children),
      if (average != null)
        l.teacherAttendanceAverage(trend.length, percentOf(average)),
    ].join(' · ');
    final delta = today == null || average == null || !complete
        ? null
        : percentOf(today) - percentOf(average);
    return InsightCard(
      key: const Key('insight-attendance'),
      label: l.teacherAttendanceLabel,
      icon: Icons.groups_rounded,
      hue: CosHue.academics,
      sentence: sentence,
      support: support.isEmpty ? null : support,
      delta: delta == null
          ? null
          : DeltaChip(
              label: '${delta.abs()}%',
              direction: delta.sign,
              good: delta == 0 ? null : delta > 0,
            ),
      visual: trend.length < 2
          ? null
          : Sparkline(
              values: [...trend, ?today],
              semanticLabel: l.teacherAttendanceTrend(
                trend.length,
                percentOf(trend.first),
                percentOf(today ?? trend.last),
              ),
              tone: CosTone.positive,
              height: 40,
              // Shares of one, not percentages.
              minSpan: Sparkline.percentSpan / 100,
            ),
      placement: InsightVisualPlacement.below,
    );
  }

  List<Widget> _alerts(BuildContext context, WidgetRef ref, TodayInsights v) {
    final l = AppLocalizations.of(context);
    final scope = CosShellScope.maybeOf(context);
    final bySection = {for (final s in v.sections) s.section.id: s.section};
    final rows = <Widget>[
      if (v.failed > 0)
        CosListRow(
          key: const Key('alert-failed'),
          leading: const ModuleMark(
            icon: Icons.sync_problem_rounded,
            tone: CosTone.alert,
          ),
          title: l.teacherAlertFailed(v.failed),
          subtitle: l.teacherAlertOpenRegister,
          onTap: scope == null ? null : () => scope.select('attendance'),
        ),
      if (v.conflicts > 0)
        CosListRow(
          key: const Key('alert-conflict'),
          leading: const ModuleMark(
            icon: Icons.info_outline_rounded,
            tone: CosTone.info,
          ),
          title: l.teacherAlertConflict(v.conflicts),
          subtitle: l.teacherAlertOpenRegister,
          onTap: scope == null ? null : () => scope.select('attendance'),
        ),
      for (final run in v.runs.take(3))
        CosListRow(
          key: Key('alert-absent-${run.student.id}'),
          leading: CosAvatar(name: run.student.fullName),
          title: l.teacherAlertAbsent(run.student.fullName, run.days),
          subtitle: [
            ?bySection[run.student.sectionId]?.label,
            run.lastPresent == null
                ? l.teacherAlertSince(shortDay(context, run.since))
                : l.teacherAlertLastIn(shortDay(context, run.lastPresent!)),
          ].join(' · '),
          onTap: () => context.push(studentPath(run.student.id)),
        ),
    ];
    if (rows.isEmpty) return const [];
    return [
      CosSectionHeader(title: l.teacherAlertsTitle),
      CosListGroup(children: rows),
    ];
  }
}

/// The registers: how many are taken, and the one to take next.
class _RegistersCard extends ConsumerWidget {
  const _RegistersCard({required this.insights});

  final TodayInsights insights;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final sections = insights.sections.where((s) => s.size > 0).toList();
    final total = sections.length;
    final taken = sections.where((s) => s.taken).length;
    final left = sections.where((s) => !s.taken).toList();
    final scope = CosShellScope.maybeOf(context);
    final next = left.firstOrNull;
    final children = sections.fold<int>(0, (a, s) => a + s.size);
    final marked = sections.fold<int>(0, (a, s) => a + s.marked);

    final sentence = total == 0
        ? l.teacherNoStudentsYet
        : taken == total
        ? l.teacherRegistersAllTaken
        : total == 1 && taken == 0
        ? l.teacherRegistersNone(total)
        : l.teacherRegistersSome(taken, total);
    // The next few registers by name and a count of the rest (owner,
    // 2026-11-19: "the today screen looks worst"). Fifty-two sections spelled
    // out was two screens of names before anything else on Today.
    const named = 3;
    final support = left.isEmpty
        ? l.teacherChildrenMarked(marked, children)
        : l.teacherRegistersNext(
            left.take(named).map((s) => s.section.label).join(', '),
            left.length > named ? left.length - named : 0,
          );

    return InsightCard(
      key: const Key('insight-registers'),
      label: l.teacherRegistersLabel,
      icon: Icons.fact_check_rounded,
      hue: CosHue.operations,
      sentence: sentence,
      support: support,
      visual: total == 0
          ? null
          : ProgressRing(
              value: taken / total,
              size: 56,
              tone: taken == total ? CosTone.positive : CosTone.accent,
              center: Text(
                '$taken/$total',
                style: context
                    .style(CosMobileType.label)
                    .copyWith(fontFeatures: tabularFigures),
              ),
              semanticLabel: l.teacherRegistersSome(taken, total),
            ),
      action: next == null ? null : l.teacherTakeRegister(next.section.label),
      onTap: next == null
          ? null
          : () {
              ref
                  .read(registerSelectionProvider.notifier)
                  .open(next.section.id);
              scope?.select('attendance');
            },
    );
  }
}

/// Homework waiting to be marked, from the learning screens (S3-MOB-17).
/// Absent until they are wired in - an empty slot, not an invented number.
class _MarkingCard extends ConsumerWidget {
  const _MarkingCard();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final marking = ref.watch(teacherPendingMarkingProvider).value;
    if (marking == null) return const SizedBox.shrink();
    final scope = CosShellScope.maybeOf(context);
    final oldest = marking.oldestSubmittedAt;
    final support = marking.submissions == 0
        ? null
        : [
            l.teacherMarkingAcross(marking.assignments),
            if (oldest != null)
              l.teacherMarkingOldest(weekday(context, oldest.toLocal())),
          ].join(' · ');
    return InsightCard(
      key: const Key('insight-marking'),
      label: l.teacherMarkingLabel,
      icon: Icons.edit_note_rounded,
      hue: CosHue.exams,
      sentence: marking.submissions == 0
          ? l.teacherMarkingNone
          : l.teacherMarkingCount(marking.submissions),
      support: support,
      action: marking.submissions == 0 ? null : l.teacherMarkingOpen,
      onTap: marking.submissions == 0 || scope == null
          ? null
          : () => scope.select('homework'),
    );
  }
}

/// The day's lessons when the timetable is on the phone; the teacher's
/// sections and their registers until it is.
class _Periods extends ConsumerWidget {
  const _Periods({required this.today, required this.sections});

  final String today;
  final List<SectionToday> sections;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final periods = ref.watch(teacherPeriodsProvider(today));
    final byId = {for (final s in sections) s.section.id: s};
    final scope = CosShellScope.maybeOf(context);

    void open(String sectionId) {
      ref.read(registerSelectionProvider.notifier).open(sectionId);
      scope?.select('attendance');
    }

    final list = periods.value;
    if (list != null) {
      final now = clock.now();
      final hhmm =
          '${now.hour.toString().padLeft(2, '0')}:'
          '${now.minute.toString().padLeft(2, '0')}';
      return CosStack(
        children: [
          CosSectionHeader(title: l.teacherPeriodsTitle),
          if (list.isEmpty)
            StatePanel(
              state: ScreenState.empty,
              title: l.teacherNoPeriods,
              compact: true,
            )
          else
            CosListGroup(
              children: [
                for (final p in list)
                  _PeriodRow(
                    period: p,
                    now:
                        hhmm.compareTo(p.startsAt) >= 0 &&
                        hhmm.compareTo(p.endsAt) < 0,
                    register: byId[p.sectionId],
                    onTap: byId.containsKey(p.sectionId)
                        ? () => open(p.sectionId)
                        : null,
                  ),
              ],
            ),
        ],
      );
    }

    return CosStack(
      children: [
        CosSectionHeader(title: l.teacherSectionsTitle),
        CosListGroup(
          children: [
            for (final s in sections)
              CosListRow(
                key: Key('today-section-${s.section.id}'),
                leading: SectionMark(section: s.section),
                title: s.section.label,
                subtitle: [
                  if (s.section.isClassTeacher) l.teacherClassTeacher,
                  l.teacherStudents(s.size),
                ].join(' · '),
                trailing: RegisterPill(today: s),
                onTap: s.size == 0 ? null : () => open(s.section.id),
              ),
          ],
        ),
        if (!periods.isLoading)
          InlineNotice(message: l.teacherTimetablePending, tone: CosTone.info),
      ],
    );
  }
}

class _PeriodRow extends StatelessWidget {
  const _PeriodRow({
    required this.period,
    required this.now,
    required this.register,
    required this.onTap,
  });

  final TeacherPeriod period;
  final bool now;
  final SectionToday? register;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return CosListRow(
      leading: SizedBox(
        width: 48,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              period.startsAt,
              style: context
                  .style(CosMobileType.label)
                  .copyWith(fontFeatures: tabularFigures),
            ),
            Text(
              period.endsAt,
              style: context
                  .style(CosMobileType.caption, t.colorTextMuted)
                  .copyWith(fontFeatures: tabularFigures),
            ),
          ],
        ),
      ),
      title: [period.sectionLabel, ?period.subjectName].join(' · '),
      subtitle: [
        period.name,
        if (period.room != null) l.teacherRoom(period.room!),
        if (period.cover) l.teacherPeriodCover,
      ].join(' · '),
      trailing: now
          ? StatusPill(label: l.teacherPeriodNow, tone: CosTone.accent)
          : register == null
          ? null
          : RegisterPill(today: register!),
      onTap: onTap,
    );
  }
}

/// A register's state today, as a pill.
class RegisterPill extends StatelessWidget {
  const RegisterPill({super.key, required this.today});

  final SectionToday today;

  /// A pill at the end of a row gives up width before the name does: at
  /// large text it ellipsises rather than squeezing the section's name.
  static const maxWidth = 112.0;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    if (today.size == 0) return const SizedBox.shrink();
    final Widget pill;
    if (today.taken) {
      pill = today.view.waiting > 0
          ? StatusPill(
              label: l.teacherPillWaiting,
              tone: CosTone.attention,
              icon: Icons.schedule_rounded,
            )
          : StatusPill(
              label: l.teacherPillTaken,
              tone: CosTone.positive,
              icon: Icons.check_rounded,
            );
    } else {
      pill = StatusPill(
        label: today.marked == 0
            ? l.teacherRegisterNotTaken
            : l.teacherPillPartial(today.marked, today.size),
        tone: CosTone.neutral,
      );
    }
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: maxWidth),
      child: pill,
    );
  }
}
