import 'package:drift/drift.dart';

import 'local_database.dart';

/// The reads screens make of the mirrors. Streams: a screen built on one of
/// these redraws when a pull lands, with no refresh of its own.
///
/// Everything here is already narrowed to what the signed-in person may see -
/// the server sent nothing else - so these narrow only by what the screen is
/// about. A parent's screen asks for one child ([watchStudent],
/// [watchMarksForStudent]) because the phone holds every child of the family,
/// and switching child is a different argument, not a different database.
extension LocalReads on LocalDatabase {
  Stream<List<LocalClass>> watchClasses() =>
      (select(schoolClasses)
            ..where((c) => c.active.equals(true))
            ..orderBy([
              (c) => OrderingTerm(expression: c.ordinal),
              (c) => OrderingTerm(expression: c.name),
            ]))
          .watch();

  Stream<List<LocalSection>> watchSections({String? classId}) {
    final q = select(sections)..where((s) => s.active.equals(true));
    if (classId != null) q.where((s) => s.classId.equals(classId));
    q.orderBy([(s) => OrderingTerm(expression: s.name)]);
    return q.watch();
  }

  /// Enrolled students, by name. [sectionId] for one section's register.
  Stream<List<LocalStudent>> watchStudents({String? sectionId}) {
    final q = select(students)..where((s) => s.status.equals('enrolled'));
    if (sectionId != null) q.where((s) => s.sectionId.equals(sectionId));
    q.orderBy([(s) => OrderingTerm(expression: s.fullName)]);
    return q.watch();
  }

  Stream<LocalStudent?> watchStudent(String id) =>
      (select(students)..where((s) => s.id.equals(id))).watchSingleOrNull();

  /// One child's marks, newest day first. [from] and [to] are `yyyy-mm-dd`,
  /// inclusive.
  Stream<List<LocalAttendanceMark>> watchMarksForStudent(
    String studentId, {
    String? from,
    String? to,
  }) {
    final q = select(attendanceMarks)
      ..where((m) => m.studentId.equals(studentId));
    if (from != null) {
      q.where((m) => m.attendanceDate.isBiggerOrEqualValue(from));
    }
    if (to != null) q.where((m) => m.attendanceDate.isSmallerOrEqualValue(to));
    q.orderBy([
      (m) =>
          OrderingTerm(expression: m.attendanceDate, mode: OrderingMode.desc),
    ]);
    return q.watch();
  }

  /// One day's marks for one section: the teacher's register, as the server
  /// last told this phone. Marks still waiting to be sent are the outbox's.
  Stream<List<LocalAttendanceMark>> watchMarksForSection(
    String sectionId,
    String date,
  ) {
    final q =
        select(attendanceMarks).join([
          innerJoin(students, students.id.equalsExp(attendanceMarks.studentId)),
        ])..where(
          students.sectionId.equals(sectionId) &
              attendanceMarks.attendanceDate.equals(date),
        );
    return q.watch().map(
      (rows) => [for (final r in rows) r.readTable(attendanceMarks)],
    );
  }

  // ---------------------------------------------------------- S3-MOB-27

  /// A section's week, from the entries the feed holds.
  Stream<List<LocalTimetableEntry>> watchTimetable(String sectionId) =>
      (select(timetableEntries)
            ..where((e) => e.sectionId.equals(sectionId))
            ..orderBy([
              (e) => OrderingTerm(expression: e.dayOfWeek),
              (e) => OrderingTerm(expression: e.periodId),
            ]))
          .watch();

  /// One child's published results.
  Stream<List<LocalExamResult>> watchExamResults(String studentId) =>
      (select(examResults)
            ..where((r) => r.studentId.equals(studentId))
            ..orderBy([(r) => OrderingTerm(expression: r.publishedAt)]))
          .watch();

  /// The library items this person may see.
  Stream<List<LocalContentItem>> watchContentItems() => (select(
    contentItems,
  )..orderBy([(c) => OrderingTerm(expression: c.title)])).watch();

  /// One child's progress on every item they have touched.
  Stream<List<LocalContentProgress>> watchContentProgress(String studentId) =>
      (select(
        contentProgressRows,
      )..where((p) => p.studentId.equals(studentId))).watch();

  Stream<List<LocalChatChannel>> watchChatChannels() => (select(
    chatChannels,
  )..orderBy([(c) => OrderingTerm(expression: c.name)])).watch();

  /// A conversation's messages, newest first.
  Stream<List<LocalChatMessage>> watchChatMessages(String channelId) =>
      (select(chatMessages)
            ..where((m) => m.channelId.equals(channelId))
            ..orderBy([
              (m) => OrderingTerm(
                expression: m.receivedAt,
                mode: OrderingMode.desc,
              ),
            ]))
          .watch();
}
