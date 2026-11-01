import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/app_localizations.dart';
import '../../learn_app/learn_kit.dart';
import '../../sync/outbox.dart' show newIdempotencyKey;
import '../../sync/outbox_providers.dart';
import '../../theme/ais_tokens.dart';
import '../../theme/learn_style.dart';
import '../../ui/kit.dart';
import '../learn_failure.dart';
import '../learn_widgets.dart';
import '../lessons/lesson_views.dart';
import 'community.dart';
import 'community_outbox.dart';

/// Reviews and doubts on a course in the learning app (S4-MOB-10). Each list
/// pages by number as the learner asks for more; a filter starts it again.
/// Writes go to the server at once, and to the outbox under the same key when
/// the phone is offline.

/// How long ago, in words; a date once it is a day or more.
String _ago(BuildContext context, DateTime at) {
  final l = AppLocalizations.of(context);
  final d = DateTime.now().difference(at);
  if (d.inMinutes < 1) return l.communityJustNow;
  if (d.inMinutes < 60) return l.communityMinutesAgo(d.inMinutes);
  if (d.inHours < 24) return l.communityHoursAgo(d.inHours);
  return MaterialLocalizations.of(context).formatShortMonthDay(at.toLocal());
}

class _Stars extends StatelessWidget {
  const _Stars({required this.value, this.size = 16});
  final double value;
  final double size;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (var i = 1; i <= 5; i++)
          Icon(
            value >= i
                ? Icons.star_rounded
                : (value >= i - 0.5
                      ? Icons.star_half_rounded
                      : Icons.star_outline_rounded),
            size: size,
            color: value >= i - 0.5
                ? const Color(0xFFF5B81C)
                : t.colorBorderStrong,
          ),
      ],
    );
  }
}

class _Panel extends StatelessWidget {
  const _Panel({required this.child, super.key});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final corner =
        LearnStyle.maybeOf(context)?.shape.card ?? AisMobileRadius.card;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: t.colorSurfaceCard,
        borderRadius: BorderRadius.circular(corner),
        border: Border.all(color: t.colorBorderHairline),
      ),
      child: Padding(
        padding: const EdgeInsets.all(AisSpace.base),
        child: child,
      ),
    );
  }
}

/// A section's title with its button beside it, or - on a narrow screen or
/// at large text - the button full width under it, so neither overflows.
class _Head extends StatelessWidget {
  const _Head({required this.title, required this.button});
  final String title;
  final List<Widget> Function(bool expand) button;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, box) {
        final tight =
            box.maxWidth < 360 ||
            MediaQuery.textScalerOf(context).scale(10) > 13;
        final buttons = button(tight);
        if (tight) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              LearnSectionTitle(title: title),
              if (buttons.isNotEmpty) ...[
                const SizedBox(height: AisSpace.tight),
                ...buttons,
              ],
            ],
          );
        }
        return Row(
          children: [
            Expanded(child: LearnSectionTitle(title: title)),
            ...buttons,
          ],
        );
      },
    );
  }
}

/// The rating at a glance: the average beside its bars, or above them on a
/// narrow screen or at large text, so the bars keep their length.
class _Split extends StatelessWidget {
  const _Split({required this.head, required this.bars});
  final Widget head;
  final Widget bars;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final tight =
          box.maxWidth < 320 || MediaQuery.textScalerOf(context).scale(10) > 13;
      if (tight) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            head,
            const SizedBox(height: AisSpace.base),
            bars,
          ],
        );
      }
      return Row(
        children: [
          head,
          const SizedBox(width: AisSpace.loose),
          Expanded(child: bars),
        ],
      );
    },
  );
}

// ================================================================== reviews

class CourseReviewsSection extends ConsumerStatefulWidget {
  const CourseReviewsSection({super.key, required this.slug, this.seatId});

  final String slug;

  /// The learner's purchase, when they hold the course: then they can rate it.
  final String? seatId;

  @override
  ConsumerState<CourseReviewsSection> createState() =>
      _CourseReviewsSectionState();
}

class _CourseReviewsSectionState extends ConsumerState<CourseReviewsSection> {
  int? _stars;
  final List<CourseReview> _items = [];
  ReviewPage? _last;
  Object? _error;
  bool _loading = true;
  MyReview? _mine;

