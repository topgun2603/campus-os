import 'dart:convert';
import 'dart:typed_data';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/auth/auth_gateway.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile/src/home/homes.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/upgrade/update_screen.dart';
import 'package:campus_os_mobile_core/upgrade/upgrade_gate.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

const store =
    'https://play.google.com/store/apps/details?id=com.lurasoftwaresolutions.parent';

/// Answers every request with one canned response, and remembers the request.
class CannedAdapter implements HttpClientAdapter {
  CannedAdapter(this.status, this.body);

  final int status;
  final Map<String, Object?> body;
  RequestOptions? last;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    last = options;
    return ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

const upgradeBody = <String, Object?>{
  'statusCode': 426,
  'error': 'Upgrade Required',
  'message': 'This version of the app (build 17) is no longer supported.',
  'flavor': 'parent',
  'currentBuild': 17,
  'minimumBuild': 20,
  'storeUrl': store,
};

void main() {
  late List<Uri> launched;

  /// The parent app, signed in and on its home, as a build numbered [build].
  Future<ProviderContainer> parentApp(WidgetTester tester, {int build = 17}) {
    launched = [];
    return pumpApp(
      tester,
      Flavor.parent,
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      family: FakeFamilyGateway([kavya]),
      build: build,
      storeLauncher: (uri) async => launched.add(uri),
    );
  }

  Future<CannedAdapter> call(
    WidgetTester tester,
    ProviderContainer container,
    int status,
    Map<String, Object?> body,
  ) async {
    final api = container.read(apiProvider);
    final adapter = CannedAdapter(status, body);
    api.dio.httpClientAdapter = adapter;
    await tester.runAsync(() async {
      try {
        await api.dio.get<Object?>('/v1/auth/me');
      } on DioException {
        // The caller still sees the failure; the screen is the gate's job.
      }
    });
    await tester.pumpAndSettle();
    return adapter;
  }

  testWidgets('a 426 replaces the app with the update screen', (tester) async {
    final container = await parentApp(tester);
    expect(find.byType(ParentHome), findsOneWidget);

    final adapter = await call(tester, container, 426, upgradeBody);

    // The build said who it was.
    expect(adapter.last!.headers['X-App-Build'], '17');
    expect(adapter.last!.headers['X-App-Flavor'], 'parent');

    expect(find.byType(UpdateScreen), findsOneWidget);
    expect(find.byType(ParentHome), findsNothing);
    expect(find.text('Update required'), findsOneWidget);
    expect(find.textContaining('needs 20 or later'), findsOneWidget);

    await tester.tap(find.byKey(const Key('update-now')));
    await tester.pump();
    expect(launched, [Uri.parse(store)]);
  });

  test('a 426 on sign-in or refresh closes the gate too', () async {
    // The auth endpoints have a client of their own, without the token
    // interceptor. An old build told to sign in again would loop, so the
    // gate rides on that client as well.
    final container = ProviderContainer(
      overrides: [
        apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
        appBuildProvider.overrideWith((ref) async => 17),
        appFlavorProvider.overrideWithValue(Flavor.parent),
      ],
    );
    addTearDown(container.dispose);
    final gateway = container.read(authGatewayProvider) as ApiAuthGateway;
    final adapter = CannedAdapter(426, upgradeBody);
    gateway.api.dio.httpClientAdapter = adapter;

    await expectLater(gateway.refresh('refresh-old'), throwsA(anything));

    expect(adapter.last!.headers['X-App-Build'], '17');
    expect(container.read(upgradeGateProvider)?.minimumBuild, 20);
  });

  testWidgets('any other answer leaves the app as it was', (tester) async {
    final container = await parentApp(tester);

    await call(tester, container, 200, {'ok': true});
    await call(tester, container, 401, {'statusCode': 401});
    expect(find.byType(UpdateScreen), findsNothing);
    expect(find.byType(ParentHome), findsOneWidget);
  });

  testWidgets('a 426 whose store link is not https is not followed', (
    tester,
  ) async {
    final container = await parentApp(tester);

    await call(tester, container, 426, {
      ...upgradeBody,
      'storeUrl': 'http://example.com/app.apk',
    });
    expect(find.byType(UpdateScreen), findsNothing);
  });

  testWidgets('a build that cannot read its own number sends no header', (
    tester,
  ) async {
    final container = await parentApp(tester, build: 0);

    final adapter = await call(tester, container, 200, {'ok': true});
    expect(adapter.last!.headers.containsKey('X-App-Build'), isFalse);
  });
}
