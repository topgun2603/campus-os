import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import '../exams/date_sheet.dart';
import '../parent/parent_parts.dart' show StaleBanner;
import 'exam_marks.dart';

/// The teacher's exam timetable (S4-MOB-41, owner 2026-11-19: Unit Test 1
/// 2024-25 is published, show its details in the teacher app): the published
/// papers of the subjects and sections this teacher teaches, by day, with time,
/// length and maximum. It is the marking list read as a timetable - the same
/// answer, so it is kept on the phone and shown with its age offline.
const examTimetablePath = '/teacher/exams';

/// The marking list as timetables, one per exam, newest exam first. A paper
/// with no day is not on a timetable.
///
/// By the exam's name, not its id: a plan gives each class its own exam of
/// the same name, and a teacher of Std 11 and Std 12 is sitting one Unit Test,
/// not two.
List<ExamTimetable> teacherTimetables(List<MarkingPaper> papers) {
  final byExam = <String, List<MarkingPaper>>{};
  for (final p in papers) {
    if (p.sitsOn == null) continue;
    (byExam[p.examName] ??= []).add(p);
  }
  final exams = [
    for (final papers in byExam.values)
      () {
        final days = papers.map((p) => p.sitsOn!).toList()..sort();
        return ExamTimetable(
          examId: papers.first.examId,
          examName: papers.first.examName,
          startsOn: days.first,
          endsOn: days.last,
          sittings: [
            for (final p in papers)
              Sitting(
                id: p.paperId,
                subjectName: p.subjectName,
                detail: p.classLabel,
                sitsOn: p.sitsOn!,
                startsAt: p.startsAt,
                durationMinutes: p.durationMinutes,
                totalMarks: p.totalMarks,
              ),
          ],
        );
      }(),
  ]..sort((a, b) => b.startsOn.compareTo(a.startsOn));
  return exams;
}

/// Today's card: the newest exam's window and how many papers are this
/// teacher's. Only drawn when there is a timetable.
class ExamTimetableCard extends StatelessWidget {
  const ExamTimetableCard({super.key, required this.exam});

  final ExamTimetable exam;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return InsightCard(
      key: const Key('insight-exam-timetable'),
      label: l.dateSheetCardLabel,
      icon: Icons.event_note_rounded,
      hue: CosHue.exams,
      sentence: l.dateSheetCardSentence(
        exam.examName,
        sheetShortDay(context, exam.startsOn),
        sheetShortDay(context, exam.endsOn),
      ),
      support: l.dateSheetYouTeach(exam.sittings.length),
      action: l.dateSheetOpen,
      onTap: () => context.push(examTimetablePath),
    );
  }
}

/// Five states, as the marking list has them: skeleton, empty, the phone's
/// copy offline, error, and no-permission.
class ExamTimetableScreen extends ConsumerWidget {
  const ExamTimetableScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(myMarkingProvider);
    final notifier = ref.read(myMarkingProvider.notifier);
    final fetched = state.value;

    final List<Widget> content;
    if (fetched == null) {
      content = [
        if (state.error case final ParentFailure failure)
          failurePanel(context, failure, forbidden: l.examMarksNotShared, onRetry: notifier.refresh)
        else if (state.hasError)
          failurePanel(context, const ParentFailure(ParentFailureKind.server), onRetry: notifier.refresh)
        else
          const Shimmer(
            key: Key('state-loading'),
            child: CosStack(gap: CosSpace.loose, children: [SkeletonList(rows: 3), SkeletonList(rows: 3)]),
          ),
      ];
    } else {
      final exams = teacherTimetables(fetched.value);
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        if (exams.isEmpty)
          StatePanel(
            state: ScreenState.empty,
            title: l.dateSheetNoneTitle,
            message: l.dateSheetTeacherNoneBody,
          )
        else
          for (final exam in exams) ExamTimetableView(exam: exam),
      ];
    }

    return Scaffold(
      appBar: CosAppBar(title: l.dateSheetTitle),
      body: RefreshIndicator(
        onRefresh: notifier.refresh,
        child: ListView(
          key: const Key('exam-timetable'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.only(
            top: CosSpace.loose,
            bottom: CosSpace.section + MediaQuery.viewPaddingOf(context).bottom,
          ),
          children: [
            CosContent(child: CosStack(gap: CosSpace.loose, children: content)),
          ],
        ),
      ),
    );
  }
}

final List<RouteBase> examTimetableRoutes = [
  GoRoute(path: examTimetablePath, builder: (context, state) => const ExamTimetableScreen()),
];
