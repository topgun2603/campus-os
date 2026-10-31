import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/learn/course_screen.dart';
import 'package:ai_school_mobile_core/learn/learn_routes.dart';
import 'package:ai_school_mobile_core/learn/lesson_screen.dart';
import 'package:ai_school_mobile_core/learn/store_screen.dart';
import 'package:ai_school_mobile_core/push/notification_settings_screen.dart';
import 'package:ai_school_mobile_core/sync/needs_attention.dart';
import 'package:ai_school_mobile_core/sync/sync_debug_screen.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import 'learn_app/learn_app_routes.dart';
import 'learn_app/learn_home.dart';
import 'learn_app/learn_sign_in.dart';
import 'learn_app/welcome_screen.dart';
import 'white_label.dart';

/// Whether anybody is signed in, as far as routing cares.
enum AuthStatus {
  /// The stored session is still being read at launch.
  unknown,
  signedOut,
  signedIn,
}

/// The sync debug screen's path. Registered in debug builds only.
const String debugSyncPath = '/debug/sync';

/// The Learn app's routes (S4-MOB-07: its own project, so its own table).
///
/// A route is reachable here only if this table lists it, and it lists no
/// school routes at all: a deep link to a register, a fee or a bus cannot
/// open in the Learn app.
///
/// The Learn app greets before it asks: signed out, every route leads to
/// the welcome screen or sign-in; signed in, both lead home. [refresh] fires
/// when [status] changes.
GoRouter buildRouter({
  required AuthStatus Function() status,
  required Listenable refresh,
  bool debugRoutes = kDebugMode,
}) {
  const flavor = Flavor.learn;
  return GoRouter(
    initialLocation: '/',
    refreshListenable: refresh,
    redirect: (context, state) {
      final at = state.matchedLocation;
      return switch (status()) {
        AuthStatus.unknown => at == '/starting' ? null : '/starting',
        AuthStatus.signedOut =>
          at == '/sign-in' || at == '/welcome' ? null : '/welcome',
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
            LearnHome(tab: state.uri.queryParameters['tab']),
      ),
      GoRoute(
        path: '/sign-in',
        builder: (context, state) => LearnSignInScreen(
          // A new key per mode, so switching forms starts the right one.
          key: ValueKey(state.uri.queryParameters['returning']),
          returning: state.uri.queryParameters['returning'] == '1',
        ),
      ),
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
      GoRoute(
        path: '/starting',
        builder: (context, state) => const _Starting(),
      ),
      _learn(flavor),
      ...learnRoutes(flavor),
      GoRoute(
        path: notificationSettingsPath,
        builder: (context, state) => const NotificationSettingsScreen(),
      ),
      // Changes that kept failing, to retry, discard or dismiss (S3-MOB-24).
      GoRoute(
        path: attentionPath,
        builder: (context, state) => const NeedsAttentionScreen(),
      ),
      // Cursors, counts and the last error (S3-MOB-02). Debug builds only.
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

/// The moment at launch while the stored session is read: the app's own ink
/// and its mark, the same colour the system splash fades from.
class _Starting extends StatelessWidget {
  const _Starting();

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
              AppIdentity.current.title,
              style: context.style(AisMobileType.title, t.colorTextOnInk),
            ),
          ],
        ),
      ),
    );
  }
}
