import 'dart:convert';

import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../sync/local_database.dart';
import '../sync/outbox.dart';
import '../sync/sync_failure.dart';
import 'community/community.dart';
import 'community/community_outbox.dart';
import 'homework/homework_gateway.dart';
import 'homework/homework_models.dart';
import 'learn_failure.dart';
import 'practice/practice_gateway.dart';
import 'preview.dart';

// Learning's writes through the outbox (apps/mobile/docs/sync.md, "Adding a
// kind"): a pupil's hand-in, a teacher's mark, new homework, and a practice
// checkpoint's score. Every one is minted with its idempotency key and the
// client's time when the person acts, and sent when the phone can.

Map<String, Object?> _payload(OutboxEntry e) =>
    (jsonDecode(e.payload) as Map).cast<String, Object?>();

/// A failed call as the outbox understands it. A feature this build does not
/// have is refused for good - asking again will not grow an endpoint.
SyncFailure _failureOf(Object error) {
  if (error is LearnFailure && error.cause != null) {
    return SyncFailure.of(error.cause!);
  }
  if (error is LearnFailure) {
    return SyncFailure(switch (error.kind) {
      LearnFailureKind.offline => SyncFailureKind.offline,
      LearnFailureKind.signedOut => SyncFailureKind.unauthorized,
      LearnFailureKind.forbidden => SyncFailureKind.forbidden,
      LearnFailureKind.server => SyncFailureKind.server,
      _ => SyncFailureKind.rejected,
    }, cause: error);
  }
  return SyncFailure.of(error);
}

/// Runs one entry's request and turns what happened into its outcome.
Future<List<OutboxOutcome>> _one(Future<void> Function() call) async {
  try {
    await call();
  } on FeatureUnavailable {
    return const [OutboxOutcome.rejected('not available yet')];
  } on Object catch (error) {
    throw _failureOf(error);
  }
  return const [OutboxOutcome.accepted];
}

// ---------------------------------------------------------------- homework

/// A pupil's hand-in. Entity: one pupil, one piece of homework - a second
/// hand-in before the first went (they added a photo) replaces it.
class HomeworkSubmitHandler extends OutboxHandler {
  const HomeworkSubmitHandler(this.gateway);

  final HomeworkGateway Function() gateway;

  static const kindName = 'homework.submit';

  @override
  String get kind => kindName;

  static String entityOf(String studentId, String homeworkId) =>
      'homework:$studentId:$homeworkId';

  @override
  Future<List<OutboxOutcome>> send(List<OutboxEntry> batch, LocalDatabase db) {
    final e = batch.single;
    final p = _payload(e);
    return _one(
      () => gateway().submit(
        studentId: p['studentId'] as String,
        homeworkId: p['homeworkId'] as String,
        text: p['text'] as String? ?? '',
        files: [
          for (final f in (p['files'] as List? ?? []))
            HomeworkFile.fromJson((f as Map).cast<String, Object?>()),
        ],
        clientTs: e.clientTs,
        idempotencyKey: e.idempotencyKey,
      ),
    );
  }
}

/// A teacher's mark on one hand-in. Entity: the hand-in - a mark changed
/// before it went replaces the first.
class HomeworkMarkHandler extends OutboxHandler {
  const HomeworkMarkHandler(this.gateway);

  final HomeworkGateway Function() gateway;

  static const kindName = 'homework.mark';

  @override
  String get kind => kindName;

  static String entityOf(String submissionId) => 'marking:$submissionId';

  @override
  Future<List<OutboxOutcome>> send(List<OutboxEntry> batch, LocalDatabase db) {
    final e = batch.single;
    final p = _payload(e);
    return _one(
      () => gateway().mark(
        submissionId: p['submissionId'] as String,
        marks: p['marks'] as num?,
        feedback: p['feedback'] as String?,
        returnForRedo: p['returnForRedo'] as bool? ?? false,
        clientTs: e.clientTs,
        idempotencyKey: e.idempotencyKey,
      ),
    );
  }
}

/// New homework. Entity: the homework itself, so two sets queue side by
/// side.
class HomeworkCreateHandler extends OutboxHandler {
  const HomeworkCreateHandler(this.gateway);

  final HomeworkGateway Function() gateway;

  static const kindName = 'homework.create';

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(List<OutboxEntry> batch, LocalDatabase db) {
    final e = batch.single;
    return _one(
      () => gateway().create(
        NewHomework.fromJson(_payload(e)),
        clientTs: e.clientTs,
        idempotencyKey: e.idempotencyKey,
      ),
    );
  }
}

// ---------------------------------------------------------------- practice

/// A finished practice set that could not be sent at once. The server marks
/// it and counts it once per key; the review comes back on the next visit.
class PracticeAttemptHandler extends OutboxHandler {
  const PracticeAttemptHandler(this.gateway);

  final PracticeGateway Function() gateway;

