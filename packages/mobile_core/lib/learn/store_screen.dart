import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import '../ui/kit.dart';
import 'learn_models.dart';
import 'learn_providers.dart';
import 'learn_widgets.dart';

/// The course store: browse and search by class and subject.
///
/// The parent app opens on the selected child's class, because that is what
/// a parent came to find; one tap on the chip widens it to everything.
///
/// Two ways in: as the Learn tab of the parent and student apps ([embedded],
/// under the tab's own title), and as the `/learn` route with a back button,
/// for a deep link.
class StoreScreen extends ConsumerStatefulWidget {
  const StoreScreen({super.key, required this.flavor, this.embedded = false});

  final Flavor flavor;
  final bool embedded;

  @override
  ConsumerState<StoreScreen> createState() => _StoreScreenState();
}

class _StoreScreenState extends ConsumerState<StoreScreen> {
  final _search = TextEditingController();
  StoreQuery _query = const StoreQuery();

  /// Whether the child's class has been put in the filter yet. Once only: a
  /// parent who clears it meant to.
  bool _seeded = false;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _seed(Catalogue catalogue, Learner? learner) {
    if (_seeded) return;
    _seeded = true;
    final name = learner?.className;
    if (name != null && catalogue.classes.any((c) => c.name == name)) {
      _query = _query.toggleClass(name);
    }
  }

  void _clear() {
    _search.clear();
    setState(() => _query = const StoreQuery());
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final catalogue = ref.watch(catalogueProvider);
    final learner = watchLearner(ref, widget.flavor);
    final owned = ref.watch(entitlementsProvider).value ?? const [];

    if (catalogue case AsyncData(:final value) when !learner.isLoading) {
      _seed(value, learner.value);
    }

    final list = RefreshIndicator(
      color: t.colorAccentIndigo,
      onRefresh: () async {
        ref.invalidate(entitlementsProvider);
        return ref.refresh(catalogueProvider.future).then((_) {});
      },
      child: ListView(
        padding: EdgeInsets.zero,
        children: [
          AisContent(
            child: Padding(
              padding: EdgeInsets.only(
                top: widget.embedded ? 0 : AisSpace.tight,
                bottom: AisSpace.section,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (learner.value case Learner(
                    isChild: true,
                    :final name?,
                  )) ...[
                    Row(
                      children: [
                        AisAvatar(name: name, size: 24),
                        const SizedBox(width: AisSpace.tight),
                        Expanded(
                          child: Text(
                            l.learnFor(name),
                            key: const Key('store-learner'),
                            style: context
                                .style(AisMobileType.caption, t.colorTextMuted)
                                .copyWith(fontWeight: AisWeight.semibold),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: AisSpace.base),
                  ],
                  _SearchField(
                    controller: _search,
                    onChanged: (value) =>
                        setState(() => _query = _query.withText(value)),
                    onClear: () {
                      _search.clear();
                      setState(() => _query = _query.withText(''));
                    },
                  ),
                  const SizedBox(height: AisSpace.base),
                  ...switch (catalogue) {
                    AsyncData(:final value) => _results(
                      context,
                      value,
                      owned,
                      learner.value,
                    ),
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
                              const _CourseTileSkeleton(),
                          ],
                        ),
                      ),
                    ],
                  },
                ],
              ),
            ),
          ),
        ],
      ),
    );

    // The tab: its title stays put above the scrolling shelves.
    if (widget.embedded) {
      return AisTabPage(
        header: AisPageHeader(title: l.learnTitle),
        body: list,
      );
    }
    return Scaffold(
      appBar: AisAppBar(title: l.learnTitle),
      body: SafeArea(top: false, child: list),
    );
  }

  List<Widget> _results(
    BuildContext context,
    Catalogue catalogue,
    List<Entitlement> owned,
    Learner? learner,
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
      if (catalogue.classes.isNotEmpty)
        _Chips(
          label: l.learnClassLabel,
          keyPrefix: 'class',
          names: [for (final c in catalogue.classes) c.name],
          selected: _query.className,
          onTap: (name) => setState(() => _query = _query.toggleClass(name)),
        ),
      if (catalogue.subjects.isNotEmpty)
        _Chips(
          label: l.learnSubjectLabel,
          keyPrefix: 'subject',
          names: [for (final s in catalogue.subjects) s.name],
          selected: _query.subjectName,
          onTap: (name) => setState(() => _query = _query.toggleSubject(name)),
        ),
      const SizedBox(height: AisSpace.tight),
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
        AisStack(
          children: [
            for (var i = 0; i < shown.length; i++)
              Appear(
                index: i,
                child: _CourseTile(
                  course: shown[i],
                  catalogue: catalogue,
                  held:
                      learner != null &&
                      owned.any((e) => learner.holds(e, shown[i].id)),
                ),
              ),
          ],
        ),
    ];
  }
}

