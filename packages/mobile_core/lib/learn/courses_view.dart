import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../sync/local_first.dart';
import '../sync/mirror_banner.dart';
import '../theme/cos_tokens.dart';
import '../ui/kit.dart';
import 'learn_parts.dart';
import 'learn_providers.dart';
import 'learn_widgets.dart';
import 'learning_summary.dart';
import 'library/library_models.dart';
import 'library/library_providers.dart';
import 'library/library_view.dart';

/// A child's courses with how far through each is - the school's enrolments
/// and anything bought - and the way to the store.
class ChildCoursesView extends ConsumerWidget {
  const ChildCoursesView({
    super.key,
    required this.studentId,
    required this.name,
    this.self = false,
  });

  final String studentId;
  final String name;

  /// The pupil's own: "you", not the child's name.
  final bool self;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final courses = ref.watch(childCoursesProvider(studentId));
    return CosStack(
      gap: CosSpace.base,
      children: [
        LearnAsync<List<ChildCourse>>(
          value: courses,
          errorTitle: l.learnCoursesErrorTitle,
          onRetry: () {
            ref.invalidate(catalogueProvider);
            ref.invalidate(childCoursesProvider(studentId));
          },
          loading: const CosStack(
            children: [SkeletonInsightCard(), SkeletonInsightCard()],
          ),
          data: (all) => all.isEmpty
              ? StatePanel(
                  state: ScreenState.empty,
                  title: self
                      ? l.learnCoursesNoneSelf
                      : l.learnCoursesNone(name),
                  message: l.learnCoursesNoneBody,
                )
              : CosStack(
                  children: [
                    for (var i = 0; i < all.length; i++)
                      Appear(
                        index: i,
                        child: CourseProgressCard(
                          course: all[i],
                          studentId: studentId,
                        ),
                      ),
                  ],
                ),
        ),
        CosButton(
          key: const Key('browse-store'),
          label: l.learnBrowse,
          icon: Icons.storefront_rounded,
          variant: CosButtonVariant.tonal,
          expand: true,
          onPressed: () => context.push('/learn'),
        ),
      ],
    );
  }
}

/// One course: a bar of required lessons done, the minutes watched, and
/// "finished" when it is.
class CourseProgressCard extends StatelessWidget {
  const CourseProgressCard({
    super.key,
    required this.course,
    required this.studentId,
  });

  final ChildCourse course;
  final String studentId;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final p = course.progress;
    return CosCard(
      key: Key('course-${course.course.id}'),
      onTap: () =>
          context.push('/learning/progress/${course.course.id}/$studentId'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ModuleMark(
                seed: course.course.title,
                mark: initialsOf(course.course.title),
              ),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      course.course.title,
                      style: context.style(CosMobileType.subtitle),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      p == null
                          ? l.courseProgressUnknown
                          : l.courseProgress(
                              p.requiredComplete,
                              p.requiredTotal,
                            ),
                      style: context.style(
                        CosMobileType.caption,
                        t.colorTextMuted,
                      ),
                    ),
                  ],
                ),
              ),
              if (course.finished)
                LearnPill(label: l.courseFinished, done: true)
              else if (course.bought)
                LearnPill(label: l.learnOwned),
            ],
          ),
          const SizedBox(height: CosSpace.base),
          ProgressBar(
            value: course.share,
            tone: course.finished ? CosTone.positive : CosTone.accent,
            semanticLabel: p == null
                ? l.courseProgressUnknown
                : l.courseProgress(p.requiredComplete, p.requiredTotal),
          ),
          if (p != null && p.watchedMs > 0) ...[
            const SizedBox(height: 6),
            Text(
              l.courseWatched(minutes(p.watchedMs)),
              style: context.style(CosMobileType.caption, t.colorTextSecondary),
            ),
          ],
        ],
      ),
    );
  }
}

/// One child's course, lesson by lesson (S3-API-15): what is done, how far
/// into each video, a checkpoint's score, and what is still locked.
class CourseLessonsScreen extends ConsumerWidget {
  const CourseLessonsScreen({
    super.key,
    required this.flavor,
    required this.courseId,
    required this.studentId,
  });

