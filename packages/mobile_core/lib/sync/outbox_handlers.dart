import 'dart:convert';
import 'dart:math' as math;

import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:built_collection/built_collection.dart';
import 'package:built_value/json_object.dart';
import 'package:dio/dio.dart';
import 'package:drift/drift.dart';

import '../learn/learn_failure.dart';
import '../learn/learn_gateway.dart';
import '../learn/learn_models.dart';
import 'local_database.dart';
import 'outbox.dart';
import 'sync_failure.dart';

// One handler per endpoint the apps write through. Each says what an entity
// is for its kind, how entries batch into requests, and what the answer means
// per entry. Adding a kind (homework submissions, when their endpoint exists):
// a handler here, a row in outboxHandlersProvider, and an `Outbox` extension
// method a screen calls, in that order.

Map<String, Object?> _payload(OutboxEntry e) =>
    (jsonDecode(e.payload) as Map).cast<String, Object?>();

/// The server said 2xx, and only reading its answer failed - the generated
/// client throws when a body has a field or an enum value this build does not
/// know. The change landed. Calling that a failure would send it again until
/// the outbox gave up on something the server already has, so it counts as
/// accepted; the next pull brings the server's own version.
bool _landed(Object error) {
  if (error is! DioException) return false;
  final status = error.response?.statusCode;
  return error.type == DioExceptionType.unknown &&
      status != null &&
      status >= 200 &&
      status < 300;
}

// ------------------------------------------------------------- attendance

/// A teacher's attendance marks: `POST /v1/attendance/batch` (S1-API-08).
///
/// Entity: one student, one day, one period - the server's own natural key
/// for a mark, so the outbox's per-entity order is the order the marks of one
/// register cell are applied in.
///
/// The conflict rule is the server's and is enforced there on apply: teacher
/// beats rfid beats bus (a bus boarding pre-fills, the teacher's mark wins),
/// and between equals the last one the server receives stands; the client's
/// timestamp is recorded, never ranked by. The phone sends as `teacher`. A
/// mark the server answers `refused` (outranked) is kept as a conflict so the
/// teacher is told the register shows something else.
class AttendanceMarkHandler extends OutboxHandler {
  const AttendanceMarkHandler(this.client);

  final api.AiSchoolApi Function() client;

  static const kindName = 'attendance.mark';

  /// The endpoint's own limit.
  static const maxMarks = 500;

  @override
  String get kind => kindName;

  static String entityOf({
    required String studentId,
    required String date,
    String? periodId,
  }) => 'attendance:$studentId:$date:${periodId ?? 'day'}';

  /// One request per date, and a student at most once per request (the
  /// endpoint refuses a batch naming one twice - two periods of one day are
  /// two requests).
  @override
  List<List<OutboxEntry>> batches(List<OutboxEntry> entries) {
    final requests = <List<OutboxEntry>>[];
    final open = <String, List<List<OutboxEntry>>>{};
    for (final e in entries) {
      final p = _payload(e);
      final date = p['date'] as String;
      final student = p['studentId'] as String;
      final forDate = open[date] ??= [];
      var target = forDate
          .where(
            (b) =>
                b.length < maxMarks &&
                !b.any((x) => _payload(x)['studentId'] == student),
          )
          .firstOrNull;
      if (target == null) {
        target = <OutboxEntry>[];
        forDate.add(target);
        requests.add(target);
      }
      target.add(e);
    }
    return requests;
  }

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final payloads = [for (final e in batch) _payload(e)];
    final api.AttendanceBatchResult result;
    try {
      final response = await client().getAttendanceApi().submitAttendanceBatch(
        submitAttendanceBatch: api.SubmitAttendanceBatch(
          (b) => b
            ..date = payloads.first['date'] as String
            ..source_ = api.SubmitAttendanceBatchSource.teacher
            ..marks = ListBuilder([
              for (var i = 0; i < batch.length; i++)
                api.AttendanceMarkInput(
                  (m) => m
                    ..studentId = payloads[i]['studentId'] as String
                    ..state = _state(payloads[i]['state'] as String)
                    ..periodId = payloads[i]['periodId'] as String?
                    ..note = payloads[i]['note'] as String?
                    ..clientTs = batch[i].clientTs
                    ..idempotencyKey = batch[i].idempotencyKey,
                ),
            ]),
        ),
      );
      final data = response.data;
      if (data == null) return [for (final _ in batch) OutboxOutcome.accepted];
      result = data;
    } on Object catch (error) {
      // Landed, answer unreadable: which marks were outranked is unknown, and
      // the pull shows the register as the server holds it either way.
      if (_landed(error))
        return [for (final _ in batch) OutboxOutcome.accepted];
      throw SyncFailure.of(error);
    }
    // One result per mark, in the order sent.
    final results = result.results.toList();
    if (results.length != batch.length) {
      throw const SyncFailure(SyncFailureKind.server);
    }
    return [
      for (final r in results)
        r.outcome == api.AttendanceMarkResultOutcome.refused
            ? const OutboxOutcome.conflict('outranked')
            : OutboxOutcome.accepted,
    ];
  }

  static api.AttendanceMarkInputState _state(String state) => switch (state) {
    'present' => api.AttendanceMarkInputState.present,
    'absent' => api.AttendanceMarkInputState.absent,
    'late' => api.AttendanceMarkInputState.late_,
    // Queued by a screen that offered a state this build cannot send: the
    // server would refuse it, so refuse it here, as a 4xx would.
    _ => throw SyncFailure(
      SyncFailureKind.rejected,
      cause: ArgumentError.value(state, 'state'),
    ),
  };
}

