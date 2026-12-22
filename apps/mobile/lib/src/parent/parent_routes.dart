import 'package:go_router/go_router.dart';

import '../ai_readings/ai_readings_screen.dart';
import '../exams/child_date_sheets.dart';
import '../kit_items/kit_items_screen.dart';
import '../library/library_books_screen.dart';
import 'attendance_screen.dart';
import 'fees_tab.dart';
import 'notices_screen.dart';
import 'results_screen.dart';

/// Where the parent's detail screens live (S3-MOB-06). Each follows the
/// switcher's selected child, except a child's fees, which the Fees tab
/// opens for one child of several.
abstract final class ParentPaths {
  static const attendance = '/parent/attendance';
  static const results = '/parent/results';
  static String report(String examId) => '/parent/results/$examId';
  static const notices = '/parent/notices';
  static String childFees(String studentId) => '/parent/fees/$studentId';

  /// A child's books and kit (S4-MOB-29).
  static String childKit(String studentId) => '/parent/kit/$studentId';

  /// A child's library books (S4-MOB-50).
  static String childLibrary(String studentId) => '/parent/library/$studentId';

  /// A child's AI reading, as their teacher checked it (S4-MOB-30).
  static String childReading(String studentId) => '/parent/reading/$studentId';

  /// A child's published exam timetables (S4-MOB-42).
  static String childExams(String studentId) => '/parent/exams/$studentId';
}

/// The parent app's own routes, spread into the parent flavour's table by
/// lib/src/router.dart. Not in the student's or the teacher's: a deep link
/// to a child's fees cannot open in another app.
List<RouteBase> parentRoutes() => [
  GoRoute(
    path: '/parent/exams/:studentId',
    builder: (context, state) =>
        ChildDateSheetScreen(studentId: state.pathParameters['studentId']!),
  ),
  GoRoute(
    path: ParentPaths.attendance,
    builder: (context, state) => const AttendanceScreen(),
  ),
  GoRoute(
    path: ParentPaths.results,
    builder: (context, state) => const ResultsScreen(),
    routes: [
      GoRoute(
        path: ':examId',
        builder: (context, state) =>
            ReportCardScreen(examId: state.pathParameters['examId']!),
      ),
    ],
  ),
  GoRoute(
    path: ParentPaths.notices,
    builder: (context, state) => const NoticesScreen(),
  ),
  GoRoute(
    path: '/parent/fees/:studentId',
    builder: (context, state) =>
        ChildFeesScreen(studentId: state.pathParameters['studentId']!),
  ),
  GoRoute(
    path: '/parent/kit/:studentId',
    builder: (context, state) =>
        KitItemsScreen(studentId: state.pathParameters['studentId']!),
  ),
  GoRoute(
    path: '/parent/library/:studentId',
    builder: (context, state) =>
        LibraryBooksScreen(studentId: state.pathParameters['studentId']!),
  ),
  GoRoute(
    path: '/parent/reading/:studentId',
    builder: (context, state) =>
        AiReadingsScreen(studentId: state.pathParameters['studentId']!),
  ),
];
