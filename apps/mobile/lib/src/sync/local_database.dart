import 'package:drift/drift.dart';

part 'local_database.g.dart';

/// The phone's own copy of what its person may see (ADR 0011).
///
/// Two kinds of table live here, and they are treated differently:
///
/// - **Mirrors** ([Students], [Sections], [SchoolClasses], [AttendanceMarks],
///   and S3-MOB-13's [TimetableEntries], [ExamResults], [ChatChannels],
///   [ChatMessages], [ContentItems], [ContentProgressRows])
///   hold exactly what the change feed (S3-MOB-03, `GET /v1/sync/*`) serves,
///   column for column. They are a cache of the server: nothing on the phone
///   writes them except the sync engine applying a page, so a mirror can always
///   be thrown away and pulled again. That is what makes a schema change to a
///   mirror cheap - see [migration].
/// - **Bookkeeping** ([SyncStates]): one row per synced table, holding the
///   cursor the next pull starts from. Lost, it costs a full re-pull; never
///   data.
/// - **Made on the phone** ([OutboxEntries], [LessonTallies]): what the person
///   did that the server has not yet accepted, and the running watch tally
///   it is sent from. The one thing here the server does not have: never
///   dropped by a migration, only by sign-out.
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
  tables: [
    Students,
    Sections,
    SchoolClasses,
    AttendanceMarks,
    TimetableEntries,
    ExamResults,
    ChatChannels,
    ChatMessages,
    ContentItems,
    ContentProgressRows,
    SyncStates,
    OutboxEntries,
    LessonTallies,
    RegisterDrafts,
    ReadCaches,
  ],
)
class LocalDatabase extends _$LocalDatabase {
  LocalDatabase(super.e);

  /// Bump with every change to a table here, and add the step to [migration].
  ///
  /// 1. S3-MOB-02: the four mirrors and the sync cursors.
  /// 2. S3-MOB-04: the outbox, and the lesson tallies it sends progress from.
  /// 3. S3-MOB-24: the register taps a teacher has not submitted yet.
  /// 4. S3-MOB-13: timetable, results, chat and library mirrors.
  @override
  int get schemaVersion => 5;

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
      if (from < 2) {
        await m.createTable(outboxEntries);
        await m.createTable(lessonTallies);
      }
      if (from < 3) {
        await m.createTable(registerDrafts);
      }
      if (from < 4) {
        // New mirrors only: nothing held changes shape, so nothing re-pulls.
        await m.createTable(timetableEntries);
        await m.createTable(examResults);
        await m.createTable(chatChannels);
        await m.createTable(chatMessages);
        await m.createTable(contentItems);
        await m.createTable(contentProgressRows);
      }
      if (from < 5) {
        // The read cache is the phone's own (it holds what the screens last
        // fetched to dress the mirrors), so it is created, never rebuilt.
        await m.createTable(readCaches);
      }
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
      timetableEntries,
      examResults,
      chatChannels,
      chatMessages,
      contentItems,
      contentProgressRows,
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

/// `GET /v1/sync/timetable-entries`: TimetableEntrySyncRow.
@DataClassName('LocalTimetableEntry')
class TimetableEntries extends Table {
  TextColumn get id => text()();
  TextColumn get branchId => text()();
  TextColumn get sectionId => text()();
  TextColumn get periodId => text()();

