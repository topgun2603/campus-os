import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../api.dart';
import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../learn_app/learn_course_parts.dart';
import '../learn_app/learn_kit.dart';
import '../learn_app/learn_motion.dart';
import '../theme/cos_tokens.dart';
import '../theme/learn_style.dart';
import '../ui/kit.dart';
import 'learn_failure.dart';
import 'learn_gateway.dart';
import 'learn_models.dart';
import 'learn_providers.dart';
import 'learn_widgets.dart';
import 'community/community_widgets.dart';
import 'learner.dart';
import 'lessons/lesson_views.dart';
import 'lesson_video.dart';
import 'progress_queue.dart';

/// Counts the time a lesson was actually watched, from the player's own
/// position.
///
/// Forward movement while playing, a few seconds at a time, is watching. A
/// jump - a seek, or a stall the player caught up on - is not, so dragging to
/// the end is not ten minutes watched. No wall clock is involved, so a phone
/// that sleeps mid-lesson does not credit the child with the nap.
class WatchTally {
  /// The longest step between two ticks that still counts as watching.
  static const maxStep = Duration(seconds: 3);

  Duration? _last;
  int _unrecordedMs = 0;
  int furthestMs = 0;

  int get unrecordedMs => _unrecordedMs;

  void tick({required Duration position, required bool playing}) {
    final last = _last;
    if (playing && last != null) {
      final step = position - last;
      if (step > Duration.zero && step <= maxStep) {
        _unrecordedMs += step.inMilliseconds;
      }
    }
    _last = position;
    furthestMs = math.max(furthestMs, position.inMilliseconds);
  }

  /// The watched time not yet handed to the queue, and forgets it.
  int take() {
    final ms = _unrecordedMs;
    _unrecordedMs = 0;
    return ms;
  }
}

/// Plays one lesson of a course, and keeps the learner's progress.
///
/// In the learning app's theme (S3-MOB-20) the same player, tally and
/// progress queue are laid out as that app's page by [_learnLayout]: the
/// course's lessons under the player with this one marked, the next one as a
/// card, and a burst of confetti when the course's last lesson is finished.
class LessonScreen extends ConsumerStatefulWidget {
  const LessonScreen({
    super.key,
    required this.flavor,
    required this.courseId,
    required this.contentItemId,
    this.title,
  });

  final Flavor flavor;

  /// The course it is played in, or null for an item opened from the class
  /// library (S3-MOB-17), which has no playlist around it.
  final String? courseId;
  final String contentItemId;

  /// The item's title, when there is no course to read it from.
  final String? title;

  @override
  ConsumerState<LessonScreen> createState() => _LessonScreenState();
}

class _LessonScreenState extends ConsumerState<LessonScreen> {
  /// The learning app's tab under the player: lessons, or doubts.
  int _tab = 0;

  /// How much watching to collect before writing it to the queue.
  static const _recordEvery = Duration(seconds: 15);

  LessonVideo? _video;
  PlaybackGrant? _grant;
  Object? _error;
  bool _loading = true;

  /// One automatic fresh grant per lesson, for a link that expired mid-play.
  bool _regranted = false;

  final _tally = WatchTally();
  bool _wasPlaying = false;
  bool _completed = false;

  /// The queue outlives this screen and is written to as it closes, when
  /// `ref` can no longer be used - so it is reached through the container.
  late final ProviderContainer _container;
  ProgressQueue get _queue => _container.read(progressQueueProvider.notifier);
  String? _studentId;

  @override
  void initState() {
    super.initState();
    _container = ProviderScope.containerOf(context, listen: false);
    _load();
  }

  @override
  void dispose() {
    _video?.removeListener(_onTick);
    _record(flush: true);
    _video?.dispose();
    super.dispose();
  }

  /// The lessons shown rather than played: they have nothing to stream.
  static const _shown = {
    LessonKind.text,
    LessonKind.quiz,
    LessonKind.assignment,
  };

