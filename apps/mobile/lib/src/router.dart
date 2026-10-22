import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import 'auth/sign_in_screen.dart';
import 'flavor.dart';
import 'home/homes.dart';
import 'l10n/app_localizations.dart';
import 'learn/course_screen.dart';
import 'learn/lesson_screen.dart';
import 'learn/store_screen.dart';
import 'theme/ais_tokens.dart';
import 'widgets/state_panel.dart';

/// Whether anybody is signed in, as far as routing cares.
enum AuthStatus {
  /// The stored session is still being read at launch.
  unknown,
  signedOut,
  signedIn,
}

/// The routes for one flavor.
///
/// Each app gets its own table rather than one shared table with guards, so a
/// route is reachable in a flavor only if that flavor lists it - a deep link
/// to the teacher's register cannot open in the parent app. The screens
/// arrive with S3-MOB-06/07/08.
///
/// The course store (S3-MOB-12) is in the parent and student apps. Not the
/// teacher's: a teacher's courses are the console's authoring screens.
///
/// Signed out, every route leads to sign-in; signed in, sign-in leads home.
/// [refresh] fires when [status] changes.
GoRouter buildRouter(
  Flavor flavor, {
  required AuthStatus Function() status,
  required Listenable refresh,
}) {
  return GoRouter(
    initialLocation: '/',
    refreshListenable: refresh,
    redirect: (context, state) {
      final at = state.matchedLocation;
      return switch (status()) {
        AuthStatus.unknown => at == '/starting' ? null : '/starting',
        AuthStatus.signedOut => at == '/sign-in' ? null : '/sign-in',
        AuthStatus.signedIn =>
          at == '/sign-in' || at == '/starting' ? '/' : null,
      };
    },
    routes: [
      GoRoute(path: '/', builder: (context, state) => _home(flavor)),
      GoRoute(
        path: '/sign-in',
        builder: (context, state) => SignInScreen(flavor: flavor),
      ),
      GoRoute(
        path: '/starting',
        builder: (context, state) => const _Starting(),
      ),
      if (flavor != Flavor.teacher) _learn(flavor),
    ],
  );
}

/// Browse, one course, one lesson.
GoRoute _learn(Flavor flavor) => GoRoute(
  path: '/learn',
  builder: (context, state) => StoreScreen(flavor: flavor),
  routes: [
    GoRoute(
      path: 'course/:courseId',
      builder: (context, state) => CourseScreen(
        flavor: flavor,
        courseId: state.pathParameters['courseId']!,
      ),
      routes: [
        GoRoute(
          path: 'lesson/:itemId',
          builder: (context, state) => LessonScreen(
            flavor: flavor,
            courseId: state.pathParameters['courseId']!,
            contentItemId: state.pathParameters['itemId']!,
          ),
        ),
      ],
    ),
  ],
);

Widget _home(Flavor flavor) => switch (flavor) {
  Flavor.parent => const ParentHome(),
  Flavor.student => const StudentHome(),
  Flavor.teacher => const TeacherHome(),
};

/// The moment at launch while the stored session is read.
class _Starting extends StatelessWidget {
  const _Starting();

  @override
  Widget build(BuildContext context) => Scaffold(
    body: Center(
      child: Padding(
        padding: const EdgeInsets.all(AisSpace.loose),
        child: StatePanel(
          state: ScreenState.loading,
          title: AppLocalizations.of(context).loading,
        ),
      ),
    ),
  );
}
