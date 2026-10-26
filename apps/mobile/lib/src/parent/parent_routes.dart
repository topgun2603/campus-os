import 'package:go_router/go_router.dart';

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
}

/// The parent app's own routes, spread into the parent flavour's table by
/// lib/src/router.dart. Not in the student's or the teacher's: a deep link
/// to a child's fees cannot open in another app.
List<RouteBase> parentRoutes() => [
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
];
