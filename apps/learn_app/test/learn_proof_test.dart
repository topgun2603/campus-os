import 'package:ai_school_learn/src/learn_app/learn_home.dart';
import 'package:ai_school_mobile_core/auth/firebase_gateway.dart';
import 'package:ai_school_mobile_core/auth/firebase_prover.dart';
import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'proof_fakes.dart';
import 'support.dart';

/// Google and the email link in the Learn app (S4-MOB-24), beside the phone
/// code, against the portal's endpoints (S4-PUB-26) - here with Firebase and
/// the API faked.
///
/// What must hold: with no Firebase the app says so and the phone works; a
/// proved email signs in to its learner account; a proved email with no
/// account signs up only as an adult (the 18+ confirmation, no child path),
/// or adds itself to the phone's account with a code; every refusal is drawn
/// in its own words; and nothing signs in on a failure.
Future<void> toSignUp(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('onboarding-skip-0')));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(const Key('welcome-start')));
  await tester.pumpAndSettle();
}

Future<void> toSignIn(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('onboarding-skip-0')));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(const Key('welcome-sign-in')));
  await tester.pumpAndSettle();
}

Future<void> tapKey(WidgetTester tester, String key) async {
  await tester.ensureVisible(find.byKey(Key(key)));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

void main() {
  late FakeProver prover;
  late FakeFirebaseApi api;

  Future<MemoryKeyValueStore> pump(
    WidgetTester tester, {
    FirebaseProver? withProver,
    Locale? locale,
  }) async {
    final store = MemoryKeyValueStore();
    await pumpApp(
      tester,
      Flavor.learn,
      store: store,
      locale: locale,
      overrides: [
        firebaseProverProvider.overrideWithValue(withProver ?? prover),
        firebaseSignInGatewayProvider.overrideWithValue(api),
      ],
    );
    return store;
  }

  setUp(() {
    prover = FakeProver();
    api = FakeFirebaseApi();
  });

  test('Firebase errors become the screen’s own few', () {
    expect(proofFailureOf('web-context-canceled'), ProofFailure.closed);
    expect(proofFailureOf('network-request-failed'), ProofFailure.offline);
    expect(proofFailureOf('operation-not-allowed'), ProofFailure.unavailable);
    expect(proofFailureOf('too-many-requests'), ProofFailure.busy);
    expect(proofFailureOf('invalid-email'), ProofFailure.invalidEmail);
    expect(
      proofFailureOf('invalid-email', completing: true),
      ProofFailure.wrongEmail,
    );
    expect(proofFailureOf('expired-action-code'), ProofFailure.expired);
    expect(proofFailureOf('something-new'), ProofFailure.failed);
    expect(looksLikeEmail('a@b.co'), isTrue);
    expect(looksLikeEmail('priya@'), isFalse);
  });

  testWidgets('with no Firebase in the build, the app says so and the phone '
      'form is all there is', (tester) async {
    await pump(tester, withProver: const NoFirebaseProver());
    await toSignUp(tester);
    expect(find.byKey(const Key('proof-ways-off')), findsOneWidget);
    expect(find.byKey(const Key('proof-google')), findsNothing);
    expect(find.byKey(const Key('phone-field')), findsOneWidget);
  });

  testWidgets('with Firebase off on the server, the same', (tester) async {
    api.on = false;
    await pump(tester);
    await toSignIn(tester);
    expect(find.byKey(const Key('proof-ways-off')), findsOneWidget);
    expect(find.byKey(const Key('phone-field')), findsOneWidget);
  });

  testWidgets('a returning learner continues with Google and is signed in', (
    tester,
  ) async {
    api.accounts.add('a.b.c');
    await pump(tester);
    await toSignIn(tester);
    expect(find.byKey(const Key('proof-google')), findsOneWidget);
    expect(find.byKey(const Key('proof-email')), findsOneWidget);
    await tapKey(tester, 'proof-google');
    expect(api.signIns, ['a.b.c']);
    expect(find.byType(LearnHome), findsOneWidget);
  });

  testWidgets('Google closed is a quiet note, and nothing is asked of the API', (
    tester,
  ) async {
    prover.googleOutcome = const NotProved(ProofFailure.closed);
    await pump(tester);
    await toSignIn(tester);
    await tapKey(tester, 'proof-google');
    expect(find.byKey(const Key('proof-error')), findsOneWidget);
    expect(
      find.textContaining('Google closed before you chose'),
      findsOneWidget,
    );
    expect(api.signIns, isEmpty);
    expect(find.byType(LearnHome), findsNothing);
  });

  testWidgets('a proof the server will not take is said in its own words', (
    tester,
  ) async {
    api.refuse = ProofRefusal.proof;
    await pump(tester);
    await toSignIn(tester);
    await tapKey(tester, 'proof-google');
    expect(find.textContaining('could not confirm that sign-in'), findsOneWidget);
    expect(find.byType(LearnHome), findsNothing);
  });

  testWidgets('a new email signs up with a name and the 18+ confirmation, '
      'and nothing without it', (tester) async {
    final store = await pump(tester);
    await toSignUp(tester);
    await tapKey(tester, 'proof-google');
    expect(find.byKey(const Key('proof-finish')), findsOneWidget);
    expect(find.textContaining('priya@example.com'), findsOneWidget);
    // Filled from Google.
    expect(find.text('Priya Sharma'), findsOneWidget);
    // Asleep until ticked: only adults sign up.
    await tapKey(tester, 'proof-create-account');
    expect(api.signUps, isEmpty);
    await tapKey(tester, 'proof-adult');
    await tapKey(tester, 'proof-create-account');
    expect(api.signUps.single, (fullName: 'Priya Sharma', adultConfirmed: true));
    expect(store.values[StoreKeys.learnFirstRun], 'add-child');
    expect(find.byType(LearnHome), findsOneWidget);
  });

  testWidgets('a returning person whose email has no account adds it with a '
      'phone code', (tester) async {
    await pump(tester);
    await toSignIn(tester);
    await tapKey(tester, 'proof-google');
    expect(find.byKey(const Key('proof-no-account')), findsOneWidget);
    await tapKey(tester, 'proof-joined-with-phone');
    await tester.enterText(find.byKey(const Key('proof-phone-field')), '12345');
    await tapKey(tester, 'proof-link-send');
    expect(find.byKey(const Key('proof-error')), findsOneWidget);
    await tester.enterText(
      find.byKey(const Key('proof-phone-field')),
      '90000 00002',
    );
    await tapKey(tester, 'proof-link-send');
    expect(find.byKey(const Key('proof-link-code')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('proof-code-field')), '000000');
    await tapKey(tester, 'proof-link-verify');
    expect(find.byKey(const Key('proof-error')), findsOneWidget);
    expect(find.byType(LearnHome), findsNothing);
    await tester.enterText(find.byKey(const Key('proof-code-field')), '123456');
    await tapKey(tester, 'proof-link-verify');
    expect(api.links.last, (phone: '+919000000002', code: '123456'));
    expect(find.byType(LearnHome), findsOneWidget);
  });

  testWidgets('an email another account holds is said, then the person carries '
      'on signed in', (tester) async {
    api.linkedEmail = null;
    await pump(tester);
    await toSignIn(tester);
    await tapKey(tester, 'proof-google');
    await tapKey(tester, 'proof-joined-with-phone');
    await tester.enterText(
      find.byKey(const Key('proof-phone-field')),
      '9000000002',
    );
    await tapKey(tester, 'proof-link-send');
    await tester.enterText(find.byKey(const Key('proof-code-field')), '123456');
    await tapKey(tester, 'proof-link-verify');
    expect(find.byKey(const Key('proof-linked-not')), findsOneWidget);
    await tapKey(tester, 'proof-carry-on');
    expect(find.byType(LearnHome), findsOneWidget);
  });

  testWidgets('the email link: a bad address is caught, a pasted link that is '
      'not one or is used up is said, a good one signs in', (tester) async {
    api.accounts.add('e.m.l');
    await pump(tester);
    await toSignIn(tester);
    await tapKey(tester, 'proof-email');
    await tester.enterText(find.byKey(const Key('proof-email-field')), 'priya@');
    await tapKey(tester, 'proof-send-link');
    expect(prover.sent, isEmpty);
    expect(find.byKey(const Key('proof-error')), findsOneWidget);

    await tester.enterText(
      find.byKey(const Key('proof-email-field')),
      'Priya@Example.com',
    );
    await tapKey(tester, 'proof-send-link');
    expect(prover.sent, ['priya@example.com']);
    expect(find.byKey(const Key('proof-sent-step')), findsOneWidget);

    await tester.enterText(
      find.byKey(const Key('proof-link-field')),
      'hello there',
    );
    await tapKey(tester, 'proof-paste-link');
    expect(find.textContaining('not a sign-in link'), findsOneWidget);

    await tester.enterText(
      find.byKey(const Key('proof-link-field')),
      'https://x.firebaseapp.com/__/auth/action?oobCode=used&mode=signIn',
    );
    await tapKey(tester, 'proof-paste-link');
    expect(find.textContaining('expired or was already used'), findsOneWidget);

    await tester.enterText(
      find.byKey(const Key('proof-link-field')),
      'https://x.firebaseapp.com/__/auth/action?oobCode=ok&mode=signIn',
    );
    await tapKey(tester, 'proof-paste-link');
    expect(prover.completed.last.email, 'priya@example.com');
    expect(find.byType(LearnHome), findsOneWidget);
  });

  testWidgets('the email link is not offered without a portal to return to', (
    tester,
  ) async {
    await pump(tester, withProver: FakeProver(emailLink: false));
    await toSignIn(tester);
    expect(find.byKey(const Key('proof-google')), findsOneWidget);
    expect(find.byKey(const Key('proof-email')), findsNothing);
  });

  testWidgets('in Hindi', (tester) async {
    await pump(tester, locale: const Locale('hi'));
    await toSignIn(tester);
    expect(find.text('Google से जारी रखें'), findsOneWidget);
    expect(find.text('ईमेल से जारी रखें'), findsOneWidget);
  });
}
