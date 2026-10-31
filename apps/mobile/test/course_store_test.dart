import 'dart:async';

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/learn/checkout.dart';
import 'package:ai_school_mobile_core/learn/learn_failure.dart';
import 'package:ai_school_mobile_core/learn/learn_models.dart';
import 'package:ai_school_mobile_core/learn/store_screen.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'learn_fakes.dart';
import 'student_fakes.dart';
import 'support.dart';

MemoryKeyValueStore signedIn() =>
    MemoryKeyValueStore({StoreKeys.session: storedSession()});

/// Signed in to [flavor], on [location].
Future<void> openAt(
  WidgetTester tester,
  String location, {
  Flavor flavor = Flavor.parent,
  FakeLearnGateway? learn,
  FakeCheckoutLauncher? checkout,
  FakeFamilyGateway? family,
  Locale? locale,
  FakeAccessGateway? access,
}) async {
  await pumpApp(
    tester,
    flavor,
    store: signedIn(),
    family: family ?? FakeFamilyGateway([kavya, arjun]),
    learn: learn,
    checkout: checkout,
    locale: locale,
    access: access,
  );
  GoRouter.of(tester.element(find.byType(Scaffold).first)).push(location);
  await tester.pumpAndSettle();
}

Iterable<String> shownCourses(WidgetTester tester) => [
  for (final course in catalogue.courses)
    if (find.byKey(Key('course-${course.id}')).evaluate().isNotEmpty)
      course.title,
];

