import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/learn/learn_widgets.dart' show rupees;
import 'package:campus_os_mobile_core/learn/lesson_video.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/ui/states.dart';
import 'shorts_gateway.dart';

/// The learning app's Shorts tab (S4-MOB-05, ADR-0024): one vertical clip per
/// screen, swiped up for the next. The clip on screen plays, muted until a
/// tap, looping; the others show their thumbnail and hold no player. Each
/// playback URL is short-lived and asked for when the clip comes on screen,
/// so a short taken off the feed stops playing at once.
class ShortsTab extends ConsumerStatefulWidget {
  const ShortsTab({super.key, this.visible = true});

  /// Whether the tab is the one on screen: a hidden tab plays nothing.
  final bool visible;

  @override
  ConsumerState<ShortsTab> createState() => _ShortsTabState();
}

sealed class _Load {
  const _Load();
}

class _Loading extends _Load {
  const _Loading();
}

class _Failed extends _Load {
  const _Failed(this.offline);
  final bool offline;
}

class _Ready extends _Load {
  const _Ready();
}

class _ShortsTabState extends ConsumerState<ShortsTab> {
  final _items = <FeedShort>[];
  String? _cursor;
  _Load _load = const _Loading();
  bool _more = false;
  int _index = 0;
  bool _muted = true;
  final _pager = PageController();

  /// This account's likes and the counts, kept here so a swipe away and back
  /// shows the heart as it was left (S4-MOB-12).
  final _liked = <String>{};
  final _counts = <String, int>{};

  @override
  void initState() {
    super.initState();
    _fetch();
  }

  @override
  void dispose() {
    _pager.dispose();
    super.dispose();
  }

  Future<void> _fetch() async {
    setState(() => _load = const _Loading());
    try {
      final page = await ref.read(shortsGatewayProvider).feed();
      if (!mounted) return;
      setState(() {
        _items
          ..clear()
          ..addAll(page.items);
        _cursor = page.nextCursor;
        _load = const _Ready();
        _counts
          ..clear()
          ..addAll({for (final s in page.items) s.id: s.likeCount});
      });
      _askLiked(page.items);
    } on ShortsFailure catch (f) {
      if (mounted) {
        setState(() => _load = _Failed(f.kind == ShortsFailureKind.offline));
      }
    }
  }

  Future<void> _fetchMore() async {
    final cursor = _cursor;
    if (_more || cursor == null) return;
    _more = true;
    try {
      final page = await ref.read(shortsGatewayProvider).feed(cursor: cursor);
      if (!mounted) return;
      setState(() {
        _items.addAll(
          page.items.where((p) => !_items.any((n) => n.id == p.id)),
        );
        _cursor = page.nextCursor;
        for (final s in page.items) {
          _counts.putIfAbsent(s.id, () => s.likeCount);
        }
      });
      _askLiked(page.items);
    } on ShortsFailure {
      // The next swipe tries again.
    } finally {
      _more = false;
    }
  }

  /// Which of a page this account likes. Signed out there is nothing to ask,
  /// and a failure leaves the hearts empty rather than the feed broken.
  Future<void> _askLiked(List<FeedShort> page) async {
    if (ref.read(authControllerProvider).value == null || page.isEmpty) return;
    try {
      final mine = await ref.read(shortsGatewayProvider).liked([
        for (final s in page) s.id,
      ]);
      if (mounted) setState(() => _liked.addAll(mine));
    } on ShortsFailure {
      // The hearts stay empty; a tap still works.
    }
  }

