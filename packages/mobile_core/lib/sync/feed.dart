import 'package:dio/dio.dart';

import 'sync_failure.dart';

/// One page of a table's change feed (S3-MOB-03, `GET /v1/sync/{feed}`).
///
/// The contract, as served by `SyncPageBase` in services/api/src/sync:
///
/// - `changes`: oldest first, at most `limit`.
/// - `next`: the cursor to send as `since` next time, whatever the page held -
///   an empty page still moves it. Opaque.
/// - `hasMore`: more is ready now; ask again straight away.
/// - `reset`: start the table over. Mark everything held as stale, apply this
///   page and the ones after it, and when one arrives with `hasMore: false`
///   delete whatever is still stale.
class FeedPage {
  const FeedPage({
    required this.reset,
    required this.next,
    required this.hasMore,
    required this.changes,
  });

  final bool reset;
  final String next;
  final bool hasMore;
  final List<FeedChange> changes;

  /// Reads a page. A page whose envelope is wrong (no `next`, no `changes`)
  /// throws [SyncFailureKind.server] and is not applied, so the cursor stays
  /// where it was and the same page is asked for again.
  factory FeedPage.fromJson(Object? body) {
    if (body is! Map) throw _malformed('the page is not an object');
    final next = body['next'];
    final hasMore = body['hasMore'];
    final reset = body['reset'];
    final changes = body['changes'];
    if (next is! String || next.isEmpty) throw _malformed('no next');
    if (hasMore is! bool || reset is! bool) throw _malformed('no flags');
    if (changes is! List) throw _malformed('no changes');
    return FeedPage(
      reset: reset,
      next: next,
      hasMore: hasMore,
      changes: [
        for (final c in changes)
          if (FeedChange.fromJson(c) case final FeedChange change) change,
      ],
    );
  }
}

SyncFailure _malformed(String why) =>
    SyncFailure(SyncFailureKind.server, cause: FormatException(why));

/// What one change asks the phone to do.
enum FeedOp {
  /// Store `row` under `id`, replacing what is there.
  upsert,

  /// Remove the row `id`: deleted, or no longer this person's to hold.
  delete,

  /// Remove every row held for `studentId` (attendance marks: the child left
  /// this person's reach, and their marks with them).
  evict,
}

class FeedChange {
  const FeedChange({required this.op, this.id, this.studentId, this.row});

  final FeedOp op;
  final String? id;
  final String? studentId;

  /// The row exactly as served, for an upsert. The table it belongs to reads
  /// the columns it mirrors.
  final Map<String, Object?>? row;

  /// Null for an op this build does not know - a newer server's. Skipped
  /// rather than failing the page: a page that can never be applied stops
  /// the table for good, and the next release learns the op.
  ///
  /// A known op missing what it needs is a broken page, and throws.
  static FeedChange? fromJson(Object? json) {
    if (json is! Map) throw _malformed('a change is not an object');
    final op = switch (json['op']) {
      'upsert' => FeedOp.upsert,
      'delete' => FeedOp.delete,
      'evict' => FeedOp.evict,
      _ => null,
    };
    if (op == null) return null;
    final id = json['id'];
    final studentId = json['studentId'];
    final row = json['row'];
    switch (op) {
      case FeedOp.upsert:
        if (id is! String || row is! Map) {
          throw _malformed('upsert without row');
        }
      case FeedOp.delete:
        if (id is! String) throw _malformed('delete without id');
      case FeedOp.evict:
        if (studentId is! String) throw _malformed('evict without studentId');
    }
    return FeedChange(
      op: op,
      id: id is String ? id : null,
      studentId: studentId is String ? studentId : null,
      row: row is Map ? row.cast<String, Object?>() : null,
    );
  }
}

/// Asks the server for one page. Throws [SyncFailure] and nothing else.
abstract interface class FeedGateway {
  Future<FeedPage> page(String feed, {String? since, required int limit});
}

/// Over the app's one signed-in Dio (`apiProvider`), so the token
/// interceptor puts the token on, refreshes it, and gives up the same way it
/// does for every other request.
///
/// The page is read here rather than through the generated client's
/// built_value models, on purpose. Those models turn every enum into a Dart
/// enum and throw on a value they do not know - so the day the server adds an
/// attendance state, every phone on the old build would fail the same page
/// forever and never move its cursor again. Read as JSON, a new value is
/// stored as the text it is and shown as best the build can. The paths and
/// fields this reads are checked against contracts/openapi.json by
/// test/sync_contract_test.dart, so the contract still binds.
class DioFeedGateway implements FeedGateway {
  DioFeedGateway(this.dio);

  final Dio dio;

  @override
  Future<FeedPage> page(
    String feed, {
    String? since,
    required int limit,
  }) async {
    final Response<Object?> response;
    try {
      response = await dio.get<Object?>(
        '/v1/sync/$feed',
        queryParameters: {'since': ?since, 'limit': limit},
        // The contract marks these as signed in; the token interceptor reads
        // this to decide whether to put a token on.
        options: Options(
          extra: const {
            'secure': [
              {'type': 'http', 'scheme': 'bearer', 'name': 'tenant-jwt'},
            ],
          },
          responseType: ResponseType.json,
        ),
      );
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
    return FeedPage.fromJson(response.data);
  }
}
