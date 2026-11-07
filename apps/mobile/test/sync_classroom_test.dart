import 'dart:convert';

import 'package:campus_os_mobile_core/sync/feed.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/sync_engine.dart';
import 'package:campus_os_mobile_core/sync/synced_tables.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';

import 'sync_fakes.dart';

/// S3-MOB-13's mirrors on the phone: timetable, results, chat, library and
/// lesson progress - applied idempotently, emptied by a reset, a withdrawn
/// message stored as its bodiless tombstone, and a phone that slept past the
/// server's prune horizon starting over rather than keeping a deleted row.
LocalDatabase memoryDb() {
  final db = LocalDatabase(NativeDatabase.memory());
  addTearDown(db.close);
  return db;
}

const _at = '2026-10-20T09:00:00.000Z';

FeedChange _change(Map<String, Object?> json) => FeedChange.fromJson(json)!;

FeedChange result(String id, String studentId, {double marks = 40}) => _change({
  'op': 'upsert',
  'id': id,
  'studentId': studentId,
  'row': {
    'id': id,
    'studentId': studentId,
    'examId': 'exam-1',
    'examName': 'Term 1',
    'academicYear': '2026-27',
    'subjectId': 'maths',
    'subjectName': 'Mathematics',
    'marks': marks,
    'absent': false,
    'totalMarks': 50,
    'percentage': marks * 2,
    'grade': null,
    'gradePoint': null,
    'passed': null,
    'remark': null,
    'signedOffBy': 'principal',
    'publishedAt': _at,
  },
});

FeedChange progress(String id, String studentId) => _change({
  'op': 'upsert',
  'id': id,
  'studentId': studentId,
  'row': {
    'id': id,
    'studentId': studentId,
    'contentItemId': 'item-1',
    'furthestPositionMs': 1000,
    'watchedMs': 1000,
    'completedAt': null,
    'scorePercent': null,
    'attempts': 0,
    'updatedAt': _at,
  },
});

FeedChange message(String id, {String? body, bool withdrawn = false}) =>
    _change({
      'op': 'upsert',
      'id': id,
      'row': {
        'id': id,
        'channelId': 'ch-1',
        'authorUserId': 'teacher',
        'authorLabel': 'Ms Rao',
        'body': ?body,
        'attachments': withdrawn
            ? <Object>[]
            : [
                {'name': 'notice.pdf'},
              ],
        'clientTs': _at,
        'receivedAt': _at,
        'held': false,
        'withdrawn': withdrawn,
      },
    });

FeedChange lesson(String id) => _change({
  'op': 'upsert',
  'id': id,
  'row': {
    'id': id,
    'branchId': 'main',
    'sectionId': 'sec-a',
    'periodId': 'p1',
    'dayOfWeek': 1,
    'subjectId': 'maths',
    'teacherStaffId': 'staff-1',
    'room': null,
    'updatedAt': _at,
  },
});

