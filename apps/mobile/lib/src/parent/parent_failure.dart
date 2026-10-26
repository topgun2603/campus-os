import 'package:dio/dio.dart';

import '../auth/auth_gateway.dart';

/// Why a parent screen's call did not succeed, in the terms the screens
/// need. Every [ParentGateway] method throws this and nothing else.
enum ParentFailureKind {
  /// No network, or it timed out. Nothing was decided.
  offline,

  /// 403: this login may not do this. For a parent paying a fee, that is
  /// today's answer (`POST /v1/payments/orders` needs invoicing_payments W,
  /// and the parent preset holds R).
  forbidden,

  /// 404: nothing by that id that this person may see.
  notFound,

  /// 409: the invoice is already paid in full.
  alreadyPaid,

  /// 422: voided, not yet issued, or more than is owed.
  notPayable,

  /// The API has no route for this yet. Not an error the parent caused and
  /// not one a retry fixes: the screen says what will appear and when.
  unavailable,

  /// The session is gone. The router is already on its way to sign-in.
  signedOut,

  /// Anything else: a 5xx, or a body this build could not read.
  server,
}

class ParentFailure implements Exception {
  const ParentFailure(this.kind, {this.traceId, this.cause});

  final ParentFailureKind kind;

  /// The server's `x-request-id`, so the school office can find the request.
  final String? traceId;
  final Object? cause;

  bool get offline => kind == ParentFailureKind.offline;

  factory ParentFailure.of(Object error) {
    if (error is ParentFailure) return error;
    if (error is DioException && error.type == DioExceptionType.badResponse) {
      final response = error.response;
      return ParentFailure(
        switch (response?.statusCode) {
          401 => ParentFailureKind.signedOut,
          403 => ParentFailureKind.forbidden,
          404 => ParentFailureKind.notFound,
          409 => ParentFailureKind.alreadyPaid,
          422 => ParentFailureKind.notPayable,
          _ => ParentFailureKind.server,
        },
        traceId: response?.headers.value('x-request-id'),
        cause: error,
      );
    }
    // Everything that is not an answer from the server is the auth layer's
    // question, and it already knows the answers.
    final auth = AuthFailure.of(error);
    return ParentFailure(switch (auth.kind) {
      AuthFailureKind.offline => ParentFailureKind.offline,
      AuthFailureKind.rejected => ParentFailureKind.signedOut,
      AuthFailureKind.forbidden => ParentFailureKind.forbidden,
      _ => ParentFailureKind.server,
    }, cause: error);
  }

  @override
  String toString() => 'ParentFailure(${kind.name})';
}
