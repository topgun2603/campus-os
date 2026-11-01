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

    // The raised button: back into the course being learned, or - with
    // none bought yet - to the store.
    void resume() {
      final held = ref.read(entitlementsProvider).value ?? const [];
      final active = held.where((e) => e.active);
      if (active.isNotEmpty) {
        context.push('/learn/course/${active.first.courseId}');
      } else {
        choose(_tabs.indexOf('explore'));
      }
    }

    return PopScope(
      canPop: _index == 0,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _select(0);
      },
      child: Scaffold(
        key: const Key('learn-home'),
        // The page ends where the floating bar's band begins (S4-MOB-23):
        // nothing scrolls behind the bar, round its ends or under the raised
        // button - the band is the page's own colour.
        extendBody: false,
        appBar: LearnAppBar(
          hero: destinations[_index].id == 'home',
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
          centre: LearnNavAction(
            icon: Icons.play_arrow_rounded,
            label: l.learnContinueAction,
            onTap: resume,
          ),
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
                          _ => _HomeTab(
                            tabs: _tabs,
                            onTab: (id) {
                              final i = _tabs.indexOf(id);
                              if (i >= 0) choose(i);
                            },
                          ),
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
  const _HomeTab({required this.onTab, required this.tabs});

  /// Moves to another tab by its id ('explore', 'shorts', ...).
  final ValueChanged<String> onTab;

  /// This build's tabs: a shortcut only to one it has.
  final List<String> tabs;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final top = MediaQuery.paddingOf(context).top;
    final entitlements = ref.watch(entitlementsProvider);
    final catalogue = ref.watch(catalogueProvider);
    final look = LearnStyle.of(context).look;

    return RefreshIndicator(
      color: t.colorAccentIndigo,
      onRefresh: () async {
        ref.invalidate(entitlementsProvider);
        await ref
            .refresh(catalogueProvider.future)
            .then((_) {}, onError: (_) {});
      },
      child: ListView(
        padding: EdgeInsets.only(bottom: learnNavClearance(context)),
        children: [
          // The green head: the top bar's colour carried down under the
          // greeting, so the two read as one (docs/design/learn-app-drawer.png).
          Container(
            key: const Key('home-head'),
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [look.heroFrom, look.heroTo],
              ),
            ),
            padding: EdgeInsets.fromLTRB(
              AisMobileLayout.gutter,
              top + AisSpace.tight,
              AisMobileLayout.gutter,
              AisSpace.loose,
            ),
            child: const Appear(child: _Greeting()),
          ),
          // The continue card rides over the head's foot: the green runs on
          // behind its top half, so nothing leaves a gap under it.
          Stack(
            children: [
              Positioned(
                top: 0,
                left: 0,
                right: 0,
                height: 64,
                child: ColoredBox(color: look.heroTo),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: AisMobileLayout.gutter,
                ),
                child: Appear(
                  index: 1,
                  child: switch (entitlements) {
                    AsyncData(:final value) => _Continue(
                      held: value,
                      onExplore: () => onTab('explore'),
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
                        height: 150,
                        radius: LearnStyle.of(context).shape.card,
                      ),
                    ),
                  },
                ),
              ),
            ],
          ),
          const SizedBox(height: AisSpace.base),
          Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: AisMobileLayout.gutter,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Learning for the parent or one of their children.
                const Appear(index: 1, child: LearnerSwitcher()),
                // Just signed up, with no child added yet: point the parent
                // there.
                const Appear(index: 1, child: LearnAddChildCard()),
                Appear(
                  index: 2,
                  child: _Shortcuts(onTab: onTab, tabs: tabs),
                ),
                const SizedBox(height: AisSpace.loose),
                ...switch (catalogue) {
                  AsyncData(:final value) when value.courses.isEmpty => [
                    StatePanel(
                      state: ScreenState.empty,
                      title: l.learnEmptyTitle,
                      message: l.learnEmptyBody,
                    ),
                  ],
                  AsyncData(:final value) => [
                    if (value.classes.isNotEmpty) ...[
                      Appear(
                        index: 3,
                        child: LearnSectionTitle(
                          title: l.learnExploreCourses,
                          action: l.learnSeeAll,
                          onAction: () => onTab('explore'),
                        ),
                      ),
                      const SizedBox(height: AisSpace.base - 4),
                      Appear(
                        index: 3,
                        child: _ClassCards(
                          catalogue: value,
                          onOpen: () => onTab('explore'),
                        ),
                      ),
                      const SizedBox(height: AisSpace.loose),
                    ],
                    Appear(
                      index: 4,
                      child: LearnSectionTitle(
                        title: l.learnRecommended,
                        action: l.learnSeeAll,
                        onAction: () => onTab('explore'),
                      ),
                    ),
                    const SizedBox(height: AisSpace.base - 4),
                    Column(
                      key: const Key('for-you'),
                      children: [
                        for (var i = 0; i < value.courses.length && i < 6; i++)
                          Padding(
                            padding: const EdgeInsets.only(
                              bottom: AisSpace.base - 4,
                            ),
                            child: Appear(
                              index: i + 5,
                              child: _RecommendedCard(
                                course: value.courses[i],
                                catalogue: value,
                              ),
                            ),
                          ),
                      ],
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
                    Shimmer(
                      child: AisStack(
                        children: [
                          for (var i = 0; i < 3; i++)
                            SkeletonBox(
                              width: double.infinity,
                              height: 96,
                              radius: LearnStyle.of(context).shape.card,
                            ),
                        ],
                      ),
                    ),
                  ],
                },
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// The row of round-cornered shortcut tiles under the continue card, each
/// a tinted square with its icon and a name: only places the app has.
class _Shortcuts extends StatelessWidget {
  const _Shortcuts({required this.onTab, required this.tabs});

  final ValueChanged<String> onTab;
  final List<String> tabs;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final items = <(IconData, String, Color, Color, VoidCallback)>[
      (
        Icons.menu_book_rounded,
        l.navExplore,
        const Color(0xFFE2F5E9),
        const Color(0xFF00843A),
        () => onTab('explore'),
      ),
      if (tabs.contains('shorts'))
        (
          Icons.play_circle_fill_rounded,
          l.navShorts,
          const Color(0xFFFFF0E0),
          const Color(0xFFE8730C),
          () => onTab('shorts'),
        ),
      (
        Icons.receipt_long_rounded,
        l.learnPurchasesTitle,
        const Color(0xFFEFEAFD),
        const Color(0xFF6D4AD8),
        () => context.push('/you/purchases'),
      ),
      (
        Icons.family_restroom_rounded,
        l.learnFamilyTitle,
        const Color(0xFFFFF6D6),
        const Color(0xFFB98900),
        () => context.push('/you/family'),
      ),
    ];
    return Row(
      key: const Key('home-shortcuts'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final (icon, label, fill, ink, onTap) in items)
          Expanded(
            child: Semantics(
              button: true,
              label: label,
              excludeSemantics: true,
              child: Pressable(
                button: false,
                borderRadius: BorderRadius.circular(16),
                onTap: onTap,
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(
                    children: [
                      Container(
                        width: 56,
                        height: 56,
                        decoration: BoxDecoration(
                          color: fill,
                          borderRadius: BorderRadius.circular(16),
                        ),
                        child: Icon(icon, color: ink, size: 26),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.center,
                        style: AisMobileType.caption.copyWith(
                          color: context.tokens.colorTextPrimary,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

/// "Explore courses": one soft card per class, with how many courses it
/// has - the catalogue's own classes and counts, nothing made up.
class _ClassCards extends StatelessWidget {
  const _ClassCards({required this.catalogue, required this.onOpen});

  final Catalogue catalogue;
  final VoidCallback onOpen;

  static const _tints = [
    (Color(0xFFE2F5E9), Color(0xFF005B2A), Icons.school_rounded),
    (Color(0xFFFFF4CC), Color(0xFFB98900), Icons.workspace_premium_rounded),
    (Color(0xFFDDF3F0), Color(0xFF00796B), Icons.rocket_launch_rounded),
  ];

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final classes = [
      for (final c in catalogue.classes)
        (c, catalogue.courses.where((x) => c.matches(x.classId)).length),
    ];
    // Grows with the text: the icon is fixed, the words are not.
    final scale = MediaQuery.textScalerOf(context).scale(14) / 14;
    return SizedBox(
      height: 66 + 46 * scale,
      child: ListView.separated(
        key: const Key('home-classes'),
        scrollDirection: Axis.horizontal,
        clipBehavior: Clip.none,
        itemCount: classes.length,
        separatorBuilder: (_, _) => const SizedBox(width: AisSpace.base - 4),
        itemBuilder: (context, i) {
          final (c, count) = classes[i];
          final (fill, ink, icon) = _tints[i % _tints.length];
          return Pressable(
            semanticLabel: c.name,
            borderRadius: BorderRadius.circular(18),
            decoration: BoxDecoration(
              color: fill,
              borderRadius: BorderRadius.circular(18),
            ),
            onTap: onOpen,
            child: SizedBox(
              width: 132 + 24 * scale,
              child: Padding(
                padding: const EdgeInsets.all(AisSpace.base - 2),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(icon, color: ink, size: 28),
                    const Spacer(),
                    Text(
                      c.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: context
                          .scripted(AisMobileType.subtitle)
                          .copyWith(
                            color: t.colorTextPrimary,
                            fontWeight: FontWeight.w700,
                          ),
                    ),
                    Text(
                      l.learnCourseCount(count),
                      maxLines: 1,
                      style: AisMobileType.caption.copyWith(
                        color: t.colorTextMuted,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

/// A course in "Recommended for you": its cover, title, subject and stars.
class _RecommendedCard extends StatelessWidget {
  const _RecommendedCard({required this.course, required this.catalogue});

  final Course course;
  final Catalogue catalogue;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final subject = catalogue.subjectName(course.subjectId);
    final klass = catalogue.className(course.classId);
    final rating = course.ratingAverage;
    return AisCard(
      key: Key('course-${course.id}'),
      padding: const EdgeInsets.all(10),
      onTap: () => context.push('/learn/course/${course.id}'),
      child: Row(
        children: [
          Stack(
            children: [
              LearnCover(
                seed: subject ?? course.title,
                width: 112,
                height: 76,
                radius: 14,
                iconSize: 28,
              ),
              PositionedDirectional(
                end: 6,
                bottom: 6,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 6,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.black.withValues(alpha: 0.6),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    l.learnLessons(course.lessonCount),
                    style: AisMobileType.caption.copyWith(
                      color: Colors.white,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(width: AisSpace.base - 2),
          Expanded(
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
                        fontWeight: FontWeight.w700,
                      ),
                ),
                if (subject != null || klass != null)
                  Text(
                    klass ?? subject!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AisMobileType.caption.copyWith(
                      color: t.colorTextMuted,
                    ),
                  ),
                if (rating != null) ...[
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      const Icon(
                        Icons.star_rounded,
                        size: 16,
                        color: Color(0xFFFFB300),
                      ),
                      const SizedBox(width: 2),
                      Text(
                        rating.toStringAsFixed(1),
                        style: AisMobileType.caption.copyWith(
                          color: t.colorTextPrimary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(width: 4),
                      Text(
                        '(${course.ratingCount})',
                        style: AisMobileType.caption.copyWith(
                          color: t.colorTextMuted,
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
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
    final look = LearnStyle.of(context).look;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          '${greeting(l)} \u{1F44B}',
          style: context
              .scripted(AisMobileType.subtitle)
              .copyWith(color: look.onHero.withValues(alpha: 0.92)),
        ),
        const SizedBox(height: 2),
        Semantics(
          header: true,
          child: Text(
            l.learnAppHomeTitle,
            style: context
                .scripted(AisMobileType.display)
                .copyWith(color: look.onHero, fontWeight: FontWeight.w800),
          ),
        ),
      ],
    );
  }
}

/// The course to pick up, on a light card that rides over the green head -
/// or, with none bought, an invitation to find one.
class _Continue extends ConsumerWidget {
  const _Continue({required this.held, required this.onExplore});

  final List<Entitlement> held;
  final VoidCallback onExplore;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final active = [
      for (final e in held)
        if (e.active) e,
    ];

    if (active.isEmpty) {
      return _ContinueShell(
        key: const Key('my-courses-empty'),
        child: LearnFlexRow(
          reserve: AisSpace.tight + 84,
          trailing: Image.asset(
            'assets/illustrations/06_assessments_achievement.png',
            width: 84,
            height: 84,
            excludeFromSemantics: true,
          ),
          body: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                l.learnStartFirst,
                style: context
                    .scripted(AisMobileType.title)
                    .copyWith(
                      color: t.colorTextPrimary,
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 4),
              Text(
                l.learnStartFirstBody,
                style: AisMobileType.body.copyWith(color: t.colorTextSecondary),
              ),
              const SizedBox(height: AisSpace.base - 2),
              AisButton(
                key: const Key('browse-courses'),
                label: l.learnBrowse,
                trailingIcon: Icons.arrow_forward_rounded,
                onPressed: onExplore,
              ),
            ],
          ),
        ),
      );
    }
    return Column(
      children: [
        for (final e in active.take(2))
          Padding(
            padding: const EdgeInsets.only(bottom: AisSpace.base - 4),
            child: _ContinueCard(entitlement: e),
          ),
      ],
    );
  }
}

/// The continue card's light face: a pale green card on white, its edge a
/// hairline, lifted by a soft shadow.
class _ContinueShell extends StatelessWidget {
  const _ContinueShell({super.key, required this.child, this.onTap});

  final Widget child;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final radius = BorderRadius.circular(20);
    return Pressable(
      borderRadius: radius,
      onTap: onTap,
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [t.colorSurfaceCard, const Color(0xFFEAF7EF)],
        ),
        borderRadius: radius,
        border: Border.all(color: Colors.white, width: 1.5),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.08),
            blurRadius: 20,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(AisSpace.base),
        child: child,
      ),
    );
  }
}

class _ContinueCard extends ConsumerWidget {
  const _ContinueCard({required this.entitlement});

  final Entitlement entitlement;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final rows = ref.watch(courseProgressProvider(entitlement.courseId)).value;
    final mine = rows == null || rows.isEmpty ? null : rows.first;
    final catalogue = ref.watch(catalogueProvider).value;
    final seed = learnCoverSeed(
      catalogue,
      entitlement.courseId,
      entitlement.courseTitle,
    );
    final course = catalogue?.courses
        .where((c) => c.id == entitlement.courseId)
        .firstOrNull;
    final subject = course == null
        ? null
        : catalogue?.subjectName(course.subjectId);
    final share = mine == null || mine.requiredTotal == 0
        ? 0.0
        : mine.requiredComplete / mine.requiredTotal;
    void open() => context.push('/learn/course/${entitlement.courseId}');
    return Semantics(
      button: true,
      label: '${l.learnContinue}. ${entitlement.courseTitle}',
      excludeSemantics: true,
      child: _ContinueShell(
        key: Key('my-course-${entitlement.courseId}'),
        onTap: open,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // The tag: a forest pill with the app's mark.
            Container(
              padding: const EdgeInsets.fromLTRB(6, 4, 12, 4),
              decoration: BoxDecoration(
                gradient: LinearGradient(colors: [look.heroFrom, look.heroTo]),
                borderRadius: BorderRadius.circular(20),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.play_circle_rounded, size: 16, color: look.cta),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(
                      l.learnContinue,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AisMobileType.caption.copyWith(
                        color: look.onHero,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: AisSpace.base - 4),
            Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: Stack(
                    alignment: Alignment.center,
                    children: [
                      LearnCover(
                        seed: seed,
                        width: 92,
                        height: 72,
                        radius: 14,
                        iconSize: 26,
                      ),
                      Container(
                        width: 30,
                        height: 30,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: Colors.black.withValues(alpha: 0.35),
                          border: Border.all(color: Colors.white, width: 1.5),
                        ),
                        child: const Icon(
                          Icons.play_arrow_rounded,
                          color: Colors.white,
                          size: 18,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: AisSpace.base - 2),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        entitlement.courseTitle,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: context
                            .scripted(AisMobileType.label)
                            .copyWith(
                              color: t.colorTextPrimary,
                              fontWeight: FontWeight.w700,
                            ),
                      ),
                      if (subject != null)
                        Text(
                          subject,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AisMobileType.caption.copyWith(
                            color: t.colorTextSecondary,
                          ),
                        ),
                      const SizedBox(height: 6),
                      Text(
                        l.learnPercentDone((share * 100).round()),
                        key: const Key('continue-percent'),
                        style: AisMobileType.caption.copyWith(
                          color: t.colorTextMuted,
                        ),
                      ),
                      const SizedBox(height: 4),
                      LearnProgress(
                        value: share,
                        height: 6,
                        semanticLabel: l.courseProgressUnknown,
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: AisSpace.tight + 2),
                Container(
                  width: 46,
                  height: 46,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: [look.heroTo, look.heroFrom],
                    ),
                    boxShadow: [
                      BoxShadow(
                        color: look.heroFrom.withValues(alpha: 0.3),
                        blurRadius: 10,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Icon(
                    Icons.play_arrow_rounded,
                    color: look.onHero,
                    size: 28,
                  ),
                ),
              ],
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
          learnNavClearance(context),
        ),
        children: [
          Appear(
            child: Semantics(
              header: true,
              child: Text(
                l.learnExploreCourses,
                style: context
                    .scripted(AisMobileType.headline)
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
    final rating = course.ratingAverage;
    // A course row as the showcase draws it: the cover, the title, what it
    // covers, then its stars on the left and its lessons on the right.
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
                height: 80,
                radius: 14,
                iconSize: 30,
              ),
            ),
          ),
          const SizedBox(width: AisSpace.base - 2),
          Expanded(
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
                        fontWeight: FontWeight.w700,
                      ),
                ),
                if (subject != null || klass != null)
                  Text(
                    [?subject, ?klass].join(', '),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AisMobileType.caption.copyWith(
                      color: t.colorTextMuted,
                    ),
                  ),
                const SizedBox(height: 6),
                Row(
                  children: [
                    if (rating != null) ...[
                      const Icon(
                        Icons.star_rounded,
                        size: 16,
                        color: Color(0xFFFFB300),
                      ),
                      const SizedBox(width: 2),
                      Text(
                        rating.toStringAsFixed(1),
                        style: AisMobileType.caption.copyWith(
                          color: t.colorTextPrimary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(width: 3),
                      Text(
                        '(${course.ratingCount})',
                        style: AisMobileType.caption.copyWith(
                          color: t.colorTextMuted,
                        ),
                      ),
                    ],
                    const Spacer(),
                    if (held)
                      Flexible(
                        child: LearnTag(
                          label: l.learnOwned,
                          icon: Icons.check_rounded,
                          tone: LearnTagTone.highlight,
                        ),
                      )
                    else
                      Flexible(
                        child: Text(
                          l.learnLessons(course.lessonCount),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AisMobileType.caption.copyWith(
                            color: t.colorTextSecondary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
