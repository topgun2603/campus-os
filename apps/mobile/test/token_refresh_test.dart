import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/auth/auth_gateway.dart';
import 'package:campus_os_mobile_core/auth/session.dart';
import 'package:campus_os_mobile_core/auth/sign_in_screen.dart';
import 'package:campus_os_mobile/src/chat/chat_gateway.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile/src/home/homes.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/upgrade/upgrade_gate.dart';
import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

/// The token interceptor, on the real Dio and the real generated client, with
/// the server faked underneath. GET /v1/me/children is the signed-in call.
const children = [
  {
    'id': 'child-kavya',
    'fullName': 'Kavya Iyer',
    'admissionNo': 'ADM-K',
    'relationship': 'Mother',
    'isPrimary': true,
    'className': 'Grade 8',
    'sectionName': 'A',
    'branchName': 'Anna Nagar Campus',
  },
];

/// A server that accepts exactly [valid] as the access token.
FakeHttp server({required String valid}) => FakeHttp(
  (options) => options.headers['Authorization'] == 'Bearer $valid'
      ? (status: 200, body: children)
      : (status: 401, body: {'message': 'Sign-in required.'}),
);

Future<ProviderContainer> signedIn({
  required MemoryKeyValueStore store,
  required FakeAuthGateway auth,
  required FakeHttp http,
}) async {
  final container = ProviderContainer(
    overrides: [
      // Not the platform's build number: no X-App-Build, as the console.
      appBuildProvider.overrideWith((ref) async => 0),
      keyValueStoreProvider.overrideWithValue(store),
      authGatewayProvider.overrideWithValue(auth),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      httpClientAdapterProvider.overrideWithValue(http),
    ],
  );
  addTearDown(container.dispose);
  await container.read(authControllerProvider.future);
  return container;
}

Future<Response<Object?>> callMyChildren(ProviderContainer container) =>
    container.read(apiProvider).getMeApi().listMyChildren();

