import 'package:go_router/go_router.dart';

import 'notices_screen.dart';
import 'results_screen.dart';
import 'timetable_screen.dart';

/// The student app's own pushed screens (S3-MOB-07). Today and Class are
/// tabs of the shell; these open from them.
const studentTimetablePath = '/student/timetable';
const studentResultsPath = '/student/results';
const studentNoticesPath = '/student/notices';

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
];
