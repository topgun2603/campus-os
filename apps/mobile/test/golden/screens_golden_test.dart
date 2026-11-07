@Tags(['golden'])
library;

import 'dart:async';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart';
import 'package:campus_os_mobile_core/parent/children.dart';
import 'package:campus_os_mobile_core/auth/auth_gateway.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn_fakes.dart';
import '../support.dart';
import 'golden_support.dart';

/// The app's existing screens on the kit, pinned as a phone shows them:
/// 360 x 780, in light, dark and Hindi, at nine in the morning.
void main() {
  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

  ChildProgress progress(int done, int total, int minutes) => ChildProgress(
    studentId: kavya.id,
    studentName: kavya.fullName,
    requiredComplete: done,
    requiredTotal: total,
    watchedMs: minutes * 60000,
  );

  FakeLearnGateway learning() => FakeLearnGateway(
    catalogueValue: catalogue,
    entitlementsValue: [
      held(motion.id, studentId: kavya.id, name: kavya.fullName),
      held(quadratics.id, studentId: kavya.id, name: kavya.fullName),
    ],
    progressValue: {
      motion.id: [progress(1, 2, 12)],
      quadratics.id: [progress(0, 4, 0)],
    },
  );

  /// One screen, three looks.
  void screen(
    String name,
    Future<void> Function(WidgetTester tester, Look look) open,
  ) {
    for (final look in Look.values) {
      testWidgets('$name · ${look.name}', (tester) async {
        tester.view
          ..physicalSize = const Size(720, 1560)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = look.brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        await withClock(
          Clock.fixed(DateTime(2026, 10, 22, 9)),
          () => open(tester, look),
        );
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/screens/$name.${look.name}.png'),
        );
      });
    }
  }

  Locale locale(Look look) => Locale(look.language);

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  screen('sign-in', (tester, look) async {
    await pumpApp(tester, Flavor.parent, locale: locale(look));
  });

  screen('home.parent', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya, arjun]),
      learn: learning(),
      locale: locale(look),
    );
  });

  screen('home.parent.loading', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: _NeverFamily(),
      locale: locale(look),
    );
  });

  screen('home.parent.offline', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway()
        ..failure = const AuthFailure(AuthFailureKind.offline),
      locale: locale(look),
    );
  });

  screen('child-switcher', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya, arjun]),
      learn: learning(),
      locale: locale(look),
    );
    await tester.tap(find.byKey(const Key('switch-child')));
    await tester.pumpAndSettle();
  });

  screen('home.student', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.student,
      store: signedIn(),
      learn: FakeLearnGateway(
        catalogueValue: catalogue,
        entitlementsValue: [held(motion.id)],
      ),
      locale: locale(look),
    );
  });

  screen('home.teacher', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.teacher,
      store: signedIn(),
      locale: locale(look),
    );
  });

  screen('store', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya, arjun]),
      learn: learning(),
      locale: locale(look),
    );
    await go(tester, '/learn');
  });

  screen('course', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya, arjun]),
      learn: FakeLearnGateway(catalogueValue: catalogue),
      locale: locale(look),
    );
    await go(tester, '/learn/course/${motion.id}');
  });

  screen('lesson', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya, arjun]),
      learn: FakeLearnGateway(catalogueValue: catalogue),
      videos: FakeVideos(),
      locale: locale(look),
    );
    await go(tester, '/learn/course/${motion.id}/lesson/item-1');
  });
}

/// Children that never arrive: the loading state, held.
class _NeverFamily extends FakeFamilyGateway {
  @override
  Future<List<Child>> myChildren() => Completer<List<Child>>().future;
}
