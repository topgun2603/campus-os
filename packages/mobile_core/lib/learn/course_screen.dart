import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../auth/my_access.dart';
import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../learn_app/learn_course_parts.dart';
import '../learn_app/learn_kit.dart';
import '../learn_app/learn_motion.dart';
import '../theme/cos_tokens.dart';
import '../theme/learn_style.dart';
import '../ui/kit.dart';
import 'checkout.dart';
import 'community/community_widgets.dart';
import 'learn_failure.dart';
import 'learn_models.dart';
import 'learn_providers.dart';
import 'learn_widgets.dart';
import 'progress_queue.dart';

/// One course: what it is, what it costs, buying it, and its lessons.
///
/// In the learning app's theme (S3-MOB-20) the same course, price, purchase
/// and lessons are laid out as that app's page - a cover across the top, the
/// lessons as a path, the price and the buy button pinned in a bar - by
/// [_learnPage]. Nothing is fetched or decided differently there.
class CourseScreen extends ConsumerWidget {
  const CourseScreen({super.key, required this.flavor, required this.courseId});

  final Flavor flavor;
  final String courseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final detail = ref.watch(courseProvider(courseId));
    if (LearnStyle.maybeOf(context) != null) {
      return _learnPage(context, ref, detail);
    }

    return Scaffold(
      appBar: CosAppBar(title: detail.value?.course.title ?? l.learnTitle),
      body: SafeArea(
        top: false,
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            CosContent(
              child: Padding(
                padding: const EdgeInsets.only(
                  top: CosSpace.tight,
                  bottom: CosSpace.section,
                ),
                child: CosStack(
                  gap: CosSpace.loose,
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
                    _ => [const _CourseSkeleton()],
                  },
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// The subject's name, when the store is open beneath; see [_course].
  String? _subject(WidgetRef ref, CourseDetail detail) =>
      ref.exists(catalogueProvider)
      ? ref.read(catalogueProvider).value?.subjectName(detail.course.subjectId)
      : null;

  /// The learning app's course page.
  Widget _learnPage(
    BuildContext context,
    WidgetRef ref,
    AsyncValue<CourseDetail> detail,
  ) {
    final l = AppLocalizations.of(context);
    final learner = watchLearner(ref, flavor).value;
    final entitlements = ref.watch(entitlementsProvider);
    // Paid just now: a burst of confetti over the page, once.
    final paid = ref.watch(buyProvider(courseId)) is BuyPaid;
    bool held(CourseDetail d) =>
        learner != null &&
        (entitlements.value ?? const []).any(
          (e) => learner.holds(e, d.course.id),
        );
    final ready = entitlements.hasValue || entitlements.hasError;

    // A real top bar (S4-MOB-22): back and the course's name, pinned.
    return Scaffold(
      appBar: LearnTopBar(title: detail.value?.course.title),
      body: Stack(
        children: [
          switch (detail) {
            AsyncData(:final value) => _learnCourse(
              context,
              ref,
              value,
              learner: learner,
              held: held(value),
              ready: ready,
            ),
            AsyncError(:final error) => SafeArea(
              top: false,
              child: ListView(
                padding: const EdgeInsets.all(CosMobileLayout.gutter),
                children: [
                  LearnFailurePanel(
                    error: error,
                    errorTitle: l.courseErrorTitle,
                    offlineBody: l.learnOfflineBody,
                    notFoundTitle: l.courseNotFoundTitle,
                    notFoundBody: l.courseNotFoundBody,
                    onRetry: () => ref.invalidate(courseProvider(courseId)),
                  ),
                ],
              ),
            ),
            _ => const _LearnCourseSkeleton(),
          },
          if (paid) const Positioned.fill(child: LearnConfetti()),
        ],
      ),
      bottomNavigationBar: switch (detail) {
        AsyncData(:final value) => _BuyCard(
          flavor: flavor,
          part: _BuyPart.bar,
          courseId: value.course.id,
          title: value.course.title,
          learner: learner,
          held: held(value),
          ready: ready,
          // Where the learner left off: the first lesson not yet finished.
          firstLesson:
              value.lessons.where((x) => !x.done).firstOrNull ??
              value.lessons.firstOrNull,
        ),
        _ => null,
      },
    );
  }

  Widget _learnCourse(
    BuildContext context,
    WidgetRef ref,
    CourseDetail detail, {
    required Learner? learner,
    required bool held,
    required bool ready,
  }) => _LearnCourseBody(
    flavor: flavor,
    detail: detail,
    subject: _subject(ref, detail),
    learner: learner,
    held: held,
    ready: ready,
    done: _doneHere(ref, detail),
  );

  /// The lessons this learner has finished: the server's ticks, and any the
  /// phone has finished but not sent yet - so a lesson watched offline is
  /// ticked at once, and stays ticked when the server agrees.
  Set<String> _doneHere(WidgetRef ref, CourseDetail detail) {
    final seat = detail.seatId;
    final queue = seat == null ? null : ref.watch(progressQueueProvider).value;
    return {
      for (final x in detail.lessons)
        if (x.done || (queue?.of(seat!, x.contentItemId)?.completed ?? false))
          x.contentItemId,
    };
  }

  List<Widget> _course(
    BuildContext context,
    WidgetRef ref,
    CourseDetail detail,
  ) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final learner = watchLearner(ref, flavor).value;
    final entitlements = ref.watch(entitlementsProvider);
    // The subject's mark, as the store drew it, when the store is open
    // beneath (so the mark flies across unchanged). Never fetched for this:
    // opened from a link, the course's own title gives the mark.
    final subject = ref.exists(catalogueProvider)
        ? ref
              .read(catalogueProvider)
              .value
              ?.subjectName(detail.course.subjectId)
        : null;
    final held =
        learner != null &&
        (entitlements.value ?? const []).any(
          (e) => learner.holds(e, detail.course.id),
        );

    return [
      // What it is.
      CosCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Hero(
                  tag: courseMarkTag(detail.course.id),
                  child: ModuleMark(
                    mark: markOf(subject ?? detail.course.title),
                    seed: subject ?? detail.course.title,
                    size: 56,
                  ),
                ),
                const SizedBox(width: CosSpace.base + 2),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        detail.course.title,
                        style: context.style(CosMobileType.headline),
                      ),
                      if (detail.ownerName != null)
                        Text(
                          l.courseBy(detail.ownerName!),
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
            if (detail.course.summary != null) ...[
              const SizedBox(height: CosSpace.base),
              Text(
                detail.course.summary!,
                style: context.style(CosMobileType.body, t.colorTextSecondary),
              ),
            ],
            if (learner != null)
              _ProgressLine(courseId: detail.course.id, learner: learner),
          ],
        ),
      ),
      _BuyCard(
        flavor: flavor,
        courseId: detail.course.id,
        title: detail.course.title,
        learner: learner,
        held: held,
        // Entitlements still loading: not yet known whether to offer a buy.
        ready: entitlements.hasValue || entitlements.hasError,
      ),
      // Its lessons.
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(left: 4, bottom: CosSpace.tight),
            child: CosOverline(l.courseLessonsTitle),
          ),
          if (detail.lessons.isEmpty)
            StatePanel(state: ScreenState.empty, title: l.courseNoLessons)
          else
            CosListGroup(
              children: [
                for (var i = 0; i < detail.lessons.length; i++)
                  _LessonRow(
                    lesson: detail.lessons[i],
                    number: i + 1,
                    courseId: detail.course.id,
                  ),
              ],
            ),
        ],
      ),
      // Present and disabled, naming the item that builds it - the way the
      // sign-in screen's SSO buttons are (docs/design/README.md, row 11).
      CosCard(
        key: const Key('course-discussion'),
        padding: EdgeInsets.zero,
        child: CosListRow(
          enabled: false,
          leading: const ModuleMark(
            icon: Icons.forum_rounded,
            hue: CosHue.operations,
          ),
          title: l.courseDiscussion,
          subtitle: switch (backlogItem('S3-API-17')) {
            final item? => l.courseDiscussionArrives(item),
            null => l.courseDiscussionLater,
          },
        ),
      ),
    ];
  }
}

