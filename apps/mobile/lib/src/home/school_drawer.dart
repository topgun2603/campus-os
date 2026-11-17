import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/auth/my_access.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/language_picker.dart';
import 'package:campus_os_mobile_core/locale.dart';
import 'package:campus_os_mobile_core/parent/children.dart';
import 'package:campus_os_mobile_core/push/notification_settings_screen.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart' hide CosBrand;
import 'package:campus_os_mobile_core/ui/kit.dart';
import '../parent/parent_routes.dart';
import '../student/student_routes.dart';
import '../teacher/exam_marks.dart' show examMarksModules;
import '../teacher/exam_marks_screens.dart' show markingPath;
import '../teacher/teacher_routes.dart';
import 'home_parts.dart';
import 'school_tabs.dart';

/// The menu button of a home header: opens the side panel (S4-MOB-34).
class DrawerMenuButton extends StatelessWidget {
  const DrawerMenuButton({super.key});

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return CosIconButton(
      key: const Key('drawer-menu'),
      icon: Icons.menu_rounded,
      tooltip: l.drawerMenu,
      onInk: true,
      onPressed: CosShellScope.maybeOf(context)?.openMenu,
    );
  }
}

/// A screen the panel offers that is not one of the tabs.
class _Extra {
  const _Extra(this.id, this.icon, this.label, this.path);
  final String id;
  final IconData icon;
  final String label;
  final String path;
}

/// The side panel of the three school apps (S4-MOB-34, owner 2026-11-15:
/// "like the Learn app drawer"): who is signed in and which school, every
/// screen they can reach, the language, and signing out.
///
/// The rows are the shell's own tabs - the same list the bottom bar shows,
/// so a tab the school does not hold is not here either - then the screens
/// that exist but sit behind a card on a home. The look is the flavour's:
/// its header gradient and tokens, never a colour of its own.
class SchoolDrawer extends ConsumerWidget {
  const SchoolDrawer({
    super.key,
    required this.flavor,
    required this.destinations,
  });

  final Flavor flavor;

  /// The tabs the shell shows (visibleTabs, with badges).
  final List<CosDestination> destinations;

