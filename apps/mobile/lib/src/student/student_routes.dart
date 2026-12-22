import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import '../exams/child_date_sheets.dart';
import '../library/library_books_screen.dart';
import 'notices_screen.dart';
import 'student_providers.dart';
import 'results_screen.dart';
import 'timetable_screen.dart';

/// The student app's own pushed screens (S3-MOB-07). Today and Class are
/// tabs of the shell; these open from them.
const studentTimetablePath = '/student/timetable';
const studentResultsPath = '/student/results';
const studentNoticesPath = '/student/notices';

/// The pupil's own published exam timetables (S4-MOB-42).
const studentExamsPath = '/student/exams';

/// The pupil's own library books (S4-MOB-50).
const studentLibraryPath = '/student/library';

/// Spread into the student flavour's route table (router.dart), and only
/// that one: a parent's build cannot open a pupil's timetable by deep link.
final List<RouteBase> studentRoutes = [
  GoRoute(
    path: studentTimetablePath,
    builder: (context, state) => const TimetableScreen(),
  ),
  GoRoute(
    path: studentResultsPath,
    builder: (context, state) => const ResultsScreen(),
  ),
  GoRoute(
    path: studentNoticesPath,
    builder: (context, state) => const NoticesScreen(),
  ),
  GoRoute(
    path: studentExamsPath,
    builder: (context, state) => const StudentExamsScreen(),
  ),
  GoRoute(
    path: studentLibraryPath,
    builder: (context, state) => const LibraryBooksScreen(),
  ),
];

/// The pupil's sheets, once their own record has said who they are.
class StudentExamsScreen extends ConsumerWidget {
  const StudentExamsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(studentSelfProvider).value;
    if (me == null) {
      return Scaffold(
        appBar: CosAppBar(title: AppLocalizations.of(context).dateSheetTitle),
        body: const Padding(
          padding: EdgeInsets.all(CosSpace.loose),
          child: Shimmer(
            key: Key('state-loading'),
            child: SkeletonList(rows: 3),
          ),
        ),
      );
    }
    return ChildDateSheetScreen(studentId: me.id);
  }
}
