import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../chat/chat_controller.dart';
import '../chat/chat_list_screen.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import '../learn/learn_tabs.dart';
import '../parent/parent_tabs.dart';
import '../student/class_tab.dart';
import '../student/today_tab.dart';
import '../teacher/teacher_shell.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'home_parts.dart';
import 'school_drawer.dart';
import 'school_tabs.dart';

/// The three apps' homes, on the kit's shell: an ink header, insight cards
/// on the paper, and the flavour's five tabs.
///
/// What is real today is real here - the parent's children and the
/// switcher, and each learner's courses (S3-MOB-12). Every other tab and
/// card names the item that builds it rather than inventing numbers: the
/// full homes are S3-MOB-06 (parent), S3-MOB-07 (student: Today and Class,
/// in lib/src/student/) and S3-MOB-08 (teacher).
class ParentHome extends StatelessWidget {
  const ParentHome({super.key});

  @override
  Widget build(BuildContext context) => const _FlavorShell(
    flavor: Flavor.parent,
    home: ParentHomeTab(),
    tabs: parentTabs,
  );
}

class StudentHome extends StatelessWidget {
  const StudentHome({super.key});

  @override
  Widget build(BuildContext context) =>
      const _FlavorShell(flavor: Flavor.student, home: StudentTodayTab());
}

class TeacherHome extends StatelessWidget {
  const TeacherHome({super.key});

  @override
  Widget build(BuildContext context) => const TeacherShell();
}

class _FlavorShell extends ConsumerWidget {
  const _FlavorShell({
    required this.flavor,
    required this.home,
    this.tabs = const {},
  });

  final Flavor flavor;
  final Widget home;

  /// A flavour's own tabs, by destination id, ahead of the shared ones.
  final Map<String, Widget> tabs;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    // The unread count rides on whichever tab Messages lives in: its own
    // (parent) or Class (student).
    final unread = ref.watch(
      chatControllerProvider.select((c) => c.unreadTotal),
    );
    // Only the tabs of what the school holds (S4-MOB-13): a Transport-only
    // parent sees Home and Bus.
    final shown = visibleTabs(
      flavor,
      destinationsFor(flavor, l),
      ref.watch(heldModulesProvider),
    );
    final destinations = [
      for (final d in shown)
        (d.id == 'messages' || d.id == 'class') && unread > 0
            ? d.withBadge(unread)
            : d,
    ];
    return CosTabScaffold(
      // A new set of tabs is a new scaffold, so the selected index never
      // points past the end of a shorter list.
      key: ValueKey(shown.map((d) => d.id).join('|')),
      destinations: destinations,
      drawer: SchoolDrawer(flavor: flavor, destinations: destinations),
      builder: (context, d) => switch (d.id) {
        'home' => home,
        'messages' => ChatsTab(flavor: flavor),
        final id when tabs.containsKey(id) => tabs[id]!,
        'class' when flavor == Flavor.student => const StudentClassTab(),
        _ =>
          learnTabFor(flavor, d.id) ??
              ComingTab(flavor: flavor, destination: d),
      },
    );
  }
}
