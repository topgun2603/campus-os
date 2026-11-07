import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/local_first.dart';
import 'package:campus_os_mobile_core/sync/mirror_banner.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'student_insights.dart';
import 'student_models.dart';
import 'student_providers.dart';
import 'student_widgets.dart';

/// The pupil's results, an exam at a time: how it went overall and against
/// the exam before, each subject with its trend and the step to the next
/// grade, and what the school's grades mean.
///
/// Strengths and next steps, never a rank (apps/mobile/docs/design.md): the
/// results carry no class average, and a pupil's screen would not show one
/// as a league table if they did.
class ResultsScreen extends ConsumerStatefulWidget {
  const ResultsScreen({super.key});

  @override
  ConsumerState<ResultsScreen> createState() => _ResultsScreenState();
}

class _ResultsScreenState extends ConsumerState<ResultsScreen> {
  String? _examId;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final results = ref.watch(studentResultsProvider);
    return Scaffold(
      appBar: CosAppBar(title: l.studentResultsTitle),
      body: ListView(
        key: const Key('results'),
        padding: const EdgeInsets.only(
          top: CosSpace.base,
          bottom: CosSpace.section,
        ),
        children: [
          CosContent(
            child: CosStack(
              children: [
                if (results.hasValue &&
                    ref.watch(studentResultsFeedProvider).stale)
                  MirrorBanner(
                    feed: ref.watch(studentResultsFeedProvider),
                    onRetry: () => retryFeed(ref, studentResultsProvider),
                  ),
                results.when(
                  data: (r) => _results(context, r),
                  error: (error, _) => StudentFailurePanel(
                    error: error,
                    feature: l.studentResultsTitle,
                    errorTitle: l.studentResultsError,
                    noPermissionTitle: l.studentResultsNoPermissionTitle,
                    noPermissionBody: l.studentResultsNoPermissionBody,
                    onRetry: () => retryFeed(ref, studentResultsProvider),
                  ),
                  loading: () => const Shimmer(
                    key: Key('state-loading'),
                    child: CosStack(
                      gap: CosSpace.loose,
                      children: [SkeletonInsightCard(), SkeletonList(rows: 4)],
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

  Widget _results(BuildContext context, StudentResults r) {
    final l = AppLocalizations.of(context);
    if (r.isEmpty) {
      return StatePanel(
        state: ScreenState.empty,
        title: l.studentResultsEmptyTitle,
        message: l.studentResultsEmptyBody,
      );
    }
    final exam =
        r.exams.where((e) => e.examId == _examId).firstOrNull ?? r.latest!;
    return CosStack(
      gap: CosSpace.loose,
      children: [
        if (r.exams.length > 1)
          // Sideways rather than wrapped: an exam's name at 200% can be
          // wider than the phone, and a chip does not break its label.
          SingleChildScrollView(
            key: const Key('exam-chips'),
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final e in r.exams.reversed)
                  Padding(
                    padding: const EdgeInsetsDirectional.only(
                      end: CosSpace.tight,
                    ),
                    child: CosChoiceChip(
                      key: Key('exam-${e.examId}'),
                      label: e.examName,
                      selected: e.examId == exam.examId,
                      onTap: () => setState(() => _examId = e.examId),
                    ),
                  ),
              ],
            ),
          ),
        _Overview(results: r, exam: exam),
        CosSectionHeader(title: l.studentBySubject),
        for (final s in exam.subjects)
          _SubjectCard(
            result: s,
            trend: r.trend(s.subjectId, upTo: exam),
          ),
        for (final id in exam.scaleIds) _GradeMeaning(scaleId: id, exam: exam),
      ],
    );
  }
}

/// The exam as a whole: overall, against the one before, across exams.
class _Overview extends StatelessWidget {
  const _Overview({required this.results, required this.exam});

  final StudentResults results;
  final ExamResults exam;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final overall = exam.overall;
    final previous = results.before(exam);
    final before = previous?.overall;
    final best = exam.strongest;
    final history = [
      for (final e in results.exams)
        if (e.overall != null && !e.publishedAt.isAfter(exam.publishedAt))
          e.overall!,
    ];
    return InsightCard(
      key: const Key('results-overview'),
      label: l.studentExamOverall(exam.examName),
      icon: Icons.insights_rounded,
      hue: CosHue.academics,
      sentence: overall == null
          ? l.studentResultsOut(exam.examName)
          : l.studentScored(pct(overall), exam.examName),
      support: [
        if (previous != null && before != null)
          l.studentVsPrevious(previous.examName, pct(before)),
        if (best != null) l.studentStrongestLine(best.subjectName),
      ].join(' · '),
      delta: overall == null || before == null
          ? null
          : DeltaChip(
              label: '${points(overall - before)}%',
              direction: points(overall - before) == 0
                  ? 0
                  : (overall > before ? 1 : -1),
              // A drop is said plainly but not in alarm red: a pupil's
              // screen is for next steps (apps/mobile/docs/design.md).
              good: overall >= before ? true : null,
            ),
      visual: history.length >= 2
          ? Sparkline(
              values: history,
              minSpan: Sparkline.percentSpan,
              semanticLabel: l.studentOverallTrend(history.map(pct).join(', ')),
            )
          : overall == null
          ? null
          : ProgressRing(value: overall / 100, size: 56),
      placement: history.length >= 2
          ? InsightVisualPlacement.below
          : InsightVisualPlacement.trailing,
    );
  }
}

/// One subject: the grade, the marks, the trend and the next step.
class _SubjectCard extends ConsumerWidget {
  const _SubjectCard({required this.result, required this.trend});

  final SubjectResult result;
  final List<double> trend;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final r = result;
    final scale = r.scaleId == null
        ? null
        : ref.watch(gradingScaleProvider(r.scaleId!)).value;
    final percentage = r.percentage;
    final step = percentage == null ? null : scale?.nextStep(percentage);
    final top =
        scale != null &&
        percentage != null &&
        scale.bands.isNotEmpty &&
        scale.bands.first.holds(percentage);

    final CosTone tone = r.absent
        ? CosTone.neutral
        : r.passed == false
        ? CosTone.attention
        : top
        ? CosTone.positive
        : CosTone.accent;
    final pill = r.absent
        ? l.studentAbsent
        : r.grade ?? (percentage == null ? l.studentNoGrade : pct(percentage));

    final change = trend.length >= 2
        ? trend.last - trend[trend.length - 2]
        : null;

    return CosCard(
      key: Key('subject-${r.subjectId}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              ModuleMark(mark: markOf(r.subjectName), seed: r.subjectName),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      r.subjectName,
                      style: context.style(CosMobileType.subtitle),
                    ),
                    Text(
                      r.absent || r.marks == null
                          ? l.studentAbsentBody
                          : [
                              marksOf(r.marks!, r.totalMarks),
                              if (percentage != null) pct(percentage),
                              if (r.gradeRemark != null) r.gradeRemark!,
                            ].join(' · '),
                      style: context
                          .style(CosMobileType.caption, t.colorTextMuted)
                          .copyWith(fontFeatures: tabularFigures),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: CosSpace.tight),
              StatusPill(
                key: Key('grade-${r.subjectId}'),
                label: pill,
                tone: tone,
                icon: top ? Icons.star_rounded : null,
              ),
            ],
          ),
          if (trend.length >= 2) ...[
            const SizedBox(height: CosSpace.base),
            Row(
              children: [
                Expanded(
                  child: Sparkline(
                    values: trend,
                    height: 36,
                    minSpan: Sparkline.percentSpan,
                    tone: tone == CosTone.neutral ? CosTone.accent : tone,
                    semanticLabel: l.studentSubjectTrend(
                      r.subjectName,
                      trend.map(pct).join(', '),
                    ),
                  ),
                ),
                if (change != null) ...[
                  const SizedBox(width: CosSpace.base),
                  DeltaChip(
                    label: '${points(change)}%',
                    direction: points(change) == 0 ? 0 : (change > 0 ? 1 : -1),
                    good: change >= 0 ? true : null,
                  ),
                ],
              ],
            ),
          ],
          if (!r.absent && (step != null || top)) ...[
            const SizedBox(height: CosSpace.tight + 2),
            Row(
              children: [
                Icon(
                  top ? Icons.emoji_events_rounded : Icons.trending_up_rounded,
                  size: 18,
                  color: (top ? CosTone.positive : CosTone.accent).ink(t),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    top
                        ? l.studentTopBand
                        : l.studentNextBand(pct(step!.points), step.band.label),
                    key: Key('next-step-${r.subjectId}'),
                    style: context.style(
                      CosMobileType.caption,
                      (top ? CosTone.positive : CosTone.accent).ink(t),
                    ),
                  ),
                ),
              ],
            ),
          ],
          if (r.grade == null && !r.absent && r.gradeNote != null) ...[
            const SizedBox(height: CosSpace.tight),
            Text(
              r.gradeNote!,
              style: context.style(CosMobileType.caption, t.colorTextMuted),
            ),
          ],
          if (r.remark != null && r.remark!.trim().isNotEmpty) ...[
            const SizedBox(height: CosSpace.tight),
            Text(
              l.studentTeacherSays(r.remark!.trim()),
              style: context.style(CosMobileType.body, t.colorTextSecondary),
            ),
          ],
        ],
      ),
    );
  }
}

