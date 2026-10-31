import 'dart:collection';

import 'package:ai_school_mobile_core/sync/feed.dart';
import 'package:ai_school_mobile_core/sync/sync_failure.dart';

/// The change feed, faked: each feed answers from its own script, in order,
/// and records what it was asked.
class FakeFeed implements FeedGateway {
  final _scripts = <String, Queue<Object>>{};
  final asked = <({String feed, String? since, int limit})>[];

  /// What a feed answers once its script runs out: current, nothing new.
  FeedPage Function(String feed, String? since) whenEmpty = (feed, since) =>
      FeedPage(
        reset: since == null,
        next: since ?? '$feed-0',
        hasMore: false,
        changes: const [],
      );

  /// Queues answers for [feed]: [FeedPage]s, [SyncFailure]s, or raw JSON
  /// (read with [FeedPage.fromJson], so a malformed one fails as it would).
  void script(String feed, List<Object> answers) =>
      (_scripts[feed] ??= Queue()).addAll(answers);

  List<String?> sinces(String feed) => [
    for (final a in asked)
      if (a.feed == feed) a.since,
  ];

  @override
  Future<FeedPage> page(
    String feed, {
    String? since,
    required int limit,
  }) async {
    asked.add((feed: feed, since: since, limit: limit));
    final script = _scripts[feed];
    if (script == null || script.isEmpty) return whenEmpty(feed, since);
    final answer = script.removeFirst();
    if (answer is SyncFailure) throw answer;
    if (answer is FeedPage) return answer;
    return FeedPage.fromJson(answer);
  }
}

FeedPage page(
  List<FeedChange> changes, {
  required String next,
  bool hasMore = false,
  bool reset = false,
}) => FeedPage(reset: reset, next: next, hasMore: hasMore, changes: changes);

const _updated = '2026-10-20T09:00:00.000Z';

FeedChange upsertStudent(
  String id, {
  String name = 'Asha Menon',
  String? sectionId = 'sec-a',
  String status = 'enrolled',
  String? medicalNotes,
}) => FeedChange(
  op: FeedOp.upsert,
  id: id,
  row: {
    'id': id,
    'branchId': 'branch-1',
    'sectionId': sectionId,
    'admissionNo': 'ADM-$id',
    'fullName': name,
    'dateOfBirth': '2014-03-02',
    'gender': null,
    'status': status,
    'photoUpdatedAt': null,
    'medicalNotes': ?medicalNotes,
    'updatedAt': _updated,
  },
);

FeedChange upsertSection(String id, {String classId = 'class-8'}) => FeedChange(
  op: FeedOp.upsert,
  id: id,
  row: {
    'id': id,
    'classId': classId,
    'name': id.toUpperCase(),
    'room': null,
    'capacity': 40,
    'classTeacherId': null,
    'active': true,
    'updatedAt': _updated,
  },
);

FeedChange upsertClass(String id) => FeedChange(
  op: FeedOp.upsert,
  id: id,
  row: {
    'id': id,
    'branchId': 'branch-1',
    'academicYear': '2026-27',
    'name': 'Grade 8',
    'ordinal': 8,
    'active': true,
    'updatedAt': _updated,
  },
);

FeedChange upsertMark(
  String id, {
  required String studentId,
  String date = '2026-10-20',
  String state = 'present',
}) => FeedChange(
  op: FeedOp.upsert,
  id: id,
  studentId: studentId,
  row: {
    'id': id,
    'studentId': studentId,
    'attendanceDate': date,
    'periodId': null,
    'state': state,
    'source': 'teacher',
    'note': null,
    'updatedAt': _updated,
  },
);

FeedChange deleteRow(String id, {String? studentId}) =>
    FeedChange(op: FeedOp.delete, id: id, studentId: studentId);

FeedChange evict(String studentId) =>
    FeedChange(op: FeedOp.evict, studentId: studentId);
