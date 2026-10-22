import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import 'learn_models.dart';
import 'learn_providers.dart';
import 'learn_widgets.dart';

/// The learner's bought courses and how far they are through each, on the
/// home screen - in the parent app, beside the selected child's school data,
/// and following the switcher.
class MyCoursesCard extends ConsumerWidget {
  const MyCoursesCard({super.key, required this.flavor});

  final Flavor flavor;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = AisTokens.of(context);
    final text = Theme.of(context).textTheme;
    final learner = watchLearner(ref, flavor).value;
    // The child card above already says why there is no child: loading, none
    // linked, offline. Saying it twice would be noise.
    if (learner == null) return const SizedBox.shrink();

    final entitlements = ref.watch(entitlementsProvider);
    final title = learner.name == null
        ? l.myCoursesTitle
        : l.childCoursesTitle(learner.name!);

    return Card(
      key: const Key('my-courses'),
      child: Padding(
        padding: const EdgeInsets.all(AisSpace.loose),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: text.titleMedium),
            const SizedBox(height: AisSpace.base),
            ...switch (entitlements) {
              AsyncData(:final value) => _rows(context, ref, value, learner),
              AsyncError(:final error) => [
                LearnFailurePanel(
                  error: error,
                  errorTitle: l.myCoursesErrorTitle,
                  offlineBody: l.learnOfflineBody,
                  onRetry: () => ref.invalidate(entitlementsProvider),
                ),
              ],
              _ => [const SkeletonRows(count: 1)],
            },
            const SizedBox(height: AisSpace.base),
            OutlinedButton.icon(
              key: const Key('browse-courses'),
              icon: Icon(Icons.storefront_outlined, color: t.colorAccentIndigo),
              label: Text(l.learnBrowse),
              onPressed: () => context.push('/learn'),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _rows(
    BuildContext context,
    WidgetRef ref,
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
        Text(
          learner.name == null
              ? l.myCoursesEmpty
              : l.childCoursesEmpty(learner.name!),
          key: const Key('my-courses-empty'),
          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
            color: AisTokens.of(context).colorTextMuted,
          ),
        ),
      ];
    }
    return [
      for (final e in mine)
        _CourseProgressRow(entitlement: e, learner: learner),
    ];
  }
}

class _CourseProgressRow extends ConsumerWidget {
  const _CourseProgressRow({required this.entitlement, required this.learner});

  final Entitlement entitlement;
  final Learner learner;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = AisTokens.of(context);
    final rows = ref.watch(courseProgressProvider(entitlement.courseId)).value;
    final progress = rows == null ? null : progressFor(rows, learner);

    final String status;
    if (progress == null) {
      // Not read yet, or could not be: the course is still theirs to open.
      status = l.courseProgressUnknown;
    } else if (progress.finished) {
      status = l.courseFinished;
    } else {
      status = [
        l.courseProgress(progress.requiredComplete, progress.requiredTotal),
        if (progress.watchedMs > 0)
          l.courseWatched(minutes(progress.watchedMs)),
      ].join(' · ');
    }

    return ListTile(
      key: Key('my-course-${entitlement.courseId}'),
      contentPadding: EdgeInsets.zero,
      minTileHeight: AisLayout.touchTarget,
      title: Text(entitlement.courseTitle),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: AisSpace.tight / 2),
          LinearProgressIndicator(
            // Zero rather than null while unknown: an indeterminate bar
            // reads as "working", and a failed progress read is not that.
            value: progress == null || progress.requiredTotal == 0
                ? 0
                : progress.requiredComplete / progress.requiredTotal,
            backgroundColor: t.stateLoadingBg,
          ),
          const SizedBox(height: AisSpace.tight / 2),
          Text(status),
        ],
      ),
      trailing: progress?.finished == true
          ? LearnPill(label: l.courseFinished, done: true)
          : const Icon(Icons.chevron_right),
      onTap: () => context.push('/learn/course/${entitlement.courseId}'),
    );
  }
}
