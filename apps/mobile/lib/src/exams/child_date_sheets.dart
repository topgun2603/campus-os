import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import '../parent/parent_parts.dart' show StaleBanner;
import '../parent/parent_providers.dart' show Fetched, SnapshotNotifier;
import 'date_sheet.dart';

/// A child's published date sheets in the parent and student apps (S4-MOB-42,
/// owner 2026-11-19: Unit Test 1 2024-25 is published, show it to families),
/// from `GET /v1/exams/date-sheets` - the papers signed off and given a day,
/// only the subjects the child sits.
///
/// Not in the change feed, so the last answer is kept through a failed
/// refresh within the session and shown with its age, as fees are.
abstract interface class DateSheetGateway {
  /// The child's exams, newest first, each with its papers.
  Future<List<ExamTimetable>> childDateSheets(String studentId);
}

class ApiDateSheetGateway implements DateSheetGateway {
  ApiDateSheetGateway(this.client);

  final api.CampusOsApi client;

  @override
  Future<List<ExamTimetable>> childDateSheets(String studentId) async {
    try {
      final rows = (await client.getExamsApi().listChildDateSheets(studentId: studentId)).data;
      if (rows == null) throw const ParentFailure(ParentFailureKind.server);
      return [for (final e in rows) timetableOf(e)];
    } on ParentFailure {
      rethrow;
    } on Object catch (error) {
      throw ParentFailure.of(error);
    }
  }
}

/// The API's sheet as the shared timetable.
ExamTimetable timetableOf(api.ChildDateSheet e) => ExamTimetable(
  examId: e.examId,
  examName: e.examName,
  startsOn: e.startsOn,
  endsOn: e.endsOn,
  sittings: [
    for (final p in e.papers)
      Sitting(
        id: p.paperId,
        subjectName: p.subjectName,
        sitsOn: p.sitsOn,
        startsAt: p.startsAt,
        durationMinutes: p.durationMinutes.toInt(),
        totalMarks: p.totalMarks,
        passMarks: p.passMarks,
      ),
  ],
);

final dateSheetGatewayProvider = Provider<DateSheetGateway>(
  (ref) => ApiDateSheetGateway(ref.watch(apiProvider)),
);

final childDateSheetsProvider = AsyncNotifierProvider.autoDispose
    .family<ChildDateSheetsNotifier, Fetched<List<ExamTimetable>>, String>(
      ChildDateSheetsNotifier.new,
      retry: (_, _) => null,
    );

class ChildDateSheetsNotifier extends SnapshotNotifier<List<ExamTimetable>> {
  ChildDateSheetsNotifier(this.studentId);

  final String studentId;

  @override
  Future<List<ExamTimetable>> fetch() =>
      ref.read(dateSheetGatewayProvider).childDateSheets(studentId);
}

/// The home card: the newest exam's window and how many papers. Drawn only
/// once there is a sheet - nothing while asking, nothing on a failure.
class ChildDateSheetCard extends ConsumerWidget {
  const ChildDateSheetCard({
    super.key,
    required this.studentId,
    required this.onOpen,
    this.childName,
  });

  final String studentId;

  /// The child's first name, in the parent app; null in the student's own.
  final String? childName;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final exam = ref.watch(childDateSheetsProvider(studentId)).value?.value.firstOrNull;
    if (exam == null || exam.sittings.isEmpty) return const SizedBox.shrink();
    return InsightCard(
      key: const Key('insight-date-sheet'),
      label: l.dateSheetCardLabel,
      icon: Icons.event_note_rounded,
      hue: CosHue.exams,
      sentence: l.dateSheetCardSentence(
        exam.examName,
        sheetShortDay(context, exam.startsOn),
        sheetShortDay(context, exam.endsOn),
      ),
      support: childName == null
          ? l.dateSheetPapers(exam.sittings.length)
          : l.dateSheetChildPapers(childName!, exam.sittings.length),
      action: l.dateSheetOpen,
      onTap: onOpen,
    );
  }
}

/// Every published sheet of the child, newest exam first. Five states:
/// skeleton, empty, the session's copy offline, error, and no-permission.
class ChildDateSheetScreen extends ConsumerWidget {
  const ChildDateSheetScreen({super.key, required this.studentId});

  final String studentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(childDateSheetsProvider(studentId));
    final notifier = ref.read(childDateSheetsProvider(studentId).notifier);
    final fetched = state.value;

    final List<Widget> content;
    if (fetched == null) {
      content = [
        if (state.error case final ParentFailure failure)
          failurePanel(context, failure, forbidden: l.dateSheetNotShared, onRetry: notifier.refresh)
        else if (state.hasError)
          failurePanel(context, const ParentFailure(ParentFailureKind.server), onRetry: notifier.refresh)
        else
          const Shimmer(
            key: Key('state-loading'),
            child: CosStack(gap: CosSpace.loose, children: [SkeletonList(rows: 3), SkeletonList(rows: 3)]),
          ),
      ];
    } else {
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        if (fetched.value.isEmpty)
          StatePanel(
            state: ScreenState.empty,
            title: l.dateSheetNoneTitle,
            message: l.dateSheetFamilyNoneBody,
          )
        else
          for (final exam in fetched.value) ExamTimetableView(exam: exam),
      ];
    }

    return Scaffold(
      appBar: CosAppBar(title: l.dateSheetTitle),
      body: RefreshIndicator(
        onRefresh: notifier.refresh,
        child: ListView(
          key: const Key('child-date-sheets'),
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
