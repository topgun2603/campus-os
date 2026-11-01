import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'package:ai_school_mobile_core/learn/learn_models.dart';
import 'package:ai_school_mobile_core/learn/learn_providers.dart';
import 'package:ai_school_mobile_core/learn/learn_widgets.dart';

/// "Dhruv" from "Dhruv Iyer": the card sits under "For Dhruv", and a
/// sentence names the child the way the family does (seen on the phone).
String _first(String fullName) {
  final parts = fullName.trim().split(RegExp(r'\s+'));
  return parts.first.isEmpty ? fullName : parts.first;
}

/// The learner's bought courses on the home screen, one insight card each:
/// how far through, in a sentence and a ring - in the parent app, for the
/// selected child, following the switcher.
class MyCoursesCard extends ConsumerWidget {
  const MyCoursesCard({super.key, required this.flavor});

  final Flavor flavor;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final learner = watchLearner(ref, flavor).value;
    // The header above already says why there is no child: loading, none
    // linked, offline. Saying it twice would be noise.
    if (learner == null) return const SizedBox.shrink();

    final entitlements = ref.watch(entitlementsProvider);
    final title = learner.name == null
        ? l.myCoursesTitle
        : l.childCoursesTitle(_first(learner.name!));

    // The store itself: the Learn tab is the whole of learning now (S3-MOB-17),
    // and the store is one screen of it.
    void browse() => context.push('/learn');

    return AisStack(
      key: const Key('my-courses'),
      children: [
        AisSectionHeader(title: title),
        ...switch (entitlements) {
          AsyncData(:final value) => _cards(context, value, learner),
          AsyncError(:final error) => [
            LearnFailurePanel(
              error: error,
              errorTitle: l.myCoursesErrorTitle,
              offlineBody: l.learnOfflineBody,
              onRetry: () => ref.invalidate(entitlementsProvider),
              compact: true,
            ),
          ],
          _ => [
            const Shimmer(
              key: Key('state-loading'),
              child: SkeletonInsightCard(),
            ),
          ],
        },
        AisButton(
          key: const Key('browse-courses'),
          label: l.learnBrowse,
          variant: AisButtonVariant.tonal,
          icon: Icons.storefront_rounded,
          expand: true,
          onPressed: browse,
        ),
      ],
    );
  }

  List<Widget> _cards(
    BuildContext context,
    List<Entitlement> all,
    Learner learner,
  ) {
    final l = AppLocalizations.of(context);
    final mine = [
      for (final e in all)
        if (learner.holds(e, e.courseId)) e,
    ];
    if (mine.isEmpty) {
      return [
        AisCard(
          kind: AisCardKind.tinted,
          tone: AisTone.accent,
          child: Row(
            children: [
              // On the card's own colour: in the student's indigo the
              // academics tint is the same as the card's, and vanished.
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: context.tokens.colorSurfaceCard,
                  borderRadius: BorderRadius.circular(AisRadius.inner),
                ),
                child: Icon(
                  Icons.auto_stories_rounded,
                  size: 20,
                  color: context.tokens.pillSelectedInk,
                ),
              ),
              const SizedBox(width: AisSpace.base),
              Expanded(
                child: Text(
                  learner.name == null
                      ? l.myCoursesEmpty
                      : l.childCoursesEmpty(_first(learner.name!)),
                  key: const Key('my-courses-empty'),
                  style: context.style(
                    AisMobileType.body,
                    context.tokens.pillSelectedInk,
                  ),
                ),
              ),
            ],
          ),
        ),
      ];
    }
    return [
      for (final e in mine) _CourseInsight(entitlement: e, learner: learner),
    ];
  }
}

/// One course as an insight: "Kavya is 50% through Motion and measurement",
/// the lessons and minutes behind it, and a ring that fills to where she is.
class _CourseInsight extends ConsumerWidget {
  const _CourseInsight({required this.entitlement, required this.learner});

  final Entitlement entitlement;
  final Learner learner;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final rows = ref.watch(courseProgressProvider(entitlement.courseId)).value;
    final progress = rows == null ? null : progressFor(rows, learner);
    final course = entitlement.courseTitle;
    final name = learner.name == null ? null : _first(learner.name!);

    final String status;
    final String sentence;
    final double share;
    if (progress == null) {
      // Not read yet, or could not be: the course is still theirs to open.
      status = l.courseProgressUnknown;
      sentence = course;
      share = 0;
    } else {
      share = progress.requiredTotal == 0
          ? 0
          : progress.requiredComplete / progress.requiredTotal;
      final percent = (share * 100).round();
      if (progress.finished) {
        status = l.courseFinished;
        sentence = name == null
            ? l.insightCourseFinishedSelf(course)
            : l.insightCourseFinished(name, course);
      } else {
        status = [
          l.courseProgress(progress.requiredComplete, progress.requiredTotal),
          if (progress.watchedMs > 0)
            l.courseWatched(minutes(progress.watchedMs)),
        ].join(' · ');
        sentence = progress.requiredComplete == 0 && progress.watchedMs == 0
            ? (name == null
                  ? l.insightCourseNotStartedSelf(course)
                  : l.insightCourseNotStarted(name, course))
            : (name == null
                  ? l.insightCourseProgressSelf(percent, course)
                  : l.insightCourseProgress(name, percent, course));
      }
    }
    final finished = progress?.finished == true;

    return InsightCard(
      key: Key('my-course-${entitlement.courseId}'),
      label: l.homeLearningTitle,
      icon: Icons.auto_stories_rounded,
      hue: AisHue.academics,
      sentence: sentence,
      support: status,
      delta: finished
          ? StatusPill(
              label: l.courseFinished,
              tone: AisTone.positive,
              icon: Icons.check_rounded,
            )
          : null,
      visual: ProgressRing(
        value: finished ? 1 : share,
        tone: finished ? AisTone.positive : AisTone.accent,
        center: finished
            ? Icon(
                Icons.emoji_events_rounded,
                color: context.tokens.colorSemanticSuccess,
              )
            : null,
      ),
      onTap: () => context.push('/learn/course/${entitlement.courseId}'),
    );
  }
}
