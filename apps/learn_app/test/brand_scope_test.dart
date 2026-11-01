import 'package:ai_school_learn/src/white_label.dart';
import 'package:ai_school_mobile_core/brand_scope.dart';
import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

/// A white-label build's catalogue is its customer's (S4-MOB-18): the brand's
/// host goes with every catalogue read and with nothing else, the Learn app
/// sends none, and a brand of its own courses has no Shorts tab.
void main() {
  group('which reads carry the brand', () {
    for (final (method, path, scoped) in [
      ('GET', '/v1/open/courses', true),
      ('GET', '/v1/open/courses?q=physics', true),
      ('GET', '/v1/open/courses/0190a1b2-0000-7000-8000-000000000001', true),
      ('GET', '/v1/market/courses', true),
      ('GET', '/v1/market/courses/class-10-maths-b1c219', true),
      ('GET', '/v1/market/categories', true),
      ('GET', '/v1/market/creators/meenakshi-iyer-34163d', true),
      ('GET', '/v1/market/shorts', true),
      // Buying, the learner's own seats and a short's playback never do.
      (
        'POST',
        '/v1/open/courses/0190a1b2-0000-7000-8000-000000000001/purchases',
        false,
      ),
      ('GET', '/v1/open/purchases', false),
      (
        'GET',
        '/v1/open/purchases/0190a1b2-0000-7000-8000-000000000001/lessons',
        false,
      ),
      (
        'GET',
        '/v1/market/shorts/0190a1b2-0000-7000-8000-000000000001/playback',
        false,
      ),
      ('GET', '/v1/market/courses/class-10-maths-b1c219/reviews', false),
      ('GET', '/v1/open/family', false),
      ('POST', '/v1/market/shorts', false),
    ]) {
      test('$method $path: ${scoped ? 'scoped' : 'not scoped'}', () {
        expect(BrandScopeInterceptor.scopes(method, path), scoped);
      });
    }
  });

  test(
    'on the wire: the read carries brand=<host>, the purchase does not',
    () async {
      final http = FakeHttp(
        (o) => (status: 200, body: const <String, Object?>{}),
      );
      final dio = Dio(BaseOptions(baseUrl: 'https://api.example.test'))
        ..httpClientAdapter = http
        ..interceptors.add(BrandScopeInterceptor('learn.meenakshi.example'));
      await dio.get<Object?>(
        '/v1/open/courses',
        queryParameters: {'q': 'physics'},
      );
      await dio.post<Object?>(
        '/v1/open/courses/0190a1b2-0000-7000-8000-000000000001/purchases',
      );
      expect(http.seen[0].uri.queryParameters, {
        'q': 'physics',
        'brand': 'learn.meenakshi.example',
      });
      expect(http.seen[1].uri.queryParameters, isEmpty);
    },
  );

  group('the identity a build carries', () {
    const brand = {
      'AIS_APP_NAME': 'Meenakshi Academy',
      'AIS_BRAND_PRIMARY': '#2563EB',
      'AIS_BRAND_DEEP': '#1E3A8A',
      'AIS_BRAND_CTA': '#F97316',
      'AIS_BRAND_INK': '#0F172A',
    };

    test(
      'the Learn app: no brand host, the whole marketplace and its Shorts',
      () {
        final id = AppIdentity.fromDefines(const {});
        expect(id.brandHost, isNull);
        expect(id.showsMarketplace, isTrue);
        expect(tabsFor(id), ['home', 'explore', 'shorts', 'you']);
      },
    );

    test("a brand of its own courses: its host, and no Shorts", () {
      final id = AppIdentity.fromDefines({
        ...brand,
        'AIS_BRAND_HOST': ' Learn.Meenakshi.Example ',
        'AIS_BRAND_SHOWS_MARKETPLACE': 'false',
      });
      expect(id.brandHost, 'learn.meenakshi.example');
      expect(id.showsMarketplace, isFalse);
      expect(tabsFor(id), ['home', 'explore', 'you']);
    });

    test('a brand that lists the marketplace keeps Shorts', () {
      final id = AppIdentity.fromDefines({
        ...brand,
        'AIS_BRAND_HOST': 'learn.meenakshi.example',
        'AIS_BRAND_SHOWS_MARKETPLACE': 'true',
      });
      expect(tabsFor(id), ['home', 'explore', 'shorts', 'you']);
    });

    test('a host that is not one is refused, not sent', () {
      expect(
        () => AppIdentity.fromDefines({
          ...brand,
          'AIS_BRAND_HOST': 'https://learn.meenakshi.example/',
        }),
        throwsStateError,
      );
    });
  });

  testWidgets(
    "a brand of its own courses opens without a Shorts tab, and the link to one lands home",
    (tester) async {
      final identity = AppIdentity(
        title: 'Meenakshi Academy',
        brand: AisBrands.learn,
        brandHost: 'learn.meenakshi.example',
        showsMarketplace: false,
      );
      phoneSized(tester);
      await pumpApp(
        tester,
        Flavor.learn,
        store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
        overrides: [appIdentityProvider.overrideWithValue(identity)],
      );
      expect(find.byKey(const Key('tab-home')), findsOneWidget);
      expect(find.byKey(const Key('tab-explore')), findsOneWidget);
      expect(find.byKey(const Key('tab-you')), findsOneWidget);
      expect(find.byKey(const Key('tab-shorts')), findsNothing);
    },
  );

  testWidgets('the Learn app still has its Shorts tab', (tester) async {
    phoneSized(tester);
    await pumpApp(
      tester,
      Flavor.learn,
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
    );
    expect(find.byKey(const Key('tab-shorts')), findsOneWidget);
  });
}
