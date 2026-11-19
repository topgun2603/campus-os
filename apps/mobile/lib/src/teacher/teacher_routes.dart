import 'package:go_router/go_router.dart';

import '../kit_items/kit_items_screen.dart';
import 'class_tab.dart';
import 'exam_marks_screens.dart';
import 'exam_timetable.dart';
import 'student_screen.dart';

/// The teacher app's pushed screens (S3-MOB-08). The tabs themselves are the
/// shell's ([TeacherShell]); these open over it.
String sectionPath(String sectionId) => '/teacher/section/$sectionId';
String studentPath(String studentId) => '/teacher/student/$studentId';

/// The teacher's own kit and holdings (S4-MOB-29).
const myItemsPath = '/teacher/my-items';

/// In the teacher's route table only (router.dart), so a deep link to a
/// child's profile cannot open in the parent or student app.
final List<RouteBase> teacherRoutes = [
  GoRoute(
    path: '/teacher/section/:sectionId',
    builder: (context, state) =>
        SectionScreen(sectionId: state.pathParameters['sectionId']!),
  ),
  GoRoute(
    path: '/teacher/student/:studentId',
    builder: (context, state) =>
        StudentScreen(studentId: state.pathParameters['studentId']!),
  ),
  GoRoute(
    path: myItemsPath,
    builder: (context, state) => const KitItemsScreen(),
  ),
  // Exam marks (S4-MOB-40): the papers, and one paper's sheet.
  ...examMarksRoutes,
  // The exam timetable (S4-MOB-41): the published papers this teacher teaches, by day.
  ...examTimetableRoutes,
];
