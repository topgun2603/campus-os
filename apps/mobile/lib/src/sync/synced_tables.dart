import 'package:drift/drift.dart';

import 'feed.dart';
import 'local_database.dart';
import 'sync_failure.dart';

/// One mirror table and the feed that fills it.
///
/// The engine is generic; this is everything it needs to know about a table.
/// Adding a table (S3-MOB-13: timetable, results, chat, LMS) is a Drift table
/// in local_database.dart, a schema step, and one of these in [syncedTables].
abstract class SyncedTable {
  const SyncedTable();

  /// The path segment under `/v1/sync/`, and the key of its [SyncStates] row.
  String get feed;

  /// Applies one page's changes, stamping rows with [epoch]. Runs inside the
  /// engine's transaction; throw to roll the whole page back.
  Future<void> apply(LocalDatabase db, List<FeedChange> changes, int epoch);

  /// Deletes rows not sent again since [epoch] began: the end of a restart.
  Future<void> deleteStale(LocalDatabase db, int epoch);

  /// Deletes every row: the server said this person may not read the table.
  Future<void> clear(LocalDatabase db);
}

/// The order tables are pulled in: what a row points at before the row, so a
/// screen that joins them is never left holding a mark for a student it has
/// not heard of for longer than one pull.
const List<SyncedTable> syncedTables = [
  ClassesTable(),
  SectionsTable(),
  StudentsTable(),
  AttendanceMarksTable(),
];

/// A row's field, which must be there and be a [T].
T _need<T>(Map<String, Object?> row, String key) {
  final value = row[key];
  if (value is T) return value;
  throw SyncFailure(
    SyncFailureKind.server,
    cause: FormatException('row field $key is missing or not a $T'),
  );
}

/// A field that may be null or absent - absent meaning withheld.
T? _maybe<T>(Map<String, Object?> row, String key) {
  final value = row[key];
  return value is T ? value : null;
}

/// Shared by the tables whose changes are upsert and delete by id.
abstract class _ById<T extends Table, D> extends SyncedTable {
  const _ById();

  TableInfo<T, D> table(LocalDatabase db);
  Insertable<D> toRow(Map<String, Object?> row, int epoch);
  Expression<String> idOf(T t);
  Expression<int> epochOf(T t);

  @override
  Future<void> apply(
    LocalDatabase db,
    List<FeedChange> changes,
    int epoch,
  ) async {
    final t = table(db);
    for (final change in changes) {
      switch (change.op) {
        case FeedOp.upsert:
          await db.into(t).insertOnConflictUpdate(toRow(change.row!, epoch));
        case FeedOp.delete:
          await (db.delete(t)..where((r) => idOf(r).equals(change.id!))).go();
        case FeedOp.evict:
          // Not sent for these tables. A newer server sending one is asking
          // for something this build cannot do; ignoring it is safer than
          // guessing which rows it meant.
          break;
      }
    }
  }

  @override
  Future<void> deleteStale(LocalDatabase db, int epoch) => (db.delete(
    table(db),
  )..where((r) => epochOf(r).isSmallerThanValue(epoch))).go();

  @override
  Future<void> clear(LocalDatabase db) => db.delete(table(db)).go();
}

class StudentsTable extends _ById<Students, LocalStudent> {
  const StudentsTable();

  @override
  String get feed => 'students';

  @override
  TableInfo<Students, LocalStudent> table(LocalDatabase db) => db.students;

  @override
  Expression<String> idOf(Students t) => t.id;

  @override
  Expression<int> epochOf(Students t) => t.syncEpoch;

  @override
  Insertable<LocalStudent> toRow(Map<String, Object?> r, int epoch) =>
      StudentsCompanion.insert(
        id: _need<String>(r, 'id'),
        branchId: _need<String>(r, 'branchId'),
        sectionId: Value(_maybe<String>(r, 'sectionId')),
        admissionNo: _need<String>(r, 'admissionNo'),
        fullName: _need<String>(r, 'fullName'),
        dateOfBirth: Value(_maybe<String>(r, 'dateOfBirth')),
        gender: Value(_maybe<String>(r, 'gender')),
        status: _need<String>(r, 'status'),
        photoUpdatedAt: Value(_maybe<String>(r, 'photoUpdatedAt')),
        medicalNotes: Value(_maybe<String>(r, 'medicalNotes')),
        counsellorNotes: Value(_maybe<String>(r, 'counsellorNotes')),
        updatedAt: _need<String>(r, 'updatedAt'),
        syncEpoch: epoch,
      );
}