/// The learning app's course page under its top bar (S4-MOB-22), as the
/// showcase draws it: the wide cover, title, stars and facts, then About /
/// Curriculum / Reviews - the tabs pinned once the header has scrolled away.
class _LearnCourseBody extends ConsumerStatefulWidget {
  const _LearnCourseBody({
    required this.flavor,
    required this.detail,
    required this.subject,
    required this.learner,
    required this.held,
    required this.ready,
    required this.done,
  });

  final Flavor flavor;
  final CourseDetail detail;
  final String? subject;
  final Learner? learner;
  final bool held;
  final bool ready;
  final Set<String> done;

  @override
  ConsumerState<_LearnCourseBody> createState() => _LearnCourseBodyState();
}

class _LearnCourseBodyState extends ConsumerState<_LearnCourseBody> {
  // A buyer goes straight to the lessons; anyone else reads about it first.
  late int _tab = widget.held ? 1 : 0;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final detail = widget.detail;
    final learner = widget.learner;
    final rows = learner == null
        ? null
        : ref.watch(courseProgressProvider(detail.course.id)).value;
    final finished =
        rows != null && (progressFor(rows, learner!)?.finished ?? false);
    final reviews = widget.flavor == Flavor.learn && detail.course.slug != null;
    final labels = [
      l.courseTabAbout,
      l.courseTabCurriculum,
      if (reviews) l.courseTabReviews,
    ];
    final tab = _tab.clamp(0, labels.length - 1);