  final Flavor flavor;
  final String courseId;
  final String studentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final steps = ref.watch(
      lessonStepsProvider((courseId: courseId, studentId: studentId)),
    );
    final course = ref.watch(courseProvider(courseId)).value;
    return Scaffold(
      appBar: CosAppBar(
        title: course?.course.title ?? l.learnCourseTitle,
        subtitle: l.learnLessonByLesson,
      ),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: () async => retryFeed(
            ref,
            lessonStepsProvider((courseId: courseId, studentId: studentId)),
          ),
          child: ListView(
            padding: EdgeInsets.zero,
            children: [
              CosContent(
                child: Padding(
                  padding: const EdgeInsets.only(
                    top: CosSpace.tight,
                    bottom: CosSpace.section,
                  ),
                  child: LearnAsync<List<LessonStep>>(
                    value: steps,
                    errorTitle: l.learnCoursesErrorTitle,
                    onRetry: () => retryFeed(
                      ref,
                      lessonStepsProvider((
                        courseId: courseId,
                        studentId: studentId,
                      )),
                    ),
                    loading: const CosStack(
                      children: [SkeletonInsightCard(), SkeletonList(rows: 4)],
                    ),
                    data: (all) {
                      final banner = MirrorBanner(
                        feed: ref.watch(lessonsFeedProvider),
                        onRetry: () => retryFeed(
                          ref,
                          lessonStepsProvider((
                            courseId: courseId,
                            studentId: studentId,
                          )),
                        ),
                      );
                      final required = all.where((s) => s.isRequired).toList();
                      final done = required.where((s) => s.completed).length;
                      final next = all
                          .where((s) => s.open && !s.completed)
                          .firstOrNull;
                      return CosStack(
                        children: [
                          if (ref.watch(lessonsFeedProvider).stale) banner,
                          InsightCard(
                            key: const Key('course-lessons-summary'),
                            label: l.learnCourseSoFar,
                            icon: Icons.route_rounded,
                            sentence:
                                required.isNotEmpty && done == required.length
                                ? l.learnCourseAllDone
                                : l.learnCourseDone(done, required.length),
                            support: next == null
                                ? null
                                : l.learnCourseNext(next.title),
                            visual: ProgressRing(
                              value: required.isEmpty
                                  ? 0
                                  : done / required.length,
                              size: 56,
                              tone:
                                  done == required.length && required.isNotEmpty
                                  ? CosTone.positive
                                  : CosTone.accent,
                              semanticLabel: l.courseProgress(
                                done,
                                required.length,
                              ),
                            ),
                          ),
                          if (all.isEmpty)
                            StatePanel(
                              state: ScreenState.empty,
                              title: l.courseNoLessons,
                            )
                          else
                            CosListGroup(
                              children: [
                                for (final s in all)
                                  CosListRow(
                                    key: Key('step-${s.contentItemId}'),
                                    leading: ModuleMark(
                                      icon: s.completed
                                          ? Icons.check_rounded
                                          : !s.open
                                          ? Icons.lock_rounded
                                          : kindIcon(s.kind),
                                      tone: s.completed
                                          ? CosTone.positive
                                          : !s.open
                                          ? CosTone.neutral
                                          : CosTone.accent,
                                    ),
                                    title: '${s.position}. ${s.title}',
                                    subtitle: _status(l, s),
                                    trailing:
                                        s.started &&
                                            !s.completed &&
                                            s.durationSeconds != null
                                        ? SizedBox(
                                            width: 48,
                                            child: ProgressBar(
                                              value: s.share,
                                              semanticLabel: l.percentValue(
                                                (s.share * 100).round(),
                                              ),
                                            ),
                                          )
                                        : null,
                                    enabled: s.open,
                                    onTap: s.open && flavor != Flavor.teacher
                                        ? () => context.push(
                                            '/learn/course/$courseId/lesson/${s.contentItemId}',
                                          )
                                        : null,
                                  ),
                              ],
                            ),
                          Text(
                            l.learnCourseCountsNote,
                            style: context.style(
                              CosMobileType.caption,
                              t.colorTextMuted,
                            ),
                          ),
                        ],
                      );
                    },
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  static String _status(AppLocalizations l, LessonStep s) {
    final kind = kindName(l, s.kind);
    if (!s.open) return '$kind · ${l.courseLessonLocked}';
    if (s.completed) {
      return s.scorePercent == null
          ? '$kind · ${l.learnStepDone}'
          : '$kind · ${l.learnStepScored(s.scorePercent!)}';
    }
    if (s.started) {
      return '$kind · ${l.learnStepStarted(minutes(s.watchedMs))}';
    }
    return '$kind · ${s.isRequired ? l.learnStepNotStarted : l.courseLessonOptional}';
  }
}
