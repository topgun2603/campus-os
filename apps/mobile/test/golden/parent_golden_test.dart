@Tags(['golden'])
library;

import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/parent/parent_failure.dart';
import 'package:ai_school_mobile/src/parent/parent_routes.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn_fakes.dart';
import '../parent_fakes.dart';
import '../support.dart';
import 'golden_support.dart';

/// The parent app's screens (S3-MOB-06), pinned as a phone shows them:
/// 360 x 780, light, dark and Hindi, on Thursday 22 October at nine.
void main() {
  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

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
          matchesGoldenFile('goldens/parent/$name.${look.name}.png'),
        );
      });
    }
  }

  Future<void> family(
    WidgetTester tester,
    Look look, {
    FakeParentGateway? parent,
  }) => pumpApp(
    tester,
    Flavor.parent,
    store: signedIn(),
    family: FakeFamilyGateway([kavya, arjun]),
    parent: parent ?? fullParent(),
    attendance: kavyaRegister(),
    learn: FakeLearnGateway(catalogueValue: catalogue),
    locale: Locale(look.language),
  );

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  Future<void> tab(WidgetTester tester, String id) async {
    await tester.tap(find.byKey(Key('nav-$id')));
    await tester.pumpAndSettle();
  }

  screen('home', (tester, look) async {
    await family(tester, look);
  });

  // Further down the same home: results, messages, and the way in.
  screen('home.more', (tester, look) async {
    await family(tester, look);
    await tester.drag(
      find.byKey(const Key('parent-home')),
      const Offset(0, -620),
    );
    await tester.pumpAndSettle();
  });

  // Arjun: fees overdue, no register and no results yet.
  screen('home.overdue', (tester, look) async {
    await family(tester, look);
    await tester.tap(find.byKey(const ValueKey('child-chip-child-arjun')));
    await tester.pumpAndSettle();
  });

  // Today's API: a parent may not open a payment.
  screen('home.pay-refused', (tester, look) async {
    await family(
      tester,
      look,
      parent: fullParent(withBills: true)
        ..startFailure = const ParentFailure(ParentFailureKind.forbidden),
    );
    final pay = find.byKey(const ValueKey('pay-child-kavya'));
    await tester.ensureVisible(pay);
    await tester.pumpAndSettle();
    await tester.tap(pay);
    await tester.pumpAndSettle();
  });

  screen('fees', (tester, look) async {
    await family(tester, look);
    await tab(tester, 'fees');
  });

  // The design with bills and receipts, for the day a route lists them.
  screen('child-fees', (tester, look) async {
    await family(tester, look, parent: fullParent(withBills: true));
    await go(tester, ParentPaths.childFees('child-kavya'));
  });

  // What it says today: no route lists a parent's bills.
  screen('child-fees.today', (tester, look) async {
    await family(tester, look);
    await go(tester, ParentPaths.childFees('child-kavya'));
  });

  screen('attendance', (tester, look) async {
    await family(tester, look);
    await go(tester, ParentPaths.attendance);
  });

  screen('results', (tester, look) async {
    await family(tester, look);
    await go(tester, ParentPaths.results);
  });

  screen('report-card', (tester, look) async {
    await family(tester, look);
    await go(tester, ParentPaths.report('exam-Term 2'));
  });

  screen('notices', (tester, look) async {
    await family(tester, look);
    await go(tester, ParentPaths.notices);
  });

  screen('bus', (tester, look) async {
    await family(tester, look);
    await tab(tester, 'bus');
  });
}
