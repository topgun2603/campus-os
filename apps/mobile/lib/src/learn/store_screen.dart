import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import '../widgets/state_panel.dart';
import 'learn_models.dart';
import 'learn_providers.dart';
import 'learn_widgets.dart';

/// The course store: browse and search by class and subject.
///
/// The parent app opens on the selected child's class, because that is what
/// a parent came to find; one tap on the chip widens it to everything.
class StoreScreen extends ConsumerStatefulWidget {
  const StoreScreen({super.key, required this.flavor});

  final Flavor flavor;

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
    final catalogue = ref.watch(catalogueProvider);
    final learner = watchLearner(ref, widget.flavor);
    final owned = ref.watch(entitlementsProvider).value ?? const [];

    if (catalogue case AsyncData(:final value) when !learner.isLoading) {
      _seed(value, learner.value);
    }

    return Scaffold(
      appBar: AppBar(title: Text(l.learnTitle)),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () async {
            ref.invalidate(entitlementsProvider);
            return ref.refresh(catalogueProvider.future).then((_) {});
          },
          child: ListView(
            padding: const EdgeInsets.all(AisSpace.loose),
            children: [
              if (learner.value case Learner(isChild: true, :final name?)) ...[
                Text(
                  l.learnFor(name),
                  key: const Key('store-learner'),
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: AisTokens.of(context).colorTextMuted,
                  ),
                ),
                const SizedBox(height: AisSpace.tight),
              ],
              TextField(
                key: const Key('store-search'),
                controller: _search,
                textInputAction: TextInputAction.search,
                decoration: InputDecoration(
                  hintText: l.learnSearchHint,
                  prefixIcon: const Icon(Icons.search),
                  border: const OutlineInputBorder(),
                ),
                onChanged: (value) =>
                    setState(() => _query = _query.withText(value)),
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
                _ => [const SkeletonRows()],
              },
            ],
          ),
        ),
      ),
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
        )
      else
        for (final course in shown) ...[
          _CourseTile(
            course: course,
            catalogue: catalogue,
            held:
                learner != null &&
                owned.any((e) => learner.holds(e, course.id)),
          ),
          const SizedBox(height: AisSpace.tight),
        ],
    ];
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
    final t = AisTokens.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: AisSpace.tight),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label.toUpperCase(),
            style: Theme.of(
              context,
            ).textTheme.labelSmall?.copyWith(color: t.colorTextFaint),
          ),
          const SizedBox(height: AisSpace.tight / 2),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final name in names) ...[
                  FilterChip(
                    key: Key('$keyPrefix-$name'),
                    label: Text(name),
                    selected: selected == name,
                    onSelected: (_) => onTap(name),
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
    final t = AisTokens.of(context);
    final text = Theme.of(context).textTheme;
    final filed = [
      catalogue.subjectName(course.subjectId),
      catalogue.className(course.classId),
    ].whereType<String>().join(' · ');

    return Card(
      key: Key('course-${course.id}'),
      child: InkWell(
        borderRadius: BorderRadius.circular(AisRadius.card),
        onTap: () => context.push('/learn/course/${course.id}'),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: AisLayout.touchTarget),
          child: Padding(
            padding: const EdgeInsets.all(AisSpace.loose),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(course.title, style: text.titleSmall),
                      const SizedBox(height: AisSpace.tight / 2),
                      Text(
                        [
                          if (filed.isNotEmpty) filed,
                          l.learnLessons(course.lessonCount),
                        ].join(' · '),
                        style: text.bodySmall?.copyWith(
                          color: t.colorTextMuted,
                        ),
                      ),
                    ],
                  ),
                ),
                if (held) LearnPill(label: l.learnOwned, done: true),
                Icon(Icons.chevron_right, color: t.colorTextFaint),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
