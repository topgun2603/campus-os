import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import 'auth/sign_in_screen.dart';
import 'flavor.dart';
import 'home/homes.dart';
import 'l10n/app_localizations.dart';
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
    ],
  );
}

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
