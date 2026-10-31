import 'dart:io';

import 'package:dio/dio.dart';

import '../auth/auth_gateway.dart';

/// Why a request the sync layer made did not succeed, in the terms the pull
/// loop and the outbox decide on. Both read it the same way.
enum SyncFailureKind {
  /// No answer from the server: no network, a dropped connection, DNS. On a
  /// phone in a school corridor this is normal, not an error. Nothing was
  /// decided, so the request is simply made again later; it never counts
  /// towards giving up.
  offline,

  /// No answer in time. Like [offline], but the network is there and slow -
  /// the pull loop asks for smaller pages after one of these.
  timeout,

  /// 400 on a pull: the cursor is not one the feed accepts any more. The
  /// table starts over.
  badRequest,

  /// 401 after the token interceptor already tried a refresh, or no session
  /// at all. The person is being signed out; stop.
  unauthorized,

  /// 403: this person may not do this. For a pull, drop the table.
  forbidden,

  /// 404, 409, 422 and other refusals that will not change by asking again.
  rejected,

  /// 429. Ask again, later than usual ([SyncFailure.retryAfter]).
  throttled,

  /// A 5xx, or an answer we could not read (a body cut off by a weak signal
  /// arrives as one of these). Ask again with backoff.
  server,
}

class SyncFailure implements Exception {
  const SyncFailure(this.kind, {this.status, this.retryAfter, this.cause});

  final SyncFailureKind kind;

  /// The HTTP status, when there was an answer.
  final int? status;

  /// From a 429's Retry-After, when it had one in seconds.
  final Duration? retryAfter;
  final Object? cause;

  /// Worth asking again: the server did not decide against us.
  bool get transient => switch (kind) {
    SyncFailureKind.offline ||
    SyncFailureKind.timeout ||
    SyncFailureKind.throttled ||
    SyncFailureKind.server => true,
    _ => false,
  };

  /// The request never got an answer. Used to tell "offline" from "the
  /// server is unwell" on the screens, and to keep a week without signal from
  /// counting as a week of failures.
  bool get unreachable =>
      kind == SyncFailureKind.offline || kind == SyncFailureKind.timeout;

  factory SyncFailure.of(Object error) {
    if (error is SyncFailure) return error;
    if (error is DioException) {
      // The token interceptor's verdict, carried inside the DioException.
      final inner = error.error;
      if (inner is AuthFailure) return SyncFailure._fromAuth(inner, error);
      switch (error.type) {
        case DioExceptionType.connectionTimeout:
        case DioExceptionType.sendTimeout:
        case DioExceptionType.receiveTimeout:
          return SyncFailure(SyncFailureKind.timeout, cause: error);
        case DioExceptionType.connectionError:
          return SyncFailure(SyncFailureKind.offline, cause: error);
        case DioExceptionType.badResponse:
          final status = error.response?.statusCode;
          return SyncFailure(
            switch (status) {
              400 => SyncFailureKind.badRequest,
              401 => SyncFailureKind.unauthorized,
              403 => SyncFailureKind.forbidden,
              429 => SyncFailureKind.throttled,
              final int s when s >= 500 => SyncFailureKind.server,
              final int s when s >= 400 => SyncFailureKind.rejected,
              _ => SyncFailureKind.server,
            },
            status: status,
            retryAfter: status == 429 ? _retryAfter(error.response) : null,
            cause: error,
          );
        case DioExceptionType.unknown:
          if (inner is SocketException || inner is HttpException) {
            return SyncFailure(SyncFailureKind.offline, cause: error);
          }
          return SyncFailure(SyncFailureKind.server, cause: error);
        default:
          return SyncFailure(SyncFailureKind.server, cause: error);
      }
    }
    if (error is SocketException) {
      return SyncFailure(SyncFailureKind.offline, cause: error);
    }
    if (error is AuthFailure) return SyncFailure._fromAuth(error, error);
    // A body that would not deserialize: the generated client throws its own
    // errors for that. To the caller it is a page that did not arrive.
    return SyncFailure(SyncFailureKind.server, cause: error);
  }

  static SyncFailure _fromAuth(AuthFailure auth, Object cause) =>
      SyncFailure(switch (auth.kind) {
        AuthFailureKind.offline => SyncFailureKind.offline,
        AuthFailureKind.rejected => SyncFailureKind.unauthorized,
        AuthFailureKind.forbidden => SyncFailureKind.forbidden,
        AuthFailureKind.throttled => SyncFailureKind.throttled,
        AuthFailureKind.server => SyncFailureKind.server,
      }, cause: cause);

  static Duration? _retryAfter(Response<dynamic>? response) {
    final raw = response?.headers.value('retry-after');
    final seconds = raw == null ? null : int.tryParse(raw.trim());
    return seconds == null || seconds < 0 ? null : Duration(seconds: seconds);
  }

  /// One line for the debug screen and the logs. No row data, ever.
  String get summary => status == null ? kind.name : '${kind.name} ($status)';

  @override
  String toString() => 'SyncFailure($summary)';
}