class _SearchField extends StatelessWidget {
  const _SearchField({
    required this.controller,
    required this.onChanged,
    required this.onClear,
  });

  final TextEditingController controller;
  final ValueChanged<String> onChanged;
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return TextField(
      key: const Key('store-search'),
      controller: controller,
      textInputAction: TextInputAction.search,
      decoration: InputDecoration(
        hintText: l.learnSearchHint,
        prefixIcon: const Icon(Icons.search_rounded),
        suffixIcon: ValueListenableBuilder<TextEditingValue>(
          valueListenable: controller,
          builder: (context, value, _) => value.text.isEmpty
              ? const SizedBox.shrink()
              : AisIconButton(
                  icon: Icons.close_rounded,
                  tooltip: MaterialLocalizations.of(
                    context,
                  ).deleteButtonTooltip,
                  onPressed: onClear,
                ),
        ),
      ),
      onChanged: onChanged,
    );
  }
}

class _Chips extends StatelessWidget {
  const _Chips({
    required this.label,
    required this.keyPrefix,
    required this.names,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final String keyPrefix;
  final List<String> names;
  final String? selected;
  final ValueChanged<String> onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(left: 4, top: 4),
            child: AisOverline(label),
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            clipBehavior: Clip.none,
            child: Row(
              children: [
                for (final name in names) ...[
                  AisChoiceChip(
                    key: Key('$keyPrefix-$name'),
                    label: name,
                    selected: selected == name,
                    onTap: () => onTap(name),
                  ),
                  const SizedBox(width: AisSpace.tight),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _CourseTile extends StatelessWidget {
  const _CourseTile({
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
    final filed = [
      subject,
      catalogue.className(course.classId),
    ].whereType<String>().join(' · ');

    return AisCard(
      key: Key('course-${course.id}'),
      onTap: () => context.push('/learn/course/${course.id}'),
      padding: const EdgeInsets.all(AisSpace.base + 2),
      child: Row(
        children: [
          // Flies to the course's own header when the course opens.
          Hero(
            tag: courseMarkTag(course.id),
            child: ModuleMark(
              mark: markOf(subject ?? course.title),
              seed: subject ?? course.title,
              size: 52,
            ),
          ),
          const SizedBox(width: AisSpace.base + 2),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  course.title,
                  style: context.style(AisMobileType.subtitle),
                ),
                const SizedBox(height: 2),
                Text(
                  [
                    if (filed.isNotEmpty) filed,
                    l.learnLessons(course.lessonCount),
                  ].join(' · '),
                  style: context.style(AisMobileType.caption, t.colorTextMuted),
                ),
                if (held) ...[
                  const SizedBox(height: 6),
                  LearnPill(label: l.learnOwned, done: true),
                ],
              ],
            ),
          ),
          const SizedBox(width: 4),
          Icon(Icons.chevron_right_rounded, color: t.colorTextDisabled),
        ],
      ),
    );
  }
}

/// The frame of a [_CourseTile], for the loading state.
class _CourseTileSkeleton extends StatelessWidget {
  const _CourseTileSkeleton();

  @override
  Widget build(BuildContext context) => const AisCard(
    padding: EdgeInsets.all(AisSpace.base + 2),
    child: Row(
      children: [
        SkeletonBox(width: 52, height: 52, radius: 15.6),
        SizedBox(width: AisSpace.base + 2),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SkeletonText(
                style: AisMobileType.subtitle,
                widthFactor: 0.7,
                strong: true,
              ),
              SizedBox(height: 2),
              SkeletonText(style: AisMobileType.caption, widthFactor: 0.5),
            ],
          ),
        ),
      ],
    ),
  );
}
