import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'attendance_screen.dart' show ParentChildStateOrSkeleton;
import 'package:campus_os_mobile_core/parent/children.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'parent_models.dart';
import 'parent_parts.dart';
import 'parent_providers.dart';
import 'parent_routes.dart';

/// The selected child's published results: the trend across exams, then
/// each exam, which opens its report card.
///
/// Only marks an HOD signed off and published reach a parent
/// (`GET /v1/exams/results`); nothing being entered or argued about is here.
class ResultsScreen extends ConsumerWidget {
  const ResultsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final child = ref.watch(selectedChildProvider).value;
    return Scaffold(
      appBar: AisAppBar(title: l.parentResultsTitle, subtitle: child?.fullName),
      body: child == null
          ? ListView(
              children: const [AisContent(child: ParentChildStateOrSkeleton())],
            )
          : _ResultsBody(child: child),
    );
  }
}

class _ResultsBody extends ConsumerWidget {
  const _ResultsBody({required this.child});

  final Child child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final results = ref.watch(childResultsProvider(child.id));
    final notifier = ref.read(childResultsProvider(child.id).notifier);
    final name = firstName(child.fullName);

    final List<Widget> content;
    final fetched = results.value;
    if (fetched == null) {
      content = [
        if (results.error case final ParentFailure failure)
          failurePanel(
            context,
            failure,
            forbidden: l.parentResultsNotShared,
            onRetry: notifier.refresh,
          )
        else
          const Shimmer(
            key: Key('state-loading'),
            child: AisStack(
              gap: AisSpace.loose,
              children: [SkeletonInsightCard(), SkeletonList(rows: 3)],
            ),
          ),
      ];
    } else if (fetched.value.isEmpty) {
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        StatePanel(
          state: ScreenState.empty,
          title: l.parentResultsNone(name),
          message: l.parentResultsEmptyBody,
        ),
      ];
    } else {
      final reports = fetched.value;
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        if (reports.where((r) => r.percent != null).length > 1)
          _TrendCard(reports: reports, name: name),
        AisSectionHeader(title: l.parentResultsExams),
        AisCard(
          padding: EdgeInsets.zero,
          child: AisListGroup(
            children: [
              for (final r in reports.reversed)
                AisListRow(
                  key: ValueKey('exam-${r.examId}'),
                  leading: ModuleMark(
                    mark: _initials(r.examName),
                    hue: AisHue.exams,
                  ),
                  title: r.examName,
                  subtitle: l.parentResultsExamSub(
                    r.subjects.length,
                    shortDate(context, r.publishedAt),
                  ),
                  trailingText: r.percent == null
                      ? l.dayAbsent
                      : percentText(r.percent!),
                  trailingTone: r.notPassed > 0
                      ? AisTone.attention
                      : AisTone.neutral,
                  onTap: () => context.push(ParentPaths.report(r.examId)),
                ),
            ],
          ),
        ),
      ];
    }

    return RefreshIndicator(
      onRefresh: notifier.refresh,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.only(
          top: AisSpace.loose,
          bottom: AisSpace.section,
        ),
        children: [
          AisContent(
            child: AisStack(gap: AisSpace.loose, children: content),
          ),
        ],
      ),
    );
  }

  static String _initials(String exam) {
    final digits = RegExp(r'\d+').firstMatch(exam)?.group(0);
    final letter = exam.trim().isEmpty ? '?' : exam.trim().characters.first;
    return digits == null ? initialsOf(exam) : '$letter$digits';
  }
}

/// "Up 6% since Term 1": the whole exam's percentage across every exam,
/// oldest first.
class _TrendCard extends StatelessWidget {
  const _TrendCard({required this.reports, required this.name});