  @override
  void initState() {
    super.initState();
    _load(reset: true);
    _loadMine();
  }

  Future<void> _loadMine() async {
    final seat = widget.seatId;
    if (seat == null) return;
    try {
      final m = await ref.read(communityGatewayProvider).myReview(seat);
      if (mounted) setState(() => _mine = m);
    } on Object {
      // The button simply waits for the next visit.
    }
  }

  Future<void> _load({bool reset = false}) async {
    setState(() {
      _loading = true;
      _error = null;
      if (reset) {
        _items.clear();
        _last = null;
      }
    });
    try {
      final next = (_last?.page ?? 0) + 1;
      final p = await ref
          .read(communityGatewayProvider)
          .reviews(widget.slug, page: reset ? 1 : next, stars: _stars);
      if (!mounted) return;
      setState(() {
        _items.addAll(p.items);
        _last = p;
        _loading = false;
      });
    } on Object catch (e) {
      if (mounted) {
        setState(() {
          _error = e;
          _loading = false;
        });
      }
    }
  }

  void _pick(int stars) {
    _stars = _stars == stars ? null : stars;
    _load(reset: true);
  }

  Future<void> _rate() async {
    final seat = widget.seatId!;
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _RateSheet(seatId: seat, mine: _mine),
    );
    if (saved == true) {
      await _loadMine();
      _load(reset: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final summary = _last?.summary;
    final own = _mine?.review;
    return Column(
      key: const Key('course-reviews'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Head(
          title: l.reviewsTitle,
          button: (expand) => [
            if (widget.seatId != null && (_mine?.mayReview ?? false))
              AisButton(
                key: const Key('rate-course'),
                label: own == null ? l.rateCourse : l.rateYours(own.stars),
                icon: Icons.star_rounded,
                size: AisButtonSize.small,
                expand: expand,
                variant: own == null
                    ? AisButtonVariant.primary
                    : AisButtonVariant.secondary,
                onPressed: _rate,
              ),
          ],
        ),
        const SizedBox(height: AisSpace.tight),
        if (summary != null && summary.count > 0) ...[
          _Panel(
            key: const Key('rating-summary'),
            child: _Split(
              head: Column(
                children: [
                  Text(
                    (summary.average ?? 0).toStringAsFixed(1),
                    style: context
                        .style(AisMobileType.display)
                        .copyWith(fontWeight: FontWeight.w800, height: 1),
                  ),
                  const SizedBox(height: 4),
                  _Stars(value: summary.average ?? 0),
                  const SizedBox(height: 4),
                  Text(
                    l.reviewsCount(summary.count),
                    style: context.style(
                      AisMobileType.caption,
                      t.colorTextMuted,
                    ),
                  ),
                ],
              ),
              bars: Column(
                children: [
                  for (final s in [5, 4, 3, 2, 1])
                    InkWell(
                      key: Key('bar-$s'),
                      borderRadius: BorderRadius.circular(8),
                      onTap: summary.byStars[s - 1] == 0 && _stars != s
                          ? null
                          : () => _pick(s),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          vertical: 3,
                          horizontal: 4,
                        ),
                        child: Row(
                          children: [
                            ConstrainedBox(
                              constraints: const BoxConstraints(minWidth: 14),
                              child: Text(
                                '$s',
                                style: context
                                    .style(AisMobileType.caption)
                                    .copyWith(fontWeight: AisWeight.bold),
                              ),
                            ),
                            const Icon(
                              Icons.star_rounded,
                              size: 12,
                              color: Color(0xFFF5B81C),
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(4),
                                child: LinearProgressIndicator(
                                  minHeight: 7,
                                  value: summary.count == 0
                                      ? 0
                                      : summary.byStars[s - 1] /
                                            summary.byStars.reduce(
                                              (a, b) => a > b ? a : b,
                                            ),
                                  backgroundColor: t.colorSurfacePaper,
                                  color: _stars == s
                                      ? t.colorAccentIndigo
                                      : const Color(0xFFF5B81C),
                                ),
                              ),
                            ),
                            ConstrainedBox(
                              constraints: const BoxConstraints(minWidth: 30),
                              child: Text(
                                '${summary.byStars[s - 1]}',
                                textAlign: TextAlign.end,
                                style: context.style(
                                  AisMobileType.caption,
                                  t.colorTextMuted,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
          if (_stars != null) ...[
            const SizedBox(height: AisSpace.tight),
            Wrap(
              children: [
                LearnChip(
                  key: const Key('reviews-all'),
                  label: l.reviewsAll,
                  selected: false,
                  onTap: () => _pick(_stars!),
                ),
              ],
            ),
          ],
          const SizedBox(height: AisSpace.base),
        ],
        if (_error != null && _items.isEmpty)
          LearnFailurePanel(
            error: _error!,
            errorTitle: l.reviewsError,
            offlineBody: l.communityOffline,
            onRetry: () => _load(reset: true),
            compact: true,
          )
        else if (_loading && _items.isEmpty)
          const _ListSkeleton()
        else if (_items.isEmpty)
          _Panel(
            child: Text(
              (summary?.count ?? 0) == 0
                  ? l.reviewsEmpty
                  : l.reviewsNoneLikeThat,
              style: context.style(AisMobileType.body, t.colorTextMuted),
            ),
          )
        else ...[
          for (final r in _items) ...[
            _ReviewCard(review: r),
            const SizedBox(height: AisSpace.tight),
          ],
          if (_last?.hasMore ?? false)
            Center(
              child: AisButton(
                key: const Key('reviews-more'),
                label: l.reviewsMore,
                variant: AisButtonVariant.secondary,
                size: AisButtonSize.small,
                busy: _loading,
                onPressed: _loading ? null : () => _load(),
              ),
            ),
        ],
      ],
    );
  }
}

class _ReviewCard extends StatelessWidget {
  const _ReviewCard({required this.review});
  final CourseReview review;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final r = review;
    return _Panel(
      key: Key('review-${r.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: AisSpace.tight,
            runSpacing: 2,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(
                r.reviewerName,
                style: context
                    .style(AisMobileType.label)
                    .copyWith(fontWeight: AisWeight.bold),
              ),
              _Stars(value: r.stars.toDouble(), size: 14),
              Text(
                r.edited
                    ? '${_ago(context, r.createdAt)} · ${l.reviewEdited}'
                    : _ago(context, r.createdAt),
                style: context.style(AisMobileType.caption, t.colorTextMuted),
              ),
            ],
          ),
          if (r.body != null) ...[
            const SizedBox(height: 6),
            Text(r.body!, style: context.style(AisMobileType.body)),
          ],
          if (r.reply != null) ...[
            const SizedBox(height: AisSpace.tight),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(AisSpace.tight + 2),
              decoration: BoxDecoration(
                color: t.colorSurfacePaper,
                border: Border(
                  left: BorderSide(color: t.colorAccentIndigo, width: 3),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    l.reviewReplyFrom(r.reply!.sellerName),
                    style: context
                        .style(AisMobileType.caption)
                        .copyWith(fontWeight: AisWeight.bold),
                  ),
                  const SizedBox(height: 2),
                  Text(r.reply!.body, style: context.style(AisMobileType.body)),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _RateSheet extends ConsumerStatefulWidget {
  const _RateSheet({required this.seatId, required this.mine});
  final String seatId;
  final MyReview? mine;

  @override
  ConsumerState<_RateSheet> createState() => _RateSheetState();
}

class _RateSheetState extends ConsumerState<_RateSheet> {
  late int _stars = widget.mine?.review?.stars ?? 0;
  late final _words = TextEditingController(
    text: widget.mine?.review?.body ?? '',
  );
  bool _busy = false;
  String? _note;

  @override
  void dispose() {
    _words.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_stars == 0) return;
    setState(() {
      _busy = true;
      _note = null;
    });
    final l = AppLocalizations.of(context);
    try {
      await ref
          .read(communityGatewayProvider)
          .writeReview(widget.seatId, stars: _stars, body: _words.text);
      if (mounted) Navigator.of(context).pop(true);
    } on LearnFailure catch (e) {
      if (e.kind == LearnFailureKind.offline) {
        await ref
            .read(outboxProvider)
            ?.queueReview(
              seatId: widget.seatId,
              stars: _stars,
              body: _words.text.trim().isEmpty ? null : _words.text.trim(),
            );
        if (mounted) setState(() => _note = l.communityQueued);
      } else if (mounted) {
        setState(() => _note = l.communityFailed);
      }
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _remove() async {
    setState(() => _busy = true);
    try {
      await ref.read(communityGatewayProvider).removeReview(widget.seatId);
      if (mounted) Navigator.of(context).pop(true);
    } on Object {
      if (mounted) {
        setState(() {
          _busy = false;
          _note = AppLocalizations.of(context).communityFailed;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final names = [
      l.rateStar1,
      l.rateStar2,
      l.rateStar3,
      l.rateStar4,
      l.rateStar5,
    ];
    return Padding(
      padding: EdgeInsets.fromLTRB(
        AisMobileLayout.gutter,
        0,
        AisMobileLayout.gutter,
        MediaQuery.viewInsetsOf(context).bottom + AisSpace.loose,
      ),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l.rateTitle, style: context.style(AisMobileType.title)),
            const SizedBox(height: 4),
            Text(
              l.rateBody,
              style: context.style(AisMobileType.caption, t.colorTextMuted),
            ),
            const SizedBox(height: AisSpace.loose),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                for (var i = 1; i <= 5; i++)
                  IconButton(
                    key: Key('star-$i'),
                    tooltip: names[i - 1],
                    iconSize: 40,
                    onPressed: _busy ? null : () => setState(() => _stars = i),
                    icon: Icon(
                      i <= _stars
                          ? Icons.star_rounded
                          : Icons.star_outline_rounded,
                      color: i <= _stars
                          ? const Color(0xFFF5B81C)
                          : t.colorBorderStrong,
                    ),
                  ),
              ],
            ),
            Center(
              child: Text(
                _stars == 0 ? ' ' : names[_stars - 1],
                style: context
                    .style(AisMobileType.label)
                    .copyWith(fontWeight: AisWeight.bold),
              ),
            ),
            const SizedBox(height: AisSpace.base),
            TextField(
              key: const Key('rate-words'),
              controller: _words,
              enabled: !_busy,
              minLines: 3,
              maxLines: 6,
              maxLength: 2000,
              decoration: lessonField(context, l.rateWords),
            ),
            if (widget.mine?.review?.hidden ?? false)
              Text(
                l.rateHidden,
                style: context.style(AisMobileType.caption, t.colorTextMuted),
              ),
            if (_note != null) ...[
              const SizedBox(height: AisSpace.tight),
              Text(
                _note!,
                key: const Key('rate-note'),
                style: context.style(AisMobileType.label),
              ),
            ],
            const SizedBox(height: AisSpace.base),
            AisButton(
              key: const Key('rate-save'),
              label: widget.mine?.review == null ? l.ratePost : l.rateUpdate,
              icon: Icons.send_rounded,
              expand: true,
              busy: _busy,
              onPressed: _stars == 0 || _busy ? null : _save,
            ),
            if (widget.mine?.review != null) ...[
              const SizedBox(height: AisSpace.tight),
              AisButton(
                key: const Key('rate-remove'),
                label: l.rateRemove,
                variant: AisButtonVariant.text,
                onPressed: _busy ? null : _remove,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

// =================================================================== doubts

class CourseDoubtsSection extends ConsumerStatefulWidget {
  const CourseDoubtsSection({super.key, required this.seatId, this.lesson});

  final String seatId;

  /// The lesson on screen, when there is one: then "This lesson" is offered.
  final ({String id, String title})? lesson;

  @override
  ConsumerState<CourseDoubtsSection> createState() =>
      _CourseDoubtsSectionState();
}

class _CourseDoubtsSectionState extends ConsumerState<CourseDoubtsSection> {
  DoubtFilter _filter = const DoubtFilter();
  final List<DoubtSummary> _items = [];
  DoubtPage? _last;
  Object? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load(reset: true);
  }

  Future<void> _load({bool reset = false}) async {
    setState(() {
      _loading = true;
      _error = null;
      if (reset) {
        _items.clear();
        _last = null;
      }
    });
    try {
      final p = await ref
          .read(communityGatewayProvider)
          .doubts(
            widget.seatId,
            _filter,
            page: reset ? 1 : (_last?.page ?? 0) + 1,
          );
      if (!mounted) return;
      setState(() {
        _items.addAll(p.items);
        _last = p;
        _loading = false;
      });
    } on Object catch (e) {
      if (mounted) {
        setState(() {
          _error = e;
          _loading = false;
        });
      }
    }
  }

  void _set(DoubtFilter f) {
    _filter = f;
    _load(reset: true);
  }

  Future<void> _ask() async {
    final asked = await showModalBottomSheet<DoubtThread?>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _AskSheet(seatId: widget.seatId, lesson: widget.lesson),
    );
    if (!mounted) return;
    _load(reset: true);
    if (asked != null) await _open(asked.doubt.id);
  }

  Future<void> _open(String id) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => DoubtThreadScreen(seatId: widget.seatId, doubtId: id),
      ),
    );
    if (mounted) _load(reset: true);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final lesson = widget.lesson;
    return Column(
      key: const Key('course-doubts'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Head(
          title: l.doubtsTitle,
          button: (expand) => [
            AisButton(
              key: const Key('ask-doubt'),
              label: l.doubtAsk,
              icon: Icons.add_rounded,
              size: AisButtonSize.small,
              expand: expand,
              onPressed: _ask,
            ),
          ],
        ),
        const SizedBox(height: AisSpace.tight),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            if (lesson != null) ...[
              LearnChip(
                key: const Key('doubts-course'),
                label: l.doubtsCourse,
                selected: _filter.lessonId == null,
                onTap: () => _set(_filter.copy(lessonId: () => null)),
              ),
              LearnChip(
                key: const Key('doubts-lesson'),
                label: l.doubtsLesson,
                selected: _filter.lessonId == lesson.id,
                onTap: () => _set(_filter.copy(lessonId: () => lesson.id)),
              ),
            ],
            LearnChip(
              key: const Key('doubts-waiting'),
              label: _last == null
                  ? l.doubtsWaiting
                  : '${l.doubtsWaiting} ${_last!.unanswered}',
              selected: _filter.answered == false,
              onTap: () => _set(
                _filter.copy(
                  answered: () => _filter.answered == false ? null : false,
                ),
              ),
            ),
            LearnChip(
              key: const Key('doubts-answered'),
              label: _last == null
                  ? l.doubtsAnswered
                  : '${l.doubtsAnswered} ${_last!.answered}',
              selected: _filter.answered == true,
              onTap: () => _set(
                _filter.copy(
                  answered: () => _filter.answered == true ? null : true,
                ),
              ),
            ),
            LearnChip(
              key: const Key('doubts-mine'),
              label: l.doubtsMine,
              selected: _filter.mine,
              onTap: () => _set(_filter.copy(mine: !_filter.mine)),
            ),
          ],
        ),
        const SizedBox(height: AisSpace.base),
        if (_error != null && _items.isEmpty)
          LearnFailurePanel(
            error: _error!,
            errorTitle: l.doubtsError,
            offlineBody: l.communityOffline,
            onRetry: () => _load(reset: true),
            compact: true,
          )
        else if (_loading && _items.isEmpty)
          const _ListSkeleton()
        else if (_items.isEmpty)
          _Panel(
            child: Text(
              l.doubtsEmpty,
              style: context.style(AisMobileType.body, t.colorTextMuted),
            ),
          )
        else ...[
          for (final d in _items) ...[
            _DoubtCard(doubt: d, onTap: () => _open(d.id)),
            const SizedBox(height: AisSpace.tight),
          ],
          if (_last?.hasMore ?? false)
            Center(
              child: AisButton(
                key: const Key('doubts-more'),
                label: l.doubtsMore,
                variant: AisButtonVariant.secondary,
                size: AisButtonSize.small,
                busy: _loading,
                onPressed: _loading ? null : () => _load(),
              ),
            ),
        ],
      ],
    );
  }
}

class _DoubtCard extends StatelessWidget {
  const _DoubtCard({required this.doubt, required this.onTap});
  final DoubtSummary doubt;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final d = doubt;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        key: Key('doubt-${d.id}'),
        onTap: onTap,
        borderRadius: BorderRadius.circular(
          LearnStyle.maybeOf(context)?.shape.card ?? AisMobileRadius.card,
        ),
        child: _Panel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                d.title,
                style: context
                    .style(AisMobileType.subtitle)
                    .copyWith(fontWeight: AisWeight.bold),
              ),
              if (d.answered) ...[
                const SizedBox(height: 4),
                LearnTag(label: l.doubtsAnswered, icon: Icons.check_rounded),
              ],
              const SizedBox(height: 4),
              Text(
                d.body.replaceAll(r'$', ''),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: context.style(AisMobileType.body, t.colorTextMuted),
              ),
              const SizedBox(height: 6),
              Wrap(
                spacing: AisSpace.tight,
                runSpacing: 4,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    d.mine ? l.doubtYou : d.authorName,
                    style: context
                        .style(AisMobileType.caption)
                        .copyWith(fontWeight: AisWeight.bold),
                  ),
                  Text(
                    _ago(context, d.lastActivityAt),
                    style: context.style(
                      AisMobileType.caption,
                      t.colorTextMuted,
                    ),
                  ),
                  Text(
                    l.doubtReplies(d.commentCount),
                    style: context.style(
                      AisMobileType.caption,
                      t.colorTextMuted,
                    ),
                  ),
                  if (d.lessonTitle != null)
                    LearnTag(
                      label: l.doubtAbout(d.lessonTitle!),
                      tone: LearnTagTone.highlight,
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AskSheet extends ConsumerStatefulWidget {
  const _AskSheet({required this.seatId, this.lesson});
  final String seatId;
  final ({String id, String title})? lesson;

  @override
  ConsumerState<_AskSheet> createState() => _AskSheetState();
}

class _AskSheetState extends ConsumerState<_AskSheet> {
  final _title = TextEditingController();
  final _body = TextEditingController();
  late bool _onLesson = widget.lesson != null;
  final String _key = 'doubt-${newIdempotencyKey()}';
  bool _tried = false;
  bool _busy = false;
  String? _note;

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    super.dispose();
  }

  Future<void> _post() async {
    setState(() => _tried = true);
    final title = _title.text.trim();
    final body = _body.text.trim();
    if (title.length < 3 || body.isEmpty) return;
    setState(() {
      _busy = true;
      _note = null;
    });
    final lessonId = _onLesson ? widget.lesson?.id : null;
    final l = AppLocalizations.of(context);
    try {
      final t = await ref
          .read(communityGatewayProvider)
          .ask(
            widget.seatId,
            title: title,
            body: body,
            lessonId: lessonId,
            idempotencyKey: _key,
          );
      if (mounted) Navigator.of(context).pop(t);
    } on LearnFailure catch (e) {
      if (e.kind == LearnFailureKind.offline) {
        await ref
            .read(outboxProvider)
            ?.queueDoubt(
              seatId: widget.seatId,
              title: title,
              body: body,
              lessonId: lessonId,
              idempotencyKey: _key,
            );
        if (mounted) setState(() => _note = l.communityQueued);
      } else if (mounted) {
        setState(() => _note = l.communityFailed);
      }
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final bad = AisTone.alert.ink(t);
    return Padding(
      padding: EdgeInsets.fromLTRB(
        AisMobileLayout.gutter,
        0,
        AisMobileLayout.gutter,
        MediaQuery.viewInsetsOf(context).bottom + AisSpace.loose,
      ),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l.doubtAsk, style: context.style(AisMobileType.title)),
            const SizedBox(height: 4),
            Text(
              l.doubtAskBody,
              style: context.style(AisMobileType.caption, t.colorTextMuted),
            ),
            const SizedBox(height: AisSpace.base),
            TextField(
              key: const Key('doubt-title'),
              controller: _title,
              enabled: !_busy,
              maxLength: 200,
              decoration: lessonField(context, l.doubtFieldTitle),
            ),
            if (_tried && _title.text.trim().length < 3)
              Text(
                l.doubtTitleShort,
                style: context.style(AisMobileType.caption, bad),
              ),
            const SizedBox(height: AisSpace.tight),
            TextField(
              key: const Key('doubt-body'),
              controller: _body,
              enabled: !_busy,
              minLines: 4,
              maxLines: 8,
              maxLength: 5000,
              decoration: lessonField(context, l.doubtFieldBody),
            ),
            if (_tried && _body.text.trim().isEmpty)
              Text(
                l.doubtBodyRequired,
                style: context.style(AisMobileType.caption, bad),
              ),
            if (widget.lesson != null)
              CheckboxListTile(
                key: const Key('doubt-on-lesson'),
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                value: _onLesson,
                onChanged: _busy
                    ? null
                    : (v) => setState(() => _onLesson = v ?? false),
                title: Text(
                  l.doubtAboutLesson(widget.lesson!.title),
                  style: context.style(AisMobileType.label),
                ),
              ),
            if (_note != null) ...[
              const SizedBox(height: AisSpace.tight),
              Text(
                _note!,
                key: const Key('doubt-note'),
                style: context.style(AisMobileType.label),
              ),
            ],
            const SizedBox(height: AisSpace.base),
            AisButton(
              key: const Key('doubt-post'),
              label: l.doubtPost,
              icon: Icons.send_rounded,
              expand: true,
              busy: _busy,
              onPressed: _busy ? null : _post,
            ),
          ],
        ),
      ),
    );
  }
}

/// One doubt and its replies, with a reply box at the foot.
class DoubtThreadScreen extends ConsumerStatefulWidget {
  const DoubtThreadScreen({
    super.key,
    required this.seatId,
    required this.doubtId,
  });
  final String seatId;
  final String doubtId;

  @override
  ConsumerState<DoubtThreadScreen> createState() => _DoubtThreadScreenState();
}

class _DoubtThreadScreenState extends ConsumerState<DoubtThreadScreen> {
  DoubtThread? _thread;
  Object? _error;
  final _reply = TextEditingController();
  String? _key;
  bool _busy = false;
  String? _note;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _reply.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final t = await ref
          .read(communityGatewayProvider)
          .thread(widget.seatId, widget.doubtId);
      if (mounted) setState(() => _thread = t);
    } on Object catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _send() async {
    final body = _reply.text.trim();
    if (body.isEmpty) return;
    _key ??= 'doubt-reply-${newIdempotencyKey()}';
    setState(() {
      _busy = true;
      _note = null;
    });
    final l = AppLocalizations.of(context);
    try {
      final t = await ref
          .read(communityGatewayProvider)
          .reply(
            widget.seatId,
            widget.doubtId,
            body: body,
            idempotencyKey: _key!,
          );
      if (!mounted) return;
      _reply.clear();
      _key = null;
      setState(() {
        _thread = t;
        _busy = false;
      });
    } on LearnFailure catch (e) {
      if (e.kind == LearnFailureKind.offline) {
        await ref
            .read(outboxProvider)
            ?.queueDoubtReply(
              seatId: widget.seatId,
              doubtId: widget.doubtId,
              body: body,
              idempotencyKey: _key!,
            );
        _reply.clear();
        _key = null;
        if (mounted) setState(() => _note = l.communityQueued);
      } else if (mounted) {
        setState(() => _note = l.communityFailed);
      }
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _mark(DoubtReply r) async {
    setState(() => _busy = true);
    try {
      final t = await ref
          .read(communityGatewayProvider)
          .markAnswer(widget.seatId, widget.doubtId, r.isAnswer ? null : r.id);
      if (mounted) setState(() => _thread = t);
    } on Object {
      if (mounted) {
        setState(() => _note = AppLocalizations.of(context).communityFailed);
      }
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final th = _thread;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          th?.doubt.title ?? l.doubtsTitle,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
      ),
      body: _error != null
          ? LearnFailurePanel(
              error: _error!,
              errorTitle: l.doubtsError,
              offlineBody: l.communityOffline,
              onRetry: _load,
            )
          : th == null
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                Expanded(
                  child: ListView(
                    key: const Key('doubt-thread'),
                    padding: const EdgeInsets.all(AisMobileLayout.gutter),
                    children: [
                      Text(
                        th.doubt.title,
                        style: context.style(AisMobileType.title),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '${th.doubt.mine ? l.doubtYou : th.doubt.authorName} · ${_ago(context, th.doubt.lastActivityAt)}',
                        style: context.style(
                          AisMobileType.caption,
                          t.colorTextMuted,
                        ),
                      ),
                      if (th.doubt.lessonTitle != null) ...[
                        const SizedBox(height: 6),
                        Wrap(
                          children: [
                            LearnTag(
                              label: l.doubtAbout(th.doubt.lessonTitle!),
                              tone: LearnTagTone.highlight,
                            ),
                          ],
                        ),
                      ],
                      if (th.doubt.hidden) ...[
                        const SizedBox(height: AisSpace.tight),
                        Text(
                          l.doubtHiddenOwn,
                          style: context.style(
                            AisMobileType.label,
                            AisTone.alert.ink(t),
                          ),
                        ),
                      ],
                      const SizedBox(height: AisSpace.base),
                      LessonMarkdown(body: th.doubt.body),
                      const SizedBox(height: AisSpace.loose),
                      Text(
                        l.doubtReplies(th.replies.length),
                        style: context
                            .style(AisMobileType.label)
                            .copyWith(fontWeight: AisWeight.bold),
                      ),
                      const SizedBox(height: AisSpace.tight),
                      if (th.replies.isEmpty)
                        _Panel(
                          child: Text(
                            l.doubtNoReplies,
                            style: context.style(
                              AisMobileType.body,
                              t.colorTextMuted,
                            ),
                          ),
                        ),
                      for (final r in th.replies) ...[
                        Container(
                          key: Key('reply-${r.id}'),
                          padding: const EdgeInsets.all(AisSpace.base),
                          decoration: BoxDecoration(
                            color: r.isAnswer
                                ? AisTone.positive.bg(t)
                                : (r.byTeacher
                                      ? t.colorSurfacePaper
                                      : t.colorSurfaceCard),
                            borderRadius: BorderRadius.circular(
                              AisMobileRadius.control,
                            ),
                            border: Border.all(
                              color: r.isAnswer
                                  ? AisTone.positive.ink(t)
                                  : t.colorBorderHairline,
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Wrap(
                                spacing: 6,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  Text(
                                    r.mine ? l.doubtYou : r.authorName,
                                    style: context
                                        .style(AisMobileType.label)
                                        .copyWith(fontWeight: AisWeight.bold),
                                  ),
                                  if (r.byTeacher)
                                    StatusPill(
                                      label: l.doubtTeacher,
                                      tone: AisTone.info,
                                      icon: Icons.school_rounded,
                                    ),
                                  if (r.isAnswer)
                                    StatusPill(
                                      label: l.doubtAnswer,
                                      tone: AisTone.positive,
                                      icon: Icons.check_rounded,
                                    ),
                                  Text(
                                    _ago(context, r.createdAt),
                                    style: context.style(
                                      AisMobileType.caption,
                                      t.colorTextMuted,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 6),
                              LessonMarkdown(body: r.body),
                              if (th.mayMarkAnswer && !th.doubt.hidden)
                                Align(
                                  alignment: Alignment.centerLeft,
                                  child: TextButton.icon(
                                    key: Key('mark-${r.id}'),
                                    onPressed: _busy ? null : () => _mark(r),
                                    icon: const Icon(
                                      Icons.check_circle_outline_rounded,
                                      size: 18,
                                    ),
                                    label: Text(
                                      r.isAnswer
                                          ? l.doubtUnmark
                                          : l.doubtMarkAnswer,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                        const SizedBox(height: AisSpace.tight),
                      ],
                      if (_note != null)
                        Text(
                          _note!,
                          key: const Key('reply-note'),
                          style: context.style(AisMobileType.label),
                        ),
                    ],
                  ),
                ),
                if (!th.doubt.hidden)
                  SafeArea(
                    top: false,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(
                        AisMobileLayout.gutter,
                        AisSpace.tight,
                        AisMobileLayout.gutter,
                        AisSpace.tight,
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Expanded(
                            child: TextField(
                              key: const Key('reply-field'),
                              controller: _reply,
                              enabled: !_busy,
                              minLines: 1,
                              maxLines: 5,
                              maxLength: 5000,
                              decoration: lessonField(
                                context,
                                l.doubtReplyHint,
                              ),
                            ),
                          ),
                          const SizedBox(width: AisSpace.tight),
                          Padding(
                            padding: const EdgeInsets.only(bottom: 2),
                            child: IconButton.filled(
                              key: const Key('reply-send'),
                              tooltip: l.doubtSend,
                              onPressed: _busy ? null : _send,
                              icon: const Icon(Icons.send_rounded),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
    );
  }
}

class _ListSkeleton extends StatelessWidget {
  const _ListSkeleton();

  @override
  Widget build(BuildContext context) => Column(
    key: const Key('state-loading'),
    children: [
      for (var i = 0; i < 3; i++) ...[
        _Panel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SkeletonText(
                style: context.style(AisMobileType.subtitle),
                widthFactor: .6,
              ),
              const SizedBox(height: 6),
              SkeletonText(style: context.style(AisMobileType.body)),
            ],
          ),
        ),
        const SizedBox(height: AisSpace.tight),
      ],
    ],
  );
}
