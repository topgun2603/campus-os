import 'package:drift/drift.dart';

part 'local_database.g.dart';

/// The phone's own copy of what its person may see (ADR 0011).
///
/// Two kinds of table live here, and they are treated differently:
///
/// - **Mirrors** ([Students], [Sections], [SchoolClasses], [AttendanceMarks])
///   hold exactly what the change feed (S3-MOB-03, `GET /v1/sync/*`) serves,
///   column for column. They are a cache of the server: nothing on the phone
///   writes them except the sync engine applying a page, so a mirror can always
///   be thrown away and pulled again. That is what makes a schema change to a
///   mirror cheap - see [migration].
/// - **Bookkeeping** ([SyncStates]): one row per synced table, holding the
///   cursor the next pull starts from. Lost, it costs a full re-pull; never
///   data.
///
/// Every mirror row carries `sync_epoch`, the table's epoch when the row was
/// last sent. A page with `reset: true` starts a new epoch; when the last page
/// of that restart arrives (`hasMore: false`) every row still on an older
/// epoch was not sent again, has left this person's reach, and is deleted.
/// That is the feed's "mark stale, delete what is not sent again", done with a
/// number instead of an UPDATE over every row, and it survives the app being
/// killed half way through a restart because the epoch is committed with each
/// page.
///
/// One database per signed-in person, in a file named for them
/// (`LocalDatabaseHost`). Sign-out closes and deletes it.
@DriftDatabase(
  tables: [Students, Sections, SchoolClasses, AttendanceMarks, SyncStates],
)
class LocalDatabase extends _$LocalDatabase {
  LocalDatabase(super.e);

  /// Bump with every change to a table here, and add the step to [migration].
  ///
  /// 1. S3-MOB-02: the four mirrors and the sync cursors.
  @override
  int get schemaVersion => 1;

  @override
  MigrationStrategy get migration => MigrationStrategy(
    onCreate: (m) => m.createAll(),
    onUpgrade: (m, from, to) async {
      // Step by step, oldest first, so a phone that skipped releases runs
      // every step it missed. A step that changes a mirror calls
      // [_rebuildMirrors] rather than migrating rows: the server has them all,
      // and a re-pull is both simpler and more correct than a data migration
      // of a cache. A step that touches anything the person made on the phone
      // (the outbox, S3-MOB-04) migrates it row by row and never drops it -
      // that is the one thing here the server does not have.
    },
  );

  /// Drops and recreates every mirror and forgets every cursor, so the next
  /// pull starts each table over. For migrations that change a mirror.
  // ignore: unused_element
  Future<void> _rebuildMirrors(Migrator m) async {
    final List<TableInfo> mirrors = [
      students,
      sections,
      schoolClasses,
      attendanceMarks,
    ];
    for (final table in mirrors) {
      await m.deleteTable(table.actualTableName);
      await m.createTable(table);
    }
    await delete(syncStates).go();
  }
}

/// `GET /v1/sync/students`: StudentSyncRow.
@DataClassName('LocalStudent')
class Students extends Table {
  TextColumn get id => text()();
  TextColumn get branchId => text()();
  TextColumn get sectionId => text().nullable()();
  TextColumn get admissionNo => text()();
  TextColumn get fullName => text()();

  /// `yyyy-mm-dd`, as served. Dates stay text: a date has no time zone, and
  /// turning it into a DateTime is how a birthday moves a day.
  TextColumn get dateOfBirth => text().nullable()();
  TextColumn get gender => text().nullable()();

  /// enrolled, suspended, withdrawn or alumni.
  TextColumn get status => text()();
  TextColumn get photoUpdatedAt => text().nullable()();

  /// Null both when empty and when this person's role may not read it: the
  /// feed leaves a withheld field out, and an upsert replaces the whole row,
  /// so a mask that tightens takes the note off the phone too.
  TextColumn get medicalNotes => text().nullable()();
  TextColumn get counsellorNotes => text().nullable()();

  /// The server's, as served (ISO 8601). Shown, never compared: ordering is
  /// the cursor's job.
  TextColumn get updatedAt => text()();
  IntColumn get syncEpoch => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// `GET /v1/sync/sections`: SectionSyncRow.
@DataClassName('LocalSection')
class Sections extends Table {
  TextColumn get id => text()();
  TextColumn get classId => text()();
  TextColumn get name => text()();
  TextColumn get room => text().nullable()();
  IntColumn get capacity => integer().nullable()();
  TextColumn get classTeacherId => text().nullable()();
  BoolColumn get active => boolean()();
  TextColumn get updatedAt => text()();
  IntColumn get syncEpoch => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// `GET /v1/sync/classes`: ClassSyncRow.
@DataClassName('LocalClass')
class SchoolClasses extends Table {
  @override
  String get tableName => 'classes';

  TextColumn get id => text()();
  TextColumn get branchId => text()();
  TextColumn get academicYear => text()();
  TextColumn get name => text()();
  IntColumn get ordinal => integer()();
  BoolColumn get active => boolean()();
  TextColumn get updatedAt => text()();
  IntColumn get syncEpoch => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// `GET /v1/sync/attendance-marks`: AttendanceMarkSyncRow.
@DataClassName('LocalAttendanceMark')
@TableIndex(
  name: 'attendance_marks_by_student',
  columns: {#studentId, #attendanceDate},
)
class AttendanceMarks extends Table {
  TextColumn get id => text()();
  TextColumn get studentId => text()();

  /// `yyyy-mm-dd`: the day the register is for.
  TextColumn get attendanceDate => text()();
  TextColumn get periodId => text().nullable()();

  /// present, absent or late.
  TextColumn get state => text()();

  /// teacher, rfid or bus.
  TextColumn get source => text()();
  TextColumn get note => text().nullable()();
  TextColumn get updatedAt => text()();
  IntColumn get syncEpoch => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Where each synced table is in its feed.
@DataClassName('SyncStateRow')
class SyncStates extends Table {
  /// The feed's name for the table: `students`, `attendance-marks`, ...
  TextColumn get feed => text()();

  /// The `next` of the last page applied, exactly as served. Opaque: the
  /// phone never looks inside it. Null before the first pull and after the
  /// server refused one (400), which starts the table over.
  TextColumn get cursor => text().nullable()();

  /// Bumped by every page with `reset: true`. Rows are stamped with it.
  IntColumn get epoch => integer().withDefault(const Constant(0))();

  /// A restart is under way: its pages are arriving, and when the last one
  /// does, rows on an older epoch are deleted.
  BoolColumn get resetting => boolean().withDefault(const Constant(false))();

  /// The server said 403 - this person may not read the table. Its rows were
  /// dropped. Asked again on the next pull, because a grant can come back.
  BoolColumn get denied => boolean().withDefault(const Constant(false))();

  /// When a page was last applied.
  DateTimeColumn get lastPulledAt => dateTime().nullable()();

  /// When the table was last current (a page with `hasMore: false`).
  DateTimeColumn get currentAt => dateTime().nullable()();

  /// What went wrong last, for the debug screen. Cleared by the next page.
  TextColumn get lastError => text().nullable()();

  @override
  Set<Column> get primaryKey => {feed};
}