    final content = switch (tab) {
      0 => <Widget>[
        if (detail.course.summary != null)
          Text(
            detail.course.summary!,
            style: CosMobileType.body.copyWith(
              color: t.colorTextSecondary,
              height: 1.5,
            ),
          ),
        if (learner != null)
          _ProgressLine(courseId: detail.course.id, learner: learner),
        Appear(
          index: 1,
          child: _BuyCard(
            flavor: widget.flavor,
            part: _BuyPart.summary,
            courseId: detail.course.id,
            title: detail.course.title,
            learner: learner,
            held: widget.held,
            ready: widget.ready,
          ),
        ),
        if (widget.flavor == Flavor.learn && detail.seatId != null)
          CourseDoubtsSection(seatId: detail.seatId!),
      ],
      1 => <Widget>[
        if (detail.lessonsLocked && widget.held)
          // Bought, and the seller refuses the seat: say so plainly rather
          // than "open once bought" to someone who has (S4-MOB-22).
          InlineNotice(
            key: const Key('course-seat-unavailable'),
            message: l.courseSeatUnavailable,
          )
        else if (detail.lessonsLocked)
          // The open catalogue shows a buyer's lessons only.
          LearnLockedLessons(count: detail.course.lessonCount)
        else if (detail.lessons.isEmpty)
          StatePanel(state: ScreenState.empty, title: l.courseNoLessons)
        else
          LearnLessonPath(
            lessons: detail.lessons,
            finished: finished,
            done: widget.done,
            onOpen: (lesson) => context.push(
              '/learn/course/${detail.course.id}/lesson/${lesson.contentItemId}',
            ),
          ),
      ],
      _ => <Widget>[
        CourseReviewsSection(slug: detail.course.slug!, seatId: detail.seatId),
      ],
    };

    return CustomScrollView(
      key: const Key('course-scroll'),
      slivers: [
        SliverToBoxAdapter(
          child: LearnCourseHero(
            course: detail.course,
            lessons: detail.lessons,
            subject: widget.subject,
            ownerName: detail.ownerName,
            heroTag: courseMarkTag(detail.course.id),
          ),
        ),
        SliverPersistentHeader(
          pinned: true,
          delegate: _TabsHeader(
            LearnTabs(
              labels: labels,
              index: tab,
              onSelect: (i) => setState(() => _tab = i),
            ),
          ),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(
            CosMobileLayout.gutter,
            CosSpace.base,
            CosMobileLayout.gutter,
            CosSpace.section,
          ),
          sliver: SliverToBoxAdapter(
            child: CosStack(
              key: ValueKey('course-tab-body-$tab'),
              gap: CosSpace.loose,
              children: content,
            ),
          ),
        ),
      ],
    );
  }
}