void main() {
  test('every new feed is pulled, after what its rows point at', () {
    final feeds = [for (final t in syncedTables) t.feed];
    expect(
      feeds,
      containsAllInOrder([
        'classes',
        'sections',
        'students',
        'timetable-entries',
        'exam-results',
        'content-items',
        'content-progress',
        'chat-channels',
        'chat-messages',
      ]),
    );
  });

  test(
    'applying the same page twice leaves what applying it once did',
    () async {
      final db = memoryDb();
      const table = ExamResultsTable();
      final changes = [result('m1', 'asha'), result('m2', 'rohan')];
      await db.transaction(() => table.apply(db, changes, 1));
      await db.transaction(() => table.apply(db, changes, 1));
      final rows = await db.select(db.examResults).get();
      expect(rows.map((r) => r.id).toList()..sort(), ['m1', 'm2']);
      expect(rows.firstWhere((r) => r.id == 'm1').marks, 40);
    },
  );

  test(
    'evict takes every result and lesson record of a child who left reach',
    () async {
      final db = memoryDb();
      await db.transaction(() async {
        await const ExamResultsTable().apply(db, [
          result('m1', 'asha'),
          result('m2', 'rohan'),
        ], 1);
        await const ContentProgressTable().apply(db, [
          progress('p1', 'asha'),
          progress('p2', 'rohan'),
        ], 1);
      });
      final evict = _change({'op': 'evict', 'studentId': 'rohan'});
      await db.transaction(() async {
        await const ExamResultsTable().apply(db, [evict], 1);
        await const ContentProgressTable().apply(db, [evict], 1);
      });
      expect((await db.select(db.examResults).get()).map((r) => r.id), ['m1']);
      expect((await db.select(db.contentProgressRows).get()).map((r) => r.id), [
        'p1',
      ]);
    },
  );

  test(
    'a withdrawn message replaces the held one, with no body or files',
    () async {
      final db = memoryDb();
      const table = ChatMessagesTable();
      await db.transaction(
        () => table.apply(db, [message('x', body: 'Wrong date')], 1),
      );
      expect((await db.select(db.chatMessages).getSingle()).body, 'Wrong date');

      // Even if a server sent the body along with the tombstone, it never lands.
      await db.transaction(
        () => table.apply(db, [
          message('x', body: 'Wrong date', withdrawn: true),
        ], 1),
      );
      final row = await db.select(db.chatMessages).getSingle();
      expect(row.withdrawn, isTrue);
      expect(row.body, isNull);
      final record = jsonDecode(row.record) as Map<String, Object?>;
      expect(record.containsKey('body'), isFalse);
      expect(record.containsKey('attachments'), isFalse);
    },
  );

  test(
    'a phone that slept past the prune horizon starts over and keeps no deleted row',
    () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('timetable-entries', [
          page([lesson('l1'), lesson('l2')], next: 'c1', reset: true),
          // Weeks later: l2 was deleted while the phone slept, and its
          // tombstone pruned. The server answers the old cursor with a restart
          // that does not list l2.
          page([lesson('l1')], next: 'c2', reset: true, hasMore: true),
          page(const [], next: 'c3'),
        ]);
      final engine = SyncEngine(
        db: db,
        feed: feed,
        tables: const [TimetableEntriesTable()],
      );

      await engine.pull();
      expect((await db.select(db.timetableEntries).get()).length, 2);

      final woke = await engine.pull();
      expect(woke.complete, isTrue);
      expect(feed.sinces('timetable-entries'), [null, 'c1', 'c2']);
      final held = await db.select(db.timetableEntries).get();
      expect(held.map((r) => r.id), ['l1'], reason: 'l2 is not resurrected');
      final state = await db.syncStateOf('timetable-entries');
      expect(state!.resetting, isFalse);
      expect(state.cursor, 'c3');
    },
  );

  test(
    'a restart killed half way still ends without the deleted row',
    () async {
      final db = memoryDb();
      final first = FakeFeed()
        ..script('content-progress', [
          page(
            [progress('p1', 'asha'), progress('p2', 'asha')],
            next: 'c1',
            reset: true,
          ),
        ]);
      await SyncEngine(
        db: db,
        feed: first,
        tables: const [ContentProgressTable()],
      ).pull();

      // The forced restart's first page lands, then the app is killed.
      final interrupted = FakeFeed()
        ..script('content-progress', [
          page(
            [progress('p1', 'asha')],
            next: 'c2',
            reset: true,
            hasMore: true,
          ),
          Exception('killed'),
        ]);
      await SyncEngine(
        db: db,
        feed: interrupted,
        tables: const [ContentProgressTable()],
        pageBudget: 1,
      ).pull();
      expect((await db.syncStateOf('content-progress'))!.resetting, isTrue);

      // Next launch: the restart finishes, and p2 goes.
      final resumed = FakeFeed()
        ..script('content-progress', [page(const [], next: 'c3')]);
      await SyncEngine(
        db: db,
        feed: resumed,
        tables: const [ContentProgressTable()],
      ).pull();
      expect((await db.select(db.contentProgressRows).get()).map((r) => r.id), [
        'p1',
      ]);
    },
  );
}
