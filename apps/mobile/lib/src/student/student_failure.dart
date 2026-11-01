import 'package:dio/dio.dart';

import 'package:ai_school_mobile_core/auth/auth_gateway.dart';

/// Why a student-app read did not succeed, in the terms the screens need.
enum StudentFailureKind {
  /// No network, or it timed out. Nothing was decided.
  offline,

  /// 403: the school has not opened this to a pupil's login. For results,
  /// that is today's preset (authz/default-matrix.json, the pupil row).
  forbidden,

  /// 404 on GET /v1/me/student: this login is not a pupil's own - an open
  /// learner, or somebody who opened the wrong app.
  notAPupil,

  /// 404 on anything else.
  notFound,

  /// There is no source for this yet: no endpoint a pupil may read, or
  /// another item's provider that has not landed. [StudentFailure.item]
  /// names what brings it.
  notYet,

  /// The session is gone. The router is already on its way to sign-in.
  signedOut,

  /// Anything else: a 5xx, or a body we could not read.
  server,
}

class StudentFailure implements Exception {
  const StudentFailure(this.kind, {this.item, this.requestId, this.cause});

  /// A part of the app whose source is not built yet, and the item that
  /// brings it.
  const StudentFailure.notYet(String this.item)
    : kind = StudentFailureKind.notYet,
      requestId = null,
      cause = null;

  final StudentFailureKind kind;

  /// For [StudentFailureKind.notYet]: the backlog item that brings it.
  final String? item;

  /// The API's x-request-id, which is also its trace id - what the school
  /// office quotes to support.
  final String? requestId;
  final Object? cause;

  factory StudentFailure.of(Object error) {
    if (error is StudentFailure) return error;
    if (error is DioException && error.type == DioExceptionType.badResponse) {
      final id = error.response?.headers.value('x-request-id');
      return StudentFailure(
        switch (error.response?.statusCode) {
          401 => StudentFailureKind.signedOut,
          403 => StudentFailureKind.forbidden,
          404 => StudentFailureKind.notFound,
          _ => StudentFailureKind.server,
        },
        requestId: id,
        cause: error,
      );
    }
    // Not an answer from the server: the auth layer already knows whether
    // that was the network or a session that is gone.
    final auth = AuthFailure.of(error);
    return StudentFailure(switch (auth.kind) {
      AuthFailureKind.offline => StudentFailureKind.offline,
      AuthFailureKind.rejected => StudentFailureKind.signedOut,
      AuthFailureKind.forbidden => StudentFailureKind.forbidden,
      _ => StudentFailureKind.server,
    }, cause: error);
  }

  @override
  String toString() =>
      'StudentFailure(${kind.name}${item == null ? '' : ', $item'})';
}