void main() {
  test('a token with time left goes as it is', () async {
    final auth = FakeAuthGateway();
    final http = server(valid: 'access-stored');
    final container = await signedIn(
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      auth: auth,
      http: http,
    );

    final response = await callMyChildren(container);
    expect(response.statusCode, 200);
    expect(auth.refreshes, isEmpty);
    expect(http.seen.single.headers['Authorization'], 'Bearer access-stored');
  });

  test('a token about to expire is refreshed before the request', () async {
    final store = MemoryKeyValueStore({
      StoreKeys.session: storedSession(validFor: const Duration(seconds: 5)),
    });
    final auth = FakeAuthGateway();
    final http = server(valid: 'access-1');
    final container = await signedIn(store: store, auth: auth, http: http);

    final response = await callMyChildren(container);

    expect(response.statusCode, 200);
    expect(auth.refreshes, ['refresh-stored']);
    // Sent once, with the new token: not sent stale and then retried.
    expect(http.seen, hasLength(1));
    expect(http.seen.single.headers['Authorization'], 'Bearer access-1');
    // The new pair is what is kept.
    final kept = Session.decode(store.values[StoreKeys.session]);
    expect(kept?.accessToken, 'access-1');
    expect(kept?.refreshToken, 'refresh-1');
  });

  test(
    'requests that find the token expired together share one refresh',
    () async {
      // Refresh tokens are single use, and presenting a spent one revokes every
      // session the person has. Two refreshes racing would sign them out.
      final auth = FakeAuthGateway();
      final container = await signedIn(
        store: MemoryKeyValueStore({
          StoreKeys.session: storedSession(validFor: Duration.zero),
        }),
        auth: auth,
        http: server(valid: 'access-1'),
      );

      final responses = await Future.wait([
        callMyChildren(container),
        callMyChildren(container),
        callMyChildren(container),
      ]);

      expect(responses.map((r) => r.statusCode), [200, 200, 200]);
      expect(auth.refreshes, ['refresh-stored']);
    },
  );

  test(
    'a token refused early is refreshed once and the request retried',
    () async {
      // Revoked elsewhere, or a phone whose clock is wrong: the expiry said it
      // was fine, the server said no.
      final auth = FakeAuthGateway();
      final http = server(valid: 'access-1');
      final container = await signedIn(
        store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
        auth: auth,
        http: http,
      );

      final response = await callMyChildren(container);

      expect(response.statusCode, 200);
      expect(auth.refreshes, ['refresh-stored']);
      expect(http.authorizations, ['Bearer access-stored', 'Bearer access-1']);
    },
  );

  test('a 401 after a fresh token is the answer, not a loop', () async {
    final auth = FakeAuthGateway();
    final http = server(valid: 'nothing-is-valid');
    final container = await signedIn(
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      auth: auth,
      http: http,
    );

    await expectLater(
      callMyChildren(container),
      throwsA(
        isA<DioException>().having(
          (e) => e.response?.statusCode,
          'status',
          401,
        ),
      ),
    );
    expect(auth.refreshes, hasLength(1));
    expect(http.seen, hasLength(2));
  });

  test('a refresh the server refuses signs the person out', () async {
    final store = MemoryKeyValueStore({
      StoreKeys.session: storedSession(validFor: Duration.zero),
      StoreKeys.selectedChild: 'child-kavya',
    });
    final auth = FakeAuthGateway()
      ..refreshFailure = const AuthFailure(AuthFailureKind.rejected);
    final http = server(valid: 'access-1');
    final container = await signedIn(store: store, auth: auth, http: http);

    await expectLater(callMyChildren(container), throwsA(isA<DioException>()));

    expect(container.read(authControllerProvider).value, isNull);
    expect(store.values[StoreKeys.session], isNull);
    expect(store.values[StoreKeys.selectedChild], isNull);
    // Nothing was sent with a token nobody holds any more.
    expect(http.seen, isEmpty);
  });

  test('a refresh that cannot reach the server keeps the session', () async {
    // Offline-first: losing signal must not cost a parent their sign-in.
    final store = MemoryKeyValueStore({
      StoreKeys.session: storedSession(validFor: Duration.zero),
    });
    final auth = FakeAuthGateway()
      ..refreshFailure = const AuthFailure(AuthFailureKind.offline);
    final container = await signedIn(
      store: store,
      auth: auth,
      http: server(valid: 'access-1'),
    );

    await expectLater(
      callMyChildren(container),
      throwsA(
        isA<DioException>().having(
          (e) => AuthFailure.of(e).kind,
          'kind',
          AuthFailureKind.offline,
        ),
      ),
    );
    expect(container.read(authControllerProvider).value, isNotNull);
    expect(store.values[StoreKeys.session], isNotNull);
  });

  test('public calls carry no token', () async {
    final http = FakeHttp((_) => (status: 200, body: {'status': 'ok'}));
    final container = await signedIn(
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      auth: FakeAuthGateway(),
      http: http,
    );
    try {
      await container.read(apiProvider).getHealthApi().getHealth();
    } on DioException {
      // The body is beside the point; the header is the test.
    }
    expect(http.seen.single.headers['Authorization'], isNull);
  });

  testWidgets('a refused refresh takes the parent app back to sign-in', (
    tester,
  ) async {
    final auth = FakeAuthGateway()
      ..refreshFailure = const AuthFailure(AuthFailureKind.rejected);
    await pumpApp(
      tester,
      Flavor.parent,
      store: MemoryKeyValueStore({
        StoreKeys.session: storedSession(validFor: Duration.zero),
      }),
      auth: auth,
      http: server(valid: 'access-1'),
    );

    expect(auth.refreshes, ['refresh-stored']);
    expect(find.byType(SignInScreen), findsOneWidget);
    expect(find.byType(ParentHome), findsNothing);
  });

  testWidgets('an expired token is refreshed and the parent home loads', (
    tester,
  ) async {
    final auth = FakeAuthGateway();
    await pumpApp(
      tester,
      Flavor.parent,
      store: MemoryKeyValueStore({
        StoreKeys.session: storedSession(validFor: Duration.zero),
      }),
      auth: auth,
      http: server(valid: 'access-1'),
    );

    expect(auth.refreshes, ['refresh-stored']);
    expect(find.byType(ParentHome), findsOneWidget);
    expect(find.byKey(const Key('selected-child-name')), findsOneWidget);
    expect(find.text('Kavya Iyer'), findsOneWidget);
  });

  test('a call written by hand carries the token too', () async {
    // Seen on the phone (S3-MOB-18): the chat, the notices and the doubts
    // read their endpoints with client.dio directly, which carried no
    // `secure` mark, went without a token, and met a 401 every time.
    final http = FakeHttp(
      (options) => options.headers['Authorization'] == 'Bearer access-stored'
          ? (status: 200, body: {'items': <Object>[]})
          : (status: 401, body: {'message': 'Sign-in required.'}),
    );
    final container = await signedIn(
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      auth: FakeAuthGateway(),
      http: http,
    );
    final channels = await container.read(chatGatewayProvider).channels();
    expect(channels, isEmpty);
    expect(http.seen.single.headers['Authorization'], 'Bearer access-stored');
  });
}
