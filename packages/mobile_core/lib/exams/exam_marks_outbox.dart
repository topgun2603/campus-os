import 'dart:convert';

import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:dio/dio.dart';
import 'package:drift/drift.dart';

import '../auth/auth_interceptor.dart';
import '../sync/local_database.dart';
import '../sync/outbox.dart';
import '../sync/sync_failure.dart';

// A teacher's exam marks, through the outbox (S4-MOB-40): what Save could not
// send because the phone had no signal waits here and goes when it can.
//
// `PUT /v1/exams/papers/{paperId}/marks` is safe to replay by itself - a mark
// the server already holds is counted, not rewritten - so an entry sent twice
// after a lost reply changes nothing the second time.

/// The sentence the API wrote in a refusal: `message` as a string, or the
/// first of a list (class-validator's shape). Null when there is none.
String? apiSentence(Object? error) {
  final Object? data = error is DioException ? error.response?.data : error;
  final Object? body = data is String ? _tryJson(data) : data;
  if (body is! Map) return null;
  final message = body['message'];
  if (message is String && message.trim().isNotEmpty) return message.trim();
  if (message is List) {
    final lines = [
      for (final m in message)
        if (m is String && m.trim().isNotEmpty) m.trim(),
    ];
    if (lines.isNotEmpty) return lines.join(' ');
  }
  return null;
}

Object? _tryJson(String s) {
  try {
    return jsonDecode(s);
  } on Object {
    return null;
  }
}

/// One child's mark as the endpoint takes it: a mark, or absent.
class ExamMarkInput {
  const ExamMarkInput({required this.studentId, this.marks, this.absent});

  final String studentId;
  final num? marks;
  final bool? absent;

  Map<String, Object?> toJson() => {
    'studentId': studentId,
    if (absent == true) 'absent': true else 'marks': marks,
  };

  static ExamMarkInput fromJson(Map<Object?, Object?> j) => ExamMarkInput(
    studentId: j['studentId']! as String,
    marks: j['marks'] as num?,
    absent: j['absent'] as bool?,
  );
}

/// A paper's marks: `PUT /v1/exams/papers/{paperId}/marks`.
///
/// Entity: the paper, so the sheets of two papers go side by side and one
/// paper's saves land in the order they were made. An entry carries every
/// mark waiting for that paper ([ExamMarksOutbox.queueExamMarks] folds a new
/// save into one not yet sent), so the endpoint's all-or-nothing answer is
/// the entry's.
///
/// A refusal is kept with the API's own sentence beside its kind - "rejected
/// (409): Marks for this paper are handed in" - so the screen can say what
/// the server said. Being offline or the server unwell is the outbox's to
/// retry.
class ExamMarksHandler extends OutboxHandler {
  const ExamMarksHandler(this.client);

  final api.CampusOsApi Function() client;

  static const kindName = 'exams.marks';

  @override
  String get kind => kindName;

  static String entityOf(String paperId) => 'exam-marks:$paperId';

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    final p = (jsonDecode(batch.single.payload) as Map).cast<String, Object?>();
    final paperId = p['paperId']! as String;
    try {
      await signedInDio(client().dio).put<Object?>(
        '/v1/exams/papers/${Uri.encodeComponent(paperId)}/marks',
        data: {'entries': p['entries']},
      );
    } on Object catch (error) {
      final failure = SyncFailure.of(error);
      final status = failure.status;
      // 403, 404, 409, 422: asking again will not change the answer. Kept
      // with the server's sentence, for the person to read.
      if (status != null && status >= 400 && status < 500 && status != 401) {
        if (status == 429) throw failure;
        final why = apiSentence(error);
        return [
          OutboxOutcome.rejected(
            why == null ? failure.summary : '${failure.summary}: $why',
          ),
        ];
      }
      throw failure;
    }
    return const [OutboxOutcome.accepted];
  }

  /// The API's sentence inside a refusal [OutboxOutcome.rejected] recorded,
  /// or null when it kept none.
  static String? sentenceOf(String? lastError) {
    if (lastError == null) return null;
    final at = lastError.indexOf('): ');
    return at < 0 ? null : lastError.substring(at + 3);
  }

  /// The marks in an entry's payload.
  static List<ExamMarkInput> entriesOf(OutboxEntry e) {
    final p = jsonDecode(e.payload) as Map;
    return [
      for (final x in (p['entries'] as List? ?? const []))
        ExamMarkInput.fromJson(x as Map),
    ];
  }
}

extension ExamMarksOutbox on Outbox {
  /// Queues [entries] for [paperId]. A save not sent yet for the same paper
  /// (waiting, or refused) is folded in, the newer mark of a child winning,
  /// so nothing typed earlier is dropped when the entry is replaced.
  Future<OutboxEntry> queueExamMarks({
    required String paperId,
    required List<ExamMarkInput> entries,
  }) async {
    final entity = ExamMarksHandler.entityOf(paperId);
    final waiting =
        await (db.select(db.outboxEntries)
              ..where(
                (o) =>
                    o.entity.equals(entity) &
                    o.state.isInValues([
                      OutboxState.pending,
                      OutboxState.failed,
                    ]),
              )
              ..orderBy([
                (o) => OrderingTerm(expression: o.id, mode: OrderingMode.desc),
              ])
              ..limit(1))
            .getSingleOrNull();
    final merged = <String, ExamMarkInput>{
      if (waiting != null)
        for (final e in ExamMarksHandler.entriesOf(waiting)) e.studentId: e,
      for (final e in entries) e.studentId: e,
    };
    return enqueue(
      kind: ExamMarksHandler.kindName,
      entity: entity,
      payload: {
        'paperId': paperId,
        'entries': [for (final e in merged.values) e.toJson()],
      },
      supersede: true,
    );
  }
}