class SectionsTable extends _ById<Sections, LocalSection> {
  const SectionsTable();

  @override
  String get feed => 'sections';

  @override
  TableInfo<Sections, LocalSection> table(LocalDatabase db) => db.sections;

  @override
  Expression<String> idOf(Sections t) => t.id;

  @override
  Expression<int> epochOf(Sections t) => t.syncEpoch;

  @override
  Insertable<LocalSection> toRow(Map<String, Object?> r, int epoch) =>
      SectionsCompanion.insert(
        id: _need<String>(r, 'id'),
        classId: _need<String>(r, 'classId'),
        name: _need<String>(r, 'name'),
        room: Value(_maybe<String>(r, 'room')),
        capacity: Value(_maybe<num>(r, 'capacity')?.toInt()),
        classTeacherId: Value(_maybe<String>(r, 'classTeacherId')),
        active: _need<bool>(r, 'active'),
        updatedAt: _need<String>(r, 'updatedAt'),
        syncEpoch: epoch,
      );
}

class ClassesTable extends _ById<SchoolClasses, LocalClass> {
  const ClassesTable();

  @override
  String get feed => 'classes';

  @override
  TableInfo<SchoolClasses, LocalClass> table(LocalDatabase db) =>
      db.schoolClasses;

  @override
  Expression<String> idOf(SchoolClasses t) => t.id;

  @override
  Expression<int> epochOf(SchoolClasses t) => t.syncEpoch;

  @override
  Insertable<LocalClass> toRow(Map<String, Object?> r, int epoch) =>
      SchoolClassesCompanion.insert(
        id: _need<String>(r, 'id'),
        branchId: _need<String>(r, 'branchId'),
        academicYear: _need<String>(r, 'academicYear'),
        name: _need<String>(r, 'name'),
        ordinal: _need<num>(r, 'ordinal').toInt(),
        active: _need<bool>(r, 'active'),
        updatedAt: _need<String>(r, 'updatedAt'),
        syncEpoch: epoch,
      );
}

class AttendanceMarksTable extends _ById<AttendanceMarks, LocalAttendanceMark> {
  const AttendanceMarksTable();

  @override
  String get feed => 'attendance-marks';

  @override
  TableInfo<AttendanceMarks, LocalAttendanceMark> table(LocalDatabase db) =>
      db.attendanceMarks;

  @override
  Expression<String> idOf(AttendanceMarks t) => t.id;

  @override
  Expression<int> epochOf(AttendanceMarks t) => t.syncEpoch;

  @override
  Insertable<LocalAttendanceMark> toRow(Map<String, Object?> r, int epoch) =>
      AttendanceMarksCompanion.insert(
        id: _need<String>(r, 'id'),
        studentId: _need<String>(r, 'studentId'),
        attendanceDate: _need<String>(r, 'attendanceDate'),
        periodId: Value(_maybe<String>(r, 'periodId')),
        state: _need<String>(r, 'state'),
        source: _need<String>(r, 'source'),
        note: Value(_maybe<String>(r, 'note')),
        updatedAt: _need<String>(r, 'updatedAt'),
        syncEpoch: epoch,
      );

  @override
  Future<void> apply(
    LocalDatabase db,
    List<FeedChange> changes,
    int epoch,
  ) async {
    // In order, one at a time: an evict followed by the same child's marks
    // coming back (out of reach and in again within one page) must end with
    // the marks, and the reverse must end without them.
    for (final change in changes) {
      if (change.op == FeedOp.evict) {
        await (db.delete(
          db.attendanceMarks,
        )..where((m) => m.studentId.equals(change.studentId!))).go();
      } else {
        await super.apply(db, [change], epoch);
      }
    }
  }
}
