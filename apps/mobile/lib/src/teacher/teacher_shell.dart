import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../flavor.dart';
import '../home/home_parts.dart';
import '../l10n/app_localizations.dart';
import '../ui/kit.dart';
import '../learn/learn_tabs.dart';
import 'attendance_tab.dart';
import 'class_tab.dart';
import 'teacher_data.dart';
import 'today_tab.dart';

/// The teacher app: Today, Attendance and Class are this item's (S3-MOB-08);
/// Homework and Library are the learning screens' (S3-MOB-17), drawn by
/// learnTabFor.
///
/// The Attendance tab carries a badge while a mark needs the teacher - not
/// sent, or kept differently by the school - so it is not missed.
class TeacherShell extends ConsumerWidget {
  const TeacherShell({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final queued = ref.watch(queuedMarksProvider).value ?? const [];
    final attention = queued.where((q) => !q.waiting).length;
    final destinations = [
      for (final d in destinationsFor(Flavor.teacher, l))
        d.id == 'attendance' && attention > 0
            ? AisDestination(
                id: d.id,
                label: d.label,
                icon: d.icon,
                selectedIcon: d.selectedIcon,
                badge: attention,
              )
            : d,
    ];
    return AisTabScaffold(
      destinations: destinations,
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
