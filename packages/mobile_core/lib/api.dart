import 'package:campus_os_api/campus_os_api.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'auth/auth_controller.dart';
import 'auth/auth_interceptor.dart';
import 'brand_scope.dart';
import 'config.dart';
import 'upgrade/upgrade_gate.dart';

/// The API base URL for this build. Overridden in tests.
final apiBaseUrlProvider = Provider<String>((ref) => resolveApiBaseUrl());

/// What carries the bytes. Null is Dio's own; a test puts a fake server here,
/// so the real interceptor and the real generated client are what it tests.
final httpClientAdapterProvider = Provider<HttpClientAdapter?>((ref) => null);

/// The generated client (contracts/openapi.json, dart-dio), signed in.
///
/// Built here once, on one Dio, because everything that rides on every
/// request lives on that Dio: the forced-upgrade gate (S3-MOB-09) and the
/// token interceptor now, the outbox's idempotency key (S3-MOB-04) next. The
/// generated client's own auth interceptors are left off - [AuthInterceptor]
/// is the only thing that puts a token on a request.
final apiProvider = Provider<CampusOsApi>((ref) {
  final dio = Dio(
    BaseOptions(
      baseUrl: ref.watch(apiBaseUrlProvider),
      // A school's network on a rural 3G tower, not an office's.
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 20),
    ),
  );
  final adapter = ref.watch(httpClientAdapterProvider);
  if (adapter != null) dio.httpClientAdapter = adapter;
  final auth = ref.read(authControllerProvider.notifier);
  // The gate first: its headers go on every request, a token's retry
  // included, and a 426 closes it whatever else the response causes.
  dio.interceptors.add(AppBuildInterceptor(ref));
  dio.interceptors.add(
    AuthInterceptor(
      dio: dio,
      session: () => auth.current,
      refresh: auth.refresh,
    ),
  );
  // A white-label build's catalogue is its customer's (S4-MOB-18).
  final brand = ref.watch(brandHostProvider);
  if (brand != null) dio.interceptors.add(BrandScopeInterceptor(brand));
  return CampusOsApi(dio: dio, interceptors: const []);
});
