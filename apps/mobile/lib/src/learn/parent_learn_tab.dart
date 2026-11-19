import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import '../parent/child_switcher.dart';
import 'package:campus_os_mobile_core/parent/children.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/learn/courses_view.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_providers.dart';
import 'homework/homework_widgets.dart';
import 'package:campus_os_mobile_core/learn/learn_parts.dart';
import 'package:campus_os_mobile_core/learn/learner.dart';
import 'package:campus_os_mobile_core/learn/learning_summary.dart';
import 'package:campus_os_mobile_core/learn/preview.dart';
import '../home/school_drawer.dart';

/// The parent's Learn tab: for the child the app is showing, at a glance -
/// what is due, what is done, how it was scored, and how far through each
/// course - then the detail under it. Calm: no streaks, no celebrations,
/// and the words are about the child, not to them.
class ParentLearnTab extends ConsumerWidget {
  const ParentLearnTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final learner = ref.watch(learnerProvider(Flavor.parent));
    final children = ref.watch(childrenProvider).value ?? const <Child>[];

    return CosTabPage(
      header: CosPageHeader(
        // A top bar in the app's colour (owner, 2026-11-19).
        bar: true,
        leading: const DrawerMenuButton(),
        title: l.navLearn,
        subtitle: l.learnParentSubtitle,
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          final id = learner.value?.studentId;
          if (id != null) {
            ref
              ..invalidate(studentHomeworkProvider(id))
              ..invalidate(childCoursesProvider(id));
          }
        },
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            CosContent(
              child: Padding(
                padding: const EdgeInsets.only(bottom: CosSpace.section),
                child: LearnAsync<LearnerRef?>(
                  value: learner,
                  errorTitle: l.childrenErrorTitle,
                  onRetry: () => ref.invalidate(childrenProvider),
                  loading: const CosStack(
                    children: [SkeletonListRow(), SkeletonInsightCard()],
                  ),
                  data: (child) => child == null
                      ? StatePanel(
                          state: ScreenState.empty,
                          illustration: CosIllustrationKind.family,
                          title: l.noChildrenTitle,
                          message: l.noChildrenBody,
                        )
                      : _ChildLearning(child: child, siblings: children.length),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ChildLearning extends ConsumerWidget {
  const _ChildLearning({required this.child, required this.siblings});

  final LearnerRef child;
  final int siblings;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final id = child.studentId;
    final homework = ref.watch(homeworkDueProvider(id));
    final all = ref.watch(studentHomeworkProvider(id));
    final preview = ref.watch(learnPreviewProvider);

    return CosStack(
      children: [
        CosCard(
          kind: CosCardKind.outline,
          padding: const EdgeInsets.symmetric(
            horizontal: CosSpace.base,
            vertical: CosSpace.tight,
          ),
          child: Row(
            children: [
              CosAvatar(name: child.name, size: 36),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      child.name,
                      style: context.style(CosMobileType.subtitle),
                    ),
                    if (child.className != null)
                      Text(
                        [child.className!, ?child.sectionName].join(' · '),
                        style: context.style(
                          CosMobileType.caption,
                          t.colorTextMuted,
                        ),
                      ),
                    // Under the name, not beside it: at 200% there is no
                    // room beside it.
                    if (siblings > 1)
                      CosButton(
                        key: const Key('learn-switch-child'),
                        label: l.switchChild,
                        variant: CosButtonVariant.text,
                        size: CosButtonSize.small,
                        onPressed: () => showChildPicker(context),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        if (preview) PreviewBanner(message: l.learnParentPreview),
        // The glance: due, scored, courses.
        LearnAsync<HomeworkDue>(
          value: homework,
          compact: true,
          errorTitle: l.learnHwErrorTitle,
          onRetry: () => ref.invalidate(studentHomeworkProvider(id)),
          loading: const SkeletonInsightCard(),
          data: (due) => due.available
              ? _HomeworkInsights(child: child, due: due)
              : LearnComing(
                  compact: true,
                  title: l.learnHwComingTitle,
                  body: l.learnParentHwComing(child.firstName),
                ),
        ),
        _CoursesInsight(child: child),
        // The detail.
        // No heading over nothing: the card above already says "nothing
        // due" (seen on the phone, S3-MOB-18).
        if (all.value?.isNotEmpty == true &&
            homework.value?.available == true) ...[
          CosSectionHeader(title: l.learnParentHomework(child.firstName)),
          for (final h in all.value!.take(10))
            HomeworkCard(
              homework: h,
              onTap: () => context.push('/learning/homework/${h.homework.id}'),
            ),
        ],
        CosSectionHeader(title: l.learnParentCourses(child.firstName)),
        ChildCoursesView(studentId: id, name: child.firstName),
      ],
    );
  }
}

/// Due this week and the scores that came back, in two sentences.
class _HomeworkInsights extends StatelessWidget {
  const _HomeworkInsights({required this.child, required this.due});

  final LearnerRef child;
  final HomeworkDue due;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final name = child.firstName;
    final avg = due.averageScore;
    final marked = due.recentlyMarked.where((h) => h.score != null).toList();
    return CosStack(
      children: [
        InsightCard(
          key: const Key('parent-due'),
          label: l.learnHwWeekLabel,
          icon: Icons.event_note_rounded,
          hue: CosHue.academics,
          tone: due.overdue > 0 ? CosTone.attention : null,
          sentence: due.open.isEmpty
              ? l.learnParentAllDone(name)
              : due.overdue > 0
              ? l.learnParentOverdue(name, due.overdue)
              : l.learnParentDue(name, due.dueThisWeek),
          support: due.next == null
              ? null
              : l.learnParentNext(
                  due.next!.homework.subjectName,
                  whenShort(context, due.next!.homework.dueAt),
                ),
        ),
        if (avg != null)
          InsightCard(
            key: const Key('parent-scores'),
            label: l.learnParentScoresLabel,
            icon: Icons.grading_rounded,
            hue: CosHue.exams,
            sentence: l.learnParentAverage(name, (avg * 100).round()),
            support: l.learnParentAcross(marked.length),
            placement: InsightVisualPlacement.below,
            visual: marked.length < 2
                ? null
                : Sparkline(
                    values: [for (final h in marked.reversed) h.score!],
                    minSpan: Sparkline.percentSpan / 100,
                    semanticLabel: l.learnParentAverage(
                      name,
                      (avg * 100).round(),
                    ),
                  ),
          ),
      ],
    );
  }
}

/// How the child's courses go, in one sentence and a ring.
class _CoursesInsight extends ConsumerWidget {
  const _CoursesInsight({required this.child});

  final LearnerRef child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final courses = ref.watch(childCoursesProvider(child.studentId)).value;
    if (courses == null || courses.isEmpty) return const SizedBox.shrink();
    final s = LearningSummary(homework: null, courses: courses);
    final lessons = s.lessons;
    return InsightCard(
      key: const Key('parent-courses'),
      label: l.learnParentCoursesLabel,
      icon: Icons.auto_stories_rounded,
      hue: CosHue.operations,
      sentence: l.learnParentLessons(
        child.firstName,
        lessons.done,
        lessons.total,
      ),
      support: l.learnParentCourseCounts(
        s.coursesInProgress,
        s.coursesFinished,
      ),
      visual: ProgressRing(
        value: lessons.total == 0 ? 0 : lessons.done / lessons.total,
        size: 56,
        semanticLabel: l.courseProgress(lessons.done, lessons.total),
      ),
    );
  }
}
