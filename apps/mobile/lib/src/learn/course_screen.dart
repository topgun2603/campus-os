import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import '../widgets/state_panel.dart';
import 'checkout.dart';
import 'learn_failure.dart';
import 'learn_models.dart';
import 'learn_providers.dart';
import 'learn_widgets.dart';

/// One course: what it is, what it costs, buying it, and its lessons.
class CourseScreen extends ConsumerWidget {
  const CourseScreen({super.key, required this.flavor, required this.courseId});

  final Flavor flavor;
  final String courseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final detail = ref.watch(courseProvider(courseId));

    return Scaffold(
      appBar: AppBar(title: Text(detail.value?.course.title ?? l.learnTitle)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(AisSpace.loose),
          children: switch (detail) {
            AsyncData(:final value) => _course(context, ref, value),
            AsyncError(:final error) => [
              LearnFailurePanel(
                error: error,
                errorTitle: l.courseErrorTitle,
                offlineBody: l.learnOfflineBody,
                notFoundTitle: l.courseNotFoundTitle,
                notFoundBody: l.courseNotFoundBody,
                onRetry: () => ref.invalidate(courseProvider(courseId)),
              ),
            ],
            _ => [const SkeletonRows(count: 3)],
          },
        ),
      ),
    );
  }

  List<Widget> _course(
    BuildContext context,
    WidgetRef ref,
    CourseDetail detail,
  ) {
    final l = AppLocalizations.of(context);
    final t = AisTokens.of(context);
    final text = Theme.of(context).textTheme;
    final learner = watchLearner(ref, flavor).value;
    final entitlements = ref.watch(entitlementsProvider);
    final held =
        learner != null &&
        (entitlements.value ?? const []).any(
          (e) => learner.holds(e, detail.course.id),
        );

    return [
      Text(detail.course.title, style: text.headlineSmall),
      if (detail.ownerName != null) ...[
        const SizedBox(height: AisSpace.tight / 2),
        Text(
          l.courseBy(detail.ownerName!),
          style: text.bodySmall?.copyWith(color: t.colorTextMuted),
        ),
      ],
      if (detail.course.summary != null) ...[
        const SizedBox(height: AisSpace.base),
        Text(detail.course.summary!, style: text.bodyMedium),
      ],
      const SizedBox(height: AisSpace.loose),
      _BuyCard(
        courseId: detail.course.id,
        title: detail.course.title,
        learner: learner,
        held: held,
        // Entitlements still loading: not yet known whether to offer a buy.
        ready: entitlements.hasValue || entitlements.hasError,
      ),
      if (learner != null)
        _ProgressLine(courseId: detail.course.id, learner: learner),
      const SizedBox(height: AisSpace.loose),
      Text(
        l.courseLessonsTitle.toUpperCase(),
        style: text.labelSmall?.copyWith(color: t.colorTextFaint),
      ),
      const SizedBox(height: AisSpace.tight),
      if (detail.lessons.isEmpty)
        StatePanel(state: ScreenState.empty, title: l.courseNoLessons)
      else
        Card(
          child: Column(
            children: [
              for (final lesson in detail.lessons)
                ListTile(
                  key: Key('lesson-${lesson.contentItemId}'),
                  minTileHeight: AisLayout.touchTarget,
                  leading: Icon(_icon(lesson.kind), color: t.colorAccentIndigo),
                  title: Text(lesson.title),
                  subtitle: Text(
                    [
                      if (lesson.durationSeconds != null)
                        l.lessonMinutes((lesson.durationSeconds! / 60).ceil()),
                      if (!lesson.isRequired) l.courseLessonOptional,
                      // Shown, not enforced: the API keeps no per-lesson
                      // record a phone can read yet (S3-API-15), and a lock
                      // the phone guessed at would shut out a child who
                      // finished the lesson before on another device.
                      if (lesson.lockedUntilPreviousComplete)
                        l.courseLessonLocked,
                    ].join(' · '),
                  ),
                  onTap: () => context.push(
                    '/learn/course/${detail.course.id}/lesson/${lesson.contentItemId}',
                  ),
                ),
            ],
          ),
        ),
      const SizedBox(height: AisSpace.loose),
      // Present and disabled, naming the item that builds it - the way the
      // sign-in screen's SSO buttons are (docs/design/README.md, row 11).
      Card(
        key: const Key('course-discussion'),
        child: ListTile(
          enabled: false,
          minTileHeight: AisLayout.touchTarget,
          leading: const Icon(Icons.forum_outlined),
          title: Text(l.courseDiscussion),
          subtitle: Text(l.courseDiscussionArrives('S3-API-17')),
        ),
      ),
    ];
  }

  static IconData _icon(LessonKind kind) => switch (kind) {
    LessonKind.video => Icons.play_circle_outline,
    LessonKind.notes => Icons.description_outlined,
    LessonKind.checkpoint => Icons.quiz_outlined,
    _ => Icons.folder_outlined,
  };
}

