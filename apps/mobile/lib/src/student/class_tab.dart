import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../chat/chat_entry.dart';
import '../home/school_drawer.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/local_first.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'student_models.dart';
import 'student_providers.dart';
import 'student_routes.dart';
import 'student_widgets.dart';

/// The pupil's class: where they sit, who teaches them, their messages, and
/// the ways into the timetable, results and notices.
///
/// Classmates are not listed. A pupil's grant reaches their own record and
/// nobody else's (S3-API-15, `own_record`), and the school's chat rules have
/// no pupil-to-pupil line - so there is no list a pupil may read, and the
/// screen says so rather than leaving a gap to wonder about.
class StudentClassTab extends ConsumerWidget {
  const StudentClassTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final me = ref.watch(studentSelfProvider);
    final pupil = me.value;
    return CosTabPage(
      // A top bar, as the teacher's Class tab has (S4-MOB-37).
      header: CosPageHeader(
        bar: true,
        title: l.navClass,
        subtitle: pupil == null
            ? null
            : [?pupil.classLabel, pupil.branchName].join(' · '),
        leading: const DrawerMenuButton(),
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref
            ..invalidate(studentSelfProvider)
            ..invalidate(studentWeekProvider);
          unawaited(ref.read(syncControllerProvider.notifier).syncNow());
          await ref
              .read(studentSelfProvider.future)
              .then<void>((_) {}, onError: (Object _) {});
        },
        child: ListView(
          key: const Key('student-class'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.zero,
          children: [
            CosContent(
              child: Padding(
                padding: const EdgeInsets.only(
                  top: CosSpace.base,
                  bottom: CosSpace.section,
                ),
                child: me.when(
                  data: (p) => _Class(pupil: p),
                  error: (error, _) => StudentFailurePanel(
                    key: const Key('class-failure'),
                    error: error,
                    feature: l.navClass,
                    errorTitle: l.studentClassError,
                    onRetry: () => ref.invalidate(studentSelfProvider),
                  ),
                  loading: () => const Shimmer(
                    key: Key('state-loading'),
                    child: CosStack(
                      gap: CosSpace.loose,
                      children: [
                        SkeletonInsightCard(visual: false),
                        SkeletonList(rows: 3),
                        SkeletonList(rows: 4),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Class extends ConsumerWidget {
  const _Class({required this.pupil});

  final StudentSelf pupil;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final week = ref.watch(studentWeekProvider);
    final cards = <Widget>[
      // Who and where.
      CosCard(
        key: const Key('class-card'),
        child: Row(
          children: [
            ModuleMark(
              mark: _classMark(pupil),
              hue: CosHue.academics,
              size: 56,
            ),
            const SizedBox(width: CosSpace.base + 2),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    pupil.classLabel ?? l.studentClassUnplaced,
                    style: context.style(CosMobileType.headline),
                  ),
                  Text(
                    pupil.branchName,
                    style: context.style(
                      CosMobileType.body,
                      t.colorTextSecondary,
                    ),
                  ),
                  Text(
                    l.studentClassAdmission(pupil.admissionNo),
                    style: context
                        .style(CosMobileType.caption, t.colorTextMuted)
                        .copyWith(fontFeatures: tabularFigures),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      // Messages: the pupil's teachers and class groups, one tap away.
      const MessagesEntry(),
      ...week.when(
        data: (w) => _week(context, w),
        error: (error, _) => [
          CosSectionHeader(title: l.studentTeachersTitle),
          StudentFailurePanel(
            error: error,
            feature: l.studentTeachersTitle,
            errorTitle: l.studentTimetableError,
            onRetry: () => retryFeed(ref, studentWeekProvider),
            compact: true,
          ),
        ],
        loading: () => [
          const Shimmer(
            key: Key('state-loading'),
            child: CosStack(
              children: [
                SkeletonInsightCard(visual: false),
                SkeletonList(rows: 3),
              ],
            ),
          ),
        ],
      ),
      CosSectionHeader(title: l.studentClassAndSchool),
      CosListGroup(
        key: const Key('class-links'),
        children: [
          CosListRow(
            key: const Key('open-timetable'),
            leading: const ModuleMark(
              icon: Icons.calendar_view_week_rounded,
              hue: CosHue.academics,
            ),
            title: l.studentTimetableTitle,
            subtitle: l.studentRowTimetable,
            onTap: () => context.push(studentTimetablePath),
          ),
          CosListRow(
            key: const Key('open-results'),
            leading: const ModuleMark(
              icon: Icons.insights_rounded,
              hue: CosHue.exams,
            ),
            title: l.studentResultsTitle,
            subtitle: l.studentRowResults,
            onTap: () => context.push(studentResultsPath),
          ),
          CosListRow(
            key: const Key('open-library'),
            leading: const ModuleMark(
              icon: Icons.local_library_rounded,
              hue: CosHue.academics,
            ),
            title: l.booksTitle,
            subtitle: l.booksRowSub,
            onTap: () => context.push(studentLibraryPath),
          ),
          CosListRow(
            key: const Key('open-notices'),
            leading: const ModuleMark(
              icon: Icons.campaign_rounded,
              hue: CosHue.operations,
            ),
            title: l.studentNoticesTitle,
            subtitle: l.studentRowNotices,
            onTap: () => context.push(studentNoticesPath),
          ),
        ],
      ),
      InlineNotice(
        key: const Key('classmates-note'),
        message: l.studentClassmatesNote,
        tone: CosTone.info,
      ),
    ];
    return CosStack(
      gap: CosSpace.loose,
      children: [
        for (var i = 0; i < cards.length; i++)
          Appear(index: i, child: cards[i]),
      ],
    );
  }

  List<Widget> _week(BuildContext context, StudentWeek week) {
    final l = AppLocalizations.of(context);
    final teachers = week.teachers;
    final load = week.subjectLoad;
    return [
      if (load.isNotEmpty)
        InsightCard(
          key: const Key('class-insight'),
          label: l.studentClassInsightLabel,
          icon: Icons.groups_rounded,
          hue: CosHue.academics,
          sentence: l.studentClassWeek(
            l.studentSubjectsCount(load.length),
            l.studentTeachersCount(teachers.length),
          ),
          support: [
            l.studentLessonsAWeek(week.lessons.length),
            l.studentMostOften(load.first.subject, load.first.lessons),
          ].join(' · '),
          visual: load.length < 2
              ? null
              : MiniBarChart(
                  values: [for (final s in load) s.lessons.toDouble()],
                  labels: [for (final s in load) markOf(s.subject)],
                  highlight: 0,
                  height: 56,
                  semanticLabel: [
                    for (final s in load)
                      l.studentSubjectLoad(s.subject, s.lessons),
                  ].join(', '),
                ),
          placement: InsightVisualPlacement.below,
        ),
      CosSectionHeader(title: l.studentTeachersTitle),
      if (teachers.isEmpty)
        StatePanel(
          state: ScreenState.empty,
          title: l.studentTeachersEmpty,
          compact: true,
        )
      else
        CosListGroup(
          key: const Key('teachers'),
          children: [
            for (final teacher in teachers)
              CosListRow(
                leading: CosAvatar(name: teacher.name),
                title: teacher.name,
                subtitle: teacher.subjects.join(', '),
              ),
          ],
        ),
    ];
  }

  /// "10A" for Grade 10, section A: the class's own number and the section,
  /// or two letters of its name when it has no number.
  static String _classMark(StudentSelf p) {
    final number = RegExp(r'\d+').firstMatch(p.className ?? '')?.group(0);
    final section = p.sectionName ?? '';
    if (number != null) {
      final mark = '$number${section.characters.take(1)}';
      return mark.characters.take(3).toString();
    }
    return markOf(p.className ?? p.fullName);
  }
}
