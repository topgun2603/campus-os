import 'package:clock/clock.dart';
import 'package:dio/dio.dart';

import 'auth_gateway.dart';
import 'session.dart';

/// What the generated client puts on an operation the contract marks as
/// signed in (`tenant-jwt`), and what [AuthInterceptor] looks for.
const signedInExtra = <String, Object?>{
  'secure': [
    {'type': 'http', 'scheme': 'bearer', 'name': 'tenant-jwt'},
  ],
};

/// The API client's [Dio] for calls written by hand - the chat, the
/// notices, the doubts - to endpoints the contract marks as signed in.
///
/// A plain `client.dio.get` carries no `extra['secure']`, so it went out
/// without a token and every one of those screens met a 401 on the phone
/// ("Chats didn't load", S3-MOB-18). This copy marks every request it sends;
/// it shares the client's interceptors, adapter and base URL.
Dio signedInDio(Dio dio) => dio.clone(
  options: dio.options.copyWith(
    extra: {...dio.options.extra, ...signedInExtra},
  ),
);

/// Puts the access token on every signed-in request, and refreshes it.
///
/// Two paths to a refresh:
///
///  - **Before** a request, when the token is about to run out. Most refreshes
///    happen here, so a request is not sent only to be refused.
///  - **After** a 401, once, for a token the server stopped accepting early -
///    revoked from another device, or a phone whose clock is wrong. The
///    request is retried with the new token; a second 401 is the answer.
///
/// A refresh the server refuses has already signed the person out (see
/// AuthController.refresh); the request then fails and the router takes them
/// to sign-in.
///
/// Which requests are signed in is the contract's call, not this class's: the
/// generated client marks them with `extra['secure']`, from the operation's
/// `security` in openapi.json.
///
/// A plain interceptor, not a QueuedInterceptor: AuthController.refresh is
/// already one-at-a-time, and a queued error handler that retries through its
/// own client deadlocks when the retry fails too.
class AuthInterceptor extends Interceptor {
  AuthInterceptor({
    required this.dio,
    required this.session,
    required this.refresh,
  });

  /// The client this interceptor sits on, for the one retry.
  final Dio dio;
  final Session? Function() session;
  final Future<Session?> Function() refresh;

  static const _retried = 'ais.retried';

  static bool _signedIn(RequestOptions options) {
    final secure = options.extra['secure'];
    return secure is List && secure.isNotEmpty;
  }

  static String _bearer(Session s) => 'Bearer ${s.accessToken}';

  DioException _signedOut(RequestOptions options) => DioException(
    requestOptions: options,
    type: DioExceptionType.cancel,
    error: const AuthFailure(AuthFailureKind.rejected),
    message: 'Signed out.',
  );

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    if (!_signedIn(options)) return handler.next(options);

    var current = session();
    if (current != null && current.expiresSoon(clock.now())) {
      try {
        current = await refresh();
      } on Object catch (error) {
        return handler.reject(
          DioException(requestOptions: options, error: AuthFailure.of(error)),
        );
      }
    }
    if (current == null) return handler.reject(_signedOut(options));

    options.headers['Authorization'] = _bearer(current);
    handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final options = err.requestOptions;
    if (err.response?.statusCode != 401 ||
        !_signedIn(options) ||
        options.extra[_retried] == true) {
      return handler.next(err);
    }

    // Another request may already have refreshed while this one was in
    // flight; then the new token is simply used, not refreshed again.
    var current = session();
    if (current == null) return handler.next(err);
    if (options.headers['Authorization'] == _bearer(current)) {
      try {
        current = await refresh();
      } on Object {
        return handler.next(err);
      }
      if (current == null) return handler.next(err);
    }

    options.extra[_retried] = true;
    options.headers['Authorization'] = _bearer(current);
    try {
      handler.resolve(await dio.fetch<dynamic>(options));
    } on DioException catch (retryError) {
      handler.next(retryError);
    }
  }
}
