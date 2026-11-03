@Tags(['golden'])
library;

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:ai_school_mobile_core/learn/learn_models.dart';
import 'package:ai_school_mobile_core/learn/lessons/lesson_content.dart';

import '../learn/fakes.dart';
import '../learn_fakes.dart';
import '../learn_open_fakes.dart';
import '../lesson_content_fakes.dart';
import '../community_fakes.dart';
import 'package:ai_school_mobile_core/learn/community/community.dart';
import '../proof_fakes.dart';
import '../support.dart';
import 'package:ai_school_mobile_core/auth/firebase_gateway.dart';
import 'package:ai_school_mobile_core/auth/firebase_prover.dart';

/// The standalone learning app (S3-MOB-20) as a phone shows it, 360 x 780: its
/// welcome, sign-up, home, explore and You tabs, in English and Hindi, and
/// Tamil where the words are longest. They are the proof that it does not
/// look like a school app: a gradient and a drawn scene where the school
/// apps have an ink band, rounded covers where they have flat rows, and its
/// own docked bar (S4-MOB-02) where they have a tab strip.
///
/// No dark set: the learning app is always in its light look, whatever the
/// phone asks (owner, 2026-10-28). Its dark theme is still defined, and the
/// kit's learn-nav golden keeps a dark picture of it.
///
/// Every screen is also drawn at its tightest - Tamil, 320 dp, 200% text
/// (`*.ta-320-200.png`, S4-MOB-01) - where an overlap that throws nothing
/// shows. The overflows that do throw are learn_app_fit_test.dart's.
void main() {
  final signedIn = MemoryKeyValueStore({StoreKeys.session: storedSession()});

  FakeLearnGateway courses() => FakeLearnGateway(
    catalogueValue: catalogue,
    entitlementsValue: const [
      Entitlement(
        courseId: 'course-motion',
        courseTitle: 'Motion and measurement',
        active: true,
      ),
    ],
    progressValue: {
      'course-motion': [ChildProgressFixture.of('self', 1, 2)],
    },
  );

  /// Taps [key], scrolling it into view first only when it is not already:
  /// at 320 dp and 200% text a button sits below the fold, and at the size
  /// the other goldens use nothing moves, so they are unchanged.
  Future<void> tap(WidgetTester tester, String key) async {
    final finder = find.byKey(Key(key));
    if (finder.hitTestable().evaluate().isEmpty) {
      await Scrollable.ensureVisible(
        tester.element(finder),
        alignmentPolicy: ScrollPositionAlignmentPolicy.keepVisibleAtEnd,
      );
      await tester.pumpAndSettle();
    }
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  void screen(
    String name,
    Future<void> Function(WidgetTester tester, Locale locale) open, {
    List<(Brightness, String)> looks = const [
      (Brightness.light, 'en'),
      (Brightness.light, 'hi'),
      (Brightness.light, 'ta'),
    ],
  }) {
    for (final (brightness, language) in looks) {
      final label = brightness == Brightness.dark ? 'dark' : language;
      testWidgets('$name · $label', (tester) async {
        tester.view
          ..physicalSize = const Size(720, 1560)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        // The home greets by the hour: pinned, so a golden is the same at any
        // time of day (every other golden does the same).
        await withClock(
          Clock.fixed(DateTime(2026, 10, 22, 9)),
          () => open(tester, Locale(language)),
        );
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/screens/learn-app-$name.$label.png'),
        );
      });
    }

    // And every screen at its tightest (S4-MOB-01): the narrowest phone, the
    // largest text, the longest words. learn_app_fit_test.dart fails on an
    // overflow; this is where an overlap that throws nothing shows.
    testWidgets('$name · ta at 320 dp and 200% text', (tester) async {
      tester.view
        ..physicalSize = const Size(640, 1560)
        ..devicePixelRatio = 2;
      addTearDown(tester.view.reset);
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await withClock(
        Clock.fixed(DateTime(2026, 10, 22, 9)),
        () => open(tester, const Locale('ta')),
      );
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('goldens/screens/learn-app-$name.ta-320-200.png'),
      );
    });
  }

  screen('welcome', (tester, locale) async {
    await pumpApp(tester, Flavor.learn, locale: locale);
  });

  // The sign-up form (S4-MOB-03): a name, a phone and the one 18+
  // confirmation, ticked. No age question before it.
  screen('phone', (tester, locale) async {
    await pumpApp(tester, Flavor.learn, locale: locale);
    await tap(tester, 'onboarding-skip-0');
    await tap(tester, 'welcome-start');
    await tap(tester, 'adult-confirm');
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'ta')]);

  // Google and the email link beside the phone code (S4-MOB-24), in a build
  // with Firebase: the way-in buttons, a new email's finishing form, an
  // email with no account, and the inbox step.
  Future<void> withProof(
    WidgetTester tester,
    Locale locale, {
    bool returning = false,
  }) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      overrides: [
        firebaseProverProvider.overrideWithValue(FakeProver()),
        firebaseSignInGatewayProvider.overrideWithValue(FakeFirebaseApi()),
      ],
    );
    await tap(tester, 'onboarding-skip-0');
    await tap(tester, returning ? 'welcome-sign-in' : 'welcome-start');
  }

  screen('sign-in-ways', (tester, locale) async {
    await withProof(tester, locale, returning: true);
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'hi')]);

  screen('proof-finish', (tester, locale) async {
    await withProof(tester, locale);
    await tap(tester, 'proof-google');
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'hi')]);

  screen('proof-no-account', (tester, locale) async {
    await withProof(tester, locale, returning: true);
    await tap(tester, 'proof-google');
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'hi')]);

  screen('proof-sent', (tester, locale) async {
    await withProof(tester, locale, returning: true);
    await tap(tester, 'proof-email');
    await tester.enterText(
      find.byKey(const Key('proof-email-field')),
      'priya@example.com',
    );
    await tap(tester, 'proof-send-link');
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'hi')]);

  screen('home', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
  });

  screen('home-new', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: FakeLearnGateway(catalogueValue: catalogue),
    );
  }, looks: const [(Brightness.light, 'en')]);

  // Just signed up, nobody added yet: the first-run card points to "Add
  // your child" (S4-MOB-03).
  screen('home-first-run', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: MemoryKeyValueStore({
        StoreKeys.session: storedSession(),
        StoreKeys.learnFirstRun: 'add-child',
      }),
      learn: FakeLearnGateway(catalogueValue: catalogue),
      open: FakeOpenGateway(),
    );
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'hi')]);

  screen('explore', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tap(tester, 'tab-explore');
  });

  // A course from the store: its cover, its lessons as a path, and the price
  // with the buy button pinned under it.
  screen('course', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: FakeLearnGateway(catalogueValue: catalogue),
    );
    await tap(tester, 'tab-explore');
    await tap(tester, 'course-${motion.id}');
  });

  // Held: the progress card, ticks on the path once finished, and the bar
  // leads back in.
  screen('course-held', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tap(tester, 'my-course-course-motion');
  }, looks: const [(Brightness.light, 'en')]);

  screen('lesson', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tap(tester, 'my-course-course-motion');
    await tap(tester, 'course-start');
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'ta')]);

  // A state in the learning app's own picture: nothing matches the search.
  screen('explore-none', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tap(tester, 'tab-explore');
    await tester.enterText(find.byKey(const Key('store-search')), 'zzzz');
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en')]);

  screen('you', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tap(tester, 'tab-you');
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'ta')]);

  // S3-MOB-21: learning for a child, the family with consent, purchases.
  screen('home-family', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
      open: FakeOpenGateway(children: [aarav]),
    );
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'ta')]);

  screen('family', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
      open: FakeOpenGateway(children: [aarav]),
    );
    await tap(tester, 'tab-you');
    await tap(tester, 'you-family');
  }, looks: const [(Brightness.light, 'en')]);

  screen('add-child', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
    );
    await tap(tester, 'tab-you');
    await tap(tester, 'you-family');
    await tap(tester, 'add-child');
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'hi')]);

  screen('purchase', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses(),
      open: FakeOpenGateway(purchasesValue: [openPurchase()]),
    );
    await tap(tester, 'tab-you');
    await tap(tester, 'you-purchases');
    await tap(tester, 'purchase-purchase-1');
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'ta')]);

  // The lessons that are read, answered or handed in (S4-MOB-09).
  Future<void> openKind(
    WidgetTester tester,
    Locale locale,
    LessonKind kind,
    FakeLessonContent content,
  ) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses()..courses = {motion.id: courseWith(kind)},
      overrides: [lessonContentGatewayProvider.overrideWithValue(content)],
    );
    await tap(tester, 'my-course-course-motion');
    await tap(tester, 'course-start');
  }

  screen(
    'lesson-text',
    (tester, locale) =>
        openKind(tester, locale, LessonKind.text, FakeLessonContent()),
    looks: const [(Brightness.light, 'en')],
  );

  // A quiz after a miss: each answer marked, the key, and another go.
  screen('lesson-quiz', (tester, locale) async {
    await openKind(tester, locale, LessonKind.quiz, FakeLessonContent());
    await tap(tester, 'opt-b');
    await tap(tester, 'opt-false');
    await tap(tester, 'quiz-submit');
    await tester.drag(find.byType(Scrollable).first, const Offset(0, -260));
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'hi')]);

  screen('lesson-assignment', (tester, locale) async {
    final content = FakeLessonContent()
      ..assignmentValue = const LearnerAssignment(
        brief:
            '## Your walk to school\n\nTime it, measure it, and work out '
            r'your speed: $v = \frac{d}{t}$.',
        images: {},
        acceptsText: true,
        acceptsFiles: true,
        suggestedDays: 3,
        state: SubmissionState.needsWork,
        rounds: [
          AssignmentRound(
            round: 1,
            state: SubmissionState.needsWork,
            body: '1.2 km in 15 minutes.',
            files: [],
            feedback: 'Good timing - now work out the speed in km/h.',
          ),
        ],
      );
    await openKind(tester, locale, LessonKind.assignment, content);
  }, looks: const [(Brightness.light, 'en')]);

  // A course's reviews and doubts (S4-MOB-10).
  Future<void> openCommunity(WidgetTester tester, Locale locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: signedIn,
      learn: courses()..courses = {motion.id: heldMotion},
      overrides: [communityGatewayProvider.overrideWithValue(FakeCommunity())],
    );
    await tap(tester, 'my-course-course-motion');
  }

  screen('course-reviews', (tester, locale) async {
    await openCommunity(tester, locale);
    await tap(tester, 'course-tab-2');
    await Scrollable.ensureVisible(
      tester.element(find.byKey(const Key('course-reviews'))),
    );
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en'), (Brightness.light, 'hi')]);

  screen('course-doubts', (tester, locale) async {
    await openCommunity(tester, locale);
    await tap(tester, 'course-tab-0');
    await Scrollable.ensureVisible(
      tester.element(find.byKey(const Key('course-doubts'))),
    );
    await tester.pumpAndSettle();
  }, looks: const [(Brightness.light, 'en')]);

  screen('doubt-thread', (tester, locale) async {
    await openCommunity(tester, locale);
    await tap(tester, 'course-tab-0');
    await tap(tester, 'doubt-d1');
  }, looks: const [(Brightness.light, 'en')]);
}
