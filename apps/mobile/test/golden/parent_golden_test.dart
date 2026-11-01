@Tags(['golden'])
library;

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/parent/parent_failure.dart';
import 'package:ai_school_mobile/src/parent/parent_models.dart';
import 'package:ai_school_mobile/src/parent/parent_routes.dart';
import 'package:ai_school_mobile_core/store.dart';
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
/// Kavya's Thursday: three lessons from 08:40, and a sports afternoon.
ChildDay kavyaDay() => ChildDay(
  date: DateTime(2026, 10, 22),
  lessons: const [
    DayLesson(
      periodName: 'P1',
      startsAt: 520,
      endsAt: 560,
      subjectName: 'Mathematics',
    ),
    DayLesson(
      periodName: 'P2',
      startsAt: 560,
      endsAt: 600,
      subjectName: 'Science',
    ),
    DayLesson(
      periodName: 'P3',
      startsAt: 620,
      endsAt: 660,
      subjectName: 'English',
    ),
  ],
  entries: const [DayCalendarEntry(title: 'Sports Day', schoolClosed: false)],
);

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
    parent: parent ?? (fullParent()..days = {'child-kavya': kavyaDay()}),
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

  // A payment the bank has not confirmed yet, above the bills (S2-PAY-12).
  screen('child-fees.in-progress', (tester, look) async {
    await family(
      tester,
      look,
      parent: fullParent(withBills: true)
        ..inProgressValue = {'child-kavya': kavyaInProgress()},
    );
    await go(tester, ParentPaths.childFees('child-kavya'));
  });

  // How much to pay: the whole of what is left preselected, any amount from
  // one rupee, then the UPI apps (S2-PAY-12).
  screen('child-fees.pay-sheet', (tester, look) async {
    await family(
      tester,
      look,
      parent: fullParent(withBills: true)
        ..inProgressValue = {'child-kavya': kavyaInProgress()},
    );
    await go(tester, ParentPaths.childFees('child-kavya'));
    final pay = find.byKey(const ValueKey('pay-inv-t2'));
    await tester.ensureVisible(pay);
    await tester.pumpAndSettle();
    await tester.tap(pay);
    await tester.pumpAndSettle();
  });

  // An amount over what is left, said beside the field.
  screen('child-fees.pay-sheet-over', (tester, look) async {
    await family(tester, look, parent: fullParent(withBills: true));
    await go(tester, ParentPaths.childFees('child-kavya'));
    final pay = find.byKey(const ValueKey('pay-inv-t2'));
    await tester.ensureVisible(pay);
    await tester.pumpAndSettle();
    await tester.tap(pay);
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('pay-sheet-amount')),
      '5000',
    );
    await tester.pumpAndSettle();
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
