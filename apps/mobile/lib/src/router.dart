import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';

import 'flavor.dart';
import 'home/homes.dart';

/// The routes for one flavor.
///
/// Each app gets its own table rather than one shared table with guards, so a
/// route is reachable in a flavor only if that flavor lists it - a deep link
/// to the teacher's register cannot open in the parent app. Only `/` exists
/// so far; the screens arrive with S3-MOB-06/07/08, sign-in with
/// S3-MOB-05.
GoRouter buildRouter(Flavor flavor) {
  return GoRouter(
    initialLocation: '/',
    routes: [GoRoute(path: '/', builder: (context, state) => _home(flavor))],
  );
}

Widget _home(Flavor flavor) => switch (flavor) {
  Flavor.parent => const ParentHome(),
  Flavor.student => const StudentHome(),
  Flavor.teacher => const TeacherHome(),
};
