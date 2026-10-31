import 'package:dio/dio.dart';
import 'package:flutter/material.dart';

import '../auth/auth_gateway.dart';
import '../l10n/app_localizations.dart';
import '../ui/kit.dart';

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

/// What a failed call turns into on screen, by why it failed.
///
/// [compact] for a failure inside a card that has other content around it.
/// [forbidden] names what is not shared with this login; [unavailable] what
/// will appear here once the school's system offers it.
Widget failurePanel(
  BuildContext context,
  ParentFailure failure, {
  required VoidCallback onRetry,
  bool compact = false,
  String? forbidden,
  ({String title, String message})? unavailable,
}) {
  final l = AppLocalizations.of(context);
  return switch (failure.kind) {
    ParentFailureKind.offline => StatePanel(
      state: ScreenState.offline,
      title: l.offlineTitle,
      message: l.parentOfflineNothingSaved,
      action: l.retry,
      onAction: onRetry,
      compact: compact,
    ),
    ParentFailureKind.forbidden || ParentFailureKind.notFound => StatePanel(
      state: ScreenState.noPermission,
      title: l.noPermissionTitle,
      message: forbidden ?? l.noPermissionBody,
      compact: compact,
    ),
    ParentFailureKind.unavailable => StatePanel(
      state: ScreenState.empty,
      title: unavailable?.title ?? l.parentComingTitle,
      message: unavailable?.message ?? l.parentComingBody,
      compact: compact,
    ),
    _ => StatePanel(
      state: ScreenState.error,
      title: l.parentErrorTitle,
      message: '${l.errUnknown} ${l.nothingWritten}',
      traceId: failure.traceId,
      action: l.retry,
      onAction: onRetry,
      compact: compact,
    ),
  };
}
