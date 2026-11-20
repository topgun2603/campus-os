import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart' hide CosBrand;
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
      appBar: CosAppBar(title: l.parentResultsTitle, subtitle: child?.fullName),
      body: child == null
          ? ListView(
              children: const [CosContent(child: ParentChildStateOrSkeleton())],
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
            child: CosStack(
              gap: CosSpace.loose,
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
        CosSectionHeader(title: l.parentResultsExams),
        CosCard(
          padding: EdgeInsets.zero,
          child: CosListGroup(
            children: [
              for (final r in reports.reversed)
                CosListRow(
                  key: ValueKey('exam-${r.examId}'),
                  leading: ModuleMark(
                    mark: _initials(r.examName),
                    hue: CosHue.exams,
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
                      ? CosTone.attention
                      : CosTone.neutral,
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
          top: CosSpace.loose,
          bottom: CosSpace.section,
        ),
        children: [
          CosContent(
            child: CosStack(gap: CosSpace.loose, children: content),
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
      hue: CosHue.exams,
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
        child: CosStack(
          gap: CosSpace.loose,
          children: [SkeletonInsightCard(), SkeletonList(rows: 5)],
        ),
      );
    }

    return Scaffold(
      appBar: CosAppBar(
        title: report?.examName ?? l.parentReportTitle,
        subtitle: child == null
            ? null
            : report == null
            ? child.fullName
            : '${child.fullName} · ${report.academicYear}',
      ),
      body: ListView(
        padding: const EdgeInsets.only(
          top: CosSpace.loose,
          bottom: CosSpace.section,
        ),
        children: [CosContent(child: body)],
      ),
    );
  }
}

/// The marks scored out of the total, as a band in the app's own colour
/// across the report card (owner, 2026-11-20: "make total marks more
/// highlight"). It was a grey caption under the percentage; a family reads
/// the total first, so it is the largest number after the percentage.
class _TotalMarks extends StatelessWidget {
  const _TotalMarks({required this.marks, required this.total});

  final num marks;
  final num total;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final brand = CosBrand.gradientOf(context)?.first ?? t.colorAccentIndigo;
    return Semantics(
      container: true,
      label:
          '${l.parentReportTotalLabel}: '
          '${l.parentReportTotal(_number(marks), _number(total))}',
      child: ExcludeSemantics(
        child: DecoratedBox(
          key: const Key('report-total'),
          decoration: BoxDecoration(
            color: brand.withValues(alpha: 0.08),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: brand.withValues(alpha: 0.28)),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            // A Wrap, so at large text the label drops under the number
            // rather than running off the card.
            child: Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: CosSpace.base,
              runSpacing: 2,
              children: [
                Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: _number(marks),
                        style: CosMobileType.metric.copyWith(
                          color: brand,
                          fontFeatures: tabularFigures,
                        ),
                      ),
                      TextSpan(
                        text: ' / ${_number(total)}',
                        style: CosMobileType.title.copyWith(
                          color: t.colorTextSecondary,
                          fontFeatures: tabularFigures,
                        ),
                      ),
                    ],
                  ),
                ),
                Text(
                  l.parentReportTotalLabel,
                  style: context.style(CosMobileType.label, brand),
                ),
              ],
            ),
          ),
        ),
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

    return CosStack(
      gap: CosSpace.loose,
      children: [
        CosCard(
          key: const Key('report-summary'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        CosOverline(l.parentReportOverall),
                        const SizedBox(height: CosSpace.tight),
                        Wrap(
                          spacing: CosSpace.tight,
                          runSpacing: 4,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Text(
                              percent == null ? '–' : percentText(percent),
                              style: CosMobileType.metric.copyWith(
                                color: t.colorTextPrimary,
                                fontFeatures: tabularFigures,
                              ),
                            ),
                            ?delta,
                          ],
                        ),
                        if (report.notPassed > 0 || report.absences > 0) ...[
                          const SizedBox(height: 4),
                          Text(
                            [
                              if (report.notPassed > 0)
                                l.parentResultsNeedsSupport(report.notPassed),
                              if (report.absences > 0)
                                l.parentReportAbsences(report.absences),
                            ].join(' · '),
                            style: context.style(
                              CosMobileType.caption,
                              t.colorTextMuted,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (percent != null) ...[
                    const SizedBox(width: CosSpace.base),
                    ProgressRing(
                      value: percent / 100,
                      size: 72,
                      tone: report.notPassed > 0
                          ? CosTone.attention
                          : CosTone.positive,
                      semanticLabel: l.percentValue(percent.round()),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: CosSpace.base),
              _TotalMarks(marks: report.marks, total: report.totalMarks),
            ],
          ),
        ),
        CosSectionHeader(title: l.parentReportSubjects),
        CosCard(
          padding: EdgeInsets.zero,
          child: CosListGroup(
            inset: CosMobileLayout.cardPadding,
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
          style: context.style(CosMobileType.caption, t.colorTextMuted),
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
        ? StatusPill(label: l.dayAbsent, tone: CosTone.neutral)
        : s.grade != null
        ? StatusPill(
            label: s.grade!,
            tone: s.passed == false ? CosTone.attention : CosTone.accent,
          )
        : null;

    return Padding(
      key: ValueKey('subject-${s.subjectId}'),
      padding: const EdgeInsets.all(CosMobileLayout.cardPadding),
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
                  style: context.style(CosMobileType.subtitle),
                ),
              ),
              const SizedBox(width: CosSpace.tight),
              // The marks and the grade wrap under each other at large
              // text rather than pushing off the card.
              Flexible(
                child: Wrap(
                  alignment: WrapAlignment.end,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: CosSpace.tight,
                  runSpacing: 4,
                  children: [
                    if (!s.absent && s.marks != null)
                      Text(
                        l.parentMarksOf(
                          _number(s.marks!),
                          _number(s.totalMarks),
                        ),
                        style: context
                            .style(CosMobileType.label)
                            .copyWith(fontFeatures: tabularFigures),
                      ),
                    ?pill,
                  ],
                ),
              ),
            ],
          ),
          if (pct != null) ...[
            const SizedBox(height: CosSpace.tight),
            ProgressBar(
              value: pct / 100,
              tone: s.passed == false ? CosTone.attention : CosTone.accent,
              semanticLabel: l.percentValue(pct.round()),
            ),
          ],
          const SizedBox(height: 6),
          Wrap(
            spacing: CosSpace.tight,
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
                style: context.style(CosMobileType.caption, t.colorTextMuted),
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
                  .style(CosMobileType.body)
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
