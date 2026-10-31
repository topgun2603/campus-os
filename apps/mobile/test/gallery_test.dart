import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile/src/gallery/gallery_screen.dart';
import 'package:ai_school_mobile/src/router.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'support.dart';

void main() {
  testWidgets('a debug build opens the gallery, signed in or not', (
    tester,
  ) async {
    phoneSized(tester);
    await pumpApp(tester, Flavor.parent);
    GoRouter.of(tester.element(find.byType(Scaffold).first)).go(galleryPath);
    await tester.pumpAndSettle();
    expect(find.byType(GalleryScreen), findsOneWidget);
    expect(find.text('Type'), findsWidgets);

    // Hindi, from the gallery's own switch.
    await tester.tap(find.text('हिन्दी'));
    await tester.pumpAndSettle();
    expect(
      find.text('आरव इस सप्ताह हर दिन स्कूल में उपस्थित रहा'),
      findsWidgets,
    );
  });

  test('a release build has no gallery route at all', () {
    final router = buildRouter(
      Flavor.parent,
      status: () => AuthStatus.signedOut,
      refresh: ValueNotifier(0),
      gallery: false,
    );
    addTearDown(router.dispose);
    final paths = router.configuration.routes.whereType<GoRoute>().map(
      (r) => r.path,
    );
    expect(paths, isNot(contains(galleryPath)));
    expect(paths, contains('/sign-in'));
  });

  test('a release build has no /debug/sync route, a debug build has it', () {
    List<String> pathsFor({required bool debugRoutes}) {
      final router = buildRouter(
        Flavor.parent,
        status: () => AuthStatus.signedOut,
        refresh: ValueNotifier(0),
        debugRoutes: debugRoutes,
      );
      addTearDown(router.dispose);
      return router.configuration.routes
          .whereType<GoRoute>()
          .map((r) => r.path)
          .toList();
    }

    expect(pathsFor(debugRoutes: false), isNot(contains(debugSyncPath)));
    expect(pathsFor(debugRoutes: true), contains(debugSyncPath));
  });
}