// ------------------------------------------------- attendance remark removal

/// Removing the remark beside an attendance mark:
/// `DELETE /v1/attendance/{date}/students/{studentId}/remark` (S3-MOB-24).
///
/// The batch cannot do it - it reads a blank remark as "leave it alone", so a
/// register queued on a phone can never erase one typed since - so removal is
/// its own kind.
///
/// Entity: the same register cell as the mark ([AttendanceMarkHandler.entityOf]),
/// so a removal and a mark for one cell go in the order they were made: a
/// remark removed and a new one typed lands as removed, then typed.
///
/// Replays are safe twice over. The entry keeps the idempotency key it was
/// queued with, and the endpoint is idempotent by itself: 204 whether there
/// was a remark, none, or no mark at all, because what was asked for is true.
/// A 403 (no write access, a child out of reach) fails the entry for the
/// person to see.
class AttendanceRemarkClearHandler extends OutboxHandler {
  const AttendanceRemarkClearHandler(this.client);

  final api.AiSchoolApi Function() client;

  static const kindName = 'attendance.remark.clear';

  @override
  String get kind => kindName;

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final p = _payload(batch.single);
    try {
      await client().getAttendanceApi().clearAttendanceRemark(
        date: p['date'] as String,
        studentId: p['studentId'] as String,
        periodId: p['periodId'] as String?,
      );
    } on Object catch (error) {
      if (!_landed(error)) throw SyncFailure.of(error);
    }
    return const [OutboxOutcome.accepted];
  }
}

// ------------------------------------------------------------------- chat

/// A chat message: `POST /v1/chat/channels/{id}/messages`.
///
/// Entity: the channel, so one person's messages in one conversation arrive
/// in the order they were written, one request at a time. The message id is
/// minted on the phone (the endpoint takes it), so the thread can draw the
/// bubble at once, with its clock, and match it to the server's row later.
///
/// The endpoint's answer (`replayed`, `held` for quiet hours) is the server's
/// row, which the thread reads; to the outbox all of it is accepted. A 403 (not
/// in the conversation) or a 409 (the channel is waiting for a teacher) fails
/// the message for the person to see.
class ChatSendHandler extends OutboxHandler {
  const ChatSendHandler(this.client);

  final api.AiSchoolApi Function() client;

  static const kindName = 'chat.send';

  @override
  String get kind => kindName;