  static const kindName = 'practice.attempt';

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(List<OutboxEntry> batch, LocalDatabase db) {
    final e = batch.single;
    final p = _payload(e);
    return _one(
      () => gateway().attempt(
        studentId: p['studentId'] as String,
        setId: p['setId'] as String,
        choices: {
          for (final c in (p['choices'] as Map).entries)
            '${c.key}': (c.value as num?)?.toInt(),
        },
        clientTs: e.clientTs,
        idempotencyKey: e.idempotencyKey,
      ),
    );
  }
}

// -------------------------------------------------------------- checkpoint

/// A practice checkpoint's score: `POST /v1/learning/progress/checkpoint`
/// (S3-API-15), which exists. Entity: one child, one checkpoint - a better
/// try before the first was sent replaces it.
class CheckpointHandler extends OutboxHandler {
  const CheckpointHandler(this.client);

  final api.AiSchoolApi Function() client;

  static const kindName = 'learn.checkpoint';

  @override
  String get kind => kindName;

  static String entityOf(String studentId, String contentItemId) =>
      'checkpoint:$studentId:$contentItemId';

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final e = batch.single;
    final p = _payload(e);
    try {
      await client().getLearningApi().markCheckpoint(
        markCheckpoint: api.MarkCheckpoint(
          (b) => b
            ..studentId = p['studentId'] as String
            ..contentItemId = p['contentItemId'] as String
            ..scorePercent = p['scorePercent'] as num
            ..clientTs = e.clientTs
            ..idempotencyKey = e.idempotencyKey,
        ),
      );
    } on DioException catch (error) {
      final status = error.response?.statusCode;
      // A 2xx this build could not read landed all the same.
      if (status != null && status >= 200 && status < 300) {
        return const [OutboxOutcome.accepted];
      }
      throw SyncFailure.of(error);
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }
    return const [OutboxOutcome.accepted];
  }
}

/// Learning's handlers, for `outboxHandlersProvider`.
List<OutboxHandler> learnOutboxHandlers(Ref ref) => [
  HomeworkSubmitHandler(() => ref.read(homeworkGatewayProvider)),
  HomeworkMarkHandler(() => ref.read(homeworkGatewayProvider)),
  HomeworkCreateHandler(() => ref.read(homeworkGatewayProvider)),
  PracticeAttemptHandler(() => ref.read(practiceGatewayProvider)),
  CheckpointHandler(() => ref.read(apiProvider)),
  DoubtAskHandler(() => ref.read(communityGatewayProvider)),
  DoubtReplyHandler(() => ref.read(communityGatewayProvider)),
  ReviewWriteHandler(() => ref.read(communityGatewayProvider)),
];

/// What learning's screens call. Each queues the change and returns at once.
extension LearnOutboxWrites on Outbox {
  Future<OutboxEntry> submitHomework({
    required String studentId,
    required String homeworkId,
    required String text,
    required List<HomeworkFile> files,
  }) => enqueue(
    kind: HomeworkSubmitHandler.kindName,
    entity: HomeworkSubmitHandler.entityOf(studentId, homeworkId),
    payload: {
      'studentId': studentId,
      'homeworkId': homeworkId,
      'text': text,
      'files': [for (final f in files) f.toJson()],
    },
    supersede: true,
  );

  Future<OutboxEntry> markHomework({
    required String submissionId,
    required String homeworkId,
    num? marks,
    String? feedback,
    bool returnForRedo = false,
  }) => enqueue(
    kind: HomeworkMarkHandler.kindName,
    entity: HomeworkMarkHandler.entityOf(submissionId),
    payload: {
      'submissionId': submissionId,
      'homeworkId': homeworkId,
      'marks': ?marks,
      'feedback': ?feedback,
      'returnForRedo': returnForRedo,
    },
    supersede: true,
  );

  Future<OutboxEntry> setHomework(NewHomework homework) {
    final key = newIdempotencyKey();
    return enqueue(
      kind: HomeworkCreateHandler.kindName,
      entity: 'homework-new:$key',
      idempotencyKey: 'homework:$key',
      payload: homework.toJson(),
    );
  }

  /// Queues a finished practice set under [idempotencyKey] - the key the
  /// first, direct try used, so the server counts the go once whichever
  /// arrives.
  Future<OutboxEntry> queuePracticeAttempt({
    required String studentId,
    required String setId,
    required Map<String, int?> choices,
    required String idempotencyKey,
  }) => enqueue(
    kind: PracticeAttemptHandler.kindName,
    entity: 'practice:$studentId:$idempotencyKey',
    idempotencyKey: idempotencyKey,
    payload: {'studentId': studentId, 'setId': setId, 'choices': choices},
  );

  Future<OutboxEntry> recordCheckpoint({
    required String studentId,
    required String contentItemId,
    required int scorePercent,
  }) => enqueue(
    kind: CheckpointHandler.kindName,
    entity: CheckpointHandler.entityOf(studentId, contentItemId),
    payload: {
      'studentId': studentId,
      'contentItemId': contentItemId,
      'scorePercent': scorePercent,
    },
    supersede: true,
  );
}