class _TabsHeader extends SliverPersistentHeaderDelegate {
  const _TabsHeader(this.child);

  final Widget child;

  @override
  double get minExtent => 46;

  @override
  double get maxExtent => 46;

  @override
  Widget build(BuildContext context, double shrink, bool overlaps) => child;

  @override
  bool shouldRebuild(_TabsHeader old) => old.child != child;
}

class _LessonRow extends StatelessWidget {
  const _LessonRow({
    required this.lesson,
    required this.number,
    required this.courseId,
  });

  final Lesson lesson;
  final int number;
  final String courseId;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final meta = [
      if (lesson.durationSeconds != null)
        l.lessonMinutes((lesson.durationSeconds! / 60).ceil()),
      if (!lesson.isRequired) l.courseLessonOptional,
      // Shown, not enforced: a lock the phone guessed at would shut out a
      // child who finished the lesson before on another device.
      if (lesson.lockedUntilPreviousComplete) l.courseLessonLocked,
    ].join(' · ');
    return CosListRow(
      key: Key('lesson-${lesson.contentItemId}'),
      leading: ModuleMark(
        icon: switch (lesson.kind) {
          LessonKind.video => Icons.play_arrow_rounded,
          LessonKind.notes => Icons.description_rounded,
          LessonKind.checkpoint || LessonKind.quiz => Icons.quiz_rounded,
          LessonKind.text => Icons.article_rounded,
          LessonKind.assignment => Icons.assignment_rounded,
          _ => Icons.folder_rounded,
        },
        hue: switch (lesson.kind) {
          LessonKind.video => CosHue.academics,
          LessonKind.notes || LessonKind.text => CosHue.operations,
          LessonKind.checkpoint || LessonKind.quiz => CosHue.exams,
          LessonKind.assignment => CosHue.academics,
          _ => CosHue.finance,
        },
      ),
      title: lesson.title,
      subtitle: meta.isEmpty ? null : meta,
      onTap: () => context.push(
        '/learn/course/$courseId/lesson/${lesson.contentItemId}',
      ),
    );
  }
}

/// Which part of the buying a [_BuyCard] draws. The school apps draw it all
/// in one card; the learning app splits the price (in the page) from the
/// button and what became of the purchase (in a bar pinned under it).
enum _BuyPart { full, summary, bar }

/// What the course costs, and the way to buy it - or the fact of holding it.
class _BuyCard extends ConsumerWidget {
  const _BuyCard({
    required this.flavor,
    required this.courseId,
    required this.title,
    required this.learner,
    required this.held,
    required this.ready,
    this.part = _BuyPart.full,
    this.firstLesson,
  });

  final Flavor flavor;
  final String courseId;
  final String title;
  final Learner? learner;
  final bool held;
  final bool ready;
  final _BuyPart part;

  /// Where the bar's "continue" goes once the course is held.
  final Lesson? firstLesson;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final price = ref.watch(priceProvider(courseId));
    final buy = ref.watch(buyProvider(courseId));

    if (part == _BuyPart.bar) return _bar(context, ref, price, buy);

    if (held) {
      return CosCard(
        key: const Key('course-held'),
        kind: CosCardKind.tinted,
        tone: CosTone.positive,
        child: Row(
          children: [
            PopIn(
              child: Icon(
                Icons.check_circle_rounded,
                color: t.pillPaidInk,
                size: 28,
              ),
            ),
            const SizedBox(width: CosSpace.base),
            Expanded(
              child: Text(
                learner?.name == null
                    ? l.courseHeld
                    : l.courseHeldBy(learner!.name!),
                style: context.style(CosMobileType.subtitle, t.pillPaidInk),
              ),
            ),
          ],
        ),
      );
    }