  /// A tap on the heart, or a double tap on the clip: shown at once, sent,
  /// and put back if the server says no.
  Future<void> _like(FeedShort s, {bool? to}) async {
    final l = AppLocalizations.of(context);
    final messenger = ScaffoldMessenger.maybeOf(context);
    final want = to ?? !_liked.contains(s.id);
    if (want == _liked.contains(s.id)) return;
    if (ref.read(authControllerProvider).value == null) {
      messenger?.showSnackBar(SnackBar(content: Text(l.shortsLikeSignIn)));
      return;
    }
    final was = _counts[s.id] ?? s.likeCount;
    setState(() {
      want ? _liked.add(s.id) : _liked.remove(s.id);
      _counts[s.id] = (was + (want ? 1 : -1)).clamp(0, 1 << 30);
    });
    try {
      final answer = await ref
          .read(shortsGatewayProvider)
          .setLike(s.id, like: want);
      if (!mounted) return;
      setState(() {
        answer.liked ? _liked.add(s.id) : _liked.remove(s.id);
        _counts[s.id] = answer.count;
      });
    } on ShortsFailure catch (f) {
      if (!mounted) return;
      setState(() {
        want ? _liked.remove(s.id) : _liked.add(s.id);
        _counts[s.id] = was;
      });
      messenger?.showSnackBar(
        SnackBar(
          content: Text(switch (f.kind) {
            ShortsFailureKind.offline => l.shortsLikeOffline,
            ShortsFailureKind.signIn => l.shortsLikeSignIn,
            _ => l.shortsLikeFailed,
          }),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return switch (_load) {
      _Loading() => const ColoredBox(
        key: ValueKey('shorts-loading'),
        color: Colors.black,
        child: Center(child: CircularProgressIndicator(color: Colors.white)),
      ),
      _Failed(:final offline) => SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: StatePanel(
              state: offline ? ScreenState.offline : ScreenState.error,
              title: offline ? l.offlineTitle : l.shortsErrorTitle,
              message: offline ? l.shortsOfflineBody : null,
              action: l.retry,
              onAction: _fetch,
            ),
          ),
        ),
      ),
      _Ready() when _items.isEmpty => SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: StatePanel(
              state: ScreenState.empty,
              title: l.shortsEmptyTitle,
              message: l.shortsEmptyBody,
            ),
          ),
        ),
      ),
      // The feed in a rounded card on the white page, clear of the floating
      // bar under it, as docs/design/learn-app-design-system.png draws it.
      _Ready() => Padding(
        padding: EdgeInsets.fromLTRB(
          AisMobileLayout.gutter - 4,
          AisSpace.base - 4,
          AisMobileLayout.gutter - 4,
          MediaQuery.paddingOf(context).bottom + AisSpace.tight,
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(22),
          child: MediaQuery.removePadding(
            context: context,
            removeTop: true,
            removeBottom: true,
            child: ColoredBox(
              key: const Key('shorts-feed'),
              color: Colors.black,
              child: PageView.builder(
                controller: _pager,
                scrollDirection: Axis.vertical,
                itemCount: _items.length,
                onPageChanged: (i) {
                  setState(() => _index = i);
                  if (i >= _items.length - 3) _fetchMore();
                },
                itemBuilder: (context, i) => _ShortPage(
                  key: ValueKey('short-${_items[i].id}'),
                  short: _items[i],
                  active: widget.visible && i == _index,
                  muted: _muted,
                  onMute: (m) => setState(() => _muted = m),
                  liked: _liked.contains(_items[i].id),
                  likeCount: _counts[_items[i].id] ?? _items[i].likeCount,
                  onLike: ({bool? to}) => _like(_items[i], to: to),
                ),
              ),
            ),
          ),
        ),
      ),
    };
  }
}

class _ShortPage extends ConsumerStatefulWidget {
  const _ShortPage({
    super.key,
    required this.short,
    required this.active,
    required this.muted,
    required this.onMute,
    this.liked = false,
    this.likeCount = 0,
    this.onLike,
  });

  final FeedShort short;
  final bool active;
  final bool muted;
  final ValueChanged<bool> onMute;
  final bool liked;
  final int likeCount;

  /// Toggles the like, or sets it to [to] (a double tap only ever likes).
  final void Function({bool? to})? onLike;

  @override
  ConsumerState<_ShortPage> createState() => _ShortPageState();
}

class _ShortPageState extends ConsumerState<_ShortPage> {
  LessonVideo? _video;
  bool _failed = false;
  bool _paused = false;
  int _generation = 0;

