import 'package:dio/dio.dart';

import 'package:campus_os_mobile_core/auth/auth_gateway.dart';

/// Why a chat call did not succeed, in the terms README section 10 gives:
/// what the screen does about each.
enum ChatFailureKind {
  /// No network. Nothing was decided; reads show what the phone holds.
  offline,

  /// 403: you may not do this here (an observer, a seat that has ended, not
  /// the moderator). The control should not have been offered.
  forbidden,

  /// 404: not yours, or not there. Drop it and evict any copy.
  notFound,

  /// 409: past the edit window, withdrawn, held, unchanged, not open.
  conflict,

  /// 400: a bad request.
  invalid,

  /// 413: a file too large.
  tooLarge,

  /// 415: not a kind chat carries.
  unsupported,

  /// The session is gone.
  signedOut,

  /// Anything else.
  server,
}

class ChatFailure implements Exception {
  const ChatFailure(this.kind, [this.cause]);

  final ChatFailureKind kind;
  final Object? cause;

  factory ChatFailure.of(Object error) {
    if (error is ChatFailure) return error;
    if (error is DioException && error.type == DioExceptionType.badResponse) {
      return ChatFailure(switch (error.response?.statusCode) {
        400 => ChatFailureKind.invalid,
        401 => ChatFailureKind.signedOut,
        403 => ChatFailureKind.forbidden,
        404 => ChatFailureKind.notFound,
        409 => ChatFailureKind.conflict,
        413 => ChatFailureKind.tooLarge,
        415 => ChatFailureKind.unsupported,
        _ => ChatFailureKind.server,
      }, error);
    }
    final auth = AuthFailure.of(error);
    return ChatFailure(switch (auth.kind) {
      AuthFailureKind.offline => ChatFailureKind.offline,
      AuthFailureKind.rejected => ChatFailureKind.signedOut,
      AuthFailureKind.forbidden => ChatFailureKind.forbidden,
      _ => ChatFailureKind.server,
    }, error);
  }

  @override
  String toString() => 'ChatFailure(${kind.name})';
}
