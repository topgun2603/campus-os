import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// The proven domain of the white-label brand this build is (S4-MOB-18,
/// ADR-0026), or null: the Learn app itself, and every school app. The Learn
/// app's main overrides it from its build; nothing else does.
final brandHostProvider = Provider<String?>((ref) => null);

/// Sends a white-label build's brand with every catalogue read, so the API
/// lists that customer's courses alone (S4-API-40) - the same scope the LMS
/// site puts on its own reads (S4-PUB-24).
///
/// One interceptor rather than an argument at every call site: the reads are
/// spread across the store, explore, search, the home shelves and shorts,
/// and a call site that forgot the brand would quietly show the whole
/// marketplace under a customer's name. Only GETs of the catalogue carry it;
/// purchases, seats, progress and the learner's own data never do.
class BrandScopeInterceptor extends Interceptor {
  BrandScopeInterceptor(this.host);

  final String host;

  /// The reads the API scopes by brand: the open catalogue and one course in
  /// it, the marketplace's courses, categories and teacher pages, and the
  /// shorts feed. Not a course's purchases, a short's playback or anything
  /// under /v1/open/purchases.
  static final _scoped = RegExp(
    r'^/v1/(open/courses(/[0-9a-fA-F-]{36})?|market/(courses(/[a-z0-9-]+)?|categories|creators/[a-z0-9-]+|shorts))$',
  );

  static bool scopes(String method, String path) =>
      method.toUpperCase() == 'GET' && _scoped.hasMatch(Uri.parse(path).path);

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    if (scopes(options.method, options.path)) {
      options.queryParameters = {...options.queryParameters, 'brand': host};
    }
    handler.next(options);
  }
}
