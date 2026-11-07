import 'dart:io';

import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/local_reads.dart';
import 'package:campus_os_mobile_core/sync/sync_engine.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile_core/sync/synced_tables.dart';
import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';

import 'sync_fakes.dart';

LocalDatabase memoryDb() {
  final db = LocalDatabase(NativeDatabase.memory());
  addTearDown(db.close);
  return db;
}

Future<List<String>> studentIds(LocalDatabase db) async => [
  for (final s in await (db.select(
    db.students,
  )..orderBy([(s) => OrderingTerm(expression: s.id)])).get())
    s.id,
];

Future<List<String>> markIds(LocalDatabase db) async => [
  for (final m in await (db.select(
    db.attendanceMarks,
  )..orderBy([(m) => OrderingTerm(expression: m.id)])).get())
    m.id,
];

const students = [StudentsTable()];

void main() {
  group('pull', () {
    test('a first sync applies every page and keeps the last cursor', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          page(
            [upsertStudent('s1'), upsertStudent('s2')],
            next: 'c1',
            hasMore: true,
            reset: true,
          ),
          page([upsertStudent('s3')], next: 'c2'),
        ]);
      final engine = SyncEngine(db: db, feed: feed, tables: students);

      final result = await engine.pull();

      expect(result.complete, isTrue);
      expect(await studentIds(db), ['s1', 's2', 's3']);
      expect(feed.sinces('students'), [null, 'c1']);
      final state = await db.syncStateOf('students');
      expect(state!.cursor, 'c2');
      expect(state.resetting, isFalse);
      expect(state.currentAt, isNotNull);
    });

    test('the next pull starts from the stored cursor', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          page([upsertStudent('s1')], next: 'c1', reset: true),
          page([upsertStudent('s1', name: 'Asha M.')], next: 'c2'),
        ]);
      final engine = SyncEngine(db: db, feed: feed, tables: students);

      await engine.pull();
      await engine.pull();

      expect(feed.sinces('students'), [null, 'c1']);
      final s1 = await db.watchStudent('s1').first;
      expect(s1!.fullName, 'Asha M.');
    });

    test('an empty page still moves the cursor, and hasMore is followed '
        'across a gap', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          page([upsertStudent('s1')], next: 'c1', hasMore: true, reset: true),
          // Rows held back behind a running transaction: nothing to send,
          // but the cursor moves and there is more.
          page([], next: 'c2', hasMore: true),
          page([upsertStudent('s2')], next: 'c3'),
        ]);

      await SyncEngine(db: db, feed: feed, tables: students).pull();

      expect(feed.sinces('students'), [null, 'c1', 'c2']);
      expect(await studentIds(db), ['s1', 's2']);
      expect((await db.syncStateOf('students'))!.cursor, 'c3');
    });

    test(
      'tombstones remove rows; deleting what is not held is harmless',
      () async {
        final db = memoryDb();
        final feed = FakeFeed()
          ..script('students', [
            page(
              [upsertStudent('s1'), upsertStudent('s2')],
              next: 'c1',
              reset: true,
            ),
            page([deleteRow('s1'), deleteRow('never-held')], next: 'c2'),
          ]);
        final engine = SyncEngine(db: db, feed: feed, tables: students);

        await engine.pull();
        await engine.pull();

        expect(await studentIds(db), ['s2']);
      },
    );

    test('an evict takes every mark of that child, and only theirs', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('attendance-marks', [
          page(
            [
              upsertMark('m1', studentId: 's1'),
              upsertMark('m2', studentId: 's1', date: '2026-10-21'),
              upsertMark('m3', studentId: 's2'),
            ],
            next: 'c1',
            reset: true,
          ),
          page([evict('s1')], next: 'c2'),
        ]);
      final engine = SyncEngine(
        db: db,
        feed: feed,
        tables: const [AttendanceMarksTable()],
      );

      await engine.pull();
      expect(await markIds(db), ['m1', 'm2', 'm3']);
      await engine.pull();
      expect(await markIds(db), ['m3']);
    });

    test(
      'out of reach and back in within one page ends with the marks',
      () async {
        final db = memoryDb();
        final feed = FakeFeed()
          ..script('attendance-marks', [
            page([upsertMark('m1', studentId: 's1')], next: 'c1', reset: true),
            page([
              evict('s1'),
              upsertMark('m1', studentId: 's1', state: 'late'),
            ], next: 'c2'),
          ]);
        final engine = SyncEngine(
          db: db,
          feed: feed,
          tables: const [AttendanceMarksTable()],
        );

        await engine.pull();
        await engine.pull();

        final marks = await db.watchMarksForStudent('s1').first;
        expect(marks.single.state, 'late');
      },
    );

    test('a reset evicts what the restart does not send again, '
        'only once the restart is over', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          page(
            [upsertStudent('s1'), upsertStudent('s2'), upsertStudent('s3')],
            next: 'c1',
            reset: true,
          ),
          // A grant narrowed: the feed starts over, and s2 is not in it.
          page([upsertStudent('s1')], next: 'r1', hasMore: true, reset: true),
          page([upsertStudent('s3')], next: 'r2'),
        ]);
      final engine = SyncEngine(
        db: db,
        feed: feed,
        tables: students,
        pageBudget: 1,
      );

      await engine.pull();
      expect(await studentIds(db), ['s1', 's2', 's3']);

      // One page of the restart: s2 is not deleted yet - s3 has not been
      // sent again either, and it is still in reach.
      final mid = await engine.pull();
      expect(mid.more, isTrue);
      expect(await studentIds(db), ['s1', 's2', 's3']);
      expect((await db.syncStateOf('students'))!.resetting, isTrue);

      await engine.pull();
      expect(await studentIds(db), ['s1', 's3']);
      expect((await db.syncStateOf('students'))!.resetting, isFalse);
    });

    test('a tightened field mask takes the note off the phone', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          page(
            [upsertStudent('s1', medicalNotes: 'Asthma inhaler in bag')],
            next: 'c1',
            reset: true,
          ),
          // Same row, re-sent after the mask changed: the field is absent.
          page([upsertStudent('s1')], next: 'r1', reset: true),
        ]);
      final engine = SyncEngine(db: db, feed: feed, tables: students);

      await engine.pull();
      expect((await db.watchStudent('s1').first)!.medicalNotes, isNotNull);
      await engine.pull();
      expect((await db.watchStudent('s1').first)!.medicalNotes, isNull);
    });

    test('an unknown op from a newer server is skipped, not fatal', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          {
            'reset': true,
            'next': 'c1',
            'hasMore': false,
            'changes': [
              {'op': 'archive', 'id': 's9'},
              upsertJson('s1'),
            ],
          },
        ]);

      final result = await SyncEngine(
        db: db,
        feed: feed,
        tables: students,
      ).pull();

      expect(result.complete, isTrue);
      expect(await studentIds(db), ['s1']);
    });

    test('a new enum value is stored as served', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('attendance-marks', [
          page(
            [upsertMark('m1', studentId: 's1', state: 'excused')],
            next: 'c1',
            reset: true,
          ),
        ]);

      await SyncEngine(
        db: db,
        feed: feed,
        tables: const [AttendanceMarksTable()],
      ).pull();

      final marks = await db.watchMarksForStudent('s1').first;
      expect(marks.single.state, 'excused');
    });

    test('two pulls at once are one', () async {
      final db = memoryDb();
      final feed = FakeFeed();
      final engine = SyncEngine(db: db, feed: feed, tables: students);

      await Future.wait([engine.pull(), engine.pull()]);

      expect(feed.asked, hasLength(1));
    });

    test(
      'the page budget stops a long first sync and says there is more',
      () async {
        final db = memoryDb();
        final feed = FakeFeed()
          ..script('students', [
            for (var i = 0; i < 5; i++)
              page(
                [upsertStudent('s$i')],
                next: 'c$i',
                hasMore: i < 4,
                reset: i == 0,
              ),
          ]);
        final engine = SyncEngine(
          db: db,
          feed: feed,
          tables: students,
          pageBudget: 2,
        );

        expect((await engine.pull()).more, isTrue);
        expect((await engine.pull()).more, isTrue);
        final last = await engine.pull();
        expect(last.complete, isTrue);
        expect(await studentIds(db), hasLength(5));
      },
    );

    test(
      'tables are pulled in order: classes, sections, students, marks',
      () async {
        final db = memoryDb();
        final feed = FakeFeed();

        await SyncEngine(db: db, feed: feed).pull();

        expect(
          [for (final a in feed.asked) a.feed],
          [
            'classes',
            'sections',
            'students',
            'attendance-marks',
            'timetable-entries',
            'exam-results',
            'content-items',
            'content-progress',
            'chat-channels',
            'chat-messages',
          ],
        );
      },
    );
  });

  group('resume', () {
    late Directory dir;
    setUp(() async {
      dir = await Directory.systemTemp.createTemp('ais-sync-');
      addTearDown(() => dir.delete(recursive: true));
    });

    LocalDatabase fileDb() =>
        LocalDatabase(NativeDatabase(File('${dir.path}/local.sqlite')));

    test(
      'after the app is killed mid-restart, the next launch finishes it',
      () async {
        final feed = FakeFeed()
          ..script('students', [
            page(
              [upsertStudent('s1'), upsertStudent('s2')],
              next: 'c1',
              reset: true,
            ),
            page([upsertStudent('s1')], next: 'r1', hasMore: true, reset: true),
            // The app is killed here. The launch after asks from r1.
            page([], next: 'r2'),
          ]);

        final first = fileDb();
        await SyncEngine(db: first, feed: feed, tables: students).pull();
        await SyncEngine(
          db: first,
          feed: feed,
          tables: students,
          pageBudget: 1,
        ).pull();
        await first.close();

        final second = fileDb();
        addTearDown(second.close);
        expect((await second.syncStateOf('students'))!.cursor, 'r1');
        expect((await second.syncStateOf('students'))!.resetting, isTrue);
        await SyncEngine(db: second, feed: feed, tables: students).pull();

        expect(feed.sinces('students'), [null, 'c1', 'r1']);
        expect(await studentIds(second), ['s1']);
      },
    );

    test('a page that fails half way leaves nothing of itself', () async {
      final feed = FakeFeed()
        ..script('students', [
          page([upsertStudent('s1')], next: 'c1', reset: true),
          {
            'reset': false,
            'next': 'c2',
            'hasMore': false,
            'changes': [
              upsertJson('s2'),
              // A row missing a field it must have: the page is broken.
              {
                'op': 'upsert',
                'id': 's3',
                'row': {'id': 's3'},
              },
            ],
          },
          page([upsertStudent('s2'), upsertStudent('s3')], next: 'c2'),
        ]);
      final db = memoryDb();
      final engine = SyncEngine(db: db, feed: feed, tables: students);

      await engine.pull();
      final broken = await engine.pull();
      expect(broken.failure?.kind, SyncFailureKind.server);
      expect(await studentIds(db), ['s1'], reason: 's2 rolled back with s3');
      expect((await db.syncStateOf('students'))!.cursor, 'c1');
      expect((await db.syncStateOf('students'))!.lastError, isNotNull);

      await engine.pull();
      expect(await studentIds(db), ['s1', 's2', 's3']);
      expect((await db.syncStateOf('students'))!.lastError, isNull);
    });
  });

  group('errors', () {
    test('400: the cursor is forgotten and the table starts over', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          page(
            [upsertStudent('s1'), upsertStudent('s2')],
            next: 'c1',
            reset: true,
          ),
          const SyncFailure(SyncFailureKind.badRequest, status: 400),
          page([upsertStudent('s2')], next: 'r1', reset: true),
        ]);
      final engine = SyncEngine(db: db, feed: feed, tables: students);

      await engine.pull();
      final result = await engine.pull();

      expect(result.complete, isTrue);
      expect(feed.sinces('students'), [null, 'c1', null]);
      expect(await studentIds(db), ['s2']);
    });

    test('400 without a cursor is an error, not a loop', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          const SyncFailure(SyncFailureKind.badRequest, status: 400),
        ]);

      final result = await SyncEngine(
        db: db,
        feed: feed,
        tables: students,
      ).pull();

      expect(result.failure?.kind, SyncFailureKind.badRequest);
      expect(feed.asked, hasLength(1));
    });

    test(
      '403 drops the table and moves on; a later grant brings it back',
      () async {
        final db = memoryDb();
        final feed = FakeFeed()
          ..script('students', [
            page([upsertStudent('s1')], next: 'c1', reset: true),
            const SyncFailure(SyncFailureKind.forbidden, status: 403),
            page([upsertStudent('s1')], next: 'r1', reset: true),
          ]);
        final engine = SyncEngine(
          db: db,
          feed: feed,
          tables: const [StudentsTable(), AttendanceMarksTable()],
        );

        await engine.pull();
        final denied = await engine.pull();
        expect(denied.complete, isTrue, reason: 'denied is an answer');
        expect(denied.tables.first.denied, isTrue);
        expect(await studentIds(db), isEmpty);
        expect((await db.syncStateOf('students'))!.denied, isTrue);
        expect(
          [for (final a in feed.asked) a.feed].last,
          'attendance-marks',
          reason: 'the other tables still pull',
        );

        await engine.pull();
        expect(feed.sinces('students').last, isNull);
        expect(await studentIds(db), ['s1']);
        expect((await db.syncStateOf('students'))!.denied, isFalse);
      },
    );

    test('401 stops the run', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('classes', [
          const SyncFailure(SyncFailureKind.unauthorized, status: 401),
        ]);

      final result = await SyncEngine(db: db, feed: feed).pull();

      expect(result.failure?.kind, SyncFailureKind.unauthorized);
      expect(feed.asked, hasLength(1));
    });

    test('offline stops the run and keeps every cursor', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          page([upsertStudent('s1')], next: 'c1', reset: true),
          const SyncFailure(SyncFailureKind.offline),
        ]);
      final engine = SyncEngine(
        db: db,
        feed: feed,
        tables: const [StudentsTable(), AttendanceMarksTable()],
      );

      await engine.pull();
      final asked = feed.asked.length;
      final result = await engine.pull();

      expect(result.failure?.kind, SyncFailureKind.offline);
      expect(feed.asked.length, asked + 1, reason: 'marks were not asked');
      expect((await db.syncStateOf('students'))!.cursor, 'c1');
      expect(await studentIds(db), ['s1']);
    });

    test('a 5xx on one table does not stop the others', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          const SyncFailure(SyncFailureKind.server, status: 503),
        ])
        ..script('attendance-marks', [
          page([upsertMark('m1', studentId: 's1')], next: 'c1', reset: true),
        ]);

      final result = await SyncEngine(
        db: db,
        feed: feed,
        tables: const [StudentsTable(), AttendanceMarksTable()],
      ).pull();

      expect(result.failure?.kind, SyncFailureKind.server);
      expect(await markIds(db), ['m1']);
      expect((await db.syncStateOf('students'))!.lastError, 'server (503)');
    });

    test('a timeout halves the page; quick pages grow it back', () async {
      final db = memoryDb();
      final feed = FakeFeed()
        ..script('students', [
          const SyncFailure(SyncFailureKind.timeout),
          const SyncFailure(SyncFailureKind.timeout),
        ]);
      final engine = SyncEngine(db: db, feed: feed, tables: students);

      await engine.pull();
      expect(engine.pageSize, 100);
      await engine.pull();
      expect(engine.pageSize, 50);
      await engine.pull();
      expect(feed.asked.last.limit, 50);
      expect(engine.pageSize, 100);
    });
  });

  test('switching child reads only that child', () async {
    final db = memoryDb();
    final feed = FakeFeed()
      ..script('attendance-marks', [
        page(
          [
            upsertMark('m1', studentId: 'kavya'),
            upsertMark('m2', studentId: 'arjun'),
          ],
          next: 'c1',
          reset: true,
        ),
      ]);
    await SyncEngine(
      db: db,
      feed: feed,
      tables: const [AttendanceMarksTable()],
    ).pull();

    expect(
      [for (final m in await db.watchMarksForStudent('kavya').first) m.id],
      ['m1'],
    );
    expect(
      [for (final m in await db.watchMarksForStudent('arjun').first) m.id],
      ['m2'],
    );
  });
}

/// A student upsert as raw JSON, the way the server sends it.
Map<String, Object?> upsertJson(String id) {
  final change = upsertStudent(id);
  return {'op': 'upsert', 'id': id, 'row': change.row};
}