  /// ISO: Monday is 1.
  IntColumn get dayOfWeek => integer()();
  TextColumn get subjectId => text().nullable()();
  TextColumn get teacherStaffId => text().nullable()();
  TextColumn get room => text().nullable()();
  TextColumn get updatedAt => text()();
  IntColumn get syncEpoch => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// `GET /v1/sync/exam-results`: ExamResultSyncRow. Published results only;
/// the server never sends anything else.
@DataClassName('LocalExamResult')
@TableIndex(name: 'exam_results_by_student', columns: {#studentId})
class ExamResults extends Table {
  TextColumn get id => text()();
  TextColumn get studentId => text()();
  TextColumn get examId => text()();
  TextColumn get examName => text()();
  TextColumn get academicYear => text()();
  TextColumn get subjectId => text()();
  TextColumn get subjectName => text()();
  RealColumn get marks => real().nullable()();
  BoolColumn get absent => boolean()();
  RealColumn get totalMarks => real()();
  RealColumn get percentage => real().nullable()();
  TextColumn get grade => text().nullable()();
  RealColumn get gradePoint => real().nullable()();
  BoolColumn get passed => boolean().nullable()();
  TextColumn get remark => text().nullable()();
  TextColumn get signedOffBy => text()();
  TextColumn get publishedAt => text()();
  IntColumn get syncEpoch => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// `GET /v1/sync/chat-channels`: ChatChannelSyncRow.
@DataClassName('LocalChatChannel')
class ChatChannels extends Table {
  TextColumn get id => text()();
  TextColumn get branchId => text()();
  TextColumn get kind => text()();
  TextColumn get sectionId => text().nullable()();
  TextColumn get name => text()();
  TextColumn get topic => text().nullable()();
  TextColumn get status => text()();
  TextColumn get moderatorUserId => text().nullable()();
  TextColumn get memberRole => text().nullable()();

  /// This person's seat has ended: readable, closed.
  BoolColumn get left => boolean()();
  TextColumn get archivedAt => text().nullable()();
  TextColumn get updatedAt => text()();
  IntColumn get syncEpoch => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// `GET /v1/sync/chat-messages`: ChatMessageRecord, as this person's seat
/// reads it. A withdrawn message is stored as its tombstone - `withdrawn`
/// true, no body - because the upsert that says so replaces the whole row.
@DataClassName('LocalChatMessage')
@TableIndex(
  name: 'chat_messages_by_channel',
  columns: {#channelId, #receivedAt},
)
class ChatMessages extends Table {
  TextColumn get id => text()();
  TextColumn get channelId => text()();
  TextColumn get authorUserId => text()();
  TextColumn get authorLabel => text()();

  /// Null when withdrawn, and when this person may not read it.
  TextColumn get body => text().nullable()();
  TextColumn get receivedAt => text()();
  BoolColumn get withdrawn => boolean()();

  /// The whole record as served (JSON): reactions, files, receipts, edits.
  /// A screen reads what it needs from it; nothing is kept beyond what was sent.
  TextColumn get record => text()();
  IntColumn get syncEpoch => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// `GET /v1/sync/content-items`: ContentItemSyncRow.
@DataClassName('LocalContentItem')
class ContentItems extends Table {
  TextColumn get id => text()();

  /// Null: every campus.
  TextColumn get branchId => text().nullable()();
  TextColumn get kind => text()();
  TextColumn get title => text()();
  TextColumn get description => text().nullable()();
  TextColumn get classId => text().nullable()();
  TextColumn get subjectId => text().nullable()();
  TextColumn get origin => text()();
  TextColumn get language => text()();
  TextColumn get visibility => text()();
  IntColumn get durationSeconds => integer().nullable()();
  TextColumn get reviewState => text()();
  TextColumn get updatedAt => text()();
  IntColumn get syncEpoch => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// `GET /v1/sync/content-progress`: ContentProgressSyncRow - the server's
/// record of a child's lessons. What this phone has watched and not yet sent
/// is [LessonTallies], never this.
@DataClassName('LocalContentProgress')
@TableIndex(name: 'content_progress_by_student', columns: {#studentId})
class ContentProgressRows extends Table {
  @override
  String get tableName => 'content_progress';

  TextColumn get id => text()();
  TextColumn get studentId => text()();
  TextColumn get contentItemId => text()();
  IntColumn get furthestPositionMs => integer()();
  IntColumn get watchedMs => integer()();
  TextColumn get completedAt => text().nullable()();
  IntColumn get scorePercent => integer().nullable()();
  IntColumn get attempts => integer()();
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

/// Where an outbox entry is.
enum OutboxState {
  /// Waiting to be sent: no network yet, or behind an earlier change to the
  /// same thing.
  pending,

  /// In a request right now. Found like this at launch, it was in a request
  /// when the app died; it goes back to pending and is sent again under the
  /// same key, which the server recognises.
  sending,

  /// The server refused it for a reason asking again will not change (a 4xx),
  /// or kept failing on it. It waits for the person: try again, or discard.
  /// Later changes to the same thing wait behind it, so they are not applied
  /// out of order.
  failed,

  /// Accepted, but the server kept something other than what was sent (an
  /// attendance mark outranked). The server's version stands; this stays
  /// until the person has been told.
  conflict,
}

/// One change made on the phone, waiting to reach the server (S3-MOB-04).
@DataClassName('OutboxEntry')
@TableIndex(name: 'outbox_by_entity', columns: {#entity, #id})
class OutboxEntries extends Table {
  @override
  String get tableName => 'outbox';

  /// Also the order: within one [entity], entries are sent in id order, one
  /// at a time.
  IntColumn get id => integer().autoIncrement()();

  /// What it is, which decides who sends it: `attendance.mark`, `chat.send`,
  /// `learn.progress`.
  TextColumn get kind => text()();

  /// What it changes. Two entries for one entity are never in flight
  /// together, and never overtake each other: a register corrected twice
  /// lands as corrected twice, in that order.
  TextColumn get entity => text()();

  /// Minted on the phone when the change was made, and sent unchanged on
  /// every retry. Unique, so the same change is never queued twice.
  TextColumn get idempotencyKey => text().unique()();

  /// The request's own fields, as JSON. No secrets: the token is added when
  /// it is sent.
  TextColumn get payload => text()();

  /// When the person made the change, by the phone's clock (ISO 8601, UTC),
  /// exactly as sent. The server records it and orders nothing by it.
  TextColumn get clientTs => text()();
  DateTimeColumn get createdAt => dateTime()();
  DateTimeColumn get updatedAt => dateTime()();
  TextColumn get state => textEnum<OutboxState>()();

  /// Answers from the server that were failures (5xx, 429, an unreadable
  /// body). No answer at all - offline - does not count: a week without
  /// signal is not a week of failures.
  IntColumn get attempts => integer().withDefault(const Constant(0))();

  /// Send on its own. Set when a batch was refused whole, so the entry the
  /// server objects to can be told from the ones it would have taken.
  BoolColumn get solo => boolean().withDefault(const Constant(false))();

  /// Why it is failed or in conflict, in a word the screens map to a
  /// sentence: `forbidden (403)`, `outranked`, `not accepted`.
  TextColumn get lastError => text().nullable()();
}

/// How far one child got through one lesson, as this phone knows it: the
/// running tally progress packets are made from. Moved here from the
/// key-value store by S3-MOB-04, so it is deleted with everything else.
@DataClassName('LessonTallyRow')
class LessonTallies extends Table {
  TextColumn get studentId => text()();
  TextColumn get contentItemId => text()();
  IntColumn get furthestPositionMs => integer()();
  IntColumn get watchedMs => integer()();
  BoolColumn get completed => boolean()();

  /// When this phone last added to it (ISO 8601, UTC).
  TextColumn get clientTs => text()();

  /// Bumped on every change; the packet's idempotency key is made from it.
  IntColumn get rev => integer()();

  @override
  Set<Column> get primaryKey => {studentId, contentItemId};
}

/// A register tap the teacher has made and not submitted (S3-MOB-24).
///
/// A register is half a minute's work, but the phone can be killed in the
/// middle of it - a call, a low-memory kill, the battery - and the taps were
/// only in memory. One row per child touched, per register (section, day,
/// period); submitting the register, or undoing its changes, deletes them.
/// Made on the phone and never on the server, so like the outbox it is in the
/// person's own database and goes with sign-out.
@DataClassName('RegisterDraftRow')
class RegisterDrafts extends Table {
  TextColumn get sectionId => text()();

  /// `yyyy-mm-dd`.
  TextColumn get date => text()();

  /// The period, or '' for the day itself (a key column cannot be null).
  TextColumn get periodId => text().withDefault(const Constant(''))();
  TextColumn get studentId => text()();

  /// present, absent or late; null when only the remark was touched.
  TextColumn get state => text().nullable()();

  /// The remark typed; null when it was not touched.
  TextColumn get note => text().nullable()();

  /// The teacher asked for the remark on file to be removed.
  BoolColumn get clearNote => boolean().withDefault(const Constant(false))();
  DateTimeColumn get updatedAt => dateTime()();

  @override
  Set<Column> get primaryKey => {sectionId, date, periodId, studentId};
}

/// What a screen last fetched from the API to dress a mirror (S3-MOB-27): the
/// bell schedule and subject and teacher names the timetable feed only points
/// at by id, and the grading notes a result row does not carry. The mirrors
/// are the truth of which rows exist; this only labels them, so a row that
/// leaves the mirror leaves the screen whatever is cached here.
///
/// Not a mirror: no feed fills it, a reset does not touch it, and a stale
/// entry can only mean an old label. Wiped with the rest of the file at
/// sign-out.
@DataClassName('ReadCacheRow')
class ReadCaches extends Table {
  @override
  String get tableName => 'read_cache';

  TextColumn get key => text()();

  /// JSON, whatever shape the one reader of this key wrote.
  TextColumn get json => text()();

  DateTimeColumn get savedAt => dateTime()();

  @override
  Set<Column> get primaryKey => {key};
}
