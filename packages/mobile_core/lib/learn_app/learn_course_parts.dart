import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../l10n/app_localizations.dart';
import '../learn/learn_models.dart';
import '../learn/learn_widgets.dart';
import '../theme/cos_tokens.dart';
import '../theme/learn_style.dart';
import '../ui/kit.dart';
import 'learn_kit.dart';

/// The learning app's course and lesson pages (S3-MOB-20) are the shared
/// screens in lib/src/learn - the same providers, the same purchase, the same
/// player and progress queue - laid out with these pieces when the learning
/// app's theme is in force. Nothing here fetches or decides anything: each
/// piece is given what to draw.

/// What a course's cover is drawn from: its subject, when the catalogue that
/// names it is at hand, and its title otherwise - the seed the store's cards
/// use, so one course has one face on every screen.
String learnCoverSeed(Catalogue? catalogue, String courseId, String title) {
  final course = catalogue?.courses.where((c) => c.id == courseId).firstOrNull;
  return catalogue?.subjectName(course?.subjectId) ?? title;
}

/// The top of a course: its cover, full width, rounded at the foot, with a
/// back button on it. [heroTag] is the store card's, so the cover the learner
/// tapped grows into this one.
class LearnCoverHeader extends StatelessWidget {
  const LearnCoverHeader({
    super.key,
    required this.seed,
    this.heroTag,
    this.height = 232,
  });

  final String seed;
  final Object? heroTag;
  final double height;

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    final radius = BorderRadius.vertical(
      bottom: Radius.circular(LearnStyle.of(context).shape.sheet),
    );
    Widget cover = LearnCover(
      seed: seed,
      height: height + top,
      width: double.infinity,
      borderRadius: radius,
      iconSize: 64,
    );
    if (heroTag != null) {
      cover = HeroMode(
        enabled: !context.reduceMotion,
        child: Hero(tag: heroTag!, child: cover),
      );
    }
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: learnSystemBars(onDark: true),
      child: Stack(
        children: [
          cover,
          PositionedDirectional(
            start: CosSpace.tight,
            top: top + CosSpace.tight,
            child: const LearnBackButton(),
          ),
        ],
      ),
    );
  }
}

/// The top bar of every inner Learn page (S4-MOB-22): back, the page's
/// name on one line, and its actions - never a lone back button over an
/// empty band.
///
/// A white bar lifted off the page by a soft shadow, the same as the tabs'
/// [learnBarDecoration], so it never melts into the paper behind it. Back
/// sits on a tinted square, so it reads as a button, not a stray glyph.
class LearnTopBar extends StatelessWidget implements PreferredSizeWidget {
  const LearnTopBar({super.key, this.title, this.actions = const []});

  final String? title;
  final List<Widget> actions;

  static const double height = 60;

