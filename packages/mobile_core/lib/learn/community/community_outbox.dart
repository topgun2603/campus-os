import 'dart:convert';

import '../../sync/local_database.dart';
import '../../sync/outbox.dart';
import '../../sync/sync_failure.dart';
import '../learn_failure.dart';
import 'community.dart';

/// Reviews and doubts written offline (S4-MOB-10), through the outbox
/// (apps/mobile/docs/sync.md, "Adding a kind"). A screen tries the server
/// first; when the phone is offline it queues the same write under the same
/// idempotency key, so whichever reaches the server, it lands once.

Map<String, Object?> _payload(OutboxEntry e) =>
    (jsonDecode(e.payload) as Map).cast<String, Object?>();

Future<List<OutboxOutcome>> _one(Future<void> Function() call) async {
  try {
    await call();
  } on LearnFailure catch (error) {
    if (error.cause != null) throw SyncFailure.of(error.cause!);
    throw SyncFailure(switch (error.kind) {
      LearnFailureKind.offline => SyncFailureKind.offline,
      LearnFailureKind.signedOut => SyncFailureKind.unauthorized,
      LearnFailureKind.forbidden => SyncFailureKind.forbidden,
      LearnFailureKind.server => SyncFailureKind.server,
      _ => SyncFailureKind.rejected,
    }, cause: error);
  } on Object catch (error) {
    throw SyncFailure.of(error);
  }
  return const [OutboxOutcome.accepted];
}

class DoubtAskHandler extends OutboxHandler {
  const DoubtAskHandler(this.gateway);
  final CommunityGateway Function() gateway;
  static const kindName = 'learn.doubt.ask';

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(List<OutboxEntry> batch, LocalDatabase db) {
    final e = batch.single;
    final p = _payload(e);
    return _one(
      () => gateway().ask(
        p['seatId'] as String,
        title: p['title'] as String,
        body: p['body'] as String,
        lessonId: p['lessonId'] as String?,
        idempotencyKey: e.idempotencyKey,
      ),
    );
  }
}

class DoubtReplyHandler extends OutboxHandler {
  const DoubtReplyHandler(this.gateway);
  final CommunityGateway Function() gateway;
  static const kindName = 'learn.doubt.reply';

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(List<OutboxEntry> batch, LocalDatabase db) {
    final e = batch.single;
    final p = _payload(e);
    return _one(
      () => gateway().reply(
        p['seatId'] as String,
        p['doubtId'] as String,
        body: p['body'] as String,
        idempotencyKey: e.idempotencyKey,
      ),
    );
  }
}

/// A rating: one per purchase, so a newer one replaces one not yet sent.
class ReviewWriteHandler extends OutboxHandler {
  const ReviewWriteHandler(this.gateway);
  final CommunityGateway Function() gateway;
  static const kindName = 'learn.review';

  @override
  String get kind => kindName;

  static String entityOf(String seatId) => 'review:$seatId';

  @override
  Future<List<OutboxOutcome>> send(List<OutboxEntry> batch, LocalDatabase db) {
    final p = _payload(batch.single);
    return _one(
      () => gateway().writeReview(
        p['seatId'] as String,
        stars: (p['stars'] as num).toInt(),
        body: p['body'] as String?,
      ),
    );
  }
}

/// What the community screens call when the phone is offline.
extension CommunityOutboxWrites on Outbox {
  Future<OutboxEntry> queueDoubt({
    required String seatId,
    required String title,
    required String body,
    String? lessonId,
    required String idempotencyKey,
  }) => enqueue(
    kind: DoubtAskHandler.kindName,
    entity: 'doubt:$idempotencyKey',
    idempotencyKey: idempotencyKey,
    payload: {
      'seatId': seatId,
      'title': title,
      'body': body,
      'lessonId': lessonId,
    },
  );

  Future<OutboxEntry> queueDoubtReply({
    required String seatId,
    required String doubtId,
    required String body,
    required String idempotencyKey,
  }) => enqueue(
    kind: DoubtReplyHandler.kindName,
    entity: 'doubt-reply:$idempotencyKey',
    idempotencyKey: idempotencyKey,
    payload: {'seatId': seatId, 'doubtId': doubtId, 'body': body},
  );

  Future<OutboxEntry> queueReview({
    required String seatId,
    required int stars,
    String? body,
  }) => enqueue(
    kind: ReviewWriteHandler.kindName,
    entity: ReviewWriteHandler.entityOf(seatId),
    payload: {'seatId': seatId, 'stars': stars, 'body': body},
    supersede: true,
  );
}
