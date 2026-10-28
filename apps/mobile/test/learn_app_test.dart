import 'package:ai_school_mobile/src/auth/auth_gateway.dart';
import 'package:ai_school_mobile/src/auth/session.dart';
import 'package:ai_school_mobile/src/learn/learn_failure.dart';
import 'package:ai_school_mobile/src/learn/learn_models.dart';
import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/learn_app/learn_course_parts.dart';
import 'package:ai_school_mobile/src/learn_app/learn_home.dart';
import 'package:ai_school_mobile/src/learn_app/learn_sign_in.dart';
import 'package:ai_school_mobile/src/learn_app/welcome_screen.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:ai_school_mobile/src/theme/ais_tokens.dart';
import 'package:ai_school_mobile/src/theme/theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'learn_fakes.dart';
import 'support.dart';

/// Signed out, the learning app greets first; one tap goes on to the age
/// question.
Future<void> pastWelcome(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('welcome-start')));
  await tester.pumpAndSettle();
}

/// The standalone learning app (S3-MOB-20).
void main() {
  group('the flavor', () {
    test('is its own app, in its own look', () {
      expect(Flavor.fromName('learn'), Flavor.learn);
      expect(Flavor.learn.brand, AisBrands.learn);
      // The school apps wear an accent; this one wears a brand.
      for (final f in [Flavor.parent, Flavor.student, Flavor.teacher]) {
        expect(f.brand, isNull);
      }
    });

    test('repaints the surfaces under every card, not only the accent', () {
      final school = aisTheme(Brightness.light, accent: AisAccents.indigo);
      final learn = aisTheme(Brightness.light, brand: AisBrands.learn);
      final a = school.extension<AisTokens>()!;
      final b = learn.extension<AisTokens>()!;
      expect(b.colorSurfacePaper, isNot(a.colorSurfacePaper));
      expect(b.colorSurfaceInk, isNot(a.colorSurfaceInk));
      expect(b.colorAccentIndigo, AisBrands.learn.light.accent.base);
      expect(b.colorSurfacePaper, AisBrands.learn.light.paper);
    });

    test('has a dark look too', () {
      final dark = aisTheme(Brightness.dark, brand: AisBrands.learn);
      expect(
        dark.extension<AisTokens>()!.colorSurfacePaper,
        AisBrands.learn.dark.paper,
      );
    });

    // Owner, 2026-10-28: the learning app is always light; a school app
    // still follows the phone.
    for (final (flavor, expected) in [
      (Flavor.learn, Brightness.light),
      (Flavor.parent, Brightness.dark),
    ]) {
      testWidgets('${flavor.name} on a phone set to dark is $expected', (
        tester,
      ) async {
        tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        await pumpApp(tester, flavor);
        final app = tester.widget<MaterialApp>(find.byType(MaterialApp));
        expect(app.darkTheme, isNotNull, reason: 'the dark theme stays');
        expect(
          Theme.of(tester.element(find.byType(Scaffold).first)).brightness,
          expected,
        );
      });
    }
  });

  group('sign-up', () {
    testWidgets('greets first, then asks the age, never "which school"', (
      tester,
    ) async {
      await pumpApp(tester, Flavor.learn);
      expect(find.byType(WelcomeScreen), findsOneWidget);
      expect(find.text('Learn smarter, start learning today'), findsOneWidget);
      expect(find.byKey(const Key('age-adult')), findsNothing);

      await pastWelcome(tester);
      expect(find.byType(LearnSignInScreen), findsOneWidget);
      expect(find.byKey(const Key('age-adult')), findsOneWidget);
      expect(find.byKey(const Key('school-field')), findsNothing);
    });

    testWidgets('under 18 is sent to a parent and nothing is sent', (
      tester,
    ) async {
      final auth = FakeAuthGateway();
      await pumpApp(tester, Flavor.learn, auth: auth);
      await pastWelcome(tester);
      await tester.tap(find.byKey(const Key('age-minor')));
      await tester.pumpAndSettle();

      expect(find.text('Ask a parent to join first'), findsOneWidget);
      expect(find.byKey(const Key('phone-field')), findsNothing);
      expect(auth.openRequests, isEmpty);

      await tester.tap(find.byKey(const Key('minor-back')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('age-adult')), findsOneWidget);
    });

    testWidgets('an adult signs up with a name, a phone and a code', (
      tester,
    ) async {
      final store = MemoryKeyValueStore();
      final auth = FakeAuthGateway();
      await pumpApp(tester, Flavor.learn, store: store, auth: auth);
      await pastWelcome(tester);

      await tester.tap(find.byKey(const Key('age-adult')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('name-field')), ' Priya ');
      await tester.enterText(
        find.byKey(const Key('phone-field')),
        '98765 43210',
      );
      await tester.tap(find.byKey(const Key('phone-send')));
      await tester.pumpAndSettle();

      // The open door, not a school's: no tenant slug travels.
      expect(auth.openRequests.single, '+919876543210');
      expect(auth.requests, isEmpty);

      await tester.enterText(find.byKey(const Key('code-field')), '123456');
      await tester.tap(find.byKey(const Key('code-verify')));
      await tester.pumpAndSettle();

      expect(auth.openSignUps.single, (
        phone: '+919876543210',
        fullName: 'Priya',
      ));
      expect(find.byType(LearnHome), findsOneWidget);
      final kept = Session.decode(store.values[StoreKeys.session]);
      expect(kept?.tenantSlug, 'open-learning');
    });

    testWidgets('a missing name stops before a code is sent', (tester) async {
      final auth = FakeAuthGateway();
      await pumpApp(tester, Flavor.learn, auth: auth);
      await pastWelcome(tester);
      await tester.tap(find.byKey(const Key('age-adult')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('phone-field')),
        '9876543210',
      );
      await tester.tap(find.byKey(const Key('phone-send')));
      await tester.pumpAndSettle();

      expect(find.text('Enter your name.'), findsOneWidget);
      expect(auth.openRequests, isEmpty);
    });

    testWidgets('a wrong code is refused and nobody is signed in', (
      tester,
    ) async {
      final store = MemoryKeyValueStore();
      await pumpApp(tester, Flavor.learn, store: store);
      await pastWelcome(tester);
      await tester.tap(find.byKey(const Key('age-adult')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('name-field')), 'Priya');
      await tester.enterText(
        find.byKey(const Key('phone-field')),
        '9876543210',
      );
      await tester.tap(find.byKey(const Key('phone-send')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('code-field')), '000000');
      await tester.tap(find.byKey(const Key('code-verify')));
      await tester.pumpAndSettle();

      expect(find.byType(LearnHome), findsNothing);
      expect(store.values[StoreKeys.session], isNull);
      expect(find.textContaining('not right'), findsOneWidget);
    });

    testWidgets('offline says so and keeps the form', (tester) async {
      final auth = FakeAuthGateway()
        ..requestFailure = const AuthFailure(AuthFailureKind.offline);
      await pumpApp(tester, Flavor.learn, auth: auth);
      await pastWelcome(tester);
      await tester.tap(find.byKey(const Key('age-adult')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('name-field')), 'Priya');
      await tester.enterText(
        find.byKey(const Key('phone-field')),
        '9876543210',
      );
      await tester.tap(find.byKey(const Key('phone-send')));
      await tester.pumpAndSettle();

      expect(find.textContaining('offline'), findsOneWidget);
      expect(find.byKey(const Key('phone-field')), findsOneWidget);
    });
  });

  group('signed in', () {
    Future<void> boot(WidgetTester tester, {FakeLearnGateway? learn}) =>
        pumpApp(
          tester,
          Flavor.learn,
          store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
          learn: learn ?? FakeLearnGateway(catalogueValue: catalogue),
        );

    testWidgets('has its own docked bar, not the school tab strip', (
      tester,
    ) async {
      await boot(tester);
      expect(find.byKey(const Key('learn-nav')), findsOneWidget);
      // Three tabs, every one named, docked at the foot of the screen.
      for (final (id, name) in [
        ('home', 'Home'),
        ('explore', 'Explore'),
        ('you', 'You'),
      ]) {
        expect(find.byKey(Key('tab-$id')), findsOneWidget);
        expect(
          find.descendant(
            of: find.byKey(Key('tab-$id')),
            matching: find.text(name),
          ),
          findsOneWidget,
        );
      }
      final screen = tester.getSize(find.byKey(const Key('learn-home')));
      final bar = tester.getRect(find.byKey(const Key('learn-nav')));
      expect(bar.width, screen.width);
      expect(bar.bottom, screen.height);
      expect(find.byType(NavigationBar), findsNothing);
      // No ink header band: the home leads with the learner's own greeting.
      expect(find.text('Your learning'), findsOneWidget);
    });

    testWidgets('each tab is a named, selectable button a thumb can hit', (
      tester,
    ) async {
      final semantics = tester.ensureSemantics();
      await boot(tester);
      expect(
        tester.getSemantics(find.byKey(const Key('tab-home'))),
        isSemantics(label: 'Home', isButton: true, isSelected: true),
      );
      expect(
        tester.getSemantics(find.byKey(const Key('tab-you'))),
        isSemantics(label: 'You', isButton: true, isSelected: false),
      );
      for (final id in learnTabs) {
        final size = tester.getSize(find.byKey(Key('tab-$id')));
        expect(size.height, greaterThanOrEqualTo(AisMobileLayout.touchTarget));
        expect(size.width, greaterThanOrEqualTo(AisMobileLayout.touchTarget));
      }
      await tester.tap(find.byKey(const Key('tab-you')));
      await tester.pumpAndSettle();
      expect(
        tester.getSemantics(find.byKey(const Key('tab-you'))),
        isSemantics(label: 'You', isSelected: true),
      );
      expect(
        tester.getSemantics(find.byKey(const Key('tab-home'))),
        isSemantics(label: 'Home', isSelected: false),
      );
      semantics.dispose();
    });

    testWidgets('the chosen tab survives turning the phone', (tester) async {
      await boot(tester);
      await tester.tap(find.byKey(const Key('tab-explore')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('store-search')), 'motion');
      await tester.pumpAndSettle();

      final upright = tester.view.physicalSize;
      tester.view.physicalSize = Size(upright.height, upright.width);
      addTearDown(tester.view.resetPhysicalSize);
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore')), findsOneWidget);
      expect(
        tester.getSemantics(find.byKey(const Key('tab-explore'))),
        isSemantics(isSelected: true),
      );
      // What the learner typed is still there: the tab was not rebuilt.
      expect(
        find.descendant(
          of: find.byKey(const Key('store-search')),
          matching: find.text('motion'),
        ),
        findsOneWidget,
      );

      tester.view.physicalSize = upright;
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('explore')), findsOneWidget);
    });

    testWidgets('a link to a tab opens the app on that tab', (tester) async {
      await boot(tester);
      final router = GoRouter.of(
        tester.element(find.byKey(const Key('learn-home'))),
      );

      router.go('/you');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('you')), findsOneWidget);
      expect(
        tester.getSemantics(find.byKey(const Key('tab-you'))),
        isSemantics(isSelected: true),
      );
      // One home page, not a second one stacked on the first.
      expect(find.byKey(const Key('learn-home')), findsOneWidget);

      router.go('/explore');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('explore')), findsOneWidget);

      // Choosing a tab moves the address, so a link back to the tab just
      // left still lands on it.
      await tester.tap(find.byKey(const Key('tab-home')));
      await tester.pumpAndSettle();
      expect(router.state.uri.toString(), '/');
      router.go('/explore');
      await tester.pumpAndSettle();
      expect(
        tester.getSemantics(find.byKey(const Key('tab-explore'))),
        isSemantics(isSelected: true),
      );

      // A tab nobody has is the home.
      router.go('/?tab=fees');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('learn-home')), findsOneWidget);
    });

    testWidgets('a learner with no course is invited to find one', (
      tester,
    ) async {
      await boot(tester);
      expect(find.byKey(const Key('my-courses-empty')), findsOneWidget);
      expect(find.text('Find your first course'), findsOneWidget);
      // The catalogue shows as a sideways row of covers.
      expect(find.byKey(const Key('for-you')), findsOneWidget);
      expect(find.byKey(Key('course-${motion.id}')), findsOneWidget);
    });

    testWidgets('a bought course shows as a continue card with its progress', (
      tester,
    ) async {
      final gateway = FakeLearnGateway(
        catalogueValue: catalogue,
        entitlementsValue: [
          Entitlement(
            courseId: motion.id,
            courseTitle: motion.title,
            active: true,
          ),
        ],
      );
      await boot(tester, learn: gateway);
      expect(find.byKey(Key('my-course-${motion.id}')), findsOneWidget);
      expect(find.text('Continue learning'), findsOneWidget);
    });

    testWidgets('explore searches, filters by subject and opens a course', (
      tester,
    ) async {
      await boot(tester);
      await tester.tap(find.byKey(const Key('tab-explore')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('explore')), findsOneWidget);
      expect(find.byKey(Key('course-${quadratics.id}')), findsOneWidget);

      await tester.tap(find.byKey(const Key('subject-Physics')));
      await tester.pumpAndSettle();
      expect(find.byKey(Key('course-${motion.id}')), findsOneWidget);
      expect(find.byKey(Key('course-${counting.id}')), findsNothing);

      await tester.enterText(find.byKey(const Key('store-search')), 'zzzz');
      await tester.pumpAndSettle();
      expect(find.text('Nothing matches'), findsOneWidget);
    });

    testWidgets('explore says so when the courses cannot be loaded', (
      tester,
    ) async {
      final gateway = FakeLearnGateway(catalogueValue: catalogue)
        ..catalogueFailure = const LearnFailure(LearnFailureKind.offline);
      await boot(tester, learn: gateway);
      await tester.tap(find.byKey(const Key('tab-explore')));
      await tester.pumpAndSettle();
      expect(find.text('Try again'), findsWidgets);
    });

    testWidgets('a course pins its price and the buy button under the page', (
      tester,
    ) async {
      final gateway = FakeLearnGateway(catalogueValue: catalogue);
      await boot(tester, learn: gateway);
      await tester.tap(find.byKey(const Key('tab-explore')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key('course-${motion.id}')));
      await tester.pumpAndSettle();

      // The price in the page, the button in the bar - the same purchase.
      expect(find.byKey(const Key('course-price')), findsOneWidget);
      expect(find.text('₹588.82'), findsWidgets);
      final scaffold = tester.widget<Scaffold>(
        find
            .ancestor(
              of: find.byKey(const Key('buy')),
              matching: find.byType(Scaffold),
            )
            .first,
      );
      expect(scaffold.bottomNavigationBar, isNotNull);
      // The lessons, as a path.
      expect(find.byKey(const Key('lesson-item-1')), findsOneWidget);

      await tester.tap(find.byKey(const Key('buy')));
      await tester.pumpAndSettle();
      expect(gateway.buys.single.courseId, motion.id);
    });

    testWidgets('a held course leads straight into its first lesson', (
      tester,
    ) async {
      await boot(
        tester,
        learn: FakeLearnGateway(
          catalogueValue: catalogue,
          entitlementsValue: [
            Entitlement(
              courseId: motion.id,
              courseTitle: motion.title,
              active: true,
            ),
          ],
        ),
      );
      await tester.tap(find.byKey(Key('my-course-${motion.id}')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('buy')), findsNothing);
      await tester.tap(find.byKey(const Key('course-start')));
      await tester.pumpAndSettle();
      expect(find.text('Lesson 1 of 2'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.byKey(const Key('next-lesson')),
        200,
      );
      expect(find.byKey(const Key('next-lesson')), findsOneWidget);
    });

    testWidgets('a course that cannot load says so, with a way back', (
      tester,
    ) async {
      final gateway = FakeLearnGateway(catalogueValue: catalogue)
        ..courseFailure = const LearnFailure(LearnFailureKind.offline);
      await boot(tester, learn: gateway);
      await tester.tap(find.byKey(const Key('tab-explore')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key('course-${motion.id}')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('state-offline')), findsOneWidget);
      await tester.tap(find.byType(LearnBackButton));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('explore')), findsOneWidget);
    });

    testWidgets('the You tab holds the language and sign-out', (tester) async {
      await boot(tester);
      await tester.tap(find.byKey(const Key('tab-you')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('language-menu')), findsOneWidget);
      expect(find.byKey(const Key('sign-out')), findsOneWidget);
    });
  });

  group('the languages', () {
    testWidgets('English, Tamil and Hindi are all on offer', (tester) async {
      await pumpApp(tester, Flavor.learn);
      await pastWelcome(tester);
      await tester.tap(find.byKey(const Key('language-menu')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('language-en')), findsOneWidget);
      expect(find.byKey(const Key('language-ta')), findsOneWidget);
      expect(find.byKey(const Key('language-hi')), findsOneWidget);
    });

    testWidgets('choosing Tamil changes the words on the screen', (
      tester,
    ) async {
      await pumpApp(tester, Flavor.learn);
      await pastWelcome(tester);
      await tester.tap(find.byKey(const Key('language-menu')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('language-ta')));
      await tester.pumpAndSettle();
      expect(find.text('ஒரு சிறிய கேள்வி'), findsOneWidget);
    });
  });
}