  /// The heart that blooms where the clip was double tapped.
  int _burst = 0;

  @override
  void initState() {
    super.initState();
    if (widget.active) _start();
  }

  @override
  void didUpdateWidget(_ShortPage old) {
    super.didUpdateWidget(old);
    if (widget.active && !old.active) _start();
    if (!widget.active && old.active) _stop();
    if (widget.muted != old.muted) _video?.setVolume(widget.muted ? 0 : 1);
  }

  @override
  void dispose() {
    _stop();
    super.dispose();
  }

  Future<void> _start() async {
    final mine = ++_generation;
    setState(() {
      _failed = false;
      _paused = false;
    });
    try {
      final url = await ref
          .read(shortsGatewayProvider)
          .playback(widget.short.id);
      if (!mounted || mine != _generation) return;
      final video = ref.read(lessonVideoFactoryProvider)(url);
      _video = video..addListener(_changed);
      await video.initialize();
      if (!mounted || mine != _generation) return;
      await video.setLooping(true);
      await video.setVolume(widget.muted ? 0 : 1);
      await video.play();
      if (mounted) setState(() {});
    } on Object {
      if (mounted && mine == _generation) setState(() => _failed = true);
    }
  }

  void _stop() {
    _generation++;
    final v = _video;
    _video = null;
    if (v != null) {
      v.removeListener(_changed);
      v.dispose();
    }
  }

  void _changed() {
    if (!mounted) return;
    if (_video?.hasError ?? false) _failed = true;
    setState(() {});
  }

  void _tap() {
    final v = _video;
    if (v == null) return;
    if (widget.muted) {
      widget.onMute(false);
      if (!v.isPlaying) v.play();
      return;
    }
    if (v.isPlaying) {
      v.pause();
      setState(() => _paused = true);
    } else {
      v.play();
      setState(() => _paused = false);
    }
  }

  void _doubleTap() {
    widget.onLike?.call(to: true);
    setState(() => _burst++);
  }

