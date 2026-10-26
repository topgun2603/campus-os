import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../learn/my_courses_card.dart';
import '../learn/store_screen.dart';
import '../parent/child_switcher.dart';
import '../parent/children.dart';
import '../theme/ais_tokens.dart';
import '../ui/kit.dart';
import 'home_parts.dart';

/// The three apps' homes, on the kit's shell: an ink header, insight cards
/// on the paper, and the flavour's five tabs.
///
/// What is real today is real here - the parent's children and the
/// switcher, and each learner's courses (S3-MOB-12). Every other tab and
/// card names the item that builds it rather than inventing numbers: the
/// full homes are S3-MOB-06 (parent), S3-MOB-07 (student) and S3-MOB-08
/// (teacher).
class ParentHome extends StatelessWidget {
  const ParentHome({super.key});

  @override
  Widget build(BuildContext context) =>
      const _FlavorShell(flavor: Flavor.parent, home: _ParentHomeTab());
}

class StudentHome extends StatelessWidget {
  const StudentHome({super.key});

  @override
  Widget build(BuildContext context) =>
      const _FlavorShell(flavor: Flavor.student, home: _LearnerHomeTab());
}

class TeacherHome extends StatelessWidget {
  const TeacherHome({super.key});

  @override
  Widget build(BuildContext context) =>
      const _FlavorShell(flavor: Flavor.teacher, home: _TeacherHomeTab());
}

class _FlavorShell extends StatelessWidget {
  const _FlavorShell({required this.flavor, required this.home});

  final Flavor flavor;
  final Widget home;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AisTabScaffold(
      destinations: destinationsFor(flavor, l),
      builder: (context, d) => switch (d.id) {
        'home' => home,
        'learn' => StoreScreen(flavor: flavor, embedded: true),
        _ => ComingTab(flavor: flavor, destination: d),
      },
    );
  }
}

/// The scroll every home shares: the header to the edges, then the cards in
/// the content column, arriving one after another.
class _HomeScroll extends StatelessWidget {
  const _HomeScroll({required this.header, required this.cards});

  final Widget header;
  final List<Widget> cards;

  @override
  Widget build(BuildContext context) => ListView(
    padding: EdgeInsets.zero,
    children: [
      header,
      AisContent(
        child: Padding(
          padding: const EdgeInsets.only(
            top: AisSpace.loose,
            bottom: AisSpace.section,
          ),
          child: AisStack(
            gap: AisSpace.loose,
            children: [
              for (var i = 0; i < cards.length; i++)
                Appear(index: i, child: cards[i]),
            ],
          ),
        ),
      ),
    ],
  );
}

class _ParentHomeTab extends ConsumerWidget {
  const _ParentHomeTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final selected = ref.watch(selectedChildProvider);
    final showing = selected.value != null;
    return _HomeScroll(
      header: const ParentHeader(),
      cards: [
        if (!showing && !selected.isLoading) const ParentChildState(),
        HomeShortcuts(destinations: destinationsFor(Flavor.parent, l)),
        if (showing) const MyCoursesCard(flavor: Flavor.parent),
      ],
    );
  }
}

class _LearnerHomeTab extends StatelessWidget {
  const _LearnerHomeTab();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return _HomeScroll(
      header: AisHomeHeader(
        brand: Flavor.student.title,
        title: greeting(l),
        subtitle: l.taglineStudent,
        actions: const [AccountMenu()],
      ),
      cards: [
        HomeShortcuts(destinations: destinationsFor(Flavor.student, l)),
        const MyCoursesCard(flavor: Flavor.student),
      ],
    );
  }
}

class _TeacherHomeTab extends StatelessWidget {
  const _TeacherHomeTab();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return _HomeScroll(
      header: AisHomeHeader(
        brand: Flavor.teacher.title,
        title: greeting(l),
        subtitle: l.taglineTeacher,
        actions: const [AccountMenu()],
      ),
      cards: [
        HomeShortcuts(destinations: destinationsFor(Flavor.teacher, l)),
        AisSectionHeader(title: l.homeTodayTitle),
        ComingSoon(feature: l.homeTodayTitle, item: 'S3-MOB-08'),
      ],
    );
  }
}