  final List<ExamReport> reports;
  final String name;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final scored = [
      for (final r in reports)
        if (r.percent != null) r,
    ];
    final first = scored.first;
    final last = scored.last;
    final diff = (last.percent! - first.percent!).round();
    final values = [for (final r in scored) r.percent!];
    return InsightCard(
      key: const Key('results-trend'),
      label: l.parentResultsAcross,
      icon: Icons.show_chart_rounded,
      hue: AisHue.exams,
      sentence: switch (diff) {
        0 => l.parentResultsSteady(name),
        > 0 => l.parentResultsUp(name, '$diff%', first.examName),
        _ => l.parentResultsDown(name, '${diff.abs()}%', first.examName),
      },
      support: l.parentResultsRange(
        percentText(values.reduce((a, b) => a < b ? a : b)),
        percentText(values.reduce((a, b) => a > b ? a : b)),
        scored.length,
      ),
      visual: Sparkline(
        values: values,
        height: 56,
        minSpan: Sparkline.percentSpan,
        semanticLabel: l.parentResultsTrend(values.map(percentText).join(', ')),
      ),
      placement: InsightVisualPlacement.below,
    );
  }
}

/// One exam's report card: the whole, then every subject with its marks,
/// grade, the teacher's remark and the change since the exam before.
class ReportCardScreen extends ConsumerWidget {
  const ReportCardScreen({super.key, required this.examId});

  final String examId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final child = ref.watch(selectedChildProvider).value;
    final results = child == null
        ? null
        : ref.watch(childResultsProvider(child.id));
    final reports = results?.value?.value;
    final index = reports?.indexWhere((r) => r.examId == examId) ?? -1;
    final report = index < 0 ? null : reports![index];
    final previous = index > 0 ? reports![index - 1] : null;

    Widget body;
    if (child == null) {
      body = const ParentChildStateOrSkeleton();
    } else if (report != null) {
      body = _ReportCard(report: report, previous: previous);
    } else if (results?.error case final ParentFailure failure) {
      body = failurePanel(
        context,
        failure,
        forbidden: l.parentResultsNotShared,
        onRetry: () =>
            ref.read(childResultsProvider(child.id).notifier).refresh(),
      );
    } else if (reports != null) {
      // Switched to a child who did not sit this exam, or it was reopened
      // and taken off parents' screens.
      body = StatePanel(
        state: ScreenState.empty,
        title: l.parentReportGoneTitle,
        message: l.parentReportGoneBody,
      );
    } else {
      body = const Shimmer(
        key: Key('state-loading'),
        child: AisStack(
          gap: AisSpace.loose,
          children: [SkeletonInsightCard(), SkeletonList(rows: 5)],
        ),
      );
    }

    return Scaffold(
      appBar: AisAppBar(
        title: report?.examName ?? l.parentReportTitle,
        subtitle: child == null
            ? null
            : report == null
            ? child.fullName
            : '${child.fullName} · ${report.academicYear}',
      ),
      body: ListView(
        padding: const EdgeInsets.only(
          top: AisSpace.loose,
          bottom: AisSpace.section,
        ),
        children: [AisContent(child: body)],
      ),
    );
  }
}

class _ReportCard extends StatelessWidget {
  const _ReportCard({required this.report, this.previous});

  final ExamReport report;
  final ExamReport? previous;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final percent = report.percent;
    final signers = report.subjects.map((s) => s.signedOffBy).toSet();
    final scales = report.subjects.map((s) => s.scaleName).nonNulls.toSet();

    Widget? delta;
    if (percent != null && previous?.percent != null) {
      final diff = (percent - previous!.percent!).round();
      if (diff != 0) {
        delta = DeltaChip(
          label: l.parentVsExam('${diff.abs()}%', previous!.examName),
          direction: diff.sign,
          good: diff > 0,
        );
      }
    }

