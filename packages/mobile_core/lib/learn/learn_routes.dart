import 'package:go_router/go_router.dart';

import '../flavor.dart';
import 'courses_view.dart';
import 'doubts/thread_screens.dart';
import 'homework/homework_detail_screen.dart';
import 'homework/marking_screen.dart';
import 'homework/set_homework_screen.dart';
import 'lesson_screen.dart';
import 'library/library_item_screen.dart';
import 'library/reader_screen.dart';
import 'practice/practice_session_screen.dart';

/// Learning's routes (S3-MOB-17), all under `/learning`, for [flavor]. Each
/// app lists only what it uses, so a deep link to the teacher's marking
/// cannot open in the parent app:
///
/// | Route | Parent | Student | Teacher |
/// | --- | --- | --- | --- |
/// | `/learning/homework/:id` | read | answer | |
/// | `/learning/homework/new`, `/learning/homework/:id/mark` | | | yes |
/// | `/learning/practice/:setId` | | yes | |
/// | `/learning/library/:id` (+ `/watch`, `/read`) | yes | yes | yes |
/// | `/learning/doubts/:channelId/:messageId`, `/learning/groups/:id` | | yes | yes |
/// | `/learning/progress/:courseId/:studentId` | yes | yes | |
List<RouteBase> learnRoutes(Flavor flavor) =>
    flavor == Flavor.learn ? _openLearnerRoutes(flavor) : _schoolRoutes(flavor);

/// What the standalone learning app opens (S3-MOB-20): a library item and its
/// lessons. No homework, no practice sets, no class doubts or study groups -
/// those belong to a school, and a learner without one has none.
List<RouteBase> _openLearnerRoutes(Flavor flavor) => [
  GoRoute(
    path: '/learning/library/:id',
    builder: (context, state) =>
        LibraryItemScreen(flavor: flavor, itemId: state.pathParameters['id']!),
    routes: [
      GoRoute(
        path: 'watch',
        builder: (context, state) => LessonScreen(
          flavor: flavor,
          courseId: null,
          contentItemId: state.pathParameters['id']!,
          title: state.uri.queryParameters['title'],
        ),
      ),
      GoRoute(
        path: 'read',
        builder: (context, state) =>
            ReaderScreen(itemId: state.pathParameters['id']!),
      ),
    ],
  ),
];

List<RouteBase> _schoolRoutes(Flavor flavor) => [
  if (flavor == Flavor.teacher) ...[
    GoRoute(
      path: '/learning/homework/new',
      builder: (context, state) => const SetHomeworkScreen(),
    ),
    GoRoute(
      path: '/learning/homework/:id/mark',
      builder: (context, state) =>
          MarkingScreen(homeworkId: state.pathParameters['id']!),
    ),
  ] else
    GoRoute(
      path: '/learning/homework/:id',
      builder: (context, state) => HomeworkDetailScreen(
        flavor: flavor,
        homeworkId: state.pathParameters['id']!,
      ),
    ),
  if (flavor == Flavor.student)
    GoRoute(
      path: '/learning/practice/:setId',
      builder: (context, state) =>
          PracticeSessionScreen(setId: state.pathParameters['setId']!),
    ),
  GoRoute(
    path: '/learning/library/:id',
    builder: (context, state) =>
        LibraryItemScreen(flavor: flavor, itemId: state.pathParameters['id']!),
    routes: [
      GoRoute(
        path: 'watch',
        builder: (context, state) => LessonScreen(
          flavor: flavor,
          courseId: null,
          contentItemId: state.pathParameters['id']!,
          title: state.uri.queryParameters['title'],
        ),
      ),
      GoRoute(
        path: 'read',
        builder: (context, state) =>
            ReaderScreen(itemId: state.pathParameters['id']!),
      ),
    ],
  ),
  if (flavor != Flavor.parent) ...[
    GoRoute(
      path: '/learning/doubts/:channelId/:messageId',
      builder: (context, state) => DoubtScreen(
        channelId: state.pathParameters['channelId']!,
        messageId: state.pathParameters['messageId']!,
      ),
    ),
    GoRoute(
      path: '/learning/groups/:id',
      builder: (context, state) =>
          GroupScreen(channelId: state.pathParameters['id']!),
    ),
  ],
  if (flavor != Flavor.teacher)
    GoRoute(
      path: '/learning/progress/:courseId/:studentId',
      builder: (context, state) => CourseLessonsScreen(
        flavor: flavor,
        courseId: state.pathParameters['courseId']!,
        studentId: state.pathParameters['studentId']!,
      ),
    ),
];