void main() {
  group('browsing', () {
    testWidgets('the parent app opens on the selected child’s class', (
      tester,
    ) async {
      await openAt(
        tester,
        '/learn',
        learn: FakeLearnGateway(catalogueValue: catalogue),
      );

      expect(find.byType(StoreScreen), findsOneWidget);
      expect(find.text('For Kavya Iyer'), findsOneWidget);
      // Grade 8 is two class ids, one per campus: both courses are Grade 8.
      expect(shownCourses(tester), [motion.title, quadratics.title]);
      expect(find.text('Physics · Grade 8 · 2 lessons'), findsOneWidget);
    });

    testWidgets('chips widen and narrow; search reads names too', (
      tester,
    ) async {
      await openAt(
        tester,
        '/learn',
        learn: FakeLearnGateway(catalogueValue: catalogue),
      );

      // The selected class again clears it: everything.
      await tester.tap(find.byKey(const Key('class-Grade 8')));
      await tester.pumpAndSettle();
      expect(shownCourses(tester), [
        motion.title,
        quadratics.title,
        counting.title,
      ]);

      await tester.tap(find.byKey(const Key('subject-Mathematics')));
      await tester.pumpAndSettle();
      expect(shownCourses(tester), [quadratics.title, counting.title]);

      await tester.tap(find.byKey(const Key('subject-Mathematics')));
      await tester.enterText(find.byKey(const Key('store-search')), 'physics');
      await tester.pumpAndSettle();
      // "physics" is in no title; it is the subject the course is filed under.
      expect(shownCourses(tester), [motion.title]);

      await tester.enterText(
        find.byKey(const Key('store-search')),
        'QUADR full',
      );
      await tester.pumpAndSettle();
      expect(shownCourses(tester), [quadratics.title]);
    });

    testWidgets('nothing matching says so, and clearing brings them back', (
      tester,
    ) async {
      await openAt(
        tester,
        '/learn',
        learn: FakeLearnGateway(catalogueValue: catalogue),
      );
      await tester.enterText(
        find.byKey(const Key('store-search')),
        'astronomy',
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('state-empty')), findsOneWidget);
      expect(find.text('Nothing matches'), findsOneWidget);

      await tester.tap(find.text('Clear search and filters'));
      await tester.pumpAndSettle();
      expect(shownCourses(tester), hasLength(3));
    });

    testWidgets('a school with no courses is the empty state, not an error', (
      tester,
    ) async {
      await openAt(tester, '/learn', learn: FakeLearnGateway());
      expect(find.byKey(const Key('state-empty')), findsOneWidget);
      expect(find.text('No courses yet'), findsOneWidget);
    });

    testWidgets('offline is the offline state, and trying again loads', (
      tester,
    ) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue)
        ..catalogueFailure = const LearnFailure(LearnFailureKind.offline);
      await openAt(tester, '/learn', learn: learn);
      expect(find.byKey(const Key('state-offline')), findsOneWidget);

      learn.catalogueFailure = null;
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(shownCourses(tester), isNotEmpty);
      expect(learn.catalogueCalls, 2);
    });

    testWidgets('a server error is the error state', (tester) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue)
        ..catalogueFailure = const LearnFailure(LearnFailureKind.server);
      await openAt(tester, '/learn', learn: learn);
      expect(find.byKey(const Key('state-error')), findsOneWidget);
      expect(find.text('No courses yet'), findsNothing);
    });

    testWidgets(
      'a refusal is no-permission - which is what an open learner or a pupil '
      'gets from the API today',
      (tester) async {
        final learn = FakeLearnGateway(catalogueValue: catalogue)
          ..catalogueFailure = const LearnFailure(LearnFailureKind.forbidden);
        await openAt(tester, '/learn', flavor: Flavor.student, learn: learn);
        expect(find.byKey(const Key('state-noPermission')), findsOneWidget);
        expect(
          find.text(
            'Courses are not open to this account yet. Ask the school office.',
          ),
          findsOneWidget,
        );
      },
    );

    testWidgets('loading holds the list’s place', (tester) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue)
        ..catalogueGate = Completer<void>();
      await openAt(tester, '/learn', learn: learn);
      expect(find.byKey(const Key('state-loading')), findsOneWidget);

      learn.catalogueGate!.complete();
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('state-loading')), findsNothing);
      expect(shownCourses(tester), isNotEmpty);
    });

    testWidgets(
      'a course the selected child holds is marked; a sibling’s is not',
      (tester) async {
        final learn = FakeLearnGateway(
          catalogueValue: catalogue,
          entitlementsValue: [
            held(motion.id, studentId: kavya.id, name: kavya.fullName),
            held(quadratics.id, studentId: arjun.id, name: arjun.fullName),
          ],
        );
        await openAt(tester, '/learn', learn: learn);

        final bought = find.text('Bought');
        expect(bought, findsOneWidget);
        expect(
          find.descendant(
            of: find.byKey(Key('course-${motion.id}')),
            matching: bought,
          ),
          findsOneWidget,
        );
      },
    );

    testWidgets('the store speaks Hindi', (tester) async {
      await openAt(
        tester,
        '/learn',
        learn: FakeLearnGateway(),
        locale: const Locale('hi'),
      );
      expect(find.text('कोर्स'), findsOneWidget);
      expect(find.text('अभी कोई कोर्स नहीं'), findsOneWidget);
    });
  });

  group('a course', () {
    testWidgets('shows the server’s price, tax and total, and who it is for', (
      tester,
    ) async {
      await openAt(
        tester,
        '/learn/course/${motion.id}',
        learn: FakeLearnGateway(),
      );

      expect(find.text('Motion and measurement'), findsWidgets);
      expect(find.text('₹499.00'), findsOneWidget);
      expect(find.text('GST 18%'), findsOneWidget);
      expect(find.text('₹89.82'), findsOneWidget);
      expect(find.text('₹588.82'), findsOneWidget);
      expect(find.text('Buy for Kavya Iyer · ₹588.82'), findsOneWidget);
      expect(find.text('What is speed?'), findsOneWidget);
      expect(
        find.textContaining('Best after the lesson before'),
        findsOneWidget,
      );
    });

    testWidgets('one the school does not sell has no buy button', (
      tester,
    ) async {
      final learn = FakeLearnGateway(prices: {motion.id: null});
      await openAt(tester, '/learn/course/${motion.id}', learn: learn);
      expect(find.byKey(const Key('course-not-for-sale')), findsOneWidget);
      expect(find.byKey(const Key('buy')), findsNothing);
      // Its lessons are still there: whether one plays is the server's call.
      expect(find.text('What is speed?'), findsOneWidget);
    });

    testWidgets('one the child holds says so instead of selling it again', (
      tester,
    ) async {
      final learn = FakeLearnGateway(
        entitlementsValue: [held(motion.id, studentId: kavya.id)],
      );
      await openAt(tester, '/learn/course/${motion.id}', learn: learn);
      expect(find.text('Kavya Iyer has this course'), findsOneWidget);
      expect(find.byKey(const Key('buy')), findsNothing);
    });

    testWidgets('a course that is not there says so', (tester) async {
      await openAt(
        tester,
        '/learn/course/course-gone',
        learn: FakeLearnGateway(),
      );
      expect(find.text('This course is not available'), findsOneWidget);
    });

    testWidgets('the discussion is present, disabled, and names its item', (
      tester,
    ) async {
      await openAt(
        tester,
        '/learn/course/${motion.id}',
        learn: FakeLearnGateway(),
      );
      final tile = find.descendant(
        of: find.byKey(const Key('course-discussion')),
        matching: find.byType(AisListRow),
      );
      await tester.ensureVisible(tile);
      expect(tester.widget<AisListRow>(tile).enabled, isFalse);
      expect(find.textContaining('S3-API-17'), findsOneWidget);
    });
  });

  group('buying', () {
    Future<void> buy(WidgetTester tester) async {
      await tester.tap(find.byKey(const Key('buy')));
      await tester.pumpAndSettle();
    }

    testWidgets(
      'pays through the aggregator, and the seat comes from the server',
      (tester) async {
        final learn = FakeLearnGateway();
        final sheet = FakeCheckoutLauncher();
        await openAt(
          tester,
          '/learn/course/${motion.id}',
          learn: learn,
          checkout: sheet,
        );
        // The webhook lands while the phone is polling.
        learn.onPaid = () =>
            learn.entitlementsValue = [held(motion.id, studentId: kavya.id)];
        final entitlementsBefore = learn.entitlementCalls;

        await buy(tester);

        expect(learn.buys.single, (courseId: motion.id, studentId: kavya.id));
        final opened = sheet.opened.single;
        expect(opened.checkout.orderId, 'order_Nq8xYz1234abcd');
        expect(opened.checkout.keyId, 'rzp_test_1234567890');
        // The amount is the server's, never one the phone worked out.
        expect(opened.checkout.amountPaise, 58882);
        expect(opened.description, motion.title);

        expect(find.text('Kavya Iyer has this course'), findsOneWidget);
        expect(learn.entitlementCalls, greaterThan(entitlementsBefore));
      },
    );

    testWidgets(
      'a sheet that says paid is not a seat until the server agrees',
      (tester) async {
        final learn = FakeLearnGateway()
          ..purchaseStatuses = [PurchaseStatus.pending];
        await openAt(tester, '/learn/course/${motion.id}', learn: learn);

        await buy(tester);
        expect(find.byKey(const Key('buy-awaiting')), findsOneWidget);
        expect(find.text('Kavya Iyer has this course'), findsNothing);
        // Asked a few times, not once and not forever.
        expect(learn.purchaseCalls, 3);

        learn
          ..purchaseStatuses = [PurchaseStatus.paid]
          ..onPaid = () =>
              learn.entitlementsValue = [held(motion.id, studentId: kavya.id)];
        await tester.ensureVisible(find.text('Check again'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Check again'));
        await tester.pumpAndSettle();
        expect(find.text('Kavya Iyer has this course'), findsOneWidget);
      },
    );

    testWidgets('a closed sheet is not paid, and is asked about once', (
      tester,
    ) async {
      final learn = FakeLearnGateway()
        ..purchaseStatuses = [PurchaseStatus.pending];
      final sheet = FakeCheckoutLauncher()..outcome = CheckoutOutcome.dismissed;
      await openAt(
        tester,
        '/learn/course/${motion.id}',
        learn: learn,
        checkout: sheet,
      );

      await buy(tester);
      expect(
        find.text('The payment was not completed. No money was taken.'),
        findsOneWidget,
      );
      expect(learn.purchaseCalls, 1);
      // Nothing is held, and buying again is still on offer.
      expect(
        tester.widget<AisButton>(find.byKey(const Key('buy'))).onPressed,
        isNotNull,
      );
    });

    testWidgets(
      'a UPI app that paid and then closed as cancelled is still paid',
      (tester) async {
        final learn = FakeLearnGateway();
        learn.onPaid = () =>
            learn.entitlementsValue = [held(motion.id, studentId: kavya.id)];
        final sheet = FakeCheckoutLauncher()
          ..outcome = CheckoutOutcome.dismissed;
        await openAt(
          tester,
          '/learn/course/${motion.id}',
          learn: learn,
          checkout: sheet,
        );

        await buy(tester);
        expect(find.text('Kavya Iyer has this course'), findsOneWidget);
      },
    );

    testWidgets('a failed payment says so', (tester) async {
      final learn = FakeLearnGateway()
        ..purchaseStatuses = [PurchaseStatus.failed];
      final sheet = FakeCheckoutLauncher()..outcome = CheckoutOutcome.failed;
      await openAt(
        tester,
        '/learn/course/${motion.id}',
        learn: learn,
        checkout: sheet,
      );

      await buy(tester);
      expect(find.byKey(const Key('buy-not-paid')), findsOneWidget);
      expect(find.textContaining('The payment failed'), findsOneWidget);
    });

    testWidgets('offline, nothing is opened and nothing is queued', (
      tester,
    ) async {
      final learn = FakeLearnGateway()
        ..buyFailure = const LearnFailure(LearnFailureKind.offline);
      final sheet = FakeCheckoutLauncher();
      await openAt(
        tester,
        '/learn/course/${motion.id}',
        learn: learn,
        checkout: sheet,
      );

      await buy(tester);
      expect(find.byKey(const Key('notice-offline')), findsOneWidget);
      expect(sheet.opened, isEmpty);
      expect(learn.purchaseCalls, 0);
    });

    testWidgets('a seat bought on another phone shows as held after the 409', (
      tester,
    ) async {
      final learn = FakeLearnGateway()
        ..buyFailure = const LearnFailure(LearnFailureKind.alreadyHeld);
      final sheet = FakeCheckoutLauncher();
      await openAt(
        tester,
        '/learn/course/${motion.id}',
        learn: learn,
        checkout: sheet,
      );
      learn.entitlementsValue = [held(motion.id, studentId: kavya.id)];

      await buy(tester);
      expect(sheet.opened, isEmpty);
      expect(find.text('Kavya Iyer has this course'), findsOneWidget);
    });

    testWidgets('withdrawn from sale between opening and buying', (
      tester,
    ) async {
      final learn = FakeLearnGateway()
        ..buyFailure = const LearnFailure(LearnFailureKind.notForSale);
      await openAt(tester, '/learn/course/${motion.id}', learn: learn);
      await buy(tester);
      expect(
        find.text('This course is not for sale any more.'),
        findsOneWidget,
      );
    });

    testWidgets('a parent buys for whichever child is selected', (
      tester,
    ) async {
      final learn = FakeLearnGateway();
      await pumpApp(
        tester,
        Flavor.parent,
        store: MemoryKeyValueStore({
          StoreKeys.session: storedSession(),
          StoreKeys.selectedChild: arjun.id,
        }),
        family: FakeFamilyGateway([kavya, arjun]),
        learn: learn,
      );
      GoRouter.of(
        tester.element(find.byType(Scaffold).first),
      ).push('/learn/course/${motion.id}');
      await tester.pumpAndSettle();

      expect(find.text('Buy for Arjun Iyer · ₹588.82'), findsOneWidget);
      await buy(tester);
      expect(learn.buys.single.studentId, arjun.id);
    });

    testWidgets('a parent with no child linked has nobody to buy for', (
      tester,
    ) async {
      await openAt(
        tester,
        '/learn/course/${motion.id}',
        learn: FakeLearnGateway(),
        family: FakeFamilyGateway([]),
      );
      expect(find.byKey(const Key('buy')), findsNothing);
      expect(find.textContaining('Link a child'), findsOneWidget);
    });

    testWidgets('the student app buys the seat for the signed-in person', (
      tester,
    ) async {
      final learn = FakeLearnGateway();
      final family = FakeFamilyGateway([kavya]);
      await openAt(
        tester,
        '/learn/course/${motion.id}',
        flavor: Flavor.student,
        learn: learn,
        family: family,
        // The pupil preset may not buy; a school that lets pupils buy gives
        // the cell, and the student app buys for the person signed in.
        access: FakeAccessGateway({...pupilPreset, 'course_purchases': 'W'}),
      );
      expect(find.text('Buy · ₹588.82'), findsOneWidget);
      await buy(tester);
      expect(learn.buys.single.studentId, isNull);
      expect(find.text('You have this course'), findsNothing);
      expect(find.text('Paid. The course is yours.'), findsOneWidget);
      // The student app never asks for a family.
      expect(family.calls, 0);
    });
  });
}
