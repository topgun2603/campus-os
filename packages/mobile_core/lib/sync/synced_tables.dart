import 'dart:convert';

import 'package:drift/drift.dart';

import 'feed.dart';
import 'local_database.dart';
import 'sync_failure.dart';

/// One mirror table and the feed that fills it.
///
/// The engine is generic; this is everything it needs to know about a table.
/// Adding a table is a Drift table in local_database.dart, a schema step, and
/// one of these in [syncedTables].
abstract class SyncedTable {
  const SyncedTable();

  /// The path segment under `/v1/sync/`, and the key of its [SyncStates] row.
  String get feed;

  /// The mirror it fills, for whoever counts rows (the debug screen).
  TableInfo<Table, Object?> table(LocalDatabase db);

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
  TimetableEntriesTable(),
  ExamResultsTable(),
  ContentItemsTable(),
  ContentProgressTable(),
  ChatChannelsTable(),
  ChatMessagesTable(),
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

  @override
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

/// Shared by the tables whose rows belong to a child, where `evict` removes
/// every row held for `studentId`: the child left this person's reach.
abstract class _ByStudent<T extends Table, D> extends _ById<T, D> {
  const _ByStudent();

  Expression<String> studentIdOf(T t);

  @override
  Future<void> apply(
    LocalDatabase db,
    List<FeedChange> changes,
    int epoch,
  ) async {
    // In order, one at a time: an evict followed by the same child's rows
    // coming back (out of reach and in again within one page) must end with
    // the rows, and the reverse must end without them.
    for (final change in changes) {
      if (change.op == FeedOp.evict) {
        await (db.delete(
          table(db),
        )..where((r) => studentIdOf(r).equals(change.studentId!))).go();
      } else {
        await super.apply(db, [change], epoch);
      }
    }
  }
}

class AttendanceMarksTable
    extends _ByStudent<AttendanceMarks, LocalAttendanceMark> {
  const AttendanceMarksTable();

  @override
  String get feed => 'attendance-marks';

  @override
  TableInfo<AttendanceMarks, LocalAttendanceMark> table(LocalDatabase db) =>
      db.attendanceMarks;

  @override
  Expression<String> idOf(AttendanceMarks t) => t.id;

  @override
  Expression<String> studentIdOf(AttendanceMarks t) => t.studentId;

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
}

// ------------------------------------------------------------- S3-MOB-13

class TimetableEntriesTable
    extends _ById<TimetableEntries, LocalTimetableEntry> {
  const TimetableEntriesTable();

  @override
  String get feed => 'timetable-entries';

  @override
  TableInfo<TimetableEntries, LocalTimetableEntry> table(LocalDatabase db) =>
      db.timetableEntries;

  @override
  Expression<String> idOf(TimetableEntries t) => t.id;

  @override
  Expression<int> epochOf(TimetableEntries t) => t.syncEpoch;

  @override
  Insertable<LocalTimetableEntry> toRow(Map<String, Object?> r, int epoch) =>
      TimetableEntriesCompanion.insert(
        id: _need<String>(r, 'id'),
        branchId: _need<String>(r, 'branchId'),
        sectionId: _need<String>(r, 'sectionId'),
        periodId: _need<String>(r, 'periodId'),
        dayOfWeek: _need<num>(r, 'dayOfWeek').toInt(),
        subjectId: Value(_maybe<String>(r, 'subjectId')),
        teacherStaffId: Value(_maybe<String>(r, 'teacherStaffId')),
        room: Value(_maybe<String>(r, 'room')),
        updatedAt: _need<String>(r, 'updatedAt'),
        syncEpoch: epoch,
      );
}

class ExamResultsTable extends _ByStudent<ExamResults, LocalExamResult> {
  const ExamResultsTable();

  @override
  String get feed => 'exam-results';

  @override
  TableInfo<ExamResults, LocalExamResult> table(LocalDatabase db) =>
      db.examResults;

  @override
  Expression<String> idOf(ExamResults t) => t.id;

  @override
  Expression<String> studentIdOf(ExamResults t) => t.studentId;

  @override
  Expression<int> epochOf(ExamResults t) => t.syncEpoch;

  @override
  Insertable<LocalExamResult> toRow(Map<String, Object?> r, int epoch) =>
      ExamResultsCompanion.insert(
        id: _need<String>(r, 'id'),
        studentId: _need<String>(r, 'studentId'),
        examId: _need<String>(r, 'examId'),
        examName: _need<String>(r, 'examName'),
        academicYear: _need<String>(r, 'academicYear'),
        subjectId: _need<String>(r, 'subjectId'),
        subjectName: _need<String>(r, 'subjectName'),
        marks: Value(_maybe<num>(r, 'marks')?.toDouble()),
        absent: _need<bool>(r, 'absent'),
        totalMarks: _need<num>(r, 'totalMarks').toDouble(),
        percentage: Value(_maybe<num>(r, 'percentage')?.toDouble()),
        grade: Value(_maybe<String>(r, 'grade')),
        gradePoint: Value(_maybe<num>(r, 'gradePoint')?.toDouble()),
        passed: Value(_maybe<bool>(r, 'passed')),
        remark: Value(_maybe<String>(r, 'remark')),
        signedOffBy: _need<String>(r, 'signedOffBy'),
        publishedAt: _need<String>(r, 'publishedAt'),
        syncEpoch: epoch,
      );
}

class ContentItemsTable extends _ById<ContentItems, LocalContentItem> {
  const ContentItemsTable();

