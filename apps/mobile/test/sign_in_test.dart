import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/auth/auth_gateway.dart';
import 'package:campus_os_mobile_core/auth/session.dart';
import 'package:campus_os_mobile_core/auth/sign_in_controller.dart';
import 'package:campus_os_mobile_core/auth/sign_in_screen.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile/src/home/homes.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

/// School and phone, up to the code step.
Future<void> reachCode(WidgetTester tester) async {
  await tester.enterText(
    find.byKey(const Key('school-field')),
    'Greenwood-Public ',
  );
  await tester.tap(find.byKey(const Key('school-continue')));
  await tester.pumpAndSettle();
  await tester.enterText(find.byKey(const Key('phone-field')), '98765 43210');
  await tester.tap(find.byKey(const Key('phone-send')));
  await tester.pumpAndSettle();
}

Future<void> enterCode(WidgetTester tester, String code) async {
  await tester.enterText(find.byKey(const Key('code-field')), code);
  await tester.tap(find.byKey(const Key('code-verify')));
  await tester.pumpAndSettle();
}

void main() {
  // The learning app signs up at the age question, not a school (learn_app_test).
  for (final flavor in Flavor.values.where((f) => f != Flavor.learn)) {
    testWidgets('signed out, the ${flavor.name} app opens on sign-in', (
      tester,
    ) async {
      await pumpApp(tester, flavor);
      expect(find.byType(SignInScreen), findsOneWidget);
      expect(find.text('Sign in'), findsOneWidget);
      expect(find.byKey(const Key('school-field')), findsOneWidget);
    });
  }

  testWidgets('the right code signs in, keeps the tokens and opens home', (
    tester,
  ) async {
    final store = MemoryKeyValueStore();
    final auth = FakeAuthGateway();
    await pumpApp(tester, Flavor.teacher, store: store, auth: auth);

    await reachCode(tester);
    // The slug as the API wants it, the number as E.164.
    expect(auth.requests.single, (
      tenantSlug: 'greenwood-public',
      phone: '+919876543210',
    ));
    expect(
      find.text('We sent a 6-digit code to +919876543210.'),
      findsOneWidget,
    );

    await enterCode(tester, '123456');

    expect(find.byType(TeacherHome), findsOneWidget);
    expect(find.byType(SignInScreen), findsNothing);
    final kept = Session.decode(store.values[StoreKeys.session]);
    expect(kept?.accessToken, 'access-1');
    expect(kept?.refreshToken, 'refresh-1');
    expect(kept?.tenantSlug, 'greenwood-public');
    // The school is remembered for next time; the phone is not needed.
    expect(store.values[StoreKeys.lastSchool], 'greenwood-public');
  });

  testWidgets('a wrong code says so, counts down the tries and stays put', (
    tester,
  ) async {
    final store = MemoryKeyValueStore();
    await pumpApp(tester, Flavor.parent, store: store);
    await reachCode(tester);

    await enterCode(tester, '000000');

    expect(
      find.text('That code is not right. Check the SMS and try again.'),
      findsOneWidget,
    );
    expect(find.text('4 tries left'), findsOneWidget);
    expect(find.byKey(const Key('code-field')), findsOneWidget);
    expect(store.values[StoreKeys.session], isNull);
  });

  testWidgets('five wrong codes end it, and a sixth is not even sent', (
    tester,
  ) async {
    final auth = FakeAuthGateway();
    await pumpApp(tester, Flavor.parent, auth: auth);
    await reachCode(tester);

    for (var i = 0; i < SignInController.maxAttempts; i++) {
      await enterCode(tester, '00000$i');
    }
    expect(
      find.text('Too many wrong tries. Ask for a new code.'),
      findsOneWidget,
    );

    await enterCode(tester, '123456');
    expect(auth.verifications, hasLength(SignInController.maxAttempts));
    expect(find.byType(SignInScreen), findsOneWidget);
  });

  testWidgets('an expired code says it expired, without spending a try', (
    tester,
  ) async {
    final auth = FakeAuthGateway()..codeLifetimeSeconds = 300;
    await pumpApp(tester, Flavor.student, auth: auth);
    await reachCode(tester);

    await tester.pump(const Duration(seconds: 301));
    await enterCode(tester, '123456');

    expect(
      find.text('That code has expired. Ask for a new one.'),
      findsOneWidget,
    );
    expect(auth.verifications, isEmpty);
    expect(find.byType(SignInScreen), findsOneWidget);
  });

  testWidgets('a code the server refuses after its time reads as expired', (
    tester,
  ) async {
    // The phone thought there was a second left; the server disagreed.
    final auth = FakeAuthGateway()
      ..codeLifetimeSeconds = 300
      ..verifyDelay = const Duration(seconds: 301)
      ..verifyFailure = const AuthFailure(AuthFailureKind.rejected);
    await pumpApp(tester, Flavor.student, auth: auth);
    await reachCode(tester);

    await tester.enterText(find.byKey(const Key('code-field')), '123456');
    await tester.tap(find.byKey(const Key('code-verify')));
    await tester.pump();
    // The loading state while the request is out.
    expect(find.byKey(const Key('busy')), findsOneWidget);
    await tester.pump(const Duration(seconds: 301));
    await tester.pumpAndSettle();

    expect(auth.verifications, ['123456']);
    expect(
      find.text('That code has expired. Ask for a new one.'),
      findsOneWidget,
    );
  });

  testWidgets('the resend timer counts down, then sends a fresh code', (
    tester,
  ) async {
    final auth = FakeAuthGateway();
    await pumpApp(tester, Flavor.parent, auth: auth);
    await reachCode(tester);

    final resend = find.byKey(const Key('code-resend'));
    String label() => tester
        .widget<Text>(find.descendant(of: resend, matching: find.byType(Text)))
        .data!;
    bool enabled() => tester.widget<TextButton>(resend).onPressed != null;

    expect(label(), 'Resend code in 30s');
    expect(enabled(), isFalse);

    await tester.pump(const Duration(seconds: 10));
    expect(label(), 'Resend code in 20s');

    await enterCode(tester, '000000');
    expect(find.text('4 tries left'), findsOneWidget);

    await tester.pump(const Duration(seconds: 20));
    expect(label(), 'Resend code');
    expect(enabled(), isTrue);
    await tester.ensureVisible(resend);
    await tester.pumpAndSettle();
    await tester.tap(resend);
    await tester.pumpAndSettle();

    expect(auth.requests, hasLength(2));
    expect(auth.requests.last.phone, '+919876543210');
    // A new code has all its tries back, and the wait starts again.
    expect(find.text('4 tries left'), findsNothing);
    expect(label(), startsWith('Resend code in '));
    expect(enabled(), isFalse);
  });

  testWidgets('offline says offline, in the offline state', (tester) async {
    final auth = FakeAuthGateway()
      ..requestFailure = const AuthFailure(AuthFailureKind.offline);
    await pumpApp(tester, Flavor.parent, auth: auth);
    await reachCode(tester);

    expect(find.byKey(const Key('notice-offline')), findsOneWidget);
    expect(
      find.text(
        'You are offline. Check your internet connection and try again.',
      ),
      findsOneWidget,
    );
    // Still on the phone step, number kept, so trying again is one tap.
    expect(find.byKey(const Key('phone-field')), findsOneWidget);
  });

  testWidgets('too many codes requested says wait', (tester) async {
    final auth = FakeAuthGateway()
      ..requestFailure = const AuthFailure(AuthFailureKind.throttled);
    await pumpApp(tester, Flavor.parent, auth: auth);
    await reachCode(tester);

    expect(
      find.text('Too many codes asked for. Wait 15 minutes and try again.'),
      findsOneWidget,
    );
  });

  testWidgets('an unknown school is named as the problem', (tester) async {
    final auth = FakeAuthGateway()
      ..requestFailure = const AuthFailure(AuthFailureKind.rejected);
    await pumpApp(tester, Flavor.parent, auth: auth);
    await reachCode(tester);

    expect(
      find.text('We could not find that school. Check the school code.'),
      findsOneWidget,
    );
  });

  testWidgets('a bad school code or phone is caught before any request', (
    tester,
  ) async {
    final auth = FakeAuthGateway();
    await pumpApp(tester, Flavor.parent, auth: auth);

    await tester.enterText(
      find.byKey(const Key('school-field')),
      'not a slug!',
    );
    await tester.tap(find.byKey(const Key('school-continue')));
    await tester.pumpAndSettle();
    expect(
      find.text('A school code is lowercase letters, numbers and dashes.'),
      findsOneWidget,
    );

    await tester.enterText(find.byKey(const Key('school-field')), 'greenwood');
    await tester.tap(find.byKey(const Key('school-continue')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('phone-field')), '12345');
    await tester.tap(find.byKey(const Key('phone-send')));
    await tester.pumpAndSettle();
    expect(find.text('Enter a 10-digit mobile number.'), findsOneWidget);
    expect(auth.requests, isEmpty);
  });

  testWidgets('sign-in speaks Hindi, and the language choice switches it', (
    tester,
  ) async {
    final store = MemoryKeyValueStore();
    await pumpApp(
      tester,
      Flavor.parent,
      store: store,
      locale: const Locale('hi'),
    );
    expect(find.text('साइन इन करें'), findsOneWidget);
    expect(find.text('स्कूल कोड'), findsOneWidget);

    await tester.tap(find.byKey(const Key('language-toggle')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language-option-en')));
    await tester.pumpAndSettle();
    expect(find.text('Sign in'), findsOneWidget);
    expect(store.values[StoreKeys.locale], 'en');

    await tester.tap(find.byKey(const Key('language-toggle')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language-option-hi')));
    await tester.pumpAndSettle();
    expect(find.text('साइन इन करें'), findsOneWidget);
    expect(store.values[StoreKeys.locale], 'hi');
  });

  testWidgets(
    'the language choice lists English, Tamil, Hindi, and Tamil reads in Tamil',
    (tester) async {
      final store = MemoryKeyValueStore();
      await pumpApp(tester, Flavor.parent, store: store);
      expect(find.text('Sign in'), findsOneWidget);

      await tester.tap(find.byKey(const Key('language-toggle')));
      await tester.pumpAndSettle();
      final options = ['en', 'ta', 'hi']
          .map(
            (c) => tester.getTopLeft(find.byKey(Key('language-option-$c'))).dy,
          )
          .toList();
      expect(
        options[0] < options[1] && options[1] < options[2],
        isTrue,
        reason: 'English, Tamil, Hindi from the top: $options',
      );
      expect(
        find.descendant(
          of: find.byKey(const Key('language-option-ta')),
          matching: find.text('தமிழ்'),
        ),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const Key('language-option-ta')));
      await tester.pumpAndSettle();
      expect(store.values[StoreKeys.locale], 'ta');
      expect(find.text('உள்நுழைக'), findsWidgets);
      expect(find.text('பள்ளிக் குறியீடு'), findsOneWidget);
      expect(find.text('Sign in'), findsNothing);
    },
  );

  testWidgets('sign-out forgets the person and tells the server', (
    tester,
  ) async {
    final store = MemoryKeyValueStore({
      StoreKeys.session: storedSession(),
      StoreKeys.selectedChild: kavya.id,
      StoreKeys.lastSchool: 'greenwood-public',
    });
    final auth = FakeAuthGateway();
    final container = await pumpApp(
      tester,
      Flavor.parent,
      store: store,
      auth: auth,
      family: FakeFamilyGateway([kavya]),
    );
    expect(find.byType(ParentHome), findsOneWidget);

    await tester.tap(find.byKey(const Key('account-menu')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('sign-out')));
    await tester.pumpAndSettle();

    expect(find.byType(SignInScreen), findsOneWidget);
    expect(container.read(authControllerProvider).value, isNull);
    expect(store.values[StoreKeys.session], isNull);
    // The next parent on this phone must not open on this one's child.
    expect(store.values[StoreKeys.selectedChild], isNull);
    // The school belongs to the phone, and fills the field next time.
    expect(store.values[StoreKeys.lastSchool], 'greenwood-public');
    expect(auth.signOuts, ['access-stored']);
    final field = tester.widget<TextField>(
      find.byKey(const Key('school-field')),
    );
    expect(field.controller?.text, 'greenwood-public');
  });

  testWidgets('sign-out with changes still unsent asks first (S3-MOB-19)', (
    tester,
  ) async {
    final store = MemoryKeyValueStore({
      StoreKeys.session: storedSession(),
      StoreKeys.selectedChild: kavya.id,
    });
    final container = await pumpApp(
      tester,
      Flavor.parent,
      store: store,
      family: FakeFamilyGateway([kavya]),
    );
    final db = container.read(localDatabaseProvider)!;
    await tester.runAsync(
      () => db
          .into(db.outboxEntries)
          .insert(
            OutboxEntriesCompanion.insert(
              kind: 'chat.send',
              entity: 'chat:c1:m1',
              idempotencyKey: 'chat.send:k1',
              payload: '{}',
              clientTs: '2026-10-27T03:00:00Z',
              createdAt: DateTime.utc(2026, 10, 27),
              updatedAt: DateTime.utc(2026, 10, 27),
              state: OutboxState.pending,
            ),
          ),
    );
    await tester.pumpAndSettle();

    Future<void> signOut() async {
      await tester.tap(find.byKey(const Key('account-menu')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('sign-out')));
      await tester.pumpAndSettle();
    }

    await signOut();
    expect(find.byKey(const Key('sign-out-unsent')), findsOneWidget);
    expect(find.textContaining('1 change made on this phone'), findsOneWidget);
    await tester.tap(find.byKey(const Key('sign-out-stay')));
    await tester.pumpAndSettle();
    expect(find.byType(ParentHome), findsOneWidget);
    expect(store.values[StoreKeys.session], isNotNull);

    await signOut();
    await tester.tap(find.byKey(const Key('sign-out-anyway')));
    await tester.pumpAndSettle();
    expect(find.byType(SignInScreen), findsOneWidget);
    expect(store.values[StoreKeys.session], isNull);
  });

  testWidgets('signed in, the account menu switches to Hindi and back', (
    tester,
  ) async {
    final store = MemoryKeyValueStore({
      StoreKeys.session: storedSession(),
      StoreKeys.selectedChild: kavya.id,
    });
    await pumpApp(
      tester,
      Flavor.parent,
      store: store,
      family: FakeFamilyGateway([kavya]),
    );
    await tester.tap(find.byKey(const Key('account-menu')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('account-language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language-option-hi')));
    await tester.pumpAndSettle();
    expect(store.values[StoreKeys.locale], 'hi');
    expect(find.byType(ParentHome), findsOneWidget);

    await tester.tap(find.byKey(const Key('account-menu')));
    await tester.pumpAndSettle();
    expect(
      find.text('हिन्दी'),
      findsOneWidget,
      reason: 'the language on screen',
    );
    await tester.tap(find.byKey(const Key('account-language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language-option-en')));
    await tester.pumpAndSettle();
    expect(store.values[StoreKeys.locale], 'en');
  });

  testWidgets('a stored session that cannot be read is no session', (
    tester,
  ) async {
    final store = MemoryKeyValueStore({StoreKeys.session: '{not json'});
    await pumpApp(tester, Flavor.teacher, store: store);
    expect(find.byType(SignInScreen), findsOneWidget);
  });

  group('normalisePhone', () {
    test('takes what people type and paste', () {
      for (final raw in [
        '9876543210',
        '98765 43210',
        '+91 98765 43210',
        '+919876543210',
        '09876543210',
        '919876543210',
      ]) {
        expect(
          SignInController.normalisePhone(raw),
          '+919876543210',
          reason: raw,
        );
      }
    });

    test('refuses what is not a mobile number', () {
      for (final raw in ['', '12345', '5876543210', '+9112345', 'abcdefghij']) {
        expect(SignInController.normalisePhone(raw), isNull, reason: raw);
      }
    });
  });

  test(
    'the field shows the ten digits after its own +91, whatever is pasted',
    () {
      for (final raw in [
        '9876543210',
        '98765 43210',
        '+91 98765 43210',
        '+919876543210',
        '09876543210',
        '919876543210',
      ]) {
        expect(LocalMobileFormatter.local(raw), '9876543210', reason: raw);
      }
      // Ten digits that begin with 91 are a number, not a country code.
      expect(LocalMobileFormatter.local('9123456789'), '9123456789');
    },
  );

  group('email and password (S4-MOB-33)', () {
    /// School, then the way to email and password.
    Future<void> reachPassword(WidgetTester tester) async {
      await tester.enterText(
        find.byKey(const Key('school-field')),
        'greenwood-public',
      );
      await tester.tap(find.byKey(const Key('school-continue')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('use-password')));
      await tester.pumpAndSettle();
    }

    Future<void> signIn(
      WidgetTester tester,
      String email,
      String password,
    ) async {
      await tester.enterText(find.byKey(const Key('email-field')), email);
      await tester.enterText(find.byKey(const Key('password-field')), password);
      await tester.tap(find.byKey(const Key('password-sign-in')));
      await tester.pumpAndSettle();
    }

    for (final flavor in Flavor.values.where((f) => f != Flavor.learn)) {
      testWidgets('the ${flavor.name} app offers it beside the phone code', (
        tester,
      ) async {
        await pumpApp(tester, flavor);
        await reachPassword(tester);
        expect(find.text('Your email and password'), findsOneWidget);
        expect(find.byKey(const Key('phone-field')), findsNothing);
      });
    }

    testWidgets(
      'the right password signs in, keeps the tokens and opens home',
      (tester) async {
        final store = MemoryKeyValueStore();
        final auth = FakeAuthGateway();
        await pumpApp(tester, Flavor.teacher, store: store, auth: auth);
        await reachPassword(tester);

        // As typed on a phone keyboard: a capital and a trailing space.
        await signIn(tester, 'Teacher@Greenwood.example ', auth.goodPassword);

        expect(auth.passwordSignIns.single, (
          tenantSlug: 'greenwood-public',
          email: 'teacher@greenwood.example',
        ));
        // No code was asked for on the way.
        expect(auth.requests, isEmpty);
        expect(find.byType(TeacherHome), findsOneWidget);
        final kept = Session.decode(store.values[StoreKeys.session]);
        expect(kept?.accessToken, 'access-1');
        expect(kept?.tenantSlug, 'greenwood-public');
      },
    );

    testWidgets('a wrong password says so, and stays on the step', (
      tester,
    ) async {
      final auth = FakeAuthGateway();
      await pumpApp(tester, Flavor.teacher, auth: auth);
      await reachPassword(tester);

      await signIn(tester, auth.goodEmail, 'not the password');

      expect(
        find.text(
          'That email or password is not right. After 10 wrong tries the '
          'login locks for 15 minutes.',
        ),
        findsOneWidget,
      );
      expect(find.byKey(const Key('password-field')), findsOneWidget);
      expect(find.byType(TeacherHome), findsNothing);
    });

    testWidgets('a bad address or no password is caught before any request', (
      tester,
    ) async {
      final auth = FakeAuthGateway();
      await pumpApp(tester, Flavor.teacher, auth: auth);
      await reachPassword(tester);

      await signIn(tester, 'teacher at greenwood', auth.goodPassword);
      expect(
        find.text('Enter an email address, like name@school.in.'),
        findsOneWidget,
      );

      await signIn(tester, auth.goodEmail, '');
      expect(find.text('Enter your password.'), findsOneWidget);
      expect(auth.passwordSignIns, isEmpty);
    });

    testWidgets('offline says offline, in the offline state', (tester) async {
      final auth = FakeAuthGateway()
        ..verifyFailure = const AuthFailure(AuthFailureKind.offline);
      await pumpApp(tester, Flavor.teacher, auth: auth);
      await reachPassword(tester);
      await signIn(tester, auth.goodEmail, auth.goodPassword);

      expect(find.byKey(const Key('notice-offline')), findsOneWidget);
      expect(find.byKey(const Key('password-field')), findsOneWidget);
    });

    testWidgets('the server failing is not called a wrong password', (
      tester,
    ) async {
      final auth = FakeAuthGateway()
        ..verifyFailure = const AuthFailure(AuthFailureKind.server);
      await pumpApp(tester, Flavor.teacher, auth: auth);
      await reachPassword(tester);
      await signIn(tester, auth.goodEmail, auth.goodPassword);

      expect(
        find.text('Something went wrong on our side. Try again in a moment.'),
        findsOneWidget,
      );
    });

    testWidgets('the mobile code is one tap back, the address kept', (
      tester,
    ) async {
      await pumpApp(tester, Flavor.teacher);
      await reachPassword(tester);
      await tester.enterText(
        find.byKey(const Key('email-field')),
        'teacher@greenwood.example',
      );
      await tester.tap(find.byKey(const Key('password-sign-in')));
      await tester.pumpAndSettle();

      // Below the fold on a small screen, under the error.
      await tester.ensureVisible(find.byKey(const Key('use-phone')));
      await tester.tap(find.byKey(const Key('use-phone')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('phone-field')), findsOneWidget);

      await tester.tap(find.byKey(const Key('use-password')));
      await tester.pumpAndSettle();
      expect(find.text('teacher@greenwood.example'), findsOneWidget);
    });
  });
}
