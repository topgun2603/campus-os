import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/course_screen.dart';
import 'package:campus_os_mobile_core/learn/learn_routes.dart';
import 'package:campus_os_mobile_core/learn/lesson_screen.dart';
import 'package:campus_os_mobile_core/learn/store_screen.dart';
import 'package:campus_os_mobile_core/push/notification_settings_screen.dart';
import 'package:campus_os_mobile_core/sync/needs_attention.dart';
import 'package:campus_os_mobile_core/sync/sync_debug_screen.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/theme/learn_style.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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

/// The moment at launch while the stored session is read (redrawn in
/// S4-MOB-22 to the owner's docs/design/learn-app-design-system.png): the
/// forest-green splash - the app's mark, its name, its promise, and a green
/// and yellow swell along the foot. The system splash before it shows the
/// same mark on the same green, so the hand-over does not flash.
class _Starting extends StatelessWidget {
  const _Starting();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final look = LearnStyle.of(context).look;
    final mark = AppIdentity.current.mark;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: learnSystemBars(onDark: true),
      child: Scaffold(
        key: const Key('launch'),
        body: DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [look.heroFrom, const Color(0xFF00371A)],
            ),
          ),
          child: Stack(
            fit: StackFit.expand,
            children: [
              Positioned(
                left: 0,
                right: 0,
                bottom: 0,
                height: 150 + learnBottomInset(context),
                child: const CustomPaint(painter: _Swell()),
              ),
              Center(
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 80),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (mark != null)
                        Image.asset(mark, width: 120, height: 120)
                      else
                        const AppMark(size: 96, onInk: true),
                      const SizedBox(height: AisSpace.loose),
                      Text(
                        AppIdentity.current.title.toUpperCase(),
                        textAlign: TextAlign.center,
                        style: context
                            .scripted(AisMobileType.display)
                            .copyWith(
                              color: look.onHero,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 3,
                            ),
                      ),
                      const SizedBox(height: AisSpace.tight),
                      Text(
                        l.learnTagline,
                        textAlign: TextAlign.center,
                        style: context
                            .scripted(AisMobileType.subtitle)
                            .copyWith(
                              color: look.onHero.withValues(alpha: 0.9),
                            ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The splash's foot: a golden wave under an emerald one.
class _Swell extends CustomPainter {
  const _Swell();

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final yellow = Path()
      ..moveTo(0, h * 0.42)
      ..quadraticBezierTo(w * 0.4, h * 0.05, w, h * 0.38)
      ..lineTo(w, h)
      ..lineTo(0, h)
      ..close();
    canvas.drawPath(
      yellow,
      Paint()
        ..shader = const LinearGradient(
          colors: [Color(0xFFFFC107), Color(0xFFFFE082)],
        ).createShader(Offset.zero & size),
    );
    final green = Path()
      ..moveTo(0, h * 0.62)
      ..quadraticBezierTo(w * 0.6, h * 0.25, w, h * 0.58)
      ..lineTo(w, h)
      ..lineTo(0, h)
      ..close();
    canvas.drawPath(
      green,
      Paint()
        ..shader = const LinearGradient(
          colors: [Color(0xFF00A651), Color(0xFF005B2A)],
        ).createShader(Offset.zero & size),
    );
  }

  @override
  bool shouldRepaint(_Swell old) => false;
}