/// What the course costs, and the way to buy it - or the fact of holding it.
class _BuyCard extends ConsumerWidget {
  const _BuyCard({
    required this.courseId,
    required this.title,
    required this.learner,
    required this.held,
    required this.ready,
  });

  final String courseId;
  final String title;
  final Learner? learner;
  final bool held;
  final bool ready;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = AisTokens.of(context);
    final text = Theme.of(context).textTheme;
    final price = ref.watch(priceProvider(courseId));
    final buy = ref.watch(buyProvider(courseId));

    if (held) {
      return Card(
        key: const Key('course-held'),
        child: Padding(
          padding: const EdgeInsets.all(AisSpace.loose),
          child: Row(
            children: [
              Icon(Icons.check_circle, color: t.colorSemanticSuccess),
              const SizedBox(width: AisSpace.tight),
              Expanded(
                child: Text(
                  learner?.name == null
                      ? l.courseHeld
                      : l.courseHeldBy(learner!.name!),
                  style: text.titleSmall,
                ),
              ),
            ],
          ),
        ),
      );
    }

    return switch (price) {
      AsyncData(value: null) => Card(
        key: const Key('course-not-for-sale'),
        child: Padding(
          padding: const EdgeInsets.all(AisSpace.loose),
          child: Text(l.courseNotForSale, style: text.bodyMedium),
        ),
      ),
      AsyncData(value: final Price p) => Card(
        key: const Key('course-price'),
        child: Padding(
          padding: const EdgeInsets.all(AisSpace.loose),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _amount(context, l.coursePrice, p.pricePaise),
              _amount(context, l.courseGst(percent(p.gstRateBp)), p.taxPaise),
              const Divider(),
              _amount(context, l.courseTotal, p.totalPaise, strong: true),
              if (p.creatorName != null) ...[
                const SizedBox(height: AisSpace.tight),
                Text(
                  l.courseBy(p.creatorName!),
                  style: text.bodySmall?.copyWith(color: t.colorTextMuted),
                ),
              ],
              const SizedBox(height: AisSpace.base),
              ..._action(context, ref, p, buy),
            ],
          ),
        ),
      ),
      AsyncError(:final error) => LearnFailurePanel(
        error: error,
        errorTitle: l.coursePriceErrorTitle,
        offlineBody: l.learnOfflineBody,
        onRetry: () => ref.invalidate(priceProvider(courseId)),
      ),
      _ => const SkeletonRows(count: 1),
    };
  }

  Widget _amount(
    BuildContext context,
    String label,
    int paise, {
    bool strong = false,
  }) {
    final text = Theme.of(context).textTheme;
    final style = strong ? text.titleSmall : text.bodyMedium;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AisSpace.tight / 4),
      child: Row(
        children: [
          Expanded(child: Text(label, style: style)),
          Text(rupees(paise), style: style),
        ],
      ),
    );
  }

  List<Widget> _action(
    BuildContext context,
    WidgetRef ref,
    Price price,
    BuyState buy,
  ) {
    final l = AppLocalizations.of(context);
    final controller = ref.read(buyProvider(courseId).notifier);
    final amount = rupees(price.totalPaise);
    final who = learner;

    if (who == null) {
      // A parent with no child linked has nobody to buy a seat for.
      return [InlineNotice(message: l.buyNeedsChild)];
    }

    final label = who.name == null
        ? l.courseBuy(amount)
        : l.courseBuyFor(who.name!, amount);
    final button = FilledButton(
      key: const Key('buy'),
      onPressed: buy.busy || !ready || !price.onSale
          ? null
          : () => controller.buy(studentId: who.studentId, description: title),
      child: Text(label),
    );

    return [
      button,
      ...switch (buy) {
        BuyIdle() => const <Widget>[],
        BuyOpening() => [_working(context, l.buyOpening)],
        BuyPaying() || BuyConfirming() => [_working(context, l.buyConfirming)],
        BuyPaid(:final purchase) => [
          const SizedBox(height: AisSpace.base),
          Text(
            who.name == null ? l.buyPaidSelf : l.buyPaid(who.name!),
            key: const Key('buy-paid'),
          ),
          if (purchase.invoiceNumber != null)
            Text(l.buyInvoice(purchase.invoiceNumber!)),
        ],
        BuyAwaitingBank() => [
          const SizedBox(height: AisSpace.base),
          InlineNotice(
            key: const Key('buy-awaiting'),
            message: l.buyAwaitingBank,
          ),
          TextButton(
            onPressed: controller.checkAgain,
            child: Text(l.buyCheckAgain),
          ),
        ],
        BuyNotPaid(:final failed) => [
          const SizedBox(height: AisSpace.base),
          InlineNotice(
            key: const Key('buy-not-paid'),
            message: failed ? l.buyFailed : l.buyNotPaid,
          ),
        ],
        BuyRefused(:final failure) => [
          const SizedBox(height: AisSpace.base),
          InlineNotice(
            key: const Key('buy-refused'),
            offline: failure.kind == LearnFailureKind.offline,
            message: switch (failure.kind) {
              LearnFailureKind.offline => l.buyOffline,
              LearnFailureKind.notForSale => l.buyNotForSale,
              LearnFailureKind.alreadyHeld => l.buyAlreadyHeld,
              LearnFailureKind.forbidden => l.buyForbidden,
              _ => l.errUnknown,
            },
          ),
        ],
      },
    ];
  }

  Widget _working(BuildContext context, String message) => Padding(
    padding: const EdgeInsets.only(top: AisSpace.base),
    child: Row(
      children: [
        const SizedBox.square(
          dimension: 16,
          child: CircularProgressIndicator(strokeWidth: 2),
        ),
        const SizedBox(width: AisSpace.tight),
        Expanded(child: Text(message, key: const Key('buy-working'))),
      ],
    ),
  );
}

/// How far the learner is through this course, when the server knows.
///
/// Quiet on failure: progress decorates the course, and a course that cannot
/// say how far a child got is still a course they can open.
class _ProgressLine extends ConsumerWidget {
  const _ProgressLine({required this.courseId, required this.learner});

  final String courseId;
  final Learner learner;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = AisTokens.of(context);
    final rows = ref.watch(courseProgressProvider(courseId)).value;
    final mine = rows == null ? null : progressFor(rows, learner);
    if (mine == null || (mine.requiredComplete == 0 && mine.watchedMs == 0)) {
      return const SizedBox.shrink();
    }
    return Padding(
      padding: const EdgeInsets.only(top: AisSpace.base),
      child: Column(
        key: const Key('course-progress'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          LinearProgressIndicator(
            value: mine.requiredTotal == 0
                ? 0
                : mine.requiredComplete / mine.requiredTotal,
            backgroundColor: t.stateLoadingBg,
          ),
          const SizedBox(height: AisSpace.tight / 2),
          Text(
            mine.finished
                ? l.courseFinished
                : l.courseProgress(mine.requiredComplete, mine.requiredTotal),
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ],
      ),
    );
  }
}
