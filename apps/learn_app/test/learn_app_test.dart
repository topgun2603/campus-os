import 'package:ai_school_mobile_core/auth/auth_gateway.dart';
import 'package:ai_school_mobile_core/auth/session.dart';
import 'package:ai_school_mobile_core/learn/learn_failure.dart';
import 'package:ai_school_mobile_core/learn/learn_models.dart';
import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_learn/src/learn_app/family_screens.dart';
import 'package:ai_school_learn/src/learn_app/learn_home.dart';
import 'package:ai_school_learn/src/learn_app/learn_sign_in.dart';
import 'package:ai_school_learn/src/learn_app/welcome_screen.dart';
import 'package:ai_school_learn/src/learn_app/you_tab.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/theme/theme.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'learn_fakes.dart';
import 'learn_open_fakes.dart';
import 'support.dart';

/// Signed out, the learning app greets first; one tap goes on to the
/// sign-up form.
Future<void> pastWelcome(WidgetTester tester) async {
  // Past the slides to "Ready to start learning?" (S4-MOB-22).
  await tester.tap(find.byKey(const Key('onboarding-skip-0')));
  await tester.pumpAndSettle();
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

    // Owner, 2026-10-28: the learning app is always light. That a school
    // app still follows the phone is apps/mobile's app_test (S4-MOB-07).
    for (final (flavor, expected) in [(Flavor.learn, Brightness.light)]) {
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
    /// The form, filled: a name, a phone and, unless told not to, the 18+
    /// confirmation.
    Future<void> fill(WidgetTester tester, {bool confirm = true}) async {
      await tester.enterText(find.byKey(const Key('name-field')), ' Priya ');
      await tester.enterText(
        find.byKey(const Key('phone-field')),
        '98765 43210',
      );
      if (confirm) {
        await tester.ensureVisible(find.byKey(const Key('adult-confirm')));
        await tester.tap(find.byKey(const Key('adult-confirm')));
      }
      await tester.pumpAndSettle();
    }

    Future<void> send(WidgetTester tester) async {
      await tester.ensureVisible(find.byKey(const Key('phone-send')));
      await tester.tap(find.byKey(const Key('phone-send')));
      await tester.pumpAndSettle();
    }

    testWidgets('greets first, then the form: no age question, no school', (
      tester,
    ) async {
      await pumpApp(tester, Flavor.learn);
      expect(find.byType(WelcomeScreen), findsOneWidget);
      expect(find.byKey(const Key('onboarding')), findsOneWidget);
      expect(find.byKey(const Key('name-field')), findsNothing);

      await pastWelcome(tester);
      expect(find.byType(LearnSignInScreen), findsOneWidget);
      expect(find.byKey(const Key('name-field')), findsOneWidget);
      expect(find.byKey(const Key('adult-confirm')), findsOneWidget);
      expect(find.byKey(const Key('school-field')), findsNothing);
      // There is no child's path at all (ADR-0020 section 4, as amended).
      for (final gone in ['age-adult', 'age-minor', 'minor-back']) {
        expect(find.byKey(Key(gone)), findsNothing);
      }
      expect(find.textContaining('under 18'), findsNothing);
    });

    testWidgets('the send button sleeps until 18+ is confirmed', (
      tester,
    ) async {
      final semantics = tester.ensureSemantics();
      final auth = FakeAuthGateway();
      await pumpApp(tester, Flavor.learn, auth: auth);
      await pastWelcome(tester);
      await fill(tester, confirm: false);

      expect(
        tester.getSemantics(find.byKey(const Key('adult-confirm'))),
        isSemantics(
          label:
              'I am 18 or older. Parents add their children after '
              'signing up.',
          hasCheckedState: true,
          isChecked: false,
          hasTapAction: true,
        ),
      );
      await send(tester);
      expect(auth.openRequests, isEmpty, reason: 'nothing sent unconfirmed');
      expect(find.byKey(const Key('code-field')), findsNothing);

      // Ticked: awake, and a tap sends.
      await tester.tap(find.byKey(const Key('adult-confirm')));
      await tester.pumpAndSettle();
      expect(
        tester.getSemantics(find.byKey(const Key('adult-confirm'))),
        isSemantics(hasCheckedState: true, isChecked: true),
      );
      await send(tester);
      expect(auth.openRequests.single, '+919876543210');

      // Changing the number keeps the confirmation.
      await tester.tap(find.byKey(const Key('change-number')));
      await tester.pumpAndSettle();
      expect(
        tester.getSemantics(find.byKey(const Key('adult-confirm'))),
        isSemantics(hasCheckedState: true, isChecked: true),
      );
      semantics.dispose();
    });

    testWidgets('an adult signs up with a name, a phone, 18+ and a code', (
      tester,
    ) async {
      final store = MemoryKeyValueStore();
      final auth = FakeAuthGateway();
      await pumpApp(tester, Flavor.learn, store: store, auth: auth);
      await pastWelcome(tester);
      await fill(tester);
      await send(tester);

      // The open door, not a school's: no tenant slug travels.
      expect(auth.openRequests.single, '+919876543210');
      expect(auth.requests, isEmpty);

      await tester.enterText(find.byKey(const Key('code-field')), '123456');
      await tester.tap(find.byKey(const Key('code-verify')));
      await tester.pumpAndSettle();

      expect(auth.adultConfirmations, [true]);
      expect(auth.openSignUps.single, (
        phone: '+919876543210',
        fullName: 'Priya',
      ));
      expect(find.byType(LearnHome), findsOneWidget);
      final kept = Session.decode(store.values[StoreKeys.session]);
      expect(kept?.tenantSlug, 'open-learning');
    });

    testWidgets('a returning learner signs in with a phone and a code only', (
      tester,
    ) async {
      final store = MemoryKeyValueStore();
      final auth = FakeAuthGateway();
      await pumpApp(tester, Flavor.learn, store: store, auth: auth);
      await tester.tap(find.byKey(const Key('onboarding-skip-0')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('welcome-sign-in')));
      await tester.pumpAndSettle();

      expect(find.textContaining('Welcome back'), findsOneWidget);
      // Nothing to fill but the number: the name and the 18+ declaration
      // were given at sign-up.
      expect(find.byKey(const Key('name-field')), findsNothing);
      expect(find.byKey(const Key('adult-confirm')), findsNothing);

      await tester.enterText(
        find.byKey(const Key('phone-field')),
        '98765 43210',
      );
      await send(tester);
      // The OTP door a school uses, on the open tenant; no sign-up.
      expect(auth.requests.single, (
        tenantSlug: 'open-learning',
        phone: '+919876543210',
      ));
      expect(auth.openRequests, isEmpty);

      await tester.enterText(find.byKey(const Key('code-field')), '123456');
      await tester.tap(find.byKey(const Key('code-verify')));
      await tester.pumpAndSettle();
      expect(auth.verifications, ['123456']);
      expect(auth.openSignUps, isEmpty, reason: 'nothing is created');
      expect(find.byType(LearnHome), findsOneWidget);
      expect(
        store.values[StoreKeys.learnFirstRun],
        isNull,
        reason: 'a returning parent is not shown the first-run card',
      );
    });

    testWidgets('each form links to the other', (tester) async {
      await pumpApp(tester, Flavor.learn);
      await pastWelcome(tester);
      expect(find.byKey(const Key('name-field')), findsOneWidget);
      await tester.ensureVisible(find.byKey(const Key('sign-in-switch-login')));
      await tester.tap(find.byKey(const Key('sign-in-switch-login')));
      await tester.pumpAndSettle();
      expect(find.textContaining('Welcome back'), findsOneWidget);
      expect(find.byKey(const Key('name-field')), findsNothing);
      await tester.ensureVisible(find.byKey(const Key('sign-in-switch')));
      await tester.tap(find.byKey(const Key('sign-in-switch')));
      await tester.pumpAndSettle();
      expect(find.text('Create your account'), findsOneWidget);
      expect(find.byKey(const Key('name-field')), findsOneWidget);
    });

    testWidgets('the API refusing an unconfirmed sign-up is shown in its '
        'words, and spends no try', (tester) async {
      final store = MemoryKeyValueStore();
      final auth = FakeAuthGateway()..verifyFailure = const AdultOnlyRefusal();
      await pumpApp(tester, Flavor.learn, store: store, auth: auth);
      await pastWelcome(tester);
      await fill(tester);
      await send(tester);
      await tester.enterText(find.byKey(const Key('code-field')), '123456');
      await tester.tap(find.byKey(const Key('code-verify')));
      await tester.pumpAndSettle();

      expect(
        find.text(
          'Only adults sign up. A parent adds their children from their '
          'own account after signing up.',
        ),
        findsOneWidget,
      );
      expect(find.textContaining('not right'), findsNothing);
      expect(find.textContaining('tries left'), findsNothing);
      expect(find.byType(LearnHome), findsNothing);
      expect(store.values[StoreKeys.session], isNull);
      expect(store.values[StoreKeys.learnFirstRun], isNull);
    });

    testWidgets('a missing name stops before a code is sent', (tester) async {
      final auth = FakeAuthGateway();
      await pumpApp(tester, Flavor.learn, auth: auth);
      await pastWelcome(tester);
      await tester.enterText(
        find.byKey(const Key('phone-field')),
        '9876543210',
      );
      await tester.tap(find.byKey(const Key('adult-confirm')));
      await tester.pumpAndSettle();
      await send(tester);

      expect(find.text('Enter your name.'), findsOneWidget);
      expect(auth.openRequests, isEmpty);
    });

    testWidgets('a wrong code is refused and nobody is signed in', (
      tester,
    ) async {
      final store = MemoryKeyValueStore();
      await pumpApp(tester, Flavor.learn, store: store);
      await pastWelcome(tester);
      await fill(tester);
      await send(tester);
      await tester.enterText(find.byKey(const Key('code-field')), '000000');
      await tester.tap(find.byKey(const Key('code-verify')));
      await tester.pumpAndSettle();

      expect(find.byType(LearnHome), findsNothing);
      expect(store.values[StoreKeys.session], isNull);
      expect(find.textContaining('not right'), findsOneWidget);
    });

    testWidgets('offline sign-up shows the offline state and keeps the form', (
      tester,
    ) async {
      final auth = FakeAuthGateway()
        ..requestFailure = const AuthFailure(AuthFailureKind.offline);
      await pumpApp(tester, Flavor.learn, auth: auth);
      await pastWelcome(tester);
      await fill(tester);
      await send(tester);

      expect(find.textContaining('offline'), findsOneWidget);
      expect(find.byKey(const Key('phone-field')), findsOneWidget);
      // What was typed and ticked is still there to send again.
      expect(find.text(' Priya '), findsOneWidget);
      final button = tester.widget<AisButton>(
        find.byKey(const Key('phone-send')),
      );
      expect(button.onPressed, isNotNull);
    });
  });

  group('after sign-up', () {
    /// Signed up a moment ago: the session and the first-run flag the
    /// sign-up keeps.
    MemoryKeyValueStore justSignedUp() => MemoryKeyValueStore({
      StoreKeys.session: storedSession(),
      StoreKeys.learnFirstRun: 'add-child',
    });

    testWidgets('points the parent to "Add your child", which opens the '
        'family flow', (tester) async {
      await pumpApp(
        tester,
        Flavor.learn,
        store: justSignedUp(),
        learn: FakeLearnGateway(catalogueValue: catalogue),
        open: FakeOpenGateway(),
      );
      expect(find.byKey(const Key('first-run-add-child')), findsOneWidget);
      expect(find.text('Learning for your child?'), findsOneWidget);

      await tester.tap(find.byKey(const Key('first-run-add')));
      await tester.pumpAndSettle();
      expect(find.byType(AddChildScreen), findsOneWidget);
    });

    testWidgets('adding a child puts the card away', (tester) async {
      final store = justSignedUp();
      final open = FakeOpenGateway();
      await pumpApp(
        tester,
        Flavor.learn,
        store: store,
        learn: FakeLearnGateway(catalogueValue: catalogue),
        open: open,
      );
      await tester.tap(find.byKey(const Key('first-run-add')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('child-name')), 'Aarav');
      await tester.pumpAndSettle();
      for (final key in ['consent-agree', 'add-child-submit']) {
        await tester.ensureVisible(find.byKey(Key(key)));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(Key(key)));
        await tester.pumpAndSettle();
      }
      expect(open.added, hasLength(1));

      expect(store.values[StoreKeys.learnFirstRun], isNull);
      expect(find.byKey(const Key('first-run-add-child')), findsNothing);
    });

    testWidgets('"Not now" puts it away for good', (tester) async {
      final store = justSignedUp();
      await pumpApp(
        tester,
        Flavor.learn,
        store: store,
        learn: FakeLearnGateway(catalogueValue: catalogue),
        open: FakeOpenGateway(),
      );
      await tester.ensureVisible(find.byKey(const Key('first-run-later')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('first-run-later')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('first-run-add-child')), findsNothing);
      expect(store.values[StoreKeys.learnFirstRun], isNull);
    });

    testWidgets('a returning parent, or one with a child, never sees it', (
      tester,
    ) async {
      await pumpApp(
        tester,
        Flavor.learn,
        store: justSignedUp(),
        learn: FakeLearnGateway(catalogueValue: catalogue),
        open: FakeOpenGateway(children: [aarav]),
      );
      expect(find.byKey(const Key('first-run-add-child')), findsNothing);
    });

    testWidgets('a child added leads on to a course for them, as them', (
      tester,
    ) async {
      final store = MemoryKeyValueStore({StoreKeys.session: storedSession()});
      await pumpApp(
        tester,
        Flavor.learn,
        store: store,
        learn: FakeLearnGateway(catalogueValue: catalogue),
        open: FakeOpenGateway(children: [aarav]),
      );
      await tester.tap(find.byKey(const Key('tab-you')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('you-family')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key('find-course-${aarav.id}')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore')), findsOneWidget);
      // Learning as the child: the store buys for them from here.
      expect(store.values[StoreKeys.learnLearner], aarav.id);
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
        ('you', 'Profile'),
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
      // Floating, detached (S4-MOB-22): inset from the sides and the foot.
      final bar = tester.getRect(find.byKey(const Key('learn-nav')));
      expect(bar.left, greaterThan(0));
      expect(bar.right, lessThan(screen.width));
      expect(bar.bottom, lessThan(screen.height));
      expect(find.byType(NavigationBar), findsNothing);
      // No ink header band: the home leads with the learner's own greeting.
      expect(find.text('Keep learning!'), findsOneWidget);
    });

    testWidgets('one top bar stays fixed over every tab', (tester) async {
      await boot(tester);
      final home = tester.getRect(find.byKey(const Key('learn-app-bar')));
      expect(home.top, 0);
      for (final id in ['explore', 'you', 'home']) {
        await tester.tap(find.byKey(Key('tab-$id')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('learn-app-bar')), findsOneWidget);
        expect(
          tester.getRect(find.byKey(const Key('learn-app-bar'))),
          home,
          reason: 'the bar does not move with the tab',
        );
      }
      // Search goes to Explore; the face goes to You.
      await tester.tap(find.byKey(const Key('learn-search')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('explore')), findsOneWidget);
      await tester.tap(find.byKey(const Key('learn-avatar')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('you')), findsOneWidget);
    });

    testWidgets('the drawer reaches every tab and the pages behind You', (
      tester,
    ) async {
      final auth = FakeAuthGateway();
      await pumpApp(
        tester,
        Flavor.learn,
        store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
        learn: FakeLearnGateway(catalogueValue: catalogue),
        auth: auth,
      );
      Future<void> open() async {
        await tester.tap(find.byKey(const Key('learn-menu')));
        await tester.pumpAndSettle();
      }

      await open();
      expect(find.byKey(const Key('learn-drawer')), findsOneWidget);
      for (final id in [
        'drawer-home',
        'drawer-explore',
        'drawer-shorts',
        'drawer-you',
        'drawer-purchases',
        'drawer-family',
        'drawer-schools',
        'drawer-privacy',
        'drawer-sign-out',
      ]) {
        expect(find.byKey(Key(id)), findsOneWidget, reason: id);
      }
      await tester.tap(find.byKey(const Key('drawer-explore')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('learn-drawer')), findsNothing);
      expect(find.byKey(const Key('explore')), findsOneWidget);

      await open();
      await tester.ensureVisible(find.byKey(const Key('drawer-privacy')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('drawer-privacy')));
      await tester.pumpAndSettle();
      expect(find.byType(PrivacyScreen), findsOneWidget);
      await tester.tap(find.byKey(const Key('learn-back')));
      await tester.pumpAndSettle();

      await open();
      await tester.ensureVisible(find.byKey(const Key('drawer-sign-out')));
      await tester.tap(find.byKey(const Key('drawer-sign-out')));
      await tester.pumpAndSettle();
      expect(find.byType(WelcomeScreen), findsOneWidget);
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
        isSemantics(label: 'Profile', isButton: true, isSelected: false),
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
        isSemantics(label: 'Profile', isSelected: true),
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
      // The lessons, as a path, under Curriculum.
      await tester.tap(find.byKey(const Key('course-tab-1')));
      await tester.pumpAndSettle();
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
      expect(find.textContaining('Lesson 1 of 2'), findsOneWidget);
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
      await tester.tap(find.byKey(const Key('learn-back')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('explore')), findsOneWidget);
    });

    testWidgets('the You tab holds the language and sign-out', (tester) async {
      await boot(tester);
      await tester.tap(find.byKey(const Key('tab-you')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('language-menu')), findsOneWidget);
      // The page stops above the floating bar (S4-MOB-23): scroll to the end.
      await tester.scrollUntilVisible(
        find.byKey(const Key('sign-out')),
        200,
        scrollable: find
            .descendant(
              of: find.byKey(const Key('you')),
              matching: find.byType(Scrollable),
            )
            .first,
      );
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
      expect(find.text('உங்கள் கணக்கை உருவாக்குங்கள்'), findsOneWidget);
    });
  });
}