  static String entityOf(String channelId) => 'chat:$channelId';

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final entry = batch.single;
    final p = _payload(entry);
    try {
      await client().getChatApi().postChatMessage(
        id: p['channelId'] as String,
        postChatMessage: api.PostChatMessage(
          (b) => b
            ..id = p['messageId'] as String?
            ..body = p['body'] as String?
            ..replyToMessageId = p['replyToMessageId'] as String?
            ..attachments = ListBuilder<JsonObject>([
              for (final id in (p['attachmentIds'] as List?) ?? const [])
                JsonObject({'id': id as String}),
            ])
            ..clientTs = entry.clientTs
            ..idempotencyKey = entry.idempotencyKey,
        ),
      );
    } on Object catch (error) {
      if (!_landed(error)) throw SyncFailure.of(error);
    }
    return const [OutboxOutcome.accepted];
  }
}

// ---------------------------------------------------------------- progress

/// Lesson watch progress: `POST /v1/learning/progress` (S3-API-11, S3-API-15).
///
/// Entity: one child, one lesson. Each entry is the whole running tally, and
/// the server keeps the higher of what it has and what it is sent, so a
/// packet sent twice moves nothing - and a newer tally supersedes an unsent
/// older one rather than queueing behind it.
class LearnProgressHandler extends OutboxHandler {
  const LearnProgressHandler(this.gateway);

  final LearnGateway Function() gateway;

  static const kindName = 'learn.progress';

  /// The endpoint's own limit.
  static const maxPackets = 500;

  @override
  String get kind => kindName;

  static String entityOf(String studentId, String contentItemId) =>
      'progress:$studentId:$contentItemId';

  @override
  List<List<OutboxEntry>> batches(List<OutboxEntry> entries) => [
    for (var i = 0; i < entries.length; i += maxPackets)
      entries.sublist(i, math.min(i + maxPackets, entries.length)),
  ];

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final List<StoredProgress> stored;
    try {
      stored = await gateway().syncProgress([
        for (final e in batch)
          () {
            final p = _payload(e);
            return ProgressPacket(
              studentId: p['studentId'] as String,
              contentItemId: p['contentItemId'] as String,
              furthestPositionMs: p['furthestPositionMs'] as int,
              watchedMs: p['watchedMs'] as int,
              completed: p['completed'] as bool,
              clientTs: DateTime.parse(e.clientTs),
              idempotencyKey: e.idempotencyKey,
            );
          }(),
      ]);
    } on LearnFailure catch (failure) {
      throw _fromLearn(failure);
    } on Object catch (error) {
      throw SyncFailure.of(error);
    }

    final byPair = {
      for (final s in stored) '${s.studentId}/${s.contentItemId}': s,
    };
    final outcomes = <OutboxOutcome>[];
    for (final e in batch) {
      final p = _payload(e);
      final row = byPair['${p['studentId']}/${p['contentItemId']}'];
      if (row == null) {
        // The server drops packets for a child out of this person's reach.
        outcomes.add(const OutboxOutcome.rejected('not accepted'));
        continue;
      }
      // The server's numbers can be higher - another phone, or a tally this
      // one lost. Keeping them means the next packet is not one the server
      // would only clamp back up.
      await db.customStatement(
        'UPDATE lesson_tallies SET '
        'furthest_position_ms = MAX(furthest_position_ms, ?), '
        'watched_ms = MAX(watched_ms, ?), '
        'completed = completed OR ? '
        'WHERE student_id = ? AND content_item_id = ?',
        [
          row.furthestPositionMs,
          row.watchedMs,
          row.completed ? 1 : 0,
          row.studentId,
          row.contentItemId,
        ],
      );
      outcomes.add(OutboxOutcome.accepted);
    }
    return outcomes;
  }

  static SyncFailure _fromLearn(LearnFailure failure) {
    final cause = failure.cause;
    if (cause != null) {
      final underlying = SyncFailure.of(cause);
      if (underlying.status != null || underlying.unreachable) {
        return underlying;
      }
    }
    return SyncFailure(switch (failure.kind) {
      LearnFailureKind.offline => SyncFailureKind.offline,
      LearnFailureKind.forbidden => SyncFailureKind.forbidden,
      LearnFailureKind.signedOut => SyncFailureKind.unauthorized,
      LearnFailureKind.server ||
      LearnFailureKind.tooMany ||
      LearnFailureKind.unavailable => SyncFailureKind.server,
      LearnFailureKind.consentChanged ||
      LearnFailureKind.invalidCode ||
      LearnFailureKind.notFound ||
      LearnFailureKind.notEntitled ||
      LearnFailureKind.alreadyHeld ||
      LearnFailureKind.notForSale => SyncFailureKind.rejected,
    }, cause: failure);
  }
}

