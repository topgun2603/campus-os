import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile/src/parent/parent_routes.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn_fakes.dart';
import '../parent_fakes.dart';
import '../support.dart';

/// Every parent screen (S3-MOB-06) at the phone's largest text, in English
/// and Hindi, scrolled from top to bottom: a parent who reads at 200% gets
/// taller cards, never a clipped one. An overflow fails the test.
void main() {
  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

  Future<void> open(WidgetTester tester, String language) async {
    phoneSized(tester);
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya, arjun]),
      parent: fullParent(withBills: true),
      attendance: kavyaRegister(),
      learn: FakeLearnGateway(catalogueValue: catalogue),
      locale: Locale(language),
    );
  }

  /// Down the screen a phone's height at a time, building every card.
  Future<void> scrollThrough(WidgetTester tester) async {
    final scrollable = find.byType(Scrollable).hitTestable().first;
    for (var i = 0; i < 12; i++) {
      await tester.drag(scrollable, const Offset(0, -500));
      await tester.pumpAndSettle();
    }
  }

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  final thursday = DateTime(2026, 10, 22, 9);

  for (final language in ['en', 'hi']) {
    testWidgets('home, both children, at 200% · $language', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await open(tester, language);
        await scrollThrough(tester);
        await tester.drag(
          find.byType(Scrollable).hitTestable().first,
          const Offset(0, 8000),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('child-chip-child-arjun')));
        await tester.pumpAndSettle();
        await scrollThrough(tester);
      });
    });

    for (final (name, path) in [
      ('attendance', ParentPaths.attendance),
      ('results', ParentPaths.results),
      ('report card', ParentPaths.report('exam-Term 2')),
      ('notices', ParentPaths.notices),
      ('child fees', ParentPaths.childFees('child-kavya')),
    ]) {
      testWidgets('$name at 200% · $language', (tester) async {
        await withClock(Clock.fixed(thursday), () async {
          await open(tester, language);
          await go(tester, path);
          await scrollThrough(tester);
        });
      });
    }

    for (final id in ['fees', 'bus']) {
      testWidgets('the $id tab at 200% · $language', (tester) async {
        await withClock(Clock.fixed(thursday), () async {
          await open(tester, language);
          await tester.tap(find.byKey(Key('nav-$id')));
          await tester.pumpAndSettle();
          await scrollThrough(tester);
        });
      });
    }
  }
}