  @override
  String get feed => 'content-items';

  @override
  TableInfo<ContentItems, LocalContentItem> table(LocalDatabase db) =>
      db.contentItems;

  @override
  Expression<String> idOf(ContentItems t) => t.id;

  @override
  Expression<int> epochOf(ContentItems t) => t.syncEpoch;

  @override
  Insertable<LocalContentItem> toRow(Map<String, Object?> r, int epoch) =>
      ContentItemsCompanion.insert(
        id: _need<String>(r, 'id'),
        branchId: Value(_maybe<String>(r, 'branchId')),
        kind: _need<String>(r, 'kind'),
        title: _need<String>(r, 'title'),
        description: Value(_maybe<String>(r, 'description')),
        classId: Value(_maybe<String>(r, 'classId')),
        subjectId: Value(_maybe<String>(r, 'subjectId')),
        origin: _need<String>(r, 'origin'),
        language: _need<String>(r, 'language'),
        visibility: _need<String>(r, 'visibility'),
        durationSeconds: Value(_maybe<num>(r, 'durationSeconds')?.toInt()),
        reviewState: _need<String>(r, 'reviewState'),
        updatedAt: _need<String>(r, 'updatedAt'),
        syncEpoch: epoch,
      );
}

class ContentProgressTable
    extends _ByStudent<ContentProgressRows, LocalContentProgress> {
  const ContentProgressTable();

  @override
  String get feed => 'content-progress';

  @override
  TableInfo<ContentProgressRows, LocalContentProgress> table(
    LocalDatabase db,
  ) => db.contentProgressRows;

  @override
  Expression<String> idOf(ContentProgressRows t) => t.id;

  @override
  Expression<String> studentIdOf(ContentProgressRows t) => t.studentId;

  @override
  Expression<int> epochOf(ContentProgressRows t) => t.syncEpoch;

  @override
  Insertable<LocalContentProgress> toRow(Map<String, Object?> r, int epoch) =>
      ContentProgressRowsCompanion.insert(
        id: _need<String>(r, 'id'),
        studentId: _need<String>(r, 'studentId'),
        contentItemId: _need<String>(r, 'contentItemId'),
        furthestPositionMs: _need<num>(r, 'furthestPositionMs').toInt(),
        watchedMs: _need<num>(r, 'watchedMs').toInt(),
        completedAt: Value(_maybe<String>(r, 'completedAt')),
        scorePercent: Value(_maybe<num>(r, 'scorePercent')?.toInt()),
        attempts: _need<num>(r, 'attempts').toInt(),
        updatedAt: _need<String>(r, 'updatedAt'),
        syncEpoch: epoch,
      );
}

class ChatChannelsTable extends _ById<ChatChannels, LocalChatChannel> {
  const ChatChannelsTable();

  @override
  String get feed => 'chat-channels';

  @override
  TableInfo<ChatChannels, LocalChatChannel> table(LocalDatabase db) =>
      db.chatChannels;

  @override
  Expression<String> idOf(ChatChannels t) => t.id;

  @override
  Expression<int> epochOf(ChatChannels t) => t.syncEpoch;

  @override
  Insertable<LocalChatChannel> toRow(Map<String, Object?> r, int epoch) =>
      ChatChannelsCompanion.insert(
        id: _need<String>(r, 'id'),
        branchId: _need<String>(r, 'branchId'),
        kind: _need<String>(r, 'kind'),
        sectionId: Value(_maybe<String>(r, 'sectionId')),
        name: _need<String>(r, 'name'),
        topic: Value(_maybe<String>(r, 'topic')),
        status: _need<String>(r, 'status'),
        moderatorUserId: Value(_maybe<String>(r, 'moderatorUserId')),
        memberRole: Value(_maybe<String>(r, 'memberRole')),
        left: _need<bool>(r, 'left'),
        archivedAt: Value(_maybe<String>(r, 'archivedAt')),
        updatedAt: _need<String>(r, 'updatedAt'),
        syncEpoch: epoch,
      );
}

/// A withdrawn message arrives as an upsert with `withdrawn: true` and no
/// body, and replaces the row whole - so its text is gone from the phone.
class ChatMessagesTable extends _ById<ChatMessages, LocalChatMessage> {
  const ChatMessagesTable();

  @override
  String get feed => 'chat-messages';

  @override
  TableInfo<ChatMessages, LocalChatMessage> table(LocalDatabase db) =>
      db.chatMessages;

  @override
  Expression<String> idOf(ChatMessages t) => t.id;

  @override
  Expression<int> epochOf(ChatMessages t) => t.syncEpoch;

  @override
  Insertable<LocalChatMessage> toRow(Map<String, Object?> r, int epoch) {
    final withdrawn = _need<bool>(r, 'withdrawn');
    // Belt and braces: a withdrawn body never lands, whatever was sent.
    final kept = withdrawn
        ? ({...r}
            ..remove('body')
            ..remove('attachments'))
        : r;
    return ChatMessagesCompanion.insert(
      id: _need<String>(r, 'id'),
      channelId: _need<String>(r, 'channelId'),
      authorUserId: _need<String>(r, 'authorUserId'),
      authorLabel: _need<String>(r, 'authorLabel'),
      body: Value(withdrawn ? null : _maybe<String>(r, 'body')),
      receivedAt: _need<String>(r, 'receivedAt'),
      withdrawn: withdrawn,
      record: jsonEncode(kept),
      syncEpoch: epoch,
    );
  }
}
