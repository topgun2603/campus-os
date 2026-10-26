import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import '../ui/kit.dart';
import 'student_gateway.dart';
import 'student_models.dart';
import 'student_providers.dart';
import 'student_routes.dart';
import 'student_widgets.dart';

/// The pupil's class: where they sit, who teaches them, and the ways into the
/// timetable, results and notices.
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
    return RefreshIndicator(
      onRefresh: () async {
        ref
          ..invalidate(studentSelfProvider)
          ..invalidate(studentWeekProvider);
        await ref
            .read(studentSelfProvider.future)
            .then<void>((_) {}, onError: (Object _) {});
      },
      child: ListView(
        key: const Key('student-class'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.zero,
        children: [
          AisPageHeader(
            title: l.navClass,
            subtitle: pupil == null
                ? null
                : [?pupil.classLabel, pupil.branchName].join(' · '),
          ),
          AisContent(
            child: Padding(
              padding: const EdgeInsets.only(bottom: AisSpace.section),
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
                  child: AisStack(
                    gap: AisSpace.loose,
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
      AisCard(
        key: const Key('class-card'),
        child: Row(
          children: [
            ModuleMark(
              mark: _classMark(pupil),
              hue: AisHue.academics,
              size: 56,
            ),
            const SizedBox(width: AisSpace.base + 2),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    pupil.classLabel ?? l.studentClassUnplaced,
                    style: context.style(AisMobileType.headline),
                  ),
                  Text(
                    pupil.branchName,
                    style: context.style(
                      AisMobileType.body,
                      t.colorTextSecondary,
                    ),
                  ),
                  Text(
                    l.studentClassAdmission(pupil.admissionNo),
                    style: context
                        .style(AisMobileType.caption, t.colorTextMuted)
                        .copyWith(fontFeatures: tabularFigures),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      ...week.when(
        data: (w) => _week(context, w),
        error: (error, _) => [
          AisSectionHeader(title: l.studentTeachersTitle),
          StudentFailurePanel(
            error: error,
            feature: l.studentTeachersTitle,
            errorTitle: l.studentTimetableError,
            onRetry: () => ref.invalidate(studentWeekProvider),
            compact: true,
          ),
        ],
        loading: () => [
          const Shimmer(
            key: Key('state-loading'),
            child: AisStack(
              children: [
                SkeletonInsightCard(visual: false),
                SkeletonList(rows: 3),
              ],
            ),
          ),
        ],
      ),
      AisSectionHeader(title: l.studentClassAndSchool),
      AisListGroup(
        key: const Key('class-links'),
        children: [
          AisListRow(
            key: const Key('open-timetable'),
            leading: const ModuleMark(
              icon: Icons.calendar_view_week_rounded,
              hue: AisHue.academics,
            ),
            title: l.studentTimetableTitle,
            subtitle: l.studentRowTimetable,
            onTap: () => context.push(studentTimetablePath),
          ),
          AisListRow(
            key: const Key('open-results'),
            leading: const ModuleMark(
              icon: Icons.insights_rounded,
              hue: AisHue.exams,
            ),
            title: l.studentResultsTitle,
            subtitle: l.studentRowResults,
            onTap: () => context.push(studentResultsPath),
          ),
          AisListRow(
            key: const Key('open-notices'),
            leading: const ModuleMark(
              icon: Icons.campaign_rounded,
              hue: AisHue.operations,
            ),
            title: l.studentNoticesTitle,
            subtitle: l.studentRowNotices,
            onTap: () => context.push(studentNoticesPath),
          ),
          // Present and disabled, saying why, until Messages lands.
          AisListRow(
            key: const Key('class-chat'),
            enabled: false,
            leading: const ModuleMark(
              icon: Icons.forum_rounded,
              hue: AisHue.finance,
            ),
            title: l.studentRowChat,
            subtitle: kDebugMode
                ? l.studentRowChatComingItem(StudentSources.chat)
                : l.studentRowChatComing,
          ),
        ],
      ),
      InlineNotice(
        key: const Key('classmates-note'),
        message: l.studentClassmatesNote,
        tone: AisTone.info,
      ),
    ];
    return AisStack(
      gap: AisSpace.loose,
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
          hue: AisHue.academics,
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
      AisSectionHeader(title: l.studentTeachersTitle),
      if (teachers.isEmpty)
        StatePanel(
          state: ScreenState.empty,
          title: l.studentTeachersEmpty,
          compact: true,
        )
      else
        AisListGroup(
          key: const Key('teachers'),
          children: [
            for (final teacher in teachers)
              AisListRow(
                leading: AisAvatar(name: teacher.name),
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
