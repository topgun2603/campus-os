import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../auth/auth_controller.dart';
import '../flavor.dart';
import '../home/home_parts.dart';
import '../l10n/app_localizations.dart';
import '../learn/learn_models.dart';
import '../learn/learn_providers.dart';
import '../learn/learn_widgets.dart';
import '../theme/ais_tokens.dart';
import '../theme/learn_style.dart';
import '../ui/kit.dart';
import 'language_menu.dart';
import 'learn_arrival.dart';
import 'learn_course_parts.dart';
import 'learn_kit.dart';
import 'learn_motion.dart';

/// The learning app's shell (S3-MOB-20): three tabs under a floating, rounded
/// bar, with no header band and no five-tab strip. The same learning screens
/// as the student and parent apps behind it, in the learning app's own look;
/// nothing from a school's day is reachable from here, and the route table
/// says so.
class LearnHome extends ConsumerStatefulWidget {
  const LearnHome({super.key});

  @override
  ConsumerState<LearnHome> createState() => _LearnHomeState();
}

/// How much room the lists leave for the floating bar.
const double learnNavClearance = 112;

class _LearnHomeState extends ConsumerState<LearnHome> {
  int _index = 0;
  final _built = {0};

  void _select(int i) => setState(() {
    _index = i;
    _built.add(i);
  });

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final destinations = destinationsFor(Flavor.learn, l);
    final arriving = ref.watch(learnArrivalProvider);
    return PopScope(
      canPop: _index == 0,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _select(0);
      },
      child: Scaffold(
        key: const Key('learn-home'),
        body: Stack(
          children: [
            for (var i = 0; i < destinations.length; i++)
              Offstage(
                offstage: i != _index,
                child: TickerMode(
                  enabled: i == _index,
                  child: _built.contains(i)
                      ? switch (destinations[i].id) {
                          'explore' => const LearnExploreTab(),
                          'you' => const _YouTab(),
                          _ => _HomeTab(onExplore: () => _select(1)),
                        }
                      : const SizedBox.shrink(),
                ),
              ),
            Positioned(
              left: AisMobileLayout.gutter,
              right: AisMobileLayout.gutter,
              bottom: MediaQuery.paddingOf(context).bottom + AisSpace.base,
              child: _FloatingNav(
                destinations: destinations,
                index: _index,
                onSelect: _select,
              ),
            ),
            // Just signed in: a burst of confetti over the first home, once.
            if (arriving)
              Positioned.fill(
                child: LearnConfetti(
                  onDone: () => ref.read(learnArrivalProvider.notifier).done(),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// The bar: a capsule that floats over the page. The current tab is a green
/// pill with its name; the pill slides to a new tab as the tabs make room for
/// it, so it reads as one thing moving rather than two lighting up, and the
/// new tab's icon lifts a little as it arrives.
class _FloatingNav extends StatelessWidget {
  const _FloatingNav({
    required this.destinations,
    required this.index,
    required this.onSelect,
  });

  final List<AisDestination> destinations;
  final int index;
  final ValueChanged<int> onSelect;

  /// How much wider the current tab is than the others.
  static const double _grow = 1.6;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final shape = LearnStyle.of(context).shape;
    final duration = context.reduceMotion ? Duration.zero : AisMotion.slow;
    const curve = Curves.easeOutCubic;
    return Container(
      key: const Key('learn-nav'),
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        color: t.colorSurfaceCard,
        borderRadius: BorderRadius.circular(shape.nav + 8),
        boxShadow: LearnStyle.of(context).shadow(context),
      ),
      child: LayoutBuilder(
        builder: (context, box) {
          final unit = box.maxWidth / (destinations.length - 1 + _grow);
          double width(int i) => i == index ? unit * _grow : unit;
          return Stack(
            children: [
              AnimatedPositioned(
                duration: duration,
                curve: curve,
                left: unit * index,
                width: unit * _grow,
                top: 0,
                bottom: 0,
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: t.colorAccentIndigo,
                    borderRadius: BorderRadius.circular(shape.nav),
                  ),
                ),
              ),
              Row(
                children: [
                  for (var i = 0; i < destinations.length; i++)
                    AnimatedContainer(
                      duration: duration,
                      curve: curve,
                      width: width(i),
                      child: _NavItem(
                        destination: destinations[i],
                        selected: i == index,
                        radius: shape.nav,
                        onTap: () => onSelect(i),
                      ),
                    ),
                ],
              ),
            ],
          );
        },
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.destination,
    required this.selected,
    required this.radius,
    required this.onTap,
  });

  final AisDestination destination;
  final bool selected;
  final double radius;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final duration = context.reduceMotion ? Duration.zero : AisMotion.slow;
    final ink = selected ? t.colorTextOnAccent : t.colorTextMuted;
    return Semantics(
      button: true,
      selected: selected,
      label: destination.label,
      excludeSemantics: true,
      child: InkWell(
        key: Key('tab-${destination.id}'),
        borderRadius: BorderRadius.circular(radius),
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            minHeight: AisMobileLayout.touchTarget + 8,
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                AnimatedScale(
                  scale: selected ? 1.12 : 1,
                  duration: duration,
                  curve: Curves.easeOutBack,
                  child: TweenAnimationBuilder<Color?>(
                    tween: ColorTween(end: ink),
                    duration: duration,
                    builder: (context, colour, _) => Icon(
                      selected ? destination.selectedIcon : destination.icon,
                      color: colour,
                    ),
                  ),
                ),
                if (selected) ...[
                  const SizedBox(width: 8),
                  Flexible(
                    // Built fresh each time a tab is chosen, so the name
                    // fades in as the pill arrives under it.
                    child: Appear(
                      key: ValueKey('nav-label-${destination.id}'),
                      child: Text(
                        destination.label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: AisMobileType.label.copyWith(
                          color: t.colorTextOnAccent,
                          fontWeight: FontWeight.w800,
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
    );
  }
}

// ----------------------------------------------------------------------------
// Home

class _HomeTab extends ConsumerWidget {
  const _HomeTab({required this.onExplore});

  final VoidCallback onExplore;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final top = MediaQuery.paddingOf(context).top;
    final entitlements = ref.watch(entitlementsProvider);
    final catalogue = ref.watch(catalogueProvider);
    final scale = MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 2.5);

    return RefreshIndicator(
      color: t.colorAccentIndigo,
      onRefresh: () async {
        ref.invalidate(entitlementsProvider);
        await ref
            .refresh(catalogueProvider.future)
            .then((_) {}, onError: (_) {});
      },
      child: ListView(
        padding: EdgeInsets.fromLTRB(
          AisMobileLayout.gutter,
          top + AisSpace.loose,
          AisMobileLayout.gutter,
          learnNavClearance,
        ),
        children: [
          const Appear(child: _Greeting()),
          const SizedBox(height: AisSpace.loose + 4),
          Appear(
            index: 1,
            child: switch (entitlements) {
              AsyncData(:final value) => _Continue(
                held: value,
                onExplore: onExplore,
              ),
              AsyncError(:final error) => LearnFailurePanel(
                error: error,
                errorTitle: l.myCoursesErrorTitle,
                offlineBody: l.learnOfflineBody,
                onRetry: () => ref.invalidate(entitlementsProvider),
                compact: true,
              ),
              _ => Shimmer(
                key: const Key('state-loading'),
                child: SkeletonBox(
                  width: double.infinity,
                  height: 132 * scale,
                  radius: LearnStyle.of(context).shape.card,
                ),
              ),
            },
          ),
          const SizedBox(height: AisSpace.section),
          Appear(
            index: 2,
            child: LearnSectionTitle(
              title: l.learnForYou,
              action: l.learnSeeAll,
              onAction: onExplore,
            ),
          ),
          const SizedBox(height: AisSpace.base),
          ...switch (catalogue) {
            AsyncData(:final value) when value.courses.isEmpty => [
              StatePanel(
                state: ScreenState.empty,
                title: l.learnEmptyTitle,
                message: l.learnEmptyBody,
              ),
            ],
            AsyncData(:final value) => [
              SizedBox(
                // Grows with the text: the cover is fixed, the words are not.
                height: 156 + 84 * scale,
                child: ListView.separated(
                  key: const Key('for-you'),
                  scrollDirection: Axis.horizontal,
                  clipBehavior: Clip.none,
                  itemCount: value.courses.length.clamp(0, 8),
                  separatorBuilder: (_, _) =>
                      const SizedBox(width: AisSpace.base + 2),
                  itemBuilder: (context, i) => Appear(
                    index: i + 3,
                    child: _TallCard(
                      course: value.courses[i],
                      catalogue: value,
                    ),
                  ),
                ),
              ),
            ],
            AsyncError(:final error) => [
              LearnFailurePanel(
                error: error,
                errorTitle: l.learnErrorTitle,
                offlineBody: l.learnOfflineBody,
                onRetry: () => ref.invalidate(catalogueProvider),
                compact: true,
              ),
            ],
            _ => [
              // The row of covers it will be: two tall cards, side by side.
              Shimmer(
                child: SizedBox(
                  height: 156 + 84 * scale,
                  child: Row(
                    children: [
                      for (var i = 0; i < 2; i++) ...[
                        if (i > 0) const SizedBox(width: AisSpace.base + 2),
                        SkeletonBox(
                          width: 196,
                          height: 156 + 84 * scale,
                          radius: LearnStyle.of(context).shape.card,
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ],
          },
        ],
      ),
    );
  }
}

/// The learner's own corner of the page: a face, a greeting by the hour, and
/// the page's name.
class _Greeting extends StatelessWidget {
  const _Greeting();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    return Row(
      children: [
        Container(
          width: 52,
          height: 52,
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [look.heroFrom, look.heroTo],
            ),
            shape: BoxShape.circle,
            border: Border.all(color: look.cta, width: 3),
          ),
          child: Icon(Icons.face_rounded, color: look.onHero, size: 28),
        ),
        const SizedBox(width: AisSpace.base),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                greeting(l),
                style: AisMobileType.caption.copyWith(color: t.colorTextMuted),
              ),
              Text(
                l.learnAppHomeTitle,
                style: context
                    .scripted(AisMobileType.headline)
                    .copyWith(
                      color: t.colorTextPrimary,
                      fontWeight: FontWeight.w800,
                    ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// The big gradient card: the course to pick up, with how far along it is -
/// or, with none bought, an invitation to find one.
class _Continue extends ConsumerWidget {
  const _Continue({required this.held, required this.onExplore});

  final List<Entitlement> held;
  final VoidCallback onExplore;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final look = LearnStyle.of(context).look;
    final active = [
      for (final e in held)
        if (e.active) e,
    ];
    final radius = BorderRadius.circular(LearnStyle.of(context).shape.card);

    if (active.isEmpty) {
      return Container(
        key: const Key('my-courses-empty'),
        clipBehavior: Clip.antiAlias,
        decoration: learnHero(
          context,
          radius: radius,
        ).copyWith(boxShadow: LearnStyle.of(context).shadow(context)),
        child: HeroRings(
          child: Padding(
            padding: const EdgeInsets.all(AisMobileLayout.gutter + 4),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        l.learnStartFirst,
                        style: context
                            .scripted(AisMobileType.title)
                            .copyWith(
                              color: look.onHero,
                              fontWeight: FontWeight.w800,
                            ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        l.learnStartFirstBody,
                        style: AisMobileType.body.copyWith(
                          color: look.onHero.withValues(alpha: 0.88),
                        ),
                      ),
                      const SizedBox(height: AisSpace.base + 4),
                      AisButton(
                        key: const Key('browse-courses'),
                        label: l.learnBrowse,
                        trailingIcon: Icons.arrow_forward_rounded,
                        onPressed: onExplore,
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: AisSpace.tight),
                const LearnScene(size: 96, float: false),
              ],
            ),
          ),
        ),
      );
    }
    return Column(
      children: [
        for (final e in active.take(3))
          Padding(
            padding: const EdgeInsets.only(bottom: AisSpace.base),
            child: _ContinueCard(entitlement: e, radius: radius),
          ),
      ],
    );
  }
}

class _ContinueCard extends ConsumerWidget {
  const _ContinueCard({required this.entitlement, required this.radius});

  final Entitlement entitlement;
  final BorderRadius radius;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final look = LearnStyle.of(context).look;
    final rows = ref.watch(courseProgressProvider(entitlement.courseId)).value;
    final mine = rows == null || rows.isEmpty ? null : rows.first;
    final seed = learnCoverSeed(
      ref.watch(catalogueProvider).value,
      entitlement.courseId,
      entitlement.courseTitle,
    );
    final share = mine == null || mine.requiredTotal == 0
        ? 0.0
        : mine.requiredComplete / mine.requiredTotal;
    final soft = look.onHero.withValues(alpha: 0.85);
    return Pressable(
      key: Key('my-course-${entitlement.courseId}'),
      semanticLabel: entitlement.courseTitle,
      borderRadius: radius,
      decoration: learnHero(
        context,
        radius: radius,
      ).copyWith(boxShadow: LearnStyle.of(context).shadow(context)),
      onTap: () => context.push('/learn/course/${entitlement.courseId}'),
      child: HeroRings(
        child: Padding(
          padding: const EdgeInsets.all(AisMobileLayout.cardPadding + 4),
          child: Row(
            children: [
              LearnCover(
                seed: seed,
                width: 76,
                height: 76,
                radius: 22,
                iconSize: 30,
              ),
              const SizedBox(width: AisSpace.base + 2),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l.learnContinue,
                      style: AisMobileType.caption.copyWith(
                        color: soft,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      entitlement.courseTitle,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: context
                          .scripted(AisMobileType.subtitle)
                          .copyWith(
                            color: look.onHero,
                            fontWeight: FontWeight.w800,
                          ),
                    ),
                    const SizedBox(height: AisSpace.tight + 2),
                    Row(
                      children: [
                        Expanded(
                          child: LearnProgress(
                            value: share,
                            onHero: true,
                            semanticLabel: l.courseProgressUnknown,
                          ),
                        ),
                        const SizedBox(width: AisSpace.tight + 2),
                        // The share, counting up as the bar fills.
                        ExcludeSemantics(
                          child: AnimatedCount(
                            key: const Key('continue-percent'),
                            value: (share * 100).round(),
                            format: (v) => '$v%',
                            style: AisMobileType.label.copyWith(
                              color: look.onHero,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (mine != null) ...[
                      const SizedBox(height: 6),
                      Text(
                        l.courseProgress(
                          mine.requiredComplete,
                          mine.requiredTotal,
                        ),
                        style: AisMobileType.caption.copyWith(color: soft),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: AisSpace.tight),
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: look.cta,
                  shape: BoxShape.circle,
                ),
                child: Icon(Icons.play_arrow_rounded, color: look.onCta),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A tall course card for the sideways list: the cover with its lesson
/// count, the title, what it is filed under.
class _TallCard extends StatelessWidget {
  const _TallCard({required this.course, required this.catalogue});

  final Course course;
  final Catalogue catalogue;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final subject = catalogue.subjectName(course.subjectId);
    return SizedBox(
      width: 196,
      child: AisCard(
        key: Key('course-${course.id}'),
        padding: const EdgeInsets.all(10),
        onTap: () => context.push('/learn/course/${course.id}'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Stack(
              children: [
                LearnCover(
                  seed: subject ?? course.title,
                  height: 116,
                  width: double.infinity,
                  radius: 20,
                  iconSize: 36,
                ),
                PositionedDirectional(
                  start: 8,
                  top: 8,
                  child: LearnTag(
                    label: l.learnLessons(course.lessonCount),
                    icon: Icons.play_circle_rounded,
                    tone: LearnTagTone.highlight,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      course.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: context
                          .scripted(AisMobileType.label)
                          .copyWith(
                            color: t.colorTextPrimary,
                            fontWeight: FontWeight.w800,
                          ),
                    ),
                    const Spacer(),
                    if (subject != null)
                      Row(
                        children: [
                          Icon(
                            subjectIcon(subject),
                            size: 16,
                            color: t.colorAccentIndigo,
                          ),
                          const SizedBox(width: 4),
                          Expanded(
                            child: Text(
                              subject,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: AisMobileType.caption.copyWith(
                                color: t.colorTextMuted,
                              ),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ----------------------------------------------------------------------------
// Explore

/// The store, in the learning app's look: a big title, a search field with a
/// filter button, subject pills, and course cards with their covers. The
/// search, the filters and the catalogue are the school apps' (filterCourses,
/// catalogueProvider); only the drawing is its own.
class LearnExploreTab extends ConsumerStatefulWidget {
  const LearnExploreTab({super.key});

  @override
  ConsumerState<LearnExploreTab> createState() => _LearnExploreTabState();
}

class _LearnExploreTabState extends ConsumerState<LearnExploreTab> {
  final _search = TextEditingController();
  StoreQuery _query = const StoreQuery();
  bool _filters = false;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _clear() {
    _search.clear();
    setState(() => _query = const StoreQuery());
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final top = MediaQuery.paddingOf(context).top;
    final catalogue = ref.watch(catalogueProvider);
    final owned = ref.watch(entitlementsProvider).value ?? const [];
    final shape = LearnStyle.of(context).shape;

    return RefreshIndicator(
      color: t.colorAccentIndigo,
      onRefresh: () async {
        ref.invalidate(entitlementsProvider);
        await ref
            .refresh(catalogueProvider.future)
            .then((_) {}, onError: (_) {});
      },
      child: ListView(
        key: const Key('explore'),
        padding: EdgeInsets.fromLTRB(
          AisMobileLayout.gutter,
          top + AisSpace.loose,
          AisMobileLayout.gutter,
          learnNavClearance,
        ),
        children: [
          Appear(
            child: Semantics(
              header: true,
              child: Text(
                l.navExplore,
                style: context
                    .scripted(AisMobileType.display)
                    .copyWith(
                      color: t.colorTextPrimary,
                      fontWeight: FontWeight.w800,
                    ),
              ),
            ),
          ),
          const SizedBox(height: AisSpace.base + 4),
          Appear(
            index: 1,
            child: Row(
              children: [
                Expanded(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(shape.control),
                      boxShadow: LearnStyle.of(context).shadow(context),
                    ),
                    child: TextField(
                      key: const Key('store-search'),
                      controller: _search,
                      textInputAction: TextInputAction.search,
                      decoration: InputDecoration(
                        hintText: l.learnSearchHint,
                        prefixIcon: Icon(
                          Icons.search_rounded,
                          color: t.colorAccentIndigo,
                        ),
                      ),
                      onChanged: (v) =>
                          setState(() => _query = _query.withText(v)),
                    ),
                  ),
                ),
                const SizedBox(width: AisSpace.tight + 2),
                Semantics(
                  button: true,
                  selected: _filters,
                  label: l.learnFilterTooltip,
                  excludeSemantics: true,
                  child: Pressable(
                    button: false,
                    borderRadius: BorderRadius.circular(shape.control),
                    decoration: BoxDecoration(
                      color: t.colorAccentIndigo,
                      borderRadius: BorderRadius.circular(shape.control),
                    ),
                    onTap: () => setState(() => _filters = !_filters),
                    child: SizedBox.square(
                      key: const Key('filters'),
                      dimension: 56,
                      child: Swap(
                        child: Icon(
                          _filters ? Icons.close_rounded : Icons.tune_rounded,
                          key: ValueKey(_filters),
                          color: t.colorTextOnAccent,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: AisSpace.base + 4),
          ...switch (catalogue) {
            AsyncData(:final value) => _results(context, value, owned),
            AsyncError(:final error) => [
              LearnFailurePanel(
                error: error,
                errorTitle: l.learnErrorTitle,
                offlineBody: l.learnOfflineBody,
                onRetry: () => ref.invalidate(catalogueProvider),
              ),
            ],
            _ => [
              Shimmer(
                key: const Key('state-loading'),
                child: AisStack(
                  children: [
                    for (var i = 0; i < 4; i++)
                      SkeletonBox(
                        width: double.infinity,
                        height: 112,
                        radius: shape.card,
                      ),
                  ],
                ),
              ),
            ],
          },
        ],
      ),
    );
  }

  List<Widget> _results(
    BuildContext context,
    Catalogue catalogue,
    List<Entitlement> owned,
  ) {
    final l = AppLocalizations.of(context);
    if (catalogue.courses.isEmpty) {
      return [
        StatePanel(
          state: ScreenState.empty,
          title: l.learnEmptyTitle,
          message: l.learnEmptyBody,
        ),
      ];
    }
    final shown = filterCourses(catalogue, _query);
    return [
      if (catalogue.subjects.isNotEmpty)
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          clipBehavior: Clip.none,
          child: Row(
            children: [
              LearnChip(
                key: const Key('subject-all'),
                label: l.learnAllSubjects,
                icon: Icons.apps_rounded,
                selected: _query.subjectName == null,
                onTap: () {
                  final picked = _query.subjectName;
                  if (picked != null) {
                    setState(() => _query = _query.toggleSubject(picked));
                  }
                },
              ),
              for (final s in catalogue.subjects) ...[
                const SizedBox(width: AisSpace.tight),
                LearnChip(
                  key: Key('subject-${s.name}'),
                  label: s.name,
                  icon: subjectIcon(s.name),
                  selected: _query.subjectName == s.name,
                  onTap: () =>
                      setState(() => _query = _query.toggleSubject(s.name)),
                ),
              ],
            ],
          ),
        ),
      if (_filters && catalogue.classes.isNotEmpty) ...[
        const SizedBox(height: AisSpace.base),
        Appear(
          child: Wrap(
            spacing: AisSpace.tight,
            runSpacing: AisSpace.tight,
            children: [
              for (final c in catalogue.classes)
                LearnChip(
                  key: Key('class-${c.name}'),
                  label: c.name,
                  icon: Icons.school_rounded,
                  selected: _query.className == c.name,
                  onTap: () =>
                      setState(() => _query = _query.toggleClass(c.name)),
                ),
            ],
          ),
        ),
      ],
      const SizedBox(height: AisSpace.loose),
      if (shown.isEmpty)
        StatePanel(
          state: ScreenState.empty,
          title: l.learnNoMatchTitle,
          message: l.learnNoMatchBody,
          action: l.learnClearFilters,
          onAction: _clear,
          illustration: AisIllustrationKind.search,
        )
      else
        for (var i = 0; i < shown.length; i++)
          Padding(
            padding: const EdgeInsets.only(bottom: AisSpace.base + 2),
            child: Appear(
              // Keyed by the result, so a card that a new filter brings in
              // arrives rather than appearing already there.
              key: ValueKey(
                '${shown[i].id}|${_query.subjectName}|${_query.className}',
              ),
              index: i,
              child: _RowCard(
                course: shown[i],
                catalogue: catalogue,
                held: owned.any((e) => e.active && e.courseId == shown[i].id),
              ),
            ),
          ),
    ];
  }
}

class _RowCard extends StatelessWidget {
  const _RowCard({
    required this.course,
    required this.catalogue,
    required this.held,
  });

  final Course course;
  final Catalogue catalogue;
  final bool held;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final subject = catalogue.subjectName(course.subjectId);
    final klass = catalogue.className(course.classId);
    return AisCard(
      key: Key('course-${course.id}'),
      padding: const EdgeInsets.all(10),
      onTap: () => context.push('/learn/course/${course.id}'),
      child: Row(
        children: [
          // The cover flies into the course's own header (the same tag).
          HeroMode(
            enabled: !context.reduceMotion,
            child: Hero(
              tag: courseMarkTag(course.id),
              child: LearnCover(
                seed: subject ?? course.title,
                width: 96,
                height: 96,
                radius: 22,
                iconSize: 34,
              ),
            ),
          ),
          const SizedBox(width: AisSpace.base + 2),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  course.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: context
                      .scripted(AisMobileType.subtitle)
                      .copyWith(
                        color: t.colorTextPrimary,
                        fontWeight: FontWeight.w800,
                      ),
                ),
                if (subject != null || klass != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    [?subject, ?klass].join(' · '),
                    style: AisMobileType.caption.copyWith(
                      color: t.colorTextMuted,
                    ),
                  ),
                ],
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    LearnTag(
                      label: l.learnLessons(course.lessonCount),
                      icon: Icons.play_circle_rounded,
                    ),
                    if (held)
                      LearnTag(
                        label: l.learnOwned,
                        icon: Icons.check_rounded,
                        tone: LearnTagTone.highlight,
                      ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(width: 4),
          Icon(Icons.chevron_right_rounded, color: t.colorTextFaint),
        ],
      ),
    );
  }
}

// ----------------------------------------------------------------------------
// You

class _YouTab extends ConsumerWidget {
  const _YouTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final top = MediaQuery.paddingOf(context).top;
    return ListView(
      padding: EdgeInsets.zero,
      children: [
        Container(
          clipBehavior: Clip.antiAlias,
          decoration: learnHero(
            context,
            radius: BorderRadius.vertical(
              bottom: Radius.circular(LearnStyle.of(context).shape.sheet),
            ),
          ),
          child: HeroRings(
            child: Padding(
              padding: EdgeInsets.fromLTRB(
                AisMobileLayout.gutter,
                top + AisSpace.section,
                AisMobileLayout.gutter,
                AisSpace.section + 4,
              ),
              child: Row(
                children: [
                  Container(
                    width: 68,
                    height: 68,
                    decoration: BoxDecoration(
                      color: t.colorSurfaceCard,
                      shape: BoxShape.circle,
                      border: Border.all(color: look.cta, width: 3),
                    ),
                    child: Icon(
                      Icons.face_rounded,
                      size: 38,
                      color: t.colorAccentIndigo,
                    ),
                  ),
                  const SizedBox(width: AisSpace.base + 2),
                  Expanded(
                    child: Semantics(
                      header: true,
                      child: Text(
                        l.youTitle,
                        style: context
                            .scripted(AisMobileType.display)
                            .copyWith(
                              color: look.onHero,
                              fontWeight: FontWeight.w800,
                            ),
                      ),
                    ),
                  ),
                  const LearnScene(size: 88, float: false),
                ],
              ),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AisMobileLayout.gutter,
            AisSpace.loose + 4,
            AisMobileLayout.gutter,
            learnNavClearance,
          ),
          child: AisStack(
            gap: AisSpace.base + 4,
            children: [
              Appear(
                child: AisCard(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AisMobileLayout.cardPadding,
                    vertical: AisSpace.base,
                  ),
                  child: Row(
                    children: [
                      const LearnIconDisc(
                        icon: Icons.translate_rounded,
                        size: 44,
                      ),
                      const SizedBox(width: AisSpace.base),
                      Expanded(
                        child: Text(
                          l.youLanguage,
                          style: context
                              .scripted(AisMobileType.subtitle)
                              .copyWith(
                                color: t.colorTextPrimary,
                                fontWeight: FontWeight.w700,
                              ),
                        ),
                      ),
                      const LanguageMenu(),
                    ],
                  ),
                ),
              ),
              Appear(
                index: 1,
                child: AisButton(
                  key: const Key('sign-out'),
                  label: l.signOut,
                  icon: Icons.logout_rounded,
                  variant: AisButtonVariant.tonal,
                  size: AisButtonSize.large,
                  expand: true,
                  onPressed: () =>
                      ref.read(authControllerProvider.notifier).signOut(),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