    return AisStack(
      gap: AisSpace.loose,
      children: [
        AisCard(
          key: const Key('report-summary'),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    AisOverline(l.parentReportOverall),
                    const SizedBox(height: AisSpace.tight),
                    Wrap(
                      spacing: AisSpace.tight,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          percent == null ? '–' : percentText(percent),
                          style: AisMobileType.metric.copyWith(
                            color: t.colorTextPrimary,
                            fontFeatures: tabularFigures,
                          ),
                        ),
                        ?delta,
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      [
                        l.parentReportTotal(
                          _number(report.marks),
                          _number(report.totalMarks),
                        ),
                        if (report.notPassed > 0)
                          l.parentResultsNeedsSupport(report.notPassed),
                        if (report.absences > 0)
                          l.parentReportAbsences(report.absences),
                      ].join(' · '),
                      style: context.style(
                        AisMobileType.caption,
                        t.colorTextMuted,
                      ),
                    ),
                  ],
                ),
              ),
              if (percent != null) ...[
                const SizedBox(width: AisSpace.base),
                ProgressRing(
                  value: percent / 100,
                  size: 72,
                  tone: report.notPassed > 0
                      ? AisTone.attention
                      : AisTone.positive,
                  semanticLabel: l.percentValue(percent.round()),
                ),
              ],
            ],
          ),
        ),
        AisSectionHeader(title: l.parentReportSubjects),
        AisCard(
          padding: EdgeInsets.zero,
          child: AisListGroup(
            inset: AisMobileLayout.cardPadding,
            children: [
              for (final s in report.subjects)
                _SubjectRow(subject: s, before: previous?.subject(s.subjectId)),
            ],
          ),
        ),
        Text(
          [
            l.parentReportSignedOff(signers.join(', ')),
            if (scales.isNotEmpty) l.parentReportScale(scales.join(', ')),
            l.parentReportPublished(shortDate(context, report.publishedAt)),
          ].join(' · '),
          style: context.style(AisMobileType.caption, t.colorTextMuted),
        ),
      ],
    );
  }
}

class _SubjectRow extends StatelessWidget {
  const _SubjectRow({required this.subject, this.before});

  final SubjectResult subject;
  final SubjectResult? before;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final s = subject;
    final pct = s.percentage;

    Widget? delta;
    if (pct != null && before?.percentage != null) {
      final diff = (pct - before!.percentage!).round();
      if (diff != 0) {
        delta = DeltaChip(
          label: '${diff.abs()}%',
          direction: diff.sign,
          good: diff > 0,
        );
      }
    }

    final pill = s.absent
        ? StatusPill(label: l.dayAbsent, tone: AisTone.neutral)
        : s.grade != null
        ? StatusPill(
            label: s.grade!,
            tone: s.passed == false ? AisTone.attention : AisTone.accent,
          )
        : null;

    return Padding(
      key: ValueKey('subject-${s.subjectId}'),
      padding: const EdgeInsets.all(AisMobileLayout.cardPadding),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  s.subjectName,
                  style: context.style(AisMobileType.subtitle),
                ),
              ),
              const SizedBox(width: AisSpace.tight),
              // The marks and the grade wrap under each other at large
              // text rather than pushing off the card.
              Flexible(
                child: Wrap(
                  alignment: WrapAlignment.end,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: AisSpace.tight,
                  runSpacing: 4,
                  children: [
                    if (!s.absent && s.marks != null)
                      Text(
                        l.parentMarksOf(
                          _number(s.marks!),
                          _number(s.totalMarks),
                        ),
                        style: context
                            .style(AisMobileType.label)
                            .copyWith(fontFeatures: tabularFigures),
                      ),
                    ?pill,
                  ],
                ),
              ),
            ],
          ),
          if (pct != null) ...[
            const SizedBox(height: AisSpace.tight),
            ProgressBar(
              value: pct / 100,
              tone: s.passed == false ? AisTone.attention : AisTone.accent,
              semanticLabel: l.percentValue(pct.round()),
            ),
          ],
          const SizedBox(height: 6),
          Wrap(
            spacing: AisSpace.tight,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(
                [
                  if (pct != null) percentText(pct),
                  if (s.gradeRemark != null) s.gradeRemark!,
                  if (s.grade == null && !s.absent && s.gradeNote != null)
                    s.gradeNote!,
                  if (s.passed == false) l.parentNotPassed,
                ].join(' · '),
                style: context.style(AisMobileType.caption, t.colorTextMuted),
              ),
              if (delta != null && before != null)
                Semantics(
                  label: l.parentSinceExam(before!.examName),
                  child: delta,
                ),
            ],
          ),
          if (s.remark != null && s.remark!.trim().isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              l.parentTeacherRemark(s.remark!.trim()),
              style: context
                  .style(AisMobileType.body)
                  .copyWith(fontStyle: FontStyle.italic),
            ),
          ],
        ],
      ),
    );
  }
}

/// 68, or 67.5 - a mark as the paper shows it.
String _number(num n) =>
    n == n.roundToDouble() ? n.round().toString() : n.toStringAsFixed(1);