  @override
  Size get preferredSize => const Size.fromHeight(height);

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: learnSystemBars(),
      child: DecoratedBox(
        key: const Key('learn-top-bar'),
        decoration: learnBarDecoration(context),
        child: SafeArea(
          bottom: false,
          child: SizedBox(
            height: height,
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: CosSpace.tight + 4,
              ),
              child: Row(
                children: [
                  Semantics(
                    button: true,
                    label: MaterialLocalizations.of(context).backButtonTooltip,
                    excludeSemantics: true,
                    child: Pressable(
                      key: const Key('learn-back'),
                      button: false,
                      borderRadius: BorderRadius.circular(12),
                      decoration: BoxDecoration(
                        color: look.mint,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      onTap: () => Navigator.of(context).maybePop(),
                      child: SizedBox.square(
                        dimension: 40,
                        child: Icon(
                          Icons.arrow_back_rounded,
                          size: 22,
                          color: look.mintInk,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: CosSpace.base),
                  Expanded(
                    child: title == null
                        ? const SizedBox.shrink()
                        : Text(
                            title!,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: context
                                .scripted(CosMobileType.title)
                                .copyWith(
                                  color: t.colorTextPrimary,
                                  fontWeight: FontWeight.w700,
                                ),
                          ),
                  ),
                  ...actions,
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A Learn top bar's look (S4-MOB-22): white, with a soft shadow under it,
/// so the bar stands off the page; black under the Shorts feed ([dark]).
BoxDecoration learnBarDecoration(BuildContext context, {bool dark = false}) {
  final t = context.tokens;
  return BoxDecoration(
    color: dark ? Colors.black : t.colorSurfaceCard,
    boxShadow: dark
        ? const []
        : [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.07),
              blurRadius: 14,
              offset: const Offset(0, 3),
            ),
          ],
  );
}

/// Back, on a white disc that reads on any cover.
class LearnBackButton extends StatelessWidget {
  const LearnBackButton({super.key, this.onSurface = false});

  /// Drawn on the page rather than on a cover.
  final bool onSurface;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Semantics(
      button: true,
      label: MaterialLocalizations.of(context).backButtonTooltip,
      excludeSemantics: true,
      child: Pressable(
        button: false,
        borderRadius: BorderRadius.circular(CosMobileLayout.touchTarget),
        onTap: () => Navigator.of(context).maybePop(),
        child: SizedBox.square(
          dimension: CosMobileLayout.touchTarget,
          child: Center(
            child: Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(
                color: onSurface
                    ? t.colorSurfaceCard
                    : Colors.white.withValues(alpha: 0.92),
                shape: BoxShape.circle,
                boxShadow: onSurface
                    ? LearnStyle.of(context).shadow(context)
                    : null,
              ),
              child: Icon(
                Icons.arrow_back_rounded,
                size: 22,
                color: onSurface ? t.colorTextPrimary : const Color(0xFF14201A),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// What a course is, under its cover: its facts as tags, its title, who
/// made it and what it is about.
class LearnCourseIntro extends StatelessWidget {
  const LearnCourseIntro({
    super.key,
    required this.course,
    required this.lessons,
    this.subject,
    this.ownerName,
  });

  final Course course;
  final List<Lesson> lessons;
  final String? subject;
  final String? ownerName;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final seconds = lessons.fold<int>(
      0,
      (sum, x) => sum + (x.durationSeconds ?? 0),
    );
    final count = lessons.isEmpty ? course.lessonCount : lessons.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            if (subject != null)
              LearnTag(label: subject!, icon: subjectIcon(subject)),
            LearnTag(
              label: l.learnLessons(count),
              icon: Icons.play_circle_rounded,
            ),
            if (seconds > 0)
              LearnTag(
                label: l.lessonMinutes((seconds / 60).ceil()),
                icon: Icons.schedule_rounded,
              ),
          ],
        ),
        const SizedBox(height: CosSpace.base),
        Text(
          course.title,
          style: context
              .scripted(CosMobileType.display)
              .copyWith(color: t.colorTextPrimary, fontWeight: FontWeight.w800),
        ),
        if (ownerName != null) ...[
          const SizedBox(height: CosSpace.tight),
          Row(
            children: [
              CircleAvatar(
                radius: 14,
                backgroundColor: LearnStyle.of(context).look.highlight,
                child: Text(
                  initialsOf(ownerName!),
                  style: CosMobileType.caption.copyWith(
                    color: LearnStyle.of(context).look.highlightInk,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              const SizedBox(width: CosSpace.tight),
              Expanded(
                child: Text(
                  l.courseBy(ownerName!),
                  style: CosMobileType.label.copyWith(
                    color: t.colorTextSecondary,
                  ),
                ),
              ),
            ],
          ),
        ],
        if (course.summary != null) ...[
          const SizedBox(height: CosSpace.base),
          Text(
            course.summary!,
            style: CosMobileType.body.copyWith(color: t.colorTextSecondary),
          ),
        ],
      ],
    );
  }
}

/// A course's header as the showcase draws it (S4-MOB-22): a wide cover,
/// the title, who made it, the stars, and its facts as soft chips - no dots
/// strung between them.
class LearnCourseHero extends StatelessWidget {
  const LearnCourseHero({
    super.key,
    required this.course,
    required this.lessons,
    this.subject,
    this.ownerName,
    this.heroTag,
  });

  final Course course;
  final List<Lesson> lessons;
  final String? subject;
  final String? ownerName;
  final Object? heroTag;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final seconds = lessons.fold<int>(
      0,
      (sum, x) => sum + (x.durationSeconds ?? 0),
    );
    final count = lessons.isEmpty ? course.lessonCount : lessons.length;
    final rating = course.ratingAverage;
    Widget cover = LearnCover(
      seed: subject ?? course.title,
      height: 168,
      width: double.infinity,
      borderRadius: BorderRadius.circular(18),
      iconSize: 64,
    );
    if (heroTag != null) {
      cover = HeroMode(
        enabled: !context.reduceMotion,
        child: Hero(tag: heroTag!, child: cover),
      );
    }
    final facts = <(IconData, String)>[
      if (subject != null) (subjectIcon(subject), subject!),
      (Icons.play_circle_outline_rounded, l.learnLessons(count)),
      if (seconds > 0)
        (Icons.schedule_rounded, l.lessonMinutes((seconds / 60).ceil())),
    ];
    return Padding(
      key: const Key('course-hero'),
      padding: const EdgeInsets.fromLTRB(
        CosMobileLayout.gutter,
        CosSpace.base - 4,
        CosMobileLayout.gutter,
        CosSpace.base - 4,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          cover,
          const SizedBox(height: CosSpace.base),
          Text(
            course.title,
            maxLines: 3,
            overflow: TextOverflow.ellipsis,
            style: context
                .scripted(CosMobileType.headline)
                .copyWith(
                  color: t.colorTextPrimary,
                  fontWeight: FontWeight.w800,
                  height: 1.2,
                ),
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: CosSpace.base,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (rating != null)
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.star_rounded,
                      size: 18,
                      color: Color(0xFFFFB300),
                    ),
                    const SizedBox(width: 3),
                    Text(
                      rating.toStringAsFixed(1),
                      style: CosMobileType.label.copyWith(
                        color: const Color(0xFFB98900),
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(width: 4),
                    Text(
                      '(${course.ratingCount})',
                      style: CosMobileType.caption.copyWith(
                        color: t.colorTextMuted,
                      ),
                    ),
                  ],
                ),
              if (ownerName != null)
                Text(
                  l.courseBy(ownerName!),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: CosMobileType.caption.copyWith(
                    color: t.colorTextSecondary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
            ],
          ),
          const SizedBox(height: CosSpace.base - 4),
          Wrap(
            spacing: CosSpace.tight,
            runSpacing: CosSpace.tight,
            children: [
              for (final (icon, label) in facts)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 7,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF1F4F2),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(icon, size: 15, color: t.colorTextSecondary),
                      const SizedBox(width: 5),
                      Text(
                        label,
                        style: CosMobileType.caption.copyWith(
                          color: t.colorTextPrimary,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// About / Curriculum / Reviews: a pinned row of tabs, the current one on a
/// pale green ground with a green rule under it (S4-MOB-22).
class LearnTabs extends StatelessWidget {
  const LearnTabs({
    super.key,
    required this.labels,
    required this.index,
    required this.onSelect,
  });

  final List<String> labels;
  final int index;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    return Container(
      color: t.colorSurfacePaper,
      padding: const EdgeInsets.symmetric(horizontal: CosMobileLayout.gutter),
      child: DecoratedBox(
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: t.colorBorderHairline)),
        ),
        child: Row(
          children: [
            for (var i = 0; i < labels.length; i++)
              Expanded(
                child: Semantics(
                  button: true,
                  selected: i == index,
                  label: labels[i],
                  excludeSemantics: true,
                  child: Pressable(
                    key: Key('course-tab-$i'),
                    button: false,
                    onTap: () => onSelect(i),
                    borderRadius: const BorderRadius.vertical(
                      top: Radius.circular(12),
                    ),
                    decoration: BoxDecoration(
                      color: i == index ? look.mint : Colors.transparent,
                      borderRadius: const BorderRadius.vertical(
                        top: Radius.circular(12),
                      ),
                    ),
                    child: Column(
                      children: [
                        SizedBox(
                          height: 43.5,
                          child: Center(
                            child: Text(
                              labels[i],
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: CosMobileType.label.copyWith(
                                color: i == index
                                    ? look.mintInk
                                    : t.colorTextSecondary,
                                fontWeight: i == index
                                    ? FontWeight.w800
                                    : FontWeight.w600,
                              ),
                            ),
                          ),
                        ),
                        // The green rule under the tab in use.
                        Container(
                          height: 2.5,
                          color: i == index ? look.mintInk : Colors.transparent,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// The price, as the server worked it out, with the total large: what the
/// learner will pay is the one number they came for.
class LearnPriceSummary extends StatelessWidget {
  const LearnPriceSummary({super.key, required this.price});

  final Price price;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    TextStyle quiet() => CosMobileType.body.copyWith(
      color: t.colorTextSecondary,
      fontFeatures: tabularFigures,
    );
    Widget line(String label, int paise) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        children: [
          Expanded(child: Text(label, style: quiet())),
          Text(rupees(paise), style: quiet()),
        ],
      ),
    );
    return CosCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const LearnIconDisc(
                icon: Icons.sell_rounded,
                size: 44,
                warm: true,
              ),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l.courseTotal,
                      style: CosMobileType.caption.copyWith(
                        color: t.colorTextMuted,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    LearnAmount(
                      rupees(price.totalPaise),
                      style: CosMobileType.display.copyWith(
                        color: t.colorTextPrimary,
                        fontWeight: FontWeight.w800,
                        fontFeatures: tabularFigures,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: CosSpace.base),
          Container(
            padding: const EdgeInsets.all(CosSpace.base),
            decoration: BoxDecoration(
              color: look.mint.withValues(alpha: 0.6),
              borderRadius: BorderRadius.circular(18),
            ),
            child: Column(
              children: [
                line(l.coursePrice, price.pricePaise),
                line(l.courseGst(percent(price.gstRateBp)), price.taxPaise),
              ],
            ),
          ),
          if (price.creatorName != null) ...[
            const SizedBox(height: CosSpace.tight),
            Text(
              l.courseBy(price.creatorName!),
              style: CosMobileType.caption.copyWith(color: t.colorTextMuted),
            ),
          ],
          // The refund promise, before paying (the open catalogue's).
          if (price.refundPolicy case final policy?) ...[
            const SizedBox(height: CosSpace.base),
            Row(
              key: const Key('refund-policy'),
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  Icons.verified_user_rounded,
                  size: 20,
                  color: t.colorAccentIndigo,
                ),
                const SizedBox(width: CosSpace.tight),
                Expanded(
                  child: Text(
                    l.learnRefundPromise(policy),
                    style: CosMobileType.caption.copyWith(
                      color: t.colorTextSecondary,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

/// In place of the lessons, before buying: how many there are, and that
/// they open once the course is bought. The open catalogue shows a buyer's
/// playlist only.
class LearnLockedLessons extends StatelessWidget {
  const LearnLockedLessons({super.key, required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return CosCard(
      key: const Key('lessons-locked'),
      child: Row(
        children: [
          const LearnIconDisc(icon: Icons.lock_rounded, size: 44, warm: true),
          const SizedBox(width: CosSpace.base),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l.learnLessons(count),
                  style: context
                      .scripted(CosMobileType.subtitle)
                      .copyWith(
                        color: t.colorTextPrimary,
                        fontWeight: FontWeight.w800,
                      ),
                ),
                const SizedBox(height: 2),
                Text(
                  l.learnLessonsAfterBuying,
                  style: CosMobileType.caption.copyWith(
                    color: t.colorTextMuted,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// A course's lessons as a path: a numbered stop for each, joined by a line,
/// the kind and length beside it. A stop is ticked when its lesson is [done]
/// (the open catalogue says so lesson by lesson, S3-MOB-21), or all of them
/// once the course is [finished]. [current] marks the lesson on screen, in the player's list.
class LearnLessonPath extends StatelessWidget {
  const LearnLessonPath({
    super.key,
    required this.lessons,
    required this.onOpen,
    this.finished = false,
    this.current,
    this.done = const {},
  });

  final List<Lesson> lessons;
  final ValueChanged<Lesson> onOpen;
  final bool finished;
  final String? current;

  /// The lessons finished one by one, by content item id: the open
  /// catalogue's per-lesson ticks (S3-MOB-21).
  final Set<String> done;

  @override
  Widget build(BuildContext context) {
    return CosCard(
      padding: const EdgeInsets.symmetric(vertical: CosSpace.tight),
      child: Column(
        children: [
          for (var i = 0; i < lessons.length; i++)
            Appear(
              index: i,
              child: _Stop(
                lesson: lessons[i],
                number: i + 1,
                first: i == 0,
                last: i == lessons.length - 1,
                done: finished || done.contains(lessons[i].contentItemId),
                current: lessons[i].contentItemId == current,
                onTap: () => onOpen(lessons[i]),
              ),
            ),
        ],
      ),
    );
  }
}

class _Stop extends StatelessWidget {
  const _Stop({
    required this.lesson,
    required this.number,
    required this.first,
    required this.last,
    required this.done,
    required this.current,
    required this.onTap,
  });

  final Lesson lesson;
  final int number;
  final bool first;
  final bool last;
  final bool done;
  final bool current;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final meta = [
      if (lesson.durationSeconds != null)
        l.lessonMinutes((lesson.durationSeconds! / 60).ceil()),
      if (!lesson.isRequired) l.courseLessonOptional,
      // Shown, not enforced: a lock the phone guessed at would shut out a
      // child who finished the lesson before on another device.
      if (lesson.lockedUntilPreviousComplete) l.courseLessonLocked,
    ].join(' · ');
    final kind = switch (lesson.kind) {
      LessonKind.video => Icons.play_arrow_rounded,
      LessonKind.notes => Icons.description_rounded,
      LessonKind.checkpoint || LessonKind.quiz => Icons.quiz_rounded,
      LessonKind.text => Icons.article_rounded,
      LessonKind.assignment => Icons.assignment_rounded,
      _ => Icons.folder_rounded,
    };
    final line = look.mint;
    return Semantics(
      button: true,
      selected: current,
      label: '$number. ${lesson.title}',
      hint: meta.isEmpty ? null : meta,
      excludeSemantics: true,
      child: InkWell(
        key: Key('lesson-${lesson.contentItemId}'),
        onTap: onTap,
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(width: CosMobileLayout.cardPadding),
              // The path: a line through every stop, the stop on it.
              SizedBox(
                width: _Dot.extent(context) + 8,
                child: CustomPaint(
                  painter: _PathLine(first: first, last: last, colour: line),
                  child: Center(
                    child: _Dot(number: number, done: done, current: current),
                  ),
                ),
              ),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: CosSpace.base),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        lesson.title,
                        style: context
                            .scripted(CosMobileType.subtitle)
                            .copyWith(
                              color: t.colorTextPrimary,
                              fontWeight: current
                                  ? FontWeight.w800
                                  : FontWeight.w600,
                            ),
                      ),
                      if (meta.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(
                          meta,
                          style: CosMobileType.caption.copyWith(
                            color: t.colorTextMuted,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsetsDirectional.only(
                  start: CosSpace.tight,
                  end: CosMobileLayout.cardPadding,
                ),
                child: Center(
                  child: Container(
                    width: 36,
                    height: 36,
                    decoration: BoxDecoration(
                      color: current ? look.cta : look.mint,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      lesson.lockedUntilPreviousComplete && !done
                          ? Icons.lock_rounded
                          : kind,
                      size: 20,
                      color: current ? look.onCta : look.mintInk,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The line of the path through one stop: from the top unless it is the
/// first, to the bottom unless it is the last.
class _PathLine extends CustomPainter {
  _PathLine({required this.first, required this.last, required this.colour});

  final bool first;
  final bool last;
  final Color colour;

  @override
  void paint(Canvas canvas, Size size) {
    final x = size.width / 2;
    final mid = size.height / 2;
    canvas.drawLine(
      Offset(x, first ? mid : 0),
      Offset(x, last ? mid : size.height),
      Paint()
        ..color = colour
        ..strokeWidth = 3,
    );
  }

  @override
  bool shouldRepaint(_PathLine old) =>
      old.first != first || old.last != last || old.colour != colour;
}

class _Dot extends StatelessWidget {
  const _Dot({required this.number, required this.done, required this.current});

  final int number;
  final bool done;
  final bool current;

  /// 32 at the phone's normal text, growing with it (S4-MOB-01): at 200% a
  /// fixed 32 cut the lesson's number in half.
  static double extent(BuildContext context) =>
      MediaQuery.textScalerOf(context).scale(32).clamp(32.0, 64.0);

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final filled = done || current;
    final size = extent(context);
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: filled ? t.colorAccentIndigo : t.colorSurfaceCard,
        border: Border.all(
          color: filled ? t.colorAccentIndigo : look.mint,
          width: 3,
        ),
      ),
      child: done
          ? PopIn(
              child: Icon(
                Icons.check_rounded,
                size: 18,
                color: t.colorTextOnAccent,
              ),
            )
          : Text(
              '$number',
              style: CosMobileType.caption.copyWith(
                color: current ? t.colorTextOnAccent : t.colorAccentIndigo,
                fontWeight: FontWeight.w800,
                fontFeatures: tabularFigures,
              ),
            ),
    );
  }
}

/// The bar pinned under a course: what it costs and the button to buy it,
/// or the way back into it. It scrolls inside itself when large text makes
/// it taller than half the screen, so it never hides the page.
class LearnCtaBar extends StatelessWidget {
  const LearnCtaBar({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final shape = LearnStyle.of(context).shape;
    return Container(
      decoration: BoxDecoration(
        color: t.colorSurfaceCard,
        borderRadius: BorderRadius.vertical(top: Radius.circular(shape.sheet)),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.12),
            blurRadius: 24,
            offset: const Offset(0, -6),
          ),
        ],
      ),
      child: SafeArea(
        top: false,
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.5,
          ),
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(
              CosMobileLayout.gutter,
              CosSpace.base + 4,
              CosMobileLayout.gutter,
              CosSpace.base + 4,
            ),
            child: child,
          ),
        ),
      ),
    );
  }
}

/// "Up next": the next lesson, as a card with its course's cover.
class LearnNextCard extends StatelessWidget {
  const LearnNextCard({
    super.key,
    required this.label,
    required this.seed,
    required this.onTap,
  });

  final String label;
  final String seed;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    return CosCard(
      onTap: onTap,
      semanticLabel: label,
      padding: const EdgeInsets.all(10),
      child: LearnFlexRow(
        reserve: 64 + CosSpace.base + CosSpace.tight + 40,
        leading: LearnCover(
          seed: seed,
          width: 64,
          height: 64,
          radius: 18,
          iconSize: 22,
          icon: Icons.skip_next_rounded,
        ),
        body: Text(
          label,
          style: context
              .scripted(CosMobileType.subtitle)
              .copyWith(color: t.colorTextPrimary, fontWeight: FontWeight.w700),
        ),
        trailing: Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(color: look.cta, shape: BoxShape.circle),
          child: Icon(Icons.arrow_forward_rounded, color: look.onCta),
        ),
      ),
    );
  }
}
