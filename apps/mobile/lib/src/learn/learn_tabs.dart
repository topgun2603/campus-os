import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/learn/courses_view.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_providers.dart';
import 'doubts/doubts_view.dart';
import 'doubts/groups_view.dart';
import 'homework/student_homework_tab.dart';
import 'homework/teacher_homework_tab.dart';
import 'package:campus_os_mobile_core/learn/learn_parts.dart';
import 'package:campus_os_mobile_core/learn/learner.dart';
import 'package:campus_os_mobile_core/learn/library/library_providers.dart';
import 'package:campus_os_mobile_core/learn/library/library_view.dart';
import 'parent_learn_tab.dart';
import 'practice/practice_tab.dart';
import '../home/school_drawer.dart';

/// The tab S3-MOB-17 draws for [id] in [flavor]'s shell, or null for a tab
/// that is somebody else's:
///
/// | App | Tabs |
/// | --- | --- |
/// | Student | Homework, Practice, Learn |
/// | Teacher | Homework, Library |
/// | Parent | Learn |
Widget? learnTabFor(Flavor flavor, String id) => switch ((flavor, id)) {
  (Flavor.student, 'homework') => const StudentHomeworkTab(),
  (Flavor.student, 'practice') => const PracticeTab(),
  (Flavor.student, 'learn') => const StudentLearnTab(),
  (Flavor.teacher, 'homework') => const TeacherHomeworkTab(),
  (Flavor.teacher, 'library') => const TeacherLibraryTab(),
  (Flavor.parent, 'learn') => const ParentLearnTab(),
  _ => null,
};

/// The student's Learn tab: the class library, their courses, their doubts
/// and their study groups, one tap apart.
class StudentLearnTab extends ConsumerStatefulWidget {
  const StudentLearnTab({super.key});

  @override
  ConsumerState<StudentLearnTab> createState() => _StudentLearnTabState();
}

class _StudentLearnTabState extends ConsumerState<StudentLearnTab> {
  String _segment = 'library';

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final learner = ref.watch(learnerProvider(Flavor.student));
    final unread =
        ref
            .watch(learnChannelsProvider)
            .value
            ?.fold<int>(0, (n, c) => n + c.unread) ??
        0;
    return _TabFrame(
      title: l.navLearn,
      subtitle: l.learnStudentSubtitle,
      onRefresh: () {
        unawaited(ref.read(syncControllerProvider.notifier).syncNow());
        ref
          ..invalidate(libraryProvider)
          ..invalidate(learnChannelsProvider)
          ..invalidate(learnSelfProvider);
      },
      segments: LearnSegments(
        segments: [
          LearnSegment('library', l.learnLibTitle, Icons.local_library_rounded),
          LearnSegment('courses', l.learnCoursesTab, Icons.school_rounded),
          LearnSegment('doubts', l.learnDoubtsTab, Icons.help_outline_rounded),
          LearnSegment(
            'groups',
            l.learnGroupsTab,
            Icons.groups_rounded,
            badge: unread,
          ),
        ],
        selected: _segment,
        onSelect: (s) => setState(() => _segment = s),
      ),
      child: switch (_segment) {
        'courses' => LearnAsync<LearnerRef?>(
          value: learner,
          errorTitle: l.learnCoursesErrorTitle,
          onRetry: () => ref.invalidate(learnSelfProvider),
          loading: const SkeletonInsightCard(),
          data: (who) => who == null
              ? StatePanel(
                  state: ScreenState.noPermission,
                  title: l.learnNoStudentTitle,
                  message: l.learnNoStudentBody,
                )
              : ChildCoursesView(
                  studentId: who.studentId,
                  name: who.firstName,
                  self: true,
                ),
        ),
        'doubts' => const DoubtsView(staff: false),
        'groups' => const GroupsView(staff: false),
        _ => const LibraryView(),
      },
    );
  }
}

/// The teacher's Library tab: the library (their own uploads' review state
/// included), the doubts waiting for an answer, and the groups they
/// moderate or could take on.
class TeacherLibraryTab extends ConsumerStatefulWidget {
  const TeacherLibraryTab({super.key});

  @override
  ConsumerState<TeacherLibraryTab> createState() => _TeacherLibraryTabState();
}

class _TeacherLibraryTabState extends ConsumerState<TeacherLibraryTab> {
  String _segment = 'library';

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final open = ref.watch(openDoubtsProvider).value ?? 0;
    final waiting = ref.watch(awaitingGroupsProvider).value?.length ?? 0;
    return _TabFrame(
      title: l.navLibrary,
      subtitle: l.learnTeacherLibrarySubtitle,
      onRefresh: () {
        unawaited(ref.read(syncControllerProvider.notifier).syncNow());
        ref
          ..invalidate(libraryProvider)
          ..invalidate(learnChannelsProvider)
          ..invalidate(awaitingGroupsProvider);
      },
      segments: LearnSegments(
        segments: [
          LearnSegment('library', l.learnLibTitle, Icons.local_library_rounded),
          LearnSegment(
            'doubts',
            l.learnDoubtsTab,
            Icons.help_outline_rounded,
            badge: open,
          ),
          LearnSegment(
            'groups',
            l.learnGroupsTab,
            Icons.groups_rounded,
            badge: waiting,
          ),
        ],
        selected: _segment,
        onSelect: (s) => setState(() => _segment = s),
      ),
      child: switch (_segment) {
        'doubts' => const DoubtsView(staff: true),
        'groups' => const GroupsView(staff: true),
        _ => const LibraryView(),
      },
    );
  }
}

/// A tab's page: its header, its sections, and what the selected one shows -
/// one scroll, pulled to refresh.
class _TabFrame extends StatelessWidget {
  const _TabFrame({
    required this.title,
    required this.subtitle,
    required this.segments,
    required this.child,
    required this.onRefresh,
  });

  final String title;
  final String subtitle;
  final Widget segments;
  final Widget child;
  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context) => CosTabPage(
    header: CosPageHeader(
      // A top bar in the app's colour (owner, 2026-11-19).
      bar: true,
      leading: const DrawerMenuButton(),
      title: title,
      subtitle: subtitle,
    ),
    body: RefreshIndicator(
      onRefresh: () async => onRefresh(),
      child: ListView(
        padding: EdgeInsets.zero,
        children: [
          CosContent(
            child: Padding(
              padding: const EdgeInsets.only(bottom: CosSpace.section),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  segments,
                  const SizedBox(height: CosSpace.base),
                  child,
                ],
              ),
            ),
          ),
        ],
      ),
    ),
  );
}
