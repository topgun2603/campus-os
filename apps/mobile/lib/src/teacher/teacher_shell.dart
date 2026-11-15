import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../chat/chat_controller.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import '../home/home_parts.dart';
import '../home/school_tabs.dart';
import '../crew/crew_controller.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import '../learn/learn_tabs.dart';
import '../home/school_drawer.dart';
import 'attendance_tab.dart';
import 'class_tab.dart';
import 'teacher_data.dart';
import 'today_tab.dart';

/// The teacher app: Today, Attendance and Class are this item's (S3-MOB-08);
/// Homework and Library are the learning screens' (S3-MOB-17), drawn by
/// learnTabFor.
///
/// The Attendance tab carries a badge while a mark needs the teacher - not
/// sent, or kept differently by the school - so it is not missed; the Class
/// tab carries the unread messages it leads to.
class TeacherShell extends ConsumerWidget {
  const TeacherShell({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    // A trip left running when the app was closed carries on sharing from
    // here (S4-MOB-14): the controller reads it back as it starts.
    ref.watch(crewControllerProvider.select((c) => c.loaded));
    final queued = ref.watch(queuedMarksProvider).value ?? const [];
    final attention = queued.where((q) => !q.waiting).length;
    // Messages live in Class: its tab carries the unread count.
    final unread = ref.watch(
      chatControllerProvider.select((c) => c.unreadTotal),
    );
    final destinations = [
      // Only the tabs of what the school holds (S4-MOB-13).
      for (final d in visibleTabs(
        Flavor.teacher,
        destinationsFor(Flavor.teacher, l),
        ref.watch(heldModulesProvider),
      ))
        switch (d.id) {
          'attendance' when attention > 0 => d.withBadge(attention),
          'class' when unread > 0 => d.withBadge(unread),
          _ => d,
        },
    ];
    return CosTabScaffold(
      key: ValueKey(destinations.map((d) => d.id).join('|')),
      destinations: destinations,
      drawer: SchoolDrawer(flavor: Flavor.teacher, destinations: destinations),
      builder: (context, d) => switch (d.id) {
        'home' => const TodayTab(),
        'attendance' => const AttendanceTab(),
        'class' => const ClassTab(),
        _ =>
          learnTabFor(Flavor.teacher, d.id) ??
              ComingTab(flavor: Flavor.teacher, destination: d),
      },
    );
  }
}
