import 'dart:convert';
import 'dart:typed_data';

import 'package:ai_school_mobile/src/api.dart';
import 'package:ai_school_mobile/src/app.dart';
import 'package:ai_school_mobile/src/auth/auth_controller.dart';
import 'package:ai_school_mobile/src/auth/auth_gateway.dart';
import 'package:ai_school_mobile/src/auth/session.dart';
import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/parent/children.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

/// The auth API, faked. The code is [goodCode]; anything else is refused.
class FakeAuthGateway implements AuthGateway {
  String goodCode = '123456';
  int codeLifetimeSeconds = 300;

  /// How long a verification takes to come back.
  Duration verifyDelay = Duration.zero;

  /// When set, the next calls throw it instead.
  AuthFailure? requestFailure;
  AuthFailure? verifyFailure;
  AuthFailure? refreshFailure;

  final requests = <({String tenantSlug, String phone})>[];
  final verifications = <String>[];
  final refreshes = <String>[];
  final signOuts = <String>[];
  int _issued = 0;

  TokenPair issue() {
    _issued++;
    return (
      accessToken: 'access-$_issued',
      refreshToken: 'refresh-$_issued',
      expiresIn: 900,
    );
  }

  @override
  Future<int> requestOtp({
    required String tenantSlug,
    required String phone,
  }) async {
    requests.add((tenantSlug: tenantSlug, phone: phone));
    if (requestFailure != null) throw requestFailure!;
    return codeLifetimeSeconds;
  }

  @override
  Future<TokenPair> verifyOtp({
    required String tenantSlug,
    required String phone,
    required String code,
  }) async {
    verifications.add(code);
    if (verifyDelay > Duration.zero) await Future<void>.delayed(verifyDelay);
    if (verifyFailure != null) throw verifyFailure!;
    if (code != goodCode) throw const AuthFailure(AuthFailureKind.rejected);
    return issue();
  }

  @override
  Future<TokenPair> refresh(String refreshToken) async {
    refreshes.add(refreshToken);
    // A real network round trip, so concurrent callers overlap.
    await Future<void>.delayed(const Duration(milliseconds: 10));
    if (refreshFailure != null) throw refreshFailure!;
    return issue();
  }

  @override
  Future<void> signOut(String accessToken) async => signOuts.add(accessToken);
}

/// GET /v1/me/children, faked.
class FakeFamilyGateway implements FamilyGateway {
  FakeFamilyGateway([this.children = const []]);

  List<Child> children;
  AuthFailure? failure;
  int calls = 0;

  @override
  Future<List<Child>> myChildren() async {
    calls++;
    if (failure != null) throw failure!;
    return children;
  }
}

const kavya = Child(
  id: 'child-kavya',
  fullName: 'Kavya Iyer',
  className: 'Grade 8',
  sectionName: 'A',
  branchName: 'Anna Nagar Campus',
  isPrimary: true,
);

const arjun = Child(
  id: 'child-arjun',
  fullName: 'Arjun Iyer',
  className: 'Grade 3',
  sectionName: 'B',
  branchName: 'Mogappair Campus',
);

/// A session as the store keeps it, good for [validFor] from now.
String storedSession({Duration validFor = const Duration(minutes: 15)}) =>
    Session(
      tenantSlug: 'greenwood-public',
      accessToken: 'access-stored',
      refreshToken: 'refresh-stored',
      expiresAt: clock.now().add(validFor),
    ).encode();

/// One of the apps, with the API faked and nothing on the platform touched.
Future<ProviderContainer> pumpApp(
  WidgetTester tester,
  Flavor flavor, {
  MemoryKeyValueStore? store,
  FakeAuthGateway? auth,
  FakeFamilyGateway? family,
  HttpClientAdapter? http,
  Locale? locale,
}) async {
  final container = ProviderContainer(
    overrides: [
      keyValueStoreProvider.overrideWithValue(store ?? MemoryKeyValueStore()),
      authGatewayProvider.overrideWithValue(auth ?? FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      if (family != null) familyGatewayProvider.overrideWithValue(family),
      if (http != null) httpClientAdapterProvider.overrideWithValue(http),
    ],
  );
  addTearDown(container.dispose);
  if (locale != null) {
    tester.platformDispatcher.localesTestValue = [locale];
    addTearDown(tester.platformDispatcher.clearLocalesTestValue);
  }
  await tester.pumpWidget(
    UncontrolledProviderScope(
      container: container,
      child: AisApp(flavor: flavor),
    ),
  );
  await tester.pumpAndSettle();
  return container;
}

/// A fake API server for the real Dio: [handle] answers each request.
class FakeHttp implements HttpClientAdapter {
  FakeHttp(this.handle);

  final ({int status, Object? body}) Function(RequestOptions options) handle;
  final seen = <RequestOptions>[];

  /// The Authorization header of each request, as it was sent. (The options
  /// themselves are reused by a retry, so [seen] shows only the last.)
  final authorizations = <Object?>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    seen.add(options);
    authorizations.add(options.headers['Authorization']);
    final answer = handle(options);
    return ResponseBody.fromString(
      answer.body == null ? '' : jsonEncode(answer.body),
      answer.status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}