// ------------------------------------------------------- what screens call

/// What screens call. Each queues the change and returns at once; the outbox
/// sends it when it can. Watch `outboxEntityProvider(entity)` for the "will
/// send when online" marker.
extension OutboxWrites on Outbox {
  /// A register mark. A second mark for the same cell before the first was
  /// sent replaces it (the teacher changed their mind; only the last counts).
  Future<OutboxEntry> markAttendance({
    required String studentId,
    required String date,
    required String state,
    String? periodId,
    String? note,
  }) => enqueue(
    kind: AttendanceMarkHandler.kindName,
    entity: AttendanceMarkHandler.entityOf(
      studentId: studentId,
      date: date,
      periodId: periodId,
    ),
    payload: {
      'studentId': studentId,
      'date': date,
      'state': state,
      'periodId': ?periodId,
      'note': ?note,
    },
    supersede: true,
  );

  /// Removes the remark beside a register cell's mark. Asking twice before
  /// the first went is asking once (the later replaces it, new key); the
  /// mark itself stays.
  Future<OutboxEntry> clearAttendanceRemark({
    required String studentId,
    required String date,
    String? periodId,
  }) => enqueue(
    kind: AttendanceRemarkClearHandler.kindName,
    entity: AttendanceMarkHandler.entityOf(
      studentId: studentId,
      date: date,
      periodId: periodId,
    ),
    payload: {'studentId': studentId, 'date': date, 'periodId': ?periodId},
    supersede: true,
  );

  /// A chat message. [messageId] is minted here when not given, so the thread
  /// can show it at once and match the server's copy when it arrives.
  Future<OutboxEntry> sendChat({
    required String channelId,
    required String body,
    String? replyToMessageId,
    String? messageId,
    List<String> attachmentIds = const [],
  }) {
    final id = messageId ?? newIdempotencyKey();
    return enqueue(
      kind: ChatSendHandler.kindName,
      entity: ChatSendHandler.entityOf(channelId),
      // The message's own id is its idempotency key too: one message, one
      // key, however many times it is sent.
      idempotencyKey: 'chat:$id',
      payload: {
        'channelId': channelId,
        'messageId': id,
        'body': body,
        'replyToMessageId': ?replyToMessageId,
        if (attachmentIds.isNotEmpty) 'attachmentIds': attachmentIds,
      },
    );
  }
}

/// The lesson tallies the progress queue keeps (S3-MOB-12's, moved into the
/// local database).
extension LessonTallyStore on LocalDatabase {
  Future<LessonTallyRow?> tallyOf(String studentId, String contentItemId) =>
      (select(lessonTallies)..where(
            (t) =>
                t.studentId.equals(studentId) &
                t.contentItemId.equals(contentItemId),
          ))
          .getSingleOrNull();

  Future<List<LessonTallyRow>> allTallies() => select(lessonTallies).get();
}

/// Writes a tally and queues its packet, in one transaction: the tally and
/// the change that will send it never disagree, even if the app dies between.
Future<void> recordTally(
  Outbox outbox,
  LessonTallyRow tally,
) => outbox.db.transaction(() async {
  await outbox.db.into(outbox.db.lessonTallies).insertOnConflictUpdate(tally);
  await outbox.enqueue(
    kind: LearnProgressHandler.kindName,
    entity: LearnProgressHandler.entityOf(tally.studentId, tally.contentItemId),
    idempotencyKey:
        'progress:${tally.studentId}:${tally.contentItemId}:${tally.rev}',
    at: DateTime.parse(tally.clientTs),
    payload: {
      'studentId': tally.studentId,
      'contentItemId': tally.contentItemId,
      'furthestPositionMs': tally.furthestPositionMs,
      'watchedMs': tally.watchedMs,
      'completed': tally.completed,
    },
    supersede: true,
    // Recorded every few seconds while a lesson plays; it goes with the
    // next send (a pause, the end, or the sync's own).
    push: false,
  );
});