    return switch (price) {
      AsyncData(value: null) => CosCard(
        key: const Key('course-not-for-sale'),
        kind: CosCardKind.tinted,
        tone: CosTone.neutral,
        child: Row(
          children: [
            Icon(Icons.storefront_rounded, color: t.pillSkippedInk),
            const SizedBox(width: CosSpace.base),
            Expanded(
              child: Text(
                l.courseNotForSale,
                style: context.style(CosMobileType.body, t.pillSkippedInk),
              ),
            ),
          ],
        ),
      ),
      AsyncData(value: final Price p) when part == _BuyPart.summary =>
        LearnPriceSummary(key: const Key('course-price'), price: p),
      AsyncData(value: final Price p) => CosCard(
        key: const Key('course-price'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _amount(context, l.coursePrice, p.pricePaise),
            _amount(context, l.courseGst(percent(p.gstRateBp)), p.taxPaise),
            const Padding(
              padding: EdgeInsets.symmetric(vertical: CosSpace.tight),
              child: Divider(),
            ),
            _amount(context, l.courseTotal, p.totalPaise, strong: true),
            if (p.creatorName != null) ...[
              const SizedBox(height: CosSpace.tight),
              Text(
                l.courseBy(p.creatorName!),
                style: context.style(CosMobileType.caption, t.colorTextMuted),
              ),
            ],
            const SizedBox(height: CosSpace.base + 4),
            ..._action(context, ref, p, buy),
          ],
        ),
      ),
      AsyncError(:final error) => LearnFailurePanel(
        error: error,
        errorTitle: l.coursePriceErrorTitle,
        offlineBody: l.learnOfflineBody,
        onRetry: () => ref.invalidate(priceProvider(courseId)),
        compact: true,
      ),
      _ => const Shimmer(child: SkeletonStatTile()),
    };
  }

  /// The learning app's pinned bar: the total and the button, and what
  /// became of the purchase - or, held, the way into the first lesson.
  Widget _bar(
    BuildContext context,
    WidgetRef ref,
    AsyncValue<Price?> price,
    BuyState buy,
  ) {
    final l = AppLocalizations.of(context);
    if (held) {
      final first = firstLesson;
      if (first == null) return const SizedBox.shrink();
      return LearnCtaBar(
        child: CosButton(
          key: const Key('course-start'),
          label: l.learnContinue,
          icon: Icons.play_arrow_rounded,
          size: CosButtonSize.large,
          expand: true,
          onPressed: () => context.push(
            '/learn/course/$courseId/lesson/${first.contentItemId}',
          ),
        ),
      );
    }
    return switch (price) {
      AsyncData(value: final Price p) => LearnCtaBar(
        child: () {
          // The total on the left, the button on the right, on one line
          // (S4-MOB-22); what became of the purchase underneath.
          final action = _action(
            context,
            ref,
            p,
            buy,
            priceLabel: rupees(p.totalPaise),
          );
          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [...action],
          );
        }(),
      ),
      _ => const SizedBox.shrink(),
    };
  }

  Widget _amount(
    BuildContext context,
    String label,
    int paise, {
    bool strong = false,
  }) {
    final t = context.tokens;
    final style = strong
        ? context.style(CosMobileType.title)
        : context.style(CosMobileType.body, t.colorTextSecondary);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        children: [
          Expanded(child: Text(label, style: style)),
          Text(
            rupees(paise),
            style: style.copyWith(fontFeatures: tabularFigures),
          ),
        ],
      ),
    );
  }

  List<Widget> _action(
    BuildContext context,
    WidgetRef ref,
    Price price,
    BuyState buy, {
    String? priceLabel,
  }) {
    final l = AppLocalizations.of(context);
    final controller = ref.read(buyProvider(courseId).notifier);
    final who = learner;

    if (who == null) {
      // A parent with no child linked has nobody to buy a seat for.
      return [InlineNotice(message: l.buyNeedsChild, tone: CosTone.info)];
    }

    // Only a guardian or staff starts a purchase (S3-API-20). Whether this
    // person may is the server's rows (GET /v1/me/context), never a guess
    // from the app or a role: until it answers there is no button, and a
    // pupil never sees one - they are told who can.
    //
    // The learning app is the exception: the open tenant has no school
    // matrix, and the family's own purchases are decided by ownership on
    // the server (OpenLearningGuard). The one signed in is the parent.
    final open = flavor == Flavor.learn;
    final access = open
        ? const AsyncData(MyAccess({'course_purchases': 'W'}))
        : ref.watch(myAccessProvider);
    if (access.value case final a? when !a.canStartPurchase) {
      return [const _AskAParent()];
    }
    if (access.hasError && !access.hasValue) {
      return [
        InlineNotice(
          key: const Key('buy-check-failed'),
          message: l.studentBuyCheckFailed,
        ),
        TextButton(
          onPressed: () => ref.invalidate(myAccessProvider),
          child: Text(l.retry),
        ),
      ];
    }
    final allowed = access.value?.canStartPurchase ?? false;

    // The action, never the price strung on with a dot (S4-MOB-22): the
    // total stands beside the button, or above it in the card.
    final label = who.name == null ? l.courseBuy : l.courseBuyFor(who.name!);
    final working =
        buy is BuyOpening || buy is BuyPaying || buy is BuyConfirming;
    final button = CosButton(
      key: const Key('buy'),
      label: label,
      size: CosButtonSize.large,
      expand: true,
      trailingText: priceLabel,
      busy: working,
      onPressed: buy.busy || !ready || !allowed || !price.onSale
          ? null
          : () => controller.buy(studentId: who.studentId, description: title),
    );

    return [
      button,
      ...switch (buy) {
        BuyIdle() => const <Widget>[],
        BuyOpening() => [_working(context, l.buyOpening)],
        BuyPaying() || BuyConfirming() => [_working(context, l.buyConfirming)],
        BuyPaid(:final purchase) => [
          const SizedBox(height: CosSpace.base),
          Row(
            children: [
              PopIn(
                child: Icon(
                  Icons.check_circle_rounded,
                  color: context.tokens.colorSemanticSuccess,
                ),
              ),
              const SizedBox(width: CosSpace.tight),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      who.name == null ? l.buyPaidSelf : l.buyPaid(who.name!),
                      key: const Key('buy-paid'),
                      style: context.style(CosMobileType.subtitle),
                    ),
                    if (purchase.invoiceNumber != null)
                      Text(
                        l.buyInvoice(purchase.invoiceNumber!),
                        style: context.style(
                          CosMobileType.caption,
                          context.tokens.colorTextMuted,
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ],
        BuyAwaitingBank() => [
          const SizedBox(height: CosSpace.base),
          InlineNotice(
            key: const Key('buy-awaiting'),
            message: l.buyAwaitingBank,
            tone: CosTone.attention,
          ),
          TextButton(
            onPressed: controller.checkAgain,
            child: Text(l.buyCheckAgain),
          ),
        ],
        BuyNotPaid(:final failed) => [
          const SizedBox(height: CosSpace.base),
          InlineNotice(
            key: const Key('buy-not-paid'),
            message: failed ? l.buyFailed : l.buyNotPaid,
          ),
        ],
        BuyRefused(:final failure) => [
          const SizedBox(height: CosSpace.base),
          InlineNotice(
            key: const Key('buy-refused'),
            offline: failure.kind == LearnFailureKind.offline,
            message: switch (failure.kind) {
              LearnFailureKind.offline => l.buyOffline,
              LearnFailureKind.notForSale => l.buyNotForSale,
              LearnFailureKind.alreadyHeld => l.buyAlreadyHeld,
              LearnFailureKind.forbidden => l.buyForbidden,
              LearnFailureKind.unavailable when open => l.buyUnavailable,
              _ => l.errUnknown,
            },
          ),
        ],
      },
    ];
  }

  Widget _working(BuildContext context, String message) => Padding(
    padding: const EdgeInsets.only(top: CosSpace.base),
    child: Text(
      message,
      key: const Key('buy-working'),
      textAlign: TextAlign.center,
      style: context.style(
        CosMobileType.caption,
        context.tokens.colorTextMuted,
      ),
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
    final t = context.tokens;
    final rows = ref.watch(courseProgressProvider(courseId)).value;
    final mine = rows == null ? null : progressFor(rows, learner);
    if (mine == null || (mine.requiredComplete == 0 && mine.watchedMs == 0)) {
      return const SizedBox.shrink();
    }
    final share = mine.requiredTotal == 0
        ? 0.0
        : mine.requiredComplete / mine.requiredTotal;
    final words = mine.finished
        ? l.courseFinished
        : l.courseProgress(mine.requiredComplete, mine.requiredTotal);
    if (LearnStyle.maybeOf(context) != null) {
      return CosCard(
        key: const Key('course-progress'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                LearnIconDisc(
                  icon: mine.finished
                      ? Icons.emoji_events_rounded
                      : Icons.trending_up_rounded,
                  size: 40,
                  warm: mine.finished,
                ),
                const SizedBox(width: CosSpace.base),
                Expanded(
                  child: Text(
                    words,
                    style: context.style(CosMobileType.subtitle),
                  ),
                ),
                AnimatedCount(
                  value: (share * 100).round(),
                  format: (v) => '$v%',
                  style: context
                      .style(CosMobileType.title, t.colorAccentIndigo)
                      .copyWith(fontWeight: FontWeight.w800),
                ),
              ],
            ),
            const SizedBox(height: CosSpace.base),
            LearnProgress(value: share, semanticLabel: words, height: 10),
          ],
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(top: CosSpace.base + 2),
      child: Column(
        key: const Key('course-progress'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ProgressBar(
            value: mine.requiredTotal == 0
                ? 0
                : mine.requiredComplete / mine.requiredTotal,
            tone: mine.finished ? CosTone.positive : CosTone.accent,
          ),
          const SizedBox(height: 6),
          Text(
            mine.finished
                ? l.courseFinished
                : l.courseProgress(mine.requiredComplete, mine.requiredTotal),
            style: context.style(CosMobileType.caption, t.colorTextMuted),
          ),
        ],
      ),
    );
  }
}

/// The frame of the course while it loads: the heading card, a price card,
/// and three lessons.
class _CourseSkeleton extends StatelessWidget {
  const _CourseSkeleton();

  @override
  Widget build(BuildContext context) => const Shimmer(
    key: Key('state-loading'),
    child: CosStack(
      gap: CosSpace.loose,
      children: [
        CosCard(
          child: Row(
            children: [
              SkeletonBox(width: 56, height: 56, radius: 16.8),
              SizedBox(width: CosSpace.base + 2),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SkeletonText(
                      style: CosMobileType.headline,
                      widthFactor: 0.8,
                      strong: true,
                    ),
                    SkeletonText(
                      style: CosMobileType.caption,
                      widthFactor: 0.4,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        SkeletonStatTile(),
        SkeletonList(rows: 3),
      ],
    ),
  );
}

/// The learning app's course page while it loads: the cover, the title and
/// its tags, the price and three lessons, where each will be.
class _LearnCourseSkeleton extends StatelessWidget {
  const _LearnCourseSkeleton();

  @override
  Widget build(BuildContext context) {
    final shape = LearnStyle.of(context).shape;
    return Shimmer(
      key: const Key('state-loading'),
      child: ListView(
        padding: EdgeInsets.zero,
        physics: const NeverScrollableScrollPhysics(),
        children: [
          SkeletonBox(
            width: double.infinity,
            height: 232 + MediaQuery.paddingOf(context).top,
            radius: shape.sheet,
          ),
          const Padding(
            padding: EdgeInsets.all(CosMobileLayout.gutter),
            child: CosStack(
              gap: CosSpace.loose,
              children: [
                SkeletonText(
                  style: CosMobileType.display,
                  widthFactor: 0.8,
                  strong: true,
                ),
                SkeletonText(style: CosMobileType.body, widthFactor: 0.5),
                SkeletonStatTile(),
                SkeletonList(rows: 3),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// In place of the buy button for somebody who may not start a purchase - a
/// pupil, under the presets: who can, said kindly.
class _AskAParent extends StatelessWidget {
  const _AskAParent();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return Semantics(
      container: true,
      child: Row(
        key: const Key('ask-a-parent'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ModuleMark(
            icon: Icons.family_restroom_rounded,
            tone: CosTone.accent,
            size: 40,
          ),
          const SizedBox(width: CosSpace.base),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l.studentAskParentTitle,
                  style: context.style(CosMobileType.subtitle),
                ),
                const SizedBox(height: 2),
                Text(
                  l.studentAskParentBody,
                  style: context.style(CosMobileType.caption, t.colorTextMuted),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
