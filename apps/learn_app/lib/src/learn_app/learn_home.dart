import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/learn/learn_models.dart';
import 'package:ai_school_mobile_core/learn/learn_providers.dart';
import 'package:ai_school_mobile_core/learn/learn_widgets.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/theme/learn_style.dart';
import 'package:ai_school_mobile_core/ui/greeting.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import '../white_label.dart';
import 'shorts/shorts_tab.dart';
import 'learn_app_bar.dart';
import 'learn_arrival.dart';
import 'package:ai_school_mobile_core/learn_app/learn_course_parts.dart';
import 'package:ai_school_mobile_core/learn_app/learn_kit.dart';
import 'package:ai_school_mobile_core/learn_app/learn_motion.dart';
import 'learn_nav_bar.dart';
import 'package:ai_school_mobile_core/learn_app/learner_switch.dart';
import 'open_providers.dart';
import 'you_tab.dart';

/// The learning app's shell (S3-MOB-20): four tabs over its own docked
/// bottom navigation (S4-MOB-02), under one fixed top bar with the app
/// drawer behind its menu button (S4-MOB-11).
/// The same learning screens as the student and parent apps behind it, in the
/// learning app's own look; nothing from a school's day is reachable from
/// here, and the route table says so.
///
/// [tab] is the tab a link names (`/explore`, `/you`, or `/?tab=`). The
/// route keeps one page for all of them, so following a link while the app
/// is open moves to the tab and keeps what the other tabs had built.
class LearnHome extends ConsumerStatefulWidget {
  const LearnHome({super.key, this.tab});

  final String? tab;

  @override
  ConsumerState<LearnHome> createState() => _LearnHomeState();
}

/// How much room the tab lists leave at their end, above the docked bar.
const double learnNavClearance = AisSpace.section;

/// Every tab a link may name. A build shows the ones [tabsFor] gives it: a
/// white-label brand of its own courses has no Shorts (S4-MOB-18).
const List<String> learnTabs = ['home', 'explore', 'shorts', 'you'];

class _LearnHomeState extends ConsumerState<LearnHome> {
  // This build's tabs. Fixed for its life: a build is one identity.
  late final List<String> _tabs = tabsFor(ref.read(appIdentityProvider));
  late int _index = _named(widget.tab) ?? 0;
  late final _built = {_index};

  int? _named(String? tab) {
    final i = _tabs.indexOf(tab ?? '');
    return i < 0 ? null : i;
  }

  @override
  void didUpdateWidget(LearnHome old) {
    super.didUpdateWidget(old);
    final named = _named(widget.tab);
    if (widget.tab != old.tab && named != null) _select(named);
  }

  void _select(int i) => setState(() {
    _index = i;
    _built.add(i);
  });

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final destinations = [
      for (final d in learnDestinations(l))
        if (_tabs.contains(d.id)) d,
    ];
    final arriving = ref.watch(learnArrivalProvider);
    void choose(int i) {
      _select(i);
      // The address follows the tab, so a link to the tab the learner just
      // left still moves them back to it.
      GoRouter.maybeOf(context)?.go(i == 0 ? '/' : '/?tab=${_tabs[i]}');
    }

