import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import 'auth/sign_in_screen.dart';
import 'chat/chat_routes.dart';
import 'flavor.dart';
import 'gallery/gallery_screen.dart';
import 'home/homes.dart';
import 'learn/course_screen.dart';
import 'learn/learn_routes.dart';
import 'learn/lesson_screen.dart';
import 'learn/store_screen.dart';
import 'learn_app/learn_app_routes.dart';
import 'learn_app/learn_home.dart';
import 'learn_app/learn_sign_in.dart';
import 'learn_app/welcome_screen.dart';
import 'parent/parent_routes.dart';
import 'push/notification_settings_screen.dart';
import 'student/student_routes.dart';
import 'sync/needs_attention.dart';
import 'sync/sync_debug_screen.dart';
import 'teacher/teacher_routes.dart';
import 'theme/ais_tokens.dart';
import 'ui/kit.dart';

/// Whether anybody is signed in, as far as routing cares.
enum AuthStatus {
  /// The stored session is still being read at launch.
  unknown,
  signedOut,
  signedIn,
}

/// The design kit's gallery (S3-MOB-15): every component in every state.
/// Debug builds only - a release build has no route to it at all. Open it at
/// launch with `--dart-define=AIS_GALLERY=true`, or from the account menu.
const bool galleryAtLaunch = bool.fromEnvironment('AIS_GALLERY');
const String galleryPath = '/gallery';

/// The sync debug screen's path. Registered in debug builds only.
const String debugSyncPath = '/debug/sync';

/// The routes for one flavor.
///
/// Each app gets its own table rather than one shared table with guards, so a
/// route is reachable in a flavor only if that flavor lists it - a deep link
/// to the teacher's register cannot open in the parent app. The screens
/// arrive with S3-MOB-06/07/08.
///
/// The course store (S3-MOB-12) is in the parent, student and learning apps.
/// Not the teacher's: a teacher's courses are the console's authoring screens.
///
/// Signed out, every route leads to sign-in; signed in, sign-in leads home.
/// [refresh] fires when [status] changes. The gallery is outside both: it
/// shows components, not anybody's data.
GoRouter buildRouter(
  Flavor flavor, {
  required AuthStatus Function() status,
  required Listenable refresh,
  bool gallery = kDebugMode,
  bool debugRoutes = kDebugMode,
}) {
  return GoRouter(
    initialLocation: gallery && galleryAtLaunch ? galleryPath : '/',
    refreshListenable: refresh,
    redirect: (context, state) {
      final at = state.matchedLocation;
      if (gallery && at == galleryPath) return null;
      return switch (status()) {
        AuthStatus.unknown => at == '/starting' ? null : '/starting',
        // The learning app greets before it asks; the others go straight to
        // asking.
        AuthStatus.signedOut =>
          at == '/sign-in' || (flavor == Flavor.learn && at == '/welcome')
              ? null
              : (flavor == Flavor.learn ? '/welcome' : '/sign-in'),
        AuthStatus.signedIn =>
          at == '/sign-in' || at == '/starting' || at == '/welcome'
              ? '/'
              : null,
      };
    },
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) =>
            _home(flavor, tab: state.uri.queryParameters['tab']),
      ),
      GoRoute(
        path: '/sign-in',
        builder: (context, state) => flavor == Flavor.learn
            ? LearnSignInScreen(
                // A new key per mode, so switching forms starts the right one.
                key: ValueKey(state.uri.queryParameters['returning']),
                returning: state.uri.queryParameters['returning'] == '1',
              )
            : SignInScreen(flavor: flavor),
      ),
      if (flavor == Flavor.learn) ...[
        GoRoute(
          path: '/welcome',
          builder: (context, state) => const WelcomeScreen(),
        ),
        // A link to a tab (S4-MOB-02) lands on the one home page with that
        // tab chosen, rather than a second home stacked on the first.
        for (final tab in learnTabs.skip(1))
          GoRoute(path: '/$tab', redirect: (context, state) => '/?tab=$tab'),
        // Purchases, family, linked schools, privacy (S3-MOB-21).
        ...openLearnerAppRoutes(),
      ],
      GoRoute(
        path: '/starting',
        builder: (context, state) => _Starting(flavor: flavor),
      ),
      if (flavor != Flavor.teacher) _learn(flavor),
      if (flavor == Flavor.parent) ...parentRoutes(),
      if (flavor == Flavor.student) ...studentRoutes,
      if (flavor == Flavor.teacher) ...teacherRoutes,
      // The learning app lists no school routes at all: a deep link to a
      // register, a fee or a bus cannot open in it.
      ...learnRoutes(flavor),
      // School chat is a school's: not in the learning app's table.
      if (flavor != Flavor.learn) ...chatRoutes(flavor),
      if (gallery)
        GoRoute(
          path: galleryPath,
          builder: (context, state) => GalleryScreen(flavor: flavor),
        ),
      GoRoute(
        path: notificationSettingsPath,
        builder: (context, state) => const NotificationSettingsScreen(),
      ),
      // Changes that kept failing, to retry, discard or dismiss (S3-MOB-24).
      GoRoute(
        path: attentionPath,
        builder: (context, state) => const NeedsAttentionScreen(),
      ),
      // Cursors, counts and the last error (S3-MOB-02). No link to it in the
      // apps; support asks for it by name. Debug builds only (S3-MOB-28): a
      // release build has no route to it.
      if (debugRoutes)
        GoRoute(
          path: debugSyncPath,
          builder: (context, state) => const SyncDebugScreen(),
        ),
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

Widget _home(Flavor flavor, {String? tab}) => switch (flavor) {
  Flavor.parent => const ParentHome(),
  Flavor.student => const StudentHome(),
  Flavor.teacher => const TeacherHome(),
  Flavor.learn => LearnHome(tab: tab),
};

/// The moment at launch while the stored session is read: the app's own ink
/// and its mark, the same colour the system splash fades from. No spinner -
/// it is gone before one would be read.
class _Starting extends StatelessWidget {
  const _Starting({required this.flavor});

  final Flavor flavor;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Scaffold(
      key: const Key('launch'),
      backgroundColor: t.colorSurfaceInk,
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const AppMark(size: 72, onInk: true),
            const SizedBox(height: AisSpace.loose),
            Text(
              flavor.title,
              style: context.style(AisMobileType.title, t.colorTextOnInk),
            ),
          ],
        ),
      ),
    );
  }
}