  Future<void> _load({Duration? resumeAt}) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    // The course says what kind of lesson this is. One that is read,
    // answered or handed in has nothing to stream, so no grant is asked for.
    // A course that cannot be read leaves the question to the grant.
    final courseId = widget.courseId;
    if (courseId != null) {
      try {
        final course = await ref.read(courseProvider(courseId).future);
        final here = course.lessons.where(
          (x) => x.contentItemId == widget.contentItemId,
        );
        if (here.isNotEmpty && _shown.contains(here.first.kind)) {
          if (mounted) setState(() => _loading = false);
          return;
        }
      } on Object {
        // Asked of the grant below.
      }
      if (!mounted) return;
    }
    final LessonVideo video;
    try {
      final grant = await ref
          .read(learnGatewayProvider)
          .playback(widget.contentItemId, courseId: widget.courseId);
      if (!mounted) return;
      _grant = grant;
      if (!grant.contentType.startsWith('video/')) {
        setState(() => _loading = false);
        return;
      }
      // The grant's link is relative on purpose (see PlaybackGrant.url): it
      // belongs to whichever host this build talks to.
      final url = Uri.parse(ref.read(apiBaseUrlProvider)).resolve(grant.url);
      video = ref.read(lessonVideoFactoryProvider)(url);
      await video.initialize();
      if (resumeAt != null) await video.seekTo(resumeAt);
    } on Object catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = error;
      });
      return;
    }
    if (!mounted) {
      video.dispose();
      return;
    }
    _video?.removeListener(_onTick);
    _video?.dispose();
    video.addListener(_onTick);
    setState(() {
      _video = video;
      _loading = false;
    });
  }

  void _onTick() {
    final video = _video;
    if (video == null || !mounted) return;

    if (video.hasError) {
      // Most likely the ten-minute link ran out mid-lesson: the API says to
      // ask for a fresh one rather than stop. Once; after that it is an error.
      final at = video.position;
      _record(flush: true);
      if (!_regranted) {
        _regranted = true;
        _load(resumeAt: at);
      } else {
        setState(() => _error = const LearnFailure(LearnFailureKind.server));
      }
      return;
    }

    _tally.tick(position: video.position, playing: video.isPlaying);
    final duration = video.duration;
    final finished =
        duration > Duration.zero &&
        _tally.furthestMs >= duration.inMilliseconds * 0.95;

    if (finished && !_completed) {
      _completed = true;
      _record(flush: true);
    } else if (_wasPlaying && !video.isPlaying) {
      _record(flush: true);
    } else if (_tally.unrecordedMs >= _recordEvery.inMilliseconds) {
      _record();
    }
    _wasPlaying = video.isPlaying;
    setState(() {});
  }

  /// A lesson finished on this screen without a film: read, passed, opened.
  void _finish() {
    if (!mounted || _completed) return;
    setState(() => _completed = true);
    _record(flush: true);
  }

  /// The lesson itself: the player, or the view of a lesson that is read,
  /// answered or handed in (S4-MOB-09).
  Widget _stage(BuildContext context, Lesson? lesson, String? seatId) {
    final seat = widget.flavor == Flavor.learn ? seatId : null;
    return switch (lesson?.kind) {
      LessonKind.text => TextLessonView(
        lessonId: widget.contentItemId,
        seatId: seat,
        done: _completed || lesson!.done,
        onFinished: _finish,
      ),
      LessonKind.quiz => QuizLessonView(
        lessonId: widget.contentItemId,
        seatId: seat,
        onPassed: _finish,
      ),
      LessonKind.assignment => AssignmentLessonView(
        lessonId: widget.contentItemId,
        seatId: seat,
        onPassed: _finish,
      ),
      _ => _player(context, vertical: lesson?.vertical ?? false),
    };
  }

  /// Hands the tally to the queue, and sends it when [flush].
  ///
  /// Only for a child: progress is recorded against a student record, and in
  /// the student app the pupil's own record is not something the API tells a
  /// phone yet (S3-API-15).
  void _record({bool flush = false}) {
    final studentId = _studentId;
    if (studentId == null) return;
    final watched = _tally.take();
    final queue = _queue;
    final pending = queue.record(
      studentId: studentId,
      contentItemId: widget.contentItemId,
      positionMs: _tally.furthestMs,
      watchedDeltaMs: watched,
      completed: _completed,
    );
    if (flush) pending.then((_) => queue.flush());
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final learner = watchLearner(ref, widget.flavor).value;
    // A pupil's own record now comes from /v1/me/student (S3-MOB-17), so
    // the student app records progress too.
    final courseId = widget.courseId;
    final course = courseId == null
        ? null
        : ref.watch(courseProvider(courseId)).value;
    // The learning app records an open learner's progress against their
    // purchase of the course - one learner, one course (S3-MOB-21).
    _studentId = widget.flavor == Flavor.learn
        ? course?.seatId
        : learner?.studentId ??
              ref.watch(learnerProvider(widget.flavor)).value?.studentId;
    final lessons = course?.lessons ?? const <Lesson>[];
    final index = lessons.indexWhere(
      (x) => x.contentItemId == widget.contentItemId,
    );
    final lesson = index < 0 ? null : lessons[index];
    final next = index >= 0 && index + 1 < lessons.length
        ? lessons[index + 1]
        : null;
    final t = context.tokens;
    if (LearnStyle.maybeOf(context) != null) {
      return _learnLayout(
        context,
        learner: learner,
        course: course,
        lessons: lessons,
        index: index,
        lesson: lesson,
        next: next,
      );
    }

    return Scaffold(
      appBar: CosAppBar(
        title: lesson?.title ?? widget.title ?? l.lessonTitle,
        subtitle: course?.course.title,
      ),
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
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _stage(context, lesson, course?.seatId),
                    const SizedBox(height: CosSpace.loose),
                    if (lesson != null)
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  l.lessonOf(index + 1, lessons.length),
                                  style: context
                                      .style(
                                        CosMobileType.caption,
                                        t.colorAccentIndigo,
                                      )
                                      .copyWith(fontWeight: CosWeight.bold),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  lesson.title,
                                  style: context.style(CosMobileType.headline),
                                ),
                              ],
                            ),
                          ),
                          if (_completed)
                            Padding(
                              padding: const EdgeInsetsDirectional.only(
                                start: CosSpace.tight,
                              ),
                              child: PopIn(
                                child: StatusPill(
                                  key: const Key('lesson-complete'),
                                  label: l.lessonComplete,
                                  tone: CosTone.positive,
                                  icon: Icons.check_rounded,
                                ),
                              ),
                            ),
                        ],
                      ),
                    if (lesson != null && lessons.length > 1) ...[
                      const SizedBox(height: CosSpace.base),
                      ProgressBar(
                        value: (index + 1) / lessons.length,
                        height: 6,
                        semanticLabel: l.lessonOf(index + 1, lessons.length),
                      ),
                    ],
                    _ProgressNotice(learner: learner),
                    if (next != null) ...[
                      const SizedBox(height: CosSpace.loose),
                      CosCard(
                        key: const Key('next-lesson'),
                        onTap: () => context.pushReplacement(
                          '/learn/course/${widget.courseId}/lesson/${next.contentItemId}',
                        ),
                        semanticLabel: l.lessonNext(next.title),
                        child: Row(
                          children: [
                            ModuleMark(
                              icon: Icons.skip_next_rounded,
                              hue: CosHue.academics,
                            ),
                            const SizedBox(width: CosSpace.base),
                            Expanded(
                              child: Text(
                                l.lessonNext(next.title),
                                style: context.style(CosMobileType.subtitle),
                              ),
                            ),
                            Icon(
                              Icons.arrow_forward_rounded,
                              color: t.colorAccentIndigo,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// The learning app's lesson page.
  Widget _learnLayout(
    BuildContext context, {
    required Learner? learner,
    required CourseDetail? course,
    required List<Lesson> lessons,
    required int index,
    required Lesson? lesson,
    required Lesson? next,
  }) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final courseId = widget.courseId;
    final title = course?.course.title ?? widget.title ?? '';
    final seed = courseId == null
        ? title
        : learnCoverSeed(
            ref.exists(catalogueProvider)
                ? ref.read(catalogueProvider).value
                : null,
            courseId,
            title,
          );
    // The last lesson of the course, watched to the end on this screen.
    final finishedCourse = _completed && lesson != null && next == null;
    void open(Lesson x) {
      if (x.contentItemId == widget.contentItemId || courseId == null) return;
      context.pushReplacement(
        '/learn/course/$courseId/lesson/${x.contentItemId}',
      );
    }

    // As the showcase draws it (S4-MOB-22): a real top bar, the player pinned
    // under it, the lesson's name and its course, then Lessons / Doubts -
    // only what is under the tabs scrolls, so the video never leaves.
    final doubts = widget.flavor == Flavor.learn && course?.seatId != null;
    final tabs = [l.courseLessonsTitle, if (doubts) l.lessonTabDoubts];
    final tab = _tab.clamp(0, tabs.length - 1);
    return Scaffold(
      appBar: LearnTopBar(title: course?.course.title ?? widget.title),
      body: Stack(
        children: [
          // Pinned where the phone is tall enough for the player, the title
          // and the tabs to leave room under them; on a short screen (a
          // landscape phone, large text) the whole page scrolls instead.
          LayoutBuilder(
            builder: (context, box) {
              // Only a wide video is pinned. A vertical (9:16) one is most
              // of the screen by itself, and a quiz, a text or an assignment
              // is the lesson itself, not a player: their pages scroll.
              final pinned =
                  box.maxHeight >= 560 &&
                  lesson?.kind == LessonKind.video &&
                  !lesson!.vertical;
              final head = <Widget>[
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    CosMobileLayout.gutter - 8,
                    CosSpace.tight,
                    CosMobileLayout.gutter - 8,
                    0,
                  ),
                  child: _stage(context, lesson, course?.seatId),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    CosMobileLayout.gutter,
                    CosSpace.base - 2,
                    CosMobileLayout.gutter,
                    CosSpace.tight,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        lesson?.title ?? widget.title ?? l.lessonTitle,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: context
                            .scripted(CosMobileType.title)
                            .copyWith(
                              color: t.colorTextPrimary,
                              fontWeight: FontWeight.w800,
                            ),
                      ),
                      const SizedBox(height: 2),
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              [
                                if (title.isNotEmpty) title,
                                if (lesson != null)
                                  l.lessonOf(index + 1, lessons.length),
                              ].join(', '),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: CosMobileType.caption.copyWith(
                                color: t.colorTextMuted,
                              ),
                            ),
                          ),
                          if (_completed)
                            PopIn(
                              child: LearnTag(
                                key: const Key('lesson-complete'),
                                label: l.lessonComplete,
                                icon: Icons.check_rounded,
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
                if (tabs.length > 1)
                  LearnTabs(
                    labels: tabs,
                    index: tab,
                    onSelect: (i) => setState(() => _tab = i),
                  ),
              ];
              final pad = EdgeInsets.fromLTRB(
                CosMobileLayout.gutter,
                CosSpace.base,
                CosMobileLayout.gutter,
                learnBottomInset(context) + CosSpace.section,
              );
              final body = <Widget>[
                _ProgressNotice(
                  learner: learner,
                  open: widget.flavor == Flavor.learn,
                ),
                if (tab == 0) ...[
                  if (next != null) ...[
                    LearnNextCard(
                      key: const Key('next-lesson'),
                      label: l.lessonNext(next.title),
                      seed: seed,
                      onTap: () => open(next),
                    ),
                    const SizedBox(height: CosSpace.base),
                  ],
                  if (lessons.length > 1)
                    LearnLessonPath(
                      lessons: lessons,
                      current: widget.contentItemId,
                      done: _doneHere(lessons, course?.seatId),
                      onOpen: open,
                    ),
                ] else
                  // Doubts on this lesson or the whole course (S4-MOB-10).
                  CourseDoubtsSection(
                    key: ValueKey('doubts-${widget.contentItemId}'),
                    seatId: course!.seatId!,
                    lesson: lesson == null
                        ? null
                        : (id: lesson.contentItemId, title: lesson.title),
                  ),
              ];
              if (!pinned) {
                return ListView(
                  key: const Key('lesson-scroll'),
                  padding: EdgeInsets.only(bottom: pad.bottom),
                  children: [
                    ...head,
                    Padding(
                      padding: pad.copyWith(bottom: 0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: body,
                      ),
                    ),
                  ],
                );
              }
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ...head,
                  Expanded(
                    child: ListView(
                      key: const Key('lesson-scroll'),
                      padding: pad,
                      children: body,
                    ),
                  ),
                ],
              );
            },
          ),
          if (finishedCourse) const Positioned.fill(child: LearnConfetti()),
        ],
      ),
    );
  }

  /// The lessons finished, by the server's ticks or this phone's unsent ones.
  Set<String> _doneHere(List<Lesson> lessons, String? seat) {
    final queue = seat == null ? null : ref.watch(progressQueueProvider).value;
    return {
      for (final x in lessons)
        if (x.done || (queue?.of(seat!, x.contentItemId)?.completed ?? false))
          x.contentItemId,
    };
  }

  /// The picture's frame. A wide video keeps its own shape; a vertical one is
  /// 9:16, as tall as the screen allows under the back row and the controls,
  /// and centred on the ink if the screen is too short for its full width.
  Widget _frame(
    BuildContext context, {
    required bool vertical,
    required double ratio,
    required Widget child,
  }) {
    if (!vertical) return AspectRatio(aspectRatio: ratio, child: child);
    final screen = MediaQuery.sizeOf(context).height;
    final top = MediaQuery.paddingOf(context).top;
    return LayoutBuilder(
      builder: (context, box) {
        final room = screen - top - _chrome;
        final height = (box.maxWidth * 16 / 9).clamp(
          0.0,
          room < 240 ? 240.0 : room,
        );
        return Center(
          key: const Key('lesson-vertical'),
          child: SizedBox(width: height * 9 / 16, height: height, child: child),
        );
      },
    );
  }

  /// What sits above and below a vertical picture on the lesson page: the
  /// back row and the controls.
  static const double _chrome = 150;

  Widget _player(BuildContext context, {bool vertical = false}) {
    final l = AppLocalizations.of(context);
    final video = _video;
    // The learning app's corners, where its theme is in force.
    final corner =
        LearnStyle.maybeOf(context)?.shape.card ?? CosMobileRadius.card;

    if (_error != null) {
      final failure = LearnFailure.of(_error!);
      return switch (failure.kind) {
        LearnFailureKind.notEntitled => StatePanel(
          state: ScreenState.noPermission,
          title: l.lessonNotEntitledTitle,
          message: l.lessonNotEntitledBody,
          action: l.lessonBackToCourse,
          onAction: () => context.pop(),
        ),
        _ => LearnFailurePanel(
          error: failure,
          errorTitle: l.lessonErrorTitle,
          offlineBody: l.lessonOfflineBody,
          notFoundTitle: l.lessonNoMediaTitle,
          notFoundBody: l.lessonNoMediaBody,
          onRetry: () {
            _regranted = false;
            _load(resumeAt: video?.position);
          },
        ),
      };
    }
    if (_loading) {
      // The player's own frame, in ink, with nothing in it yet.
      return _frame(
        context,
        vertical: vertical,
        ratio: 16 / 9,
        child: Container(
          key: const Key('state-loading'),
          decoration: BoxDecoration(
            color: context.tokens.colorSurfaceInk,
            borderRadius: BorderRadius.circular(corner),
          ),
          child: Icon(
            Icons.play_circle_rounded,
            size: 56,
            color: context.tokens.colorBorderOnInk,
          ),
        ),
      );
    }
    final grant = _grant;
    if (video == null && grant != null && grant.url.isNotEmpty) {
      // A file lesson - a PDF, slides - is opened, not played (S4-MOB-09).
      return FileLessonCard(
        url: grant.url,
        contentType: grant.contentType,
        onOpened: _finish,
      );
    }
    if (video == null) {
      // Nothing to open: a pack or a checkpoint.
      return StatePanel(
        state: ScreenState.empty,
        title: l.lessonNotVideoTitle,
        message: l.lessonNotVideoBody(_grant?.contentType ?? ''),
      );
    }

    final t = context.tokens;
    final duration = video.duration;
    final at = video.position;
    final share = duration > Duration.zero
        ? (at.inMilliseconds / duration.inMilliseconds).clamp(0.0, 1.0)
        : 0.0;
    // The picture on ink, and under it the controls on the same ink, so the
    // player reads as one object - the "one ink card per screen".
    return DecoratedBox(
      decoration: BoxDecoration(
        color: t.colorSurfaceInk,
        borderRadius: BorderRadius.circular(corner),
        boxShadow: t.shadowRaised,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.vertical(top: Radius.circular(corner)),
            child: _frame(
              context,
              vertical: vertical,
              ratio: video.aspectRatio,
              child: video.view(),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 4, CosSpace.base + 4, 4),
            child: Row(
              children: [
                Tooltip(
                  message: video.isPlaying ? l.lessonPause : l.lessonPlay,
                  child: IconButton(
                    key: const Key('play-pause'),
                    iconSize: 40,
                    color: t.colorTextOnInk,
                    icon: Swap(
                      child: Icon(
                        video.isPlaying
                            ? Icons.pause_circle_filled_rounded
                            : Icons.play_circle_fill_rounded,
                        key: ValueKey(video.isPlaying),
                      ),
                    ),
                    onPressed: () =>
                        video.isPlaying ? video.pause() : video.play(),
                  ),
                ),
                // The learning app puts the clock under the bar, so at the
                // largest text the bar keeps its length and the clock its
                // line.
                if (LearnStyle.maybeOf(context) != null)
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          ProgressBar(
                            value: share,
                            height: 6,
                            onInk: true,
                            semanticLabel:
                                '${_clock(at)} / ${_clock(duration)}',
                          ),
                          const SizedBox(height: 6),
                          Text(
                            '${_clock(at)} / ${_clock(duration)}',
                            textAlign: TextAlign.end,
                            style: CosMobileType.caption.copyWith(
                              color: t.colorTextOnInkSoft,
                              fontFeatures: tabularFigures,
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                else ...[
                  Expanded(
                    child: ProgressBar(
                      value: share,
                      height: 6,
                      onInk: true,
                      semanticLabel: '${_clock(at)} / ${_clock(duration)}',
                    ),
                  ),
                  const SizedBox(width: CosSpace.base),
                  Text(
                    '${_clock(at)} / ${_clock(duration)}',
                    style: CosMobileType.caption.copyWith(
                      color: t.colorTextOnInkSoft,
                      fontFeatures: tabularFigures,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  static String _clock(Duration d) {
    final s = d.inSeconds;
    return '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
  }
}

/// What became of the learner's progress, when it is anything but "sent".
class _ProgressNotice extends ConsumerWidget {
  const _ProgressNotice({required this.learner, this.open = false});

  final Learner? learner;

  /// The learning app, where the parent learning for themselves is told too
  /// that their progress waits on the phone.
  final bool open;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final name = learner?.name;
    if (name == null && !open) return const SizedBox.shrink();
    final l = AppLocalizations.of(context);
    final queue = ref.watch(progressQueueProvider).value;
    final message = switch (queue?.last) {
      SyncOutcome.refused when name != null => l.lessonProgressRefused(name),
      SyncOutcome.kept when queue!.unsent > 0 => l.lessonProgressKept,
      _ => null,
    };
    if (message == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: CosSpace.base),
      child: InlineNotice(
        key: const Key('progress-notice'),
        message: message,
        offline: queue?.last == SyncOutcome.kept,
      ),
    );
  }
}