    return PopScope(
      canPop: _index == 0,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _select(0);
      },
      child: Scaffold(
        key: const Key('learn-home'),
        appBar: LearnAppBar(
          dark: destinations[_index].id == 'shorts',
          onSearch: () => choose(_tabs.indexOf('explore')),
          onYou: () => choose(_tabs.indexOf('you')),
        ),
        drawer: LearnDrawer(
          destinations: destinations,
          index: _index,
          onSelect: choose,
        ),
        bottomNavigationBar: LearnNavBar(
          destinations: destinations,
          index: _index,
          onSelect: choose,
          dark: destinations[_index].id == 'shorts',
        ),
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
                          'shorts' => ShortsTab(visible: i == _index),
                          'you' => const LearnYouTab(),
                          _ => _HomeTab(onExplore: () => _select(1)),
                        }
                      : const SizedBox.shrink(),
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
          // Learning for the parent or one of their children (S3-MOB-21).
          const Appear(index: 1, child: LearnerSwitcher(top: AisSpace.base)),
          // Just signed up, with no child added yet: point the parent there.
          const Appear(index: 1, child: LearnAddChildCard()),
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

/// The first-run card (S4-MOB-03): after sign-up, a parent is pointed to
/// "Add your child" - the family flow (S3-MOB-21) - and told what follows:
/// buy a course for them, then learn as them through the switch at the top.
/// Shown only while the sign-up's flag is kept and the family has no child;
/// "Not now" puts it away. Nothing at all otherwise, not even its room.
class LearnAddChildCard extends ConsumerWidget {
  const LearnAddChildCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final firstRun = ref.watch(learnFirstRunProvider).value ?? false;
    final family = ref.watch(openFamilyProvider).value;
    if (!firstRun || family == null || family.children.isNotEmpty) {
      return const SizedBox.shrink();
    }
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final radius = BorderRadius.circular(LearnStyle.of(context).shape.card);
    return Padding(
      padding: const EdgeInsets.only(top: AisSpace.loose),
      child: Container(
        key: const Key('first-run-add-child'),
        decoration: BoxDecoration(
          color: t.colorSurfaceCard,
          borderRadius: radius,
          border: Border.all(color: look.cta, width: 2),
          boxShadow: LearnStyle.of(context).shadow(context),
        ),
        padding: const EdgeInsets.all(AisMobileLayout.cardPadding),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            LearnFlexRow(
              reserve: 52 + AisSpace.base,
              trailingGap: 0,
              crossAxisAlignment: CrossAxisAlignment.start,
              leading: const LearnIconDisc(
                icon: Icons.family_restroom_rounded,
                warm: true,
              ),
              body: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(
                    header: true,
                    child: Text(
                      l.learnFirstRunTitle,
                      style: context
                          .scripted(AisMobileType.subtitle)
                          .copyWith(
                            color: t.colorTextPrimary,
                            fontWeight: FontWeight.w800,
                          ),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    l.learnFirstRunBody,
                    style: AisMobileType.body.copyWith(
                      color: t.colorTextSecondary,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: AisSpace.base),
            AisButton(
              key: const Key('first-run-add'),
              label: l.learnFirstRunAction,
              icon: Icons.person_add_alt_1_rounded,
              expand: true,
              onPressed: () => context.push('/you/family/add'),
            ),
            const SizedBox(height: AisSpace.tight),
            TextButton(
              key: const Key('first-run-later'),
              onPressed: () => dismissLearnFirstRun(ref),
              child: Text(l.learnFirstRunLater),
            ),
          ],
        ),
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
    // No face of its own: the top bar carries it (S4-MOB-11).
    return Row(
      children: [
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
            // The scene goes above the words once they would be squeezed
            // beside it.
            child: LearnFlexRow(
              reserve: AisSpace.tight + 96,
              trailing: const LearnScene(size: 96, float: false),
              body: Column(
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
          child: LearnFlexRow(
            reserve: 76 + AisSpace.base + 2 + AisSpace.tight + 44,
            gap: AisSpace.base + 2,
            leading: LearnCover(
              seed: seed,
              width: 76,
              height: 76,
              radius: 22,
              iconSize: 30,
            ),
            body: Column(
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
                    l.courseProgress(mine.requiredComplete, mine.requiredTotal),
                    style: AisMobileType.caption.copyWith(color: soft),
                  ),
                ],
              ],
            ),
            trailing: Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: look.cta,
                shape: BoxShape.circle,
              ),
              child: Icon(Icons.play_arrow_rounded, color: look.onCta),
            ),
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
          const LearnerSwitcher(top: AisSpace.base),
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
      child: LearnFlexRow(
        reserve: 96 + AisSpace.base + 2 + 4 + 24,
        gap: AisSpace.base + 2,
        trailingGap: 4,
        // The cover flies into the course's own header (the same tag).
        leading: HeroMode(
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
        body: Column(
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
                style: AisMobileType.caption.copyWith(color: t.colorTextMuted),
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
        trailing: Icon(Icons.chevron_right_rounded, color: t.colorTextFaint),
      ),
    );
  }
}