/// What the school's grades mean: each band, its range and grade point, the
/// ones this exam earned marked.
class _GradeMeaning extends ConsumerWidget {
  const _GradeMeaning({required this.scaleId, required this.exam});

  final String scaleId;
  final ExamResults exam;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final scale = ref.watch(gradingScaleProvider(scaleId));
    final held = {
      for (final s in exam.subjects)
        if (s.scaleId == scaleId && s.grade != null) s.grade!,
    };
    return KeyedSubtree(
      key: Key('grade-meaning-$scaleId'),
      child: scale.when(
        data: (s) => CosCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                l.studentGradeMeaningTitle,
                style: context.style(CosMobileType.title),
              ),
              const SizedBox(height: 2),
              Text(
                l.studentScaleName(s.name, s.revision),
                style: context.style(CosMobileType.caption, t.colorTextMuted),
              ),
              const SizedBox(height: CosSpace.tight),
              Text(
                l.studentGradeMeaningBody,
                style: context.style(CosMobileType.body, t.colorTextSecondary),
              ),
              const SizedBox(height: CosSpace.base),
              for (final b in s.bands)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    children: [
                      SizedBox(
                        // The grade column grows with the text, so "A1" and
                        // its tick stay whole at 200%.
                        width: MediaQuery.textScalerOf(context).scale(64),
                        child: Align(
                          alignment: AlignmentDirectional.centerStart,
                          child: StatusPill(
                            label: b.label,
                            tone: held.contains(b.label)
                                ? CosTone.accent
                                : b.passes
                                ? CosTone.neutral
                                : CosTone.attention,
                            icon: held.contains(b.label)
                                ? Icons.check_rounded
                                : null,
                          ),
                        ),
                      ),
                      const SizedBox(width: CosSpace.tight),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              [
                                l.studentGradeRange(
                                  _num(b.minPct),
                                  _num(b.maxPct),
                                ),
                                if (b.gradePoint != null)
                                  l.studentGradePoint(_num(b.gradePoint!)),
                              ].join(' · '),
                              style: context
                                  .style(CosMobileType.caption)
                                  .copyWith(fontFeatures: tabularFigures),
                            ),
                            if (b.remark != null || !b.passes)
                              Text(
                                [
                                  ?b.remark,
                                  if (!b.passes) l.studentBelowPass,
                                ].join(' · '),
                                style: context.style(
                                  CosMobileType.caption,
                                  t.colorTextMuted,
                                ),
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
        error: (error, _) => StudentFailurePanel(
          error: error,
          feature: l.studentGradeMeaningTitle,
          errorTitle: l.studentGradeMeaningError,
          onRetry: () => ref.invalidate(gradingScaleProvider(scaleId)),
          compact: true,
        ),
        loading: () => const Shimmer(child: SkeletonList(rows: 3)),
      ),
    );
  }

  /// 90.99 stays 90.99: a band's edge rounded to 91.0 would overlap the
  /// band above it.
  static String _num(num v) => v == v.roundToDouble()
      ? '${v.round()}'
      : v.toStringAsFixed(2).replaceFirst(RegExp(r'0$'), '');
}
