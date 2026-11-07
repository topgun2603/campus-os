import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/checkout.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart';
import 'package:campus_os_mobile_core/learn_app/learn_motion.dart';
import 'package:campus_os_mobile_core/learn_app/open_models.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter_test/flutter_test.dart';

import 'learn_fakes.dart';
import 'learn_open_fakes.dart';
import 'support.dart';

/// The learning app for open learners (S3-MOB-21): learning for a child,
/// buying from the open catalogue, the family with consent, school links,
/// purchases and refunds.
void main() {
  Future<MemoryKeyValueStore> boot(
    WidgetTester tester, {
    FakeLearnGateway? learn,
    FakeOpenGateway? open,
    FakeCheckoutLauncher? checkout,
    Map<String, String> kept = const {},
  }) async {
    phoneSized(tester);
    final store = MemoryKeyValueStore({
      StoreKeys.session: storedSession(),
      ...kept,
    });
    await pumpApp(
      tester,
      Flavor.learn,
      store: store,
      learn: learn ?? FakeLearnGateway(catalogueValue: catalogue),
      open: open,
      checkout: checkout,
    );
    return store;
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    final finder = find.byKey(Key(key));
    await tester.ensureVisible(finder);
    await tester.pumpAndSettle();
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  Future<void> openCourse(WidgetTester tester) async {
    await tapKey(tester, 'tab-explore');
    await tapKey(tester, 'course-${motion.id}');
  }

  Future<void> openYou(WidgetTester tester, String card) async {
    await tapKey(tester, 'tab-you');
    await tapKey(tester, card);
  }

  group('who is learning', () {
    testWidgets('with no child there is nothing to switch', (tester) async {
      await boot(tester);
      expect(find.byKey(const Key('learner-switcher')), findsNothing);
    });

    testWidgets('choosing a child buys for them, and is remembered', (
      tester,
    ) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue);
      final store = await boot(
        tester,
        learn: learn,
        open: FakeOpenGateway(children: [aarav]),
      );
      expect(find.byKey(const Key('learner-switcher')), findsOneWidget);
      await tapKey(tester, 'learner-${aarav.id}');
      expect(store.values[StoreKeys.learnLearner], aarav.id);

      await openCourse(tester);
      await tapKey(tester, 'buy');
      expect(learn.buys.single.studentId, aarav.id);
    });

    testWidgets('a child no longer in the family falls back to the parent', (
      tester,
    ) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue);
      await boot(
        tester,
        learn: learn,
        kept: {StoreKeys.learnLearner: 'child-gone'},
      );
      await openCourse(tester);
      await tapKey(tester, 'buy');
      expect(learn.buys.single.studentId, isNull);
    });
  });

  group('the course page', () {
    testWidgets('lessons wait for a buyer; no discussion; the refund promise', (
      tester,
    ) async {
      await boot(
        tester,
        learn: FakeLearnGateway(
          catalogueValue: catalogue,
          courses: {
            motion.id: const CourseDetail(
              course: motion,
              lessons: [],
              lessonsLocked: true,
            ),
          },
          prices: {
            motion.id: const Price(
              pricePaise: 49900,
              taxPaise: 8982,
              totalPaise: 58882,
              gstRateBp: 1800,
              onSale: true,
              refundPolicy: 'Within 7 days, under 20% watched.',
            ),
          },
        ),
      );
      await openCourse(tester);
      expect(find.byKey(const Key('refund-policy')), findsOneWidget);
      await tapKey(tester, 'course-tab-1'); // Curriculum
      expect(find.byKey(const Key('lessons-locked')), findsOneWidget);
      await tapKey(tester, 'course-tab-0'); // About
      expect(find.textContaining('Within 7 days'), findsOneWidget);
      // Open learners do not join course discussions at launch (C9).
      expect(find.byKey(const Key('course-discussion')), findsNothing);
      // The buy button is the parent's: no "ask a parent" in this app.
      expect(find.byKey(const Key('ask-a-parent')), findsNothing);
      expect(find.byKey(const Key('buy')), findsOneWidget);
    });

    testWidgets('lessons finished are ticked one by one', (tester) async {
      await boot(
        tester,
        learn: FakeLearnGateway(
          catalogueValue: catalogue,
          entitlementsValue: [held(motion.id)],
          courses: {
            motion.id: const CourseDetail(
              course: motion,
              seatId: 'purchase-1',
              lessons: [
                Lesson(
                  contentItemId: 'item-1',
                  position: 1,
                  title: 'What is speed?',
                  kind: LessonKind.video,
                  done: true,
                ),
                lessonTwo,
              ],
            ),
          },
        ),
      );
      await tapKey(tester, 'my-course-${motion.id}');
      // Continue goes to the first lesson not finished.
      await tapKey(tester, 'course-start');
      expect(find.textContaining('Lesson 2 of 2'), findsOneWidget);
    });

    testWidgets('paid: the server says so, and confetti', (tester) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue)
        ..purchaseStatuses = [PurchaseStatus.pending, PurchaseStatus.paid];
      learn.onPaid = () => learn.entitlementsValue = [held(motion.id)];
      await boot(tester, learn: learn);
      await openCourse(tester);
      await tapKey(tester, 'buy');
      expect(learn.purchaseCalls, 2);
      expect(find.byType(LearnConfetti), findsOneWidget);
      expect(find.byKey(const Key('course-start')), findsOneWidget);
    });

    testWidgets('the sheet said paid and the bank has not: it waits', (
      tester,
    ) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue)
        ..purchaseStatuses = [PurchaseStatus.pending];
      await boot(tester, learn: learn);
      await openCourse(tester);
      await tapKey(tester, 'buy');
      expect(find.byKey(const Key('buy-awaiting')), findsOneWidget);
      expect(find.byType(LearnConfetti), findsNothing);
    });

    testWidgets('a closed sheet is not a payment', (tester) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue)
        ..purchaseStatuses = [PurchaseStatus.pending];
      await boot(
        tester,
        learn: learn,
        checkout: FakeCheckoutLauncher()..outcome = CheckoutOutcome.dismissed,
      );
      await openCourse(tester);
      await tapKey(tester, 'buy');
      expect(find.byKey(const Key('buy-not-paid')), findsOneWidget);
    });

    testWidgets('a replayed purchase (409) is shown as held', (tester) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue)
        ..buyFailure = const LearnFailure(LearnFailureKind.alreadyHeld);
      await boot(tester, learn: learn);
      await openCourse(tester);
      final before = learn.entitlementCalls;
      await tapKey(tester, 'buy');
      expect(find.byKey(const Key('buy-refused')), findsOneWidget);
      expect(learn.entitlementCalls, greaterThan(before));
    });

    testWidgets('the aggregator not answering says nothing was charged', (
      tester,
    ) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue)
        ..buyFailure = const LearnFailure(LearnFailureKind.unavailable);
      await boot(tester, learn: learn);
      await openCourse(tester);
      await tapKey(tester, 'buy');
      expect(find.textContaining('Nothing was charged'), findsOneWidget);
    });

    testWidgets('offline, nothing is opened', (tester) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue)
        ..buyFailure = const LearnFailure(LearnFailureKind.offline);
      final sheet = FakeCheckoutLauncher();
      await boot(tester, learn: learn, checkout: sheet);
      await openCourse(tester);
      await tapKey(tester, 'buy');
      expect(sheet.opened, isEmpty);
      expect(find.byKey(const Key('buy-refused')), findsOneWidget);
    });
  });

  group('the family', () {
    Future<void> fillChild(WidgetTester tester) async {
      await tester.enterText(find.byKey(const Key('child-name')), 'Diya');
      await tester.pumpAndSettle();
      await tapKey(tester, 'consent-agree');
    }

    testWidgets('a child is added with the text shown and its version', (
      tester,
    ) async {
      final open = FakeOpenGateway();
      await boot(tester, open: open);
      await openYou(tester, 'you-family');
      expect(find.byKey(const ValueKey('state-empty')), findsOneWidget);
      await tapKey(tester, 'add-child');
      expect(find.text(childConsent.body), findsOneWidget);

      // Not without consent.
      await tester.enterText(find.byKey(const Key('child-name')), 'Diya');
      await tester.pumpAndSettle();
      await tapKey(tester, 'add-child-submit');
      expect(open.added, isEmpty);

      await tapKey(tester, 'consent-agree');
      await tapKey(tester, 'add-child-submit');
      expect(open.added.single.version, childConsent.version);
      expect(open.added.single.key.length, greaterThanOrEqualTo(8));
      expect(find.byKey(const Key('child-child-1')), findsOneWidget);
    });

    testWidgets('a changed text (409) is shown again and agreed afresh', (
      tester,
    ) async {
      final open = FakeOpenGateway();
      open
        ..nextFailure = const LearnFailure(LearnFailureKind.consentChanged)
        ..onFailure = () =>
            open.texts[ConsentPurpose.childAccount] = childConsentV2;
      await boot(tester, open: open);
      await openYou(tester, 'you-family');
      await tapKey(tester, 'add-child');
      await fillChild(tester);
      await tapKey(tester, 'add-child-submit');

      expect(find.byKey(const Key('add-child-failed')), findsOneWidget);
      expect(find.text(childConsentV2.body), findsOneWidget);
      final box = tester.widget<CheckboxListTile>(
        find.byKey(const Key('consent-agree')),
      );
      expect(box.value, isFalse);

      await tapKey(tester, 'consent-agree');
      await tapKey(tester, 'add-child-submit');
      expect(open.added.last.version, childConsentV2.version);
      // Nothing was written by the refused one: a fresh consent, a fresh key.
      expect(open.added.last.key, isNot(open.added.first.key));
      expect(open.children.single.consentVersion, childConsentV2.version);
    });

    testWidgets('offline keeps the form, and the retry replays the key', (
      tester,
    ) async {
      final open = FakeOpenGateway()
        ..nextFailure = const LearnFailure(LearnFailureKind.offline);
      await boot(tester, open: open);
      await openYou(tester, 'you-family');
      await tapKey(tester, 'add-child');
      await fillChild(tester);
      await tapKey(tester, 'add-child-submit');
      expect(find.byKey(const Key('notice-offline')), findsOneWidget);
      expect(open.children, isEmpty);

      await tapKey(tester, 'add-child-submit');
      expect(open.added, hasLength(2));
      expect(open.added[1].key, open.added[0].key);
      expect(open.children, hasLength(1));
    });

    testWidgets('withdrawing consent asks first, then removes the profile', (
      tester,
    ) async {
      final open = FakeOpenGateway(children: [aarav]);
      final store = await boot(
        tester,
        open: open,
        kept: {StoreKeys.learnLearner: aarav.id},
      );
      await openYou(tester, 'you-family');
      await tapKey(tester, 'withdraw-${aarav.id}');
      expect(find.byKey(const Key('confirm-dialog')), findsOneWidget);
      await tapKey(tester, 'confirm-cancel');
      expect(open.withdrawn, isEmpty);

      await tapKey(tester, 'withdraw-${aarav.id}');
      await tapKey(tester, 'confirm-ok');
      expect(open.withdrawn, [aarav.id]);
      expect(find.byKey(Key('child-${aarav.id}')), findsNothing);
      // Learning as the child just removed: back to the parent.
      expect(store.values[StoreKeys.learnLearner], isNull);
    });

    testWidgets('a withdrawal that fails keeps the child and says why', (
      tester,
    ) async {
      final open = FakeOpenGateway(children: [aarav])
        ..nextFailure = const LearnFailure(LearnFailureKind.server);
      await boot(tester, open: open);
      await openYou(tester, 'you-family');
      await tapKey(tester, 'withdraw-${aarav.id}');
      await tapKey(tester, 'confirm-ok');
      expect(find.byKey(const Key('withdraw-failed')), findsOneWidget);
      expect(find.byKey(Key('child-${aarav.id}')), findsOneWidget);
    });

    testWidgets('a family that cannot load is offline, not empty', (
      tester,
    ) async {
      final open = FakeOpenGateway()
        ..familyFailure = const LearnFailure(LearnFailureKind.offline);
      await boot(tester, open: open);
      await openYou(tester, 'you-family');
      expect(find.byKey(const ValueKey('state-offline')), findsWidgets);
      expect(find.byKey(const ValueKey('state-empty')), findsNothing);
    });

    testWidgets('the consent text that cannot load blocks adding', (
      tester,
    ) async {
      final open = FakeOpenGateway()
        ..consentFailure = const LearnFailure(LearnFailureKind.server);
      await boot(tester, open: open);
      await openYou(tester, 'you-family');
      await tapKey(tester, 'add-child');
      await tester.enterText(find.byKey(const Key('child-name')), 'Diya');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('consent-agree')), findsNothing);
      await tapKey(tester, 'add-child-submit');
      expect(open.added, isEmpty);
    });
  });

  group('school links', () {
    Future<void> fillLink(WidgetTester tester) async {
      await tester.enterText(
        find.byKey(const Key('link-school-code')),
        'greenwood-public',
      );
      await tester.enterText(find.byKey(const Key('link-code')), '7k2qf-9xm4a');
      await tester.enterText(
        find.byKey(const Key('link-relationship')),
        'Mother',
      );
      await tester.pumpAndSettle();
      await tapKey(tester, 'consent-agree');
    }

    testWidgets('links with a code, for the child chosen', (tester) async {
      final open = FakeOpenGateway(children: [aarav]);
      await boot(tester, open: open);
      await openYou(tester, 'you-schools');
      expect(find.byKey(const ValueKey('state-empty')), findsOneWidget);
      await tapKey(tester, 'link-school');
      await fillLink(tester);
      await tapKey(tester, 'link-child-${aarav.id}');
      await tapKey(tester, 'link-submit');
      expect(open.linked.single.code, '7K2QF-9XM4A');
      expect(open.linked.single.version, linkConsent.version);
      expect(open.linked.single.learner, aarav.id);
      expect(find.byKey(const Key('link-link-1')), findsOneWidget);
    });

    testWidgets('a wrong code says so and keeps the form', (tester) async {
      final open = FakeOpenGateway()
        ..nextFailure = const LearnFailure(LearnFailureKind.invalidCode);
      await boot(tester, open: open);
      await openYou(tester, 'you-schools');
      await tapKey(tester, 'link-school');
      await fillLink(tester);
      await tapKey(tester, 'link-submit');
      expect(find.textContaining('That code is not valid'), findsOneWidget);
      expect(find.byKey(const Key('link-code')), findsOneWidget);
    });

    testWidgets('too many wrong codes says to wait', (tester) async {
      final open = FakeOpenGateway()
        ..nextFailure = const LearnFailure(LearnFailureKind.tooMany);
      await boot(tester, open: open);
      await openYou(tester, 'you-schools');
      await tapKey(tester, 'link-school');
      await fillLink(tester);
      await tapKey(tester, 'link-submit');
      expect(find.textContaining('Wait 15 minutes'), findsOneWidget);
    });

    testWidgets('a bad school code never leaves the phone', (tester) async {
      final open = FakeOpenGateway();
      await boot(tester, open: open);
      await openYou(tester, 'you-schools');
      await tapKey(tester, 'link-school');
      await fillLink(tester);
      await tester.enterText(
        find.byKey(const Key('link-school-code')),
        'Not A Slug!',
      );
      await tester.pumpAndSettle();
      await tapKey(tester, 'link-submit');
      expect(open.linked, isEmpty);
    });

    testWidgets('unlinking asks first', (tester) async {
      final open = FakeOpenGateway(linksValue: [greenwood]);
      await boot(tester, open: open);
      await openYou(tester, 'you-schools');
      await tapKey(tester, 'unlink-${greenwood.id}');
      await tapKey(tester, 'confirm-ok');
      expect(open.unlinked, [greenwood.id]);
      expect(find.byKey(Key('unlink-${greenwood.id}')), findsNothing);
      expect(find.textContaining('Unlinked on'), findsOneWidget);
    });
  });

  group('purchases and refunds', () {
    testWidgets('nothing bought is said so', (tester) async {
      await boot(tester);
      await openYou(tester, 'you-purchases');
      expect(find.byKey(const ValueKey('state-empty')), findsOneWidget);
    });

    testWidgets('offline and refused are their own states', (tester) async {
      final open = FakeOpenGateway()
        ..purchasesFailure = const LearnFailure(LearnFailureKind.offline);
      await boot(tester, open: open);
      await openYou(tester, 'you-purchases');
      expect(find.byKey(const ValueKey('state-offline')), findsOneWidget);

      open.purchasesFailure = const LearnFailure(LearnFailureKind.forbidden);
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('state-noPermission')), findsOneWidget);
    });

    testWidgets('a purchase shows its invoice and is refunded on asking', (
      tester,
    ) async {
      final open = FakeOpenGateway(purchasesValue: [openPurchase()]);
      await boot(tester, open: open);
      await openYou(tester, 'you-purchases');
      await tapKey(tester, 'purchase-purchase-1');
      expect(find.text('MP/2627/0007'), findsOneWidget);

      final ask = find.byKey(const Key('refund-ask'));
      await tester.ensureVisible(ask);
      // A reason first.
      expect(tester.widget<CosButton>(ask).onPressed, isNull);
      await tester.enterText(
        find.byKey(const Key('refund-reason')),
        'Too hard for my child',
      );
      await tester.pumpAndSettle();
      await tapKey(tester, 'refund-ask');
      await tapKey(tester, 'confirm-ok');
      expect(open.refundsAsked.single.reason, 'Too hard for my child');
      expect(find.byKey(const Key('refund-status')), findsOneWidget);
    });

    testWidgets('outside the promise, the page says why and offers nothing', (
      tester,
    ) async {
      final open = FakeOpenGateway(
        purchasesValue: [
          openPurchase(
            refundable: false,
            refusal: RefundRefusal.watchedTooMuch,
          ),
        ],
      );
      await boot(tester, open: open);
      await openYou(tester, 'you-purchases');
      await tapKey(tester, 'purchase-purchase-1');
      expect(find.byKey(const Key('refund-refused')), findsOneWidget);
      expect(find.textContaining('Too much of this course'), findsOneWidget);
      expect(find.byKey(const Key('refund-ask')), findsNothing);
    });

    testWidgets('asked already (409) shows where it stands', (tester) async {
      final open = FakeOpenGateway(purchasesValue: [openPurchase()]);
      open
        ..nextFailure = const LearnFailure(LearnFailureKind.alreadyHeld)
        ..onFailure = () =>
            open.purchasesValue = [openPurchase(refund: RefundStatus.open)];
      await boot(tester, open: open);
      await openYou(tester, 'you-purchases');
      await tapKey(tester, 'purchase-purchase-1');
      await tester.enterText(
        find.byKey(const Key('refund-reason')),
        'Bought twice',
      );
      await tester.pumpAndSettle();
      await tapKey(tester, 'refund-ask');
      await tapKey(tester, 'confirm-ok');
      expect(find.byKey(const Key('refund-failed')), findsNothing);
      expect(find.byKey(const Key('refund-status')), findsOneWidget);
      expect(find.text('Refund being reviewed'), findsWidgets);
    });

    testWidgets('a refund the aggregator did not answer can be asked again', (
      tester,
    ) async {
      final open = FakeOpenGateway(purchasesValue: [openPurchase()])
        ..nextFailure = const LearnFailure(LearnFailureKind.unavailable);
      await boot(tester, open: open);
      await openYou(tester, 'you-purchases');
      await tapKey(tester, 'purchase-purchase-1');
      await tester.enterText(
        find.byKey(const Key('refund-reason')),
        'Not what I expected',
      );
      await tester.pumpAndSettle();
      await tapKey(tester, 'refund-ask');
      await tapKey(tester, 'confirm-ok');
      expect(find.byKey(const Key('refund-failed')), findsOneWidget);
      expect(find.byKey(const Key('refund-ask')), findsOneWidget);
    });
  });

  group('learning, offline first', () {
    const seated = CourseDetail(
      course: motion,
      seatId: 'purchase-1',
      lessons: [lessonOne, lessonTwo],
    );

    Future<void> openLesson(
      WidgetTester tester,
      FakeLearnGateway learn,
      FakeVideos videos,
    ) async {
      phoneSized(tester);
      await pumpApp(
        tester,
        Flavor.learn,
        store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
        learn: learn,
        videos: videos,
      );
      GoRouter.of(
        tester.element(find.byType(Scaffold).first),
      ).push('/learn/course/${motion.id}/lesson/item-1');
      await tester.pumpAndSettle();
    }

    Future<void> watch(
      WidgetTester tester,
      FakeLessonVideo video,
      int to,
    ) async {
      await tester.tap(find.byKey(const Key('play-pause')));
      await tester.pump();
      for (var s = 0; s <= to; s++) {
        video.at(Duration(seconds: s));
        await tester.pump();
      }
      await tester.tap(find.byKey(const Key('play-pause')));
      await tester.pumpAndSettle();
    }

    testWidgets('progress goes against the purchase, and replays safely', (
      tester,
    ) async {
      final learn = FakeLearnGateway(
        catalogueValue: catalogue,
        courses: {motion.id: seated},
        entitlementsValue: [held(motion.id)],
      )..syncFailure = const LearnFailure(LearnFailureKind.offline);
      final videos = FakeVideos();
      await openLesson(tester, learn, videos);
      await watch(tester, videos.last, 3);

      final first = learn.synced.single.single;
      expect(first.studentId, 'purchase-1');
      expect(first.idempotencyKey, 'progress:purchase-1:item-1:1');
      // The parent learning for themselves is told it waits on the phone.
      expect(find.byKey(const Key('progress-notice')), findsOneWidget);

      learn.syncFailure = null;
      await tester.tap(find.byKey(const Key('play-pause')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('play-pause')));
      await tester.pumpAndSettle();
      final replay = learn.synced.last.single;
      expect(replay.idempotencyKey, first.idempotencyKey);
      expect(find.byKey(const Key('progress-notice')), findsNothing);
    });

    testWidgets('a lesson not bought is not played', (tester) async {
      final learn = FakeLearnGateway(catalogueValue: catalogue)
        ..playbackFailure = const LearnFailure(LearnFailureKind.notEntitled);
      final videos = FakeVideos();
      await openLesson(tester, learn, videos);
      expect(videos.made, isEmpty);
      expect(find.byKey(const ValueKey('state-noPermission')), findsOneWidget);
    });
  });

  group('the You tab', () {
    testWidgets('names the parent and their number, and leads everywhere', (
      tester,
    ) async {
      await boot(tester, kept: {StoreKeys.learnPhone: '+919876543210'});
      await tapKey(tester, 'tab-you');
      expect(find.text('Priya Sharma'), findsOneWidget);
      expect(find.text('+919876543210'), findsOneWidget);
      for (final key in [
        'you-purchases',
        'you-family',
        'you-schools',
        'you-privacy',
        'sign-out',
      ]) {
        expect(find.byKey(Key(key)), findsOneWidget);
      }
      await tapKey(tester, 'you-privacy');
      await tester.scrollUntilVisible(
        find.byKey(const Key('read-child-consent')),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tapKey(tester, 'read-child-consent');
      expect(find.text(childConsent.body), findsOneWidget);
    });

    testWidgets('signing out forgets the learner and the number', (
      tester,
    ) async {
      final store = await boot(
        tester,
        open: FakeOpenGateway(children: [aarav]),
        kept: {
          StoreKeys.learnPhone: '+919876543210',
          StoreKeys.learnLearner: aarav.id,
        },
      );
      await tapKey(tester, 'tab-you');
      await tapKey(tester, 'sign-out');
      expect(store.values[StoreKeys.learnPhone], isNull);
      expect(store.values[StoreKeys.learnLearner], isNull);
    });
  });
}