  Future<void> _openCourse() async {
    final slug = widget.short.courseSlug;
    if (slug == null) return;
    try {
      final id = await ref.read(shortsGatewayProvider).courseId(slug);
      if (mounted) context.push('/learn/course/$id');
    } on ShortsFailure {
      // The card stays; the learner can try again.
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final s = widget.short;
    final v = _video;
    final playing = v != null && v.isInitialized && !_failed;
    final thumb = ref.read(shortsGatewayProvider).thumbnail(s);
    return Stack(
      fit: StackFit.expand,
      children: [
        Image.network(
          thumb.toString(),
          fit: BoxFit.cover,
          errorBuilder: (_, _, _) => const ColoredBox(color: Colors.black),
        ),
        if (playing)
          GestureDetector(
            onTap: _tap,
            onDoubleTap: _doubleTap,
            // The whole screen, not only where the picture is drawn.
            behavior: HitTestBehavior.opaque,
            child: FittedBox(
              fit: BoxFit.cover,
              clipBehavior: Clip.hardEdge,
              child: SizedBox(
                width: 1080,
                height: 1080 / (v.aspectRatio == 0 ? 9 / 16 : v.aspectRatio),
                child: v.view(),
              ),
            ),
          )
        else
          GestureDetector(
            onTap: _tap,
            onDoubleTap: _doubleTap,
            behavior: HitTestBehavior.opaque,
          ),
        if (_burst > 0)
          IgnorePointer(
            child: Center(
              child: TweenAnimationBuilder<double>(
                key: ValueKey(_burst),
                tween: Tween(begin: 0, end: 1),
                duration: MediaQuery.disableAnimationsOf(context)
                    ? Duration.zero
                    : const Duration(milliseconds: 700),
                builder: (context, t, _) => Opacity(
                  opacity: t < 0.6 ? 1 : (1 - (t - 0.6) / 0.4),
                  child: Transform.scale(
                    scale:
                        0.6 + 0.6 * Curves.easeOutBack.transform(t.clamp(0, 1)),
                    child: const Icon(
                      Icons.favorite_rounded,
                      size: 120,
                      color: Color(0xFFFF4D6D),
                      shadows: [Shadow(blurRadius: 18, color: Colors.black38)],
                    ),
                  ),
                ),
              ),
            ),
          ),
        if (widget.active && !playing && !_failed)
          const Center(child: CircularProgressIndicator(color: Colors.white)),
        if (_failed)
          Center(
            child: Container(
              margin: const EdgeInsets.all(32),
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: Colors.black54,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Text(
                l.shortsPlayFailed,
                style: const TextStyle(color: Colors.white),
                textAlign: TextAlign.center,
              ),
            ),
          ),
        if (_paused && playing)
          const IgnorePointer(
            child: Center(
              child: Icon(
                Icons.play_arrow_rounded,
                size: 84,
                color: Colors.white70,
              ),
            ),
          ),
        if (widget.active && widget.muted && playing)
          SafeArea(
            child: Align(
              alignment: Alignment.topCenter,
              child: Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Material(
                  color: Colors.black54,
                  shape: const StadiumBorder(),
                  child: InkWell(
                    key: const Key('short-unmute'),
                    customBorder: const StadiumBorder(),
                    onTap: () => widget.onMute(false),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 8,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(
                            Icons.volume_off_rounded,
                            color: Colors.white,
                            size: 18,
                          ),
                          const SizedBox(width: 6),
                          Text(
                            l.shortsTapUnmute,
                            style: const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        Positioned(
          right: 10,
          bottom: 180,
          child: Column(
            children: [
              _LikeButton(
                liked: widget.liked,
                count: widget.likeCount,
                label: widget.liked ? l.shortsUnlike : l.shortsLike,
                onTap: () => widget.onLike?.call(),
              ),
              const SizedBox(height: 12),
              _RoundButton(
                key: const Key('short-mute'),
                icon: widget.muted
                    ? Icons.volume_off_rounded
                    : Icons.volume_up_rounded,
                label: l.shortsTapUnmute,
                onTap: () => widget.onMute(!widget.muted),
              ),
              const SizedBox(height: 12),
              _RoundButton(
                key: const Key('short-report'),
                icon: Icons.flag_outlined,
                label: l.shortsReport,
                onTap: () => _report(context, s),
              ),
            ],
          ),
        ),
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: DecoratedBox(
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.bottomCenter,
                end: Alignment.topCenter,
                colors: [Color(0xDD000000), Color(0x00000000)],
              ),
            ),
            child: SafeArea(
              top: false,
              minimum: const EdgeInsets.fromLTRB(16, 48, 72, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    children: [
                      CircleAvatar(
                        radius: 18,
                        backgroundColor: const Color(0xFFFFC83D),
                        child: Text(
                          s.sellerName.trim().isEmpty
                              ? '?'
                              : s.sellerName.trim()[0].toUpperCase(),
                          style: const TextStyle(
                            color: Color(0xFF1E2A0F),
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Flexible(
                        child: Text(
                          s.sellerName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Text(
                    s.caption,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      height: 1.3,
                    ),
                  ),
                  if (s.courseTitle != null) ...[
                    const SizedBox(height: 12),
                    Material(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      child: InkWell(
                        key: const Key('short-course'),
                        borderRadius: BorderRadius.circular(16),
                        onTap: _openCourse,
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(14, 10, 10, 10),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      s.courseTitle!,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    if (s.courseTotalPaise != null)
                                      Text(
                                        rupees(s.courseTotalPaise!),
                                        style: const TextStyle(fontSize: 12),
                                      ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 8),
                              DecoratedBox(
                                decoration: BoxDecoration(
                                  color: const Color(0xFFFFC83D),
                                  borderRadius: BorderRadius.circular(999),
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 12,
                                    vertical: 6,
                                  ),
                                  child: Text(
                                    l.shortsViewCourse,
                                    style: const TextStyle(
                                      color: Color(0xFF1E2A0F),
                                      fontWeight: FontWeight.w800,
                                      fontSize: 12,
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }

  Future<void> _report(BuildContext context, FeedShort s) async {
    final l = AppLocalizations.of(context);
    final signedIn = ref.read(authControllerProvider).value != null;
    final reasons = <String, String>{
      'misleading': l.shortsReasonMisleading,
      'inappropriate': l.shortsReasonInappropriate,
      'copyright': l.shortsReasonCopyright,
      'unsafe_for_children': l.shortsReasonUnsafe,
      'spam': l.shortsReasonSpam,
      'other': l.shortsReasonOther,
    };
    final messenger = ScaffoldMessenger.maybeOf(context);
    final picked = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: SingleChildScrollView(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: Column(
              key: const Key('short-report-sheet'),
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  l.shortsReportTitle,
                  style: Theme.of(sheet).textTheme.titleLarge,
                ),
                const SizedBox(height: 6),
                Text(signedIn ? l.shortsReportBody : l.shortsReportSignIn),
                const SizedBox(height: 12),
                if (signedIn)
                  for (final e in reasons.entries)
                    ListTile(
                      key: Key('reason-${e.key}'),
                      title: Text(e.value),
                      onTap: () => Navigator.of(sheet).pop(e.key),
                    ),
              ],
            ),
          ),
        ),
      ),
    );
    if (picked == null) return;
    String message;
    try {
      await ref.read(shortsGatewayProvider).report(s.id, picked);
      message = l.shortsReportSent;
    } on ShortsFailure catch (f) {
      message = switch (f.kind) {
        ShortsFailureKind.already => l.shortsReportAlready,
        ShortsFailureKind.signIn => l.shortsReportSignIn,
        _ => l.shortsReportFailed,
      };
    }
    messenger?.showSnackBar(SnackBar(content: Text(message)));
  }
}

/// The heart (S4-MOB-12): filled and rose when this account likes the short,
/// with the count under it, as a short's rail draws it everywhere.
class _LikeButton extends StatelessWidget {
  const _LikeButton({
    required this.liked,
    required this.count,
    required this.label,
    required this.onTap,
  });

  final bool liked;
  final int count;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final reduce = MediaQuery.disableAnimationsOf(context);
    return Semantics(
      button: true,
      toggled: liked,
      label: '$label, $count',
      excludeSemantics: true,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Material(
            color: Colors.black45,
            shape: const CircleBorder(),
            child: InkWell(
              key: const Key('short-like'),
              customBorder: const CircleBorder(),
              onTap: onTap,
              child: SizedBox(
                width: 48,
                height: 48,
                child: AnimatedScale(
                  scale: liked ? 1.12 : 1,
                  duration: reduce
                      ? Duration.zero
                      : const Duration(milliseconds: 220),
                  curve: Curves.easeOutBack,
                  child: Icon(
                    liked
                        ? Icons.favorite_rounded
                        : Icons.favorite_border_rounded,
                    color: liked ? const Color(0xFFFF4D6D) : Colors.white,
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 4),
          Text(
            _compact(count),
            key: const Key('short-like-count'),
            style: const TextStyle(
              color: Colors.white,
              fontWeight: FontWeight.w700,
              fontSize: 12,
              shadows: [Shadow(blurRadius: 4, color: Colors.black54)],
            ),
          ),
        ],
      ),
    );
  }

  /// 999, 1.2K, 3.4M: the rail has room for four characters.
  static String _compact(int n) {
    if (n < 1000) return '$n';
    if (n < 1000000) return '${(n / 1000).toStringAsFixed(n < 10000 ? 1 : 0)}K';
    return '${(n / 1000000).toStringAsFixed(1)}M';
  }
}

class _RoundButton extends StatelessWidget {
  const _RoundButton({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: label,
    child: Material(
      color: Colors.black45,
      shape: const CircleBorder(),
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: onTap,
        child: SizedBox(
          width: 48,
          height: 48,
          child: Icon(icon, color: Colors.white),
        ),
      ),
    ),
  );
}