  List<_Extra> _extras(
    AppLocalizations l,
    Set<String>? held,
    String? childId,
  ) => switch (flavor) {
    Flavor.parent => [
      if (holds(held, ParentCardModules.attendance))
        _Extra(
          'attendance',
          Icons.fact_check_outlined,
          l.parentAttendanceTitle,
          ParentPaths.attendance,
        ),
      if (holds(held, ParentCardModules.results))
        _Extra(
          'results',
          Icons.workspace_premium_outlined,
          l.parentResultsTitle,
          ParentPaths.results,
        ),
      _Extra(
        'notices',
        Icons.campaign_outlined,
        l.parentNoticesTitle,
        ParentPaths.notices,
      ),
      if (childId != null)
        _Extra(
          'kit',
          Icons.menu_book_outlined,
          l.kitTitle,
          ParentPaths.childKit(childId),
        ),
    ],
    Flavor.student => [
      _Extra(
        'timetable',
        Icons.calendar_month_outlined,
        l.studentTimetableTitle,
        studentTimetablePath,
      ),
      if (holds(held, ParentCardModules.results))
        _Extra(
          'results',
          Icons.workspace_premium_outlined,
          l.studentResultsTitle,
          studentResultsPath,
        ),
      _Extra(
        'notices',
        Icons.campaign_outlined,
        l.studentNoticesTitle,
        studentNoticesPath,
      ),
    ],
    Flavor.teacher => [
      // Exam marks (S4-MOB-40), for a teacher the school lets enter them.
      if (holds(held, examMarksModules))
        _Extra(
          'exam-marks',
          Icons.grading_outlined,
          l.examMarksTitle,
          markingPath,
        ),
      _Extra(
        'my-items',
        Icons.inventory_2_outlined,
        l.kitMineTitle,
        myItemsPath,
      ),
    ],
    Flavor.learn => const [],
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final access = ref.watch(myAccessProvider).value;
    final held = ref.watch(heldModulesProvider);
    final childId = flavor == Flavor.parent
        ? ref.watch(selectedChildProvider).value?.id
        : null;
    final scope = CosShellScope.maybeOf(context);
    final top = MediaQuery.paddingOf(context).top;
    final bottom = MediaQuery.paddingOf(context).bottom;
    final gradient = CosBrand.gradientOf(context);

    // The router is taken before the drawer closes: its own context goes
    // with it, and a push from there would be lost.
    final router = GoRouter.of(context);
    void go(String path) {
      Navigator.of(context).pop();
      router.push(path);
    }

    final name = access?.userName ?? flavor.title;
    final school = access?.schoolName;

    return Drawer(
      key: const Key('school-drawer'),
      backgroundColor: t.colorSurfaceCard,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // The head: the flavour's ink, the mark, who and where.
          Container(
            key: const Key('drawer-head'),
            padding: EdgeInsets.fromLTRB(
              CosSpace.loose,
              top + CosSpace.loose,
              CosSpace.loose,
              CosSpace.loose,
            ),
            decoration: BoxDecoration(
              color: t.colorSurfaceInk,
              gradient: gradient == null
                  ? null
                  : LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: gradient,
                    ),
            ),
            child: Row(
              children: [
                const AppMark(size: 48, onInk: true),
                const SizedBox(width: CosSpace.base),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        name,
                        key: const Key('drawer-name'),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: context.style(
                          CosMobileType.title,
                          t.colorTextOnInk,
                        ),
                      ),
                      if (school != null)
                        Text(
                          school,
                          key: const Key('drawer-school'),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: CosMobileType.caption.copyWith(
                            color: t.colorTextOnInkSoft,
                          ),
                        ),
                      Text(
                        flavor.title,
                        style: CosMobileType.caption.copyWith(
                          color: t.colorTextOnInkSoft,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(CosSpace.base),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final d in destinations)
                    _DrawerRow(
                      key: Key('drawer-${d.id}'),
                      icon: scope?.current == d.id ? d.selectedIcon : d.icon,
                      label: d.id == 'attendance'
                          ? l.parentAttendanceTitle
                          : d.label,
                      selected: scope?.current == d.id,
                      badge: d.badge,
                      onTap: () {
                        Navigator.of(context).pop();
                        scope?.select(d.id);
                      },
                    ),
                  for (final e in _extras(l, held, childId))
                    _DrawerRow(
                      key: Key('drawer-${e.id}'),
                      icon: e.icon,
                      label: e.label,
                      onTap: () => go(e.path),
                    ),
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      vertical: CosSpace.tight,
                    ),
                    child: Divider(height: 1, color: t.colorBorderHairline),
                  ),
                  _DrawerRow(
                    key: const Key('drawer-notifications'),
                    icon: Icons.notifications_none_rounded,
                    label: l.accountNotifications,
                    onTap: () => go(notificationSettingsPath),
                  ),
                  // The choice of English, Tamil and Hindi, as the account
                  // menu opens it.
                  _DrawerRow(
                    key: const Key('drawer-language'),
                    icon: Icons.translate_rounded,
                    label:
                        '${l.youLanguage} · '
                        '${languageName(Localizations.localeOf(context).languageCode)}',
                    onTap: () => pickLanguage(context, ref),
                  ),
                ],
              ),
            ),
          ),
          Padding(
            padding: EdgeInsets.fromLTRB(
              CosSpace.base,
              0,
              CosSpace.base,
              bottom + CosSpace.base,
            ),
            child: _DrawerRow(
              key: const Key('drawer-sign-out'),
              icon: Icons.logout_rounded,
              label: l.signOut,
              danger: true,
              // The same path as the account menu, so unsent work is asked
              // about first. The drawer stays under the question.
              onTap: () => signOutChecked(context, ref),
            ),
          ),
        ],
      ),
    );
  }
}

class _DrawerRow extends StatelessWidget {
  const _DrawerRow({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.selected = false,
    this.danger = false,
    this.badge,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final bool danger;
  final int? badge;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final ink = danger
        ? t.pillHighRiskInk
        : selected
        ? t.pillSelectedInk
        : t.colorTextPrimary;
    return Semantics(
      button: true,
      selected: selected,
      label: label,
      excludeSemantics: true,
      child: Pressable(
        button: false,
        onTap: onTap,
        borderRadius: BorderRadius.circular(CosRadius.inner),
        decoration: BoxDecoration(
          color: selected ? t.pillSelectedBg : Colors.transparent,
          borderRadius: BorderRadius.circular(CosRadius.inner),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            minHeight: CosMobileLayout.touchTarget,
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: CosSpace.base,
              vertical: CosSpace.tight,
            ),
            child: Row(
              children: [
                Icon(icon, size: 24, color: ink),
                const SizedBox(width: CosSpace.base),
                Expanded(
                  child: Text(
                    label,
                    style: context
                        .scripted(CosMobileType.body)
                        .copyWith(
                          color: ink,
                          fontWeight: selected
                              ? FontWeight.w700
                              : FontWeight.w500,
                        ),
                  ),
                ),
                if (badge != null && badge! > 0) CountBadge(count: badge!),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
