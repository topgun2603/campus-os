import 'package:dio/dio.dart';

import '../auth/auth_gateway.dart';

/// Why a course store call did not succeed, in the terms the screens need.
enum LearnFailureKind {
  /// No network, or it timed out. Nothing was decided.
  offline,

  /// 403: this account may not do this here. For an open learner or a pupil
  /// that is, today, everything in the store (S3-API-15, S3-API-16).
  forbidden,

  /// 404: no such course, or not one this person may see. Also "not on sale"
  /// for a listing.
  notFound,

  /// 402: a premium lesson and no seat on its course.
  notEntitled,

  /// 409: the seat is already held.
  alreadyHeld,

  /// 422: not for sale, or the school cannot invoice yet.
  notForSale,

  /// The session is gone. The router is already on its way to sign-in.
  signedOut,

  /// 409 on a consent: the text changed since it was shown. Show the new
  /// one and ask again (S3-MOB-21).
  consentChanged,

  /// 400 on a school link code: unknown, used, expired or another school's -
  /// the server answers them all the same way, on purpose.
  invalidCode,

  /// 429: too many tries. Wait, then try again.
  tooMany,

  /// 502 or 503: the payment aggregator refused or did not answer. Nothing
  /// was charged and nothing was opened; safe to try again.
  unavailable,

  /// Anything else: a 5xx, or a body we could not read.
  server,
}

class LearnFailure implements Exception {
  const LearnFailure(this.kind, [this.cause]);

  final LearnFailureKind kind;
  final Object? cause;

  factory LearnFailure.of(Object error) {
    if (error is LearnFailure) return error;
    if (error is DioException && error.type == DioExceptionType.badResponse) {
      return LearnFailure(switch (error.response?.statusCode) {
        401 => LearnFailureKind.signedOut,
        402 => LearnFailureKind.notEntitled,
        403 => LearnFailureKind.forbidden,
        404 => LearnFailureKind.notFound,
        409 => LearnFailureKind.alreadyHeld,
        422 => LearnFailureKind.notForSale,
        429 => LearnFailureKind.tooMany,
        502 || 503 => LearnFailureKind.unavailable,
        _ => LearnFailureKind.server,
      }, error);
    }
    // Everything that is not an answer from the server - a dropped
    // connection, a refresh that could not reach it, a session already gone -
    // is the auth layer's question, and it already knows the answers.
    final auth = AuthFailure.of(error);
    return LearnFailure(switch (auth.kind) {
      AuthFailureKind.offline => LearnFailureKind.offline,
      AuthFailureKind.rejected => LearnFailureKind.signedOut,
      AuthFailureKind.forbidden => LearnFailureKind.forbidden,
      _ => LearnFailureKind.server,
    }, error);
  }

  @override
  String toString() => 'LearnFailure(${kind.name})';
}
