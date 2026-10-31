/// Homework and assignments as the screens see them.
///
/// The API has no homework yet (apps/mobile/docs/learn.md, "Proposed
/// endpoints"); these shapes are what the screens need from one, and what
/// the proposal asks the server for.
library;

import 'package:clock/clock.dart';

enum HomeworkKind { homework, assignment }

/// How a pupil may hand it in.
enum SubmissionFormat { text, photo, file }

/// Where a pupil's submission stands.
enum SubmissionState {
  /// Nothing handed in (a draft on the phone does not count).
  notStarted,

  /// Handed in, waiting for the teacher.
  submitted,

  /// Sent back by the teacher to be done again, with a note.
  returned,

  /// Marked, with feedback.
  marked,
}

/// A file attached to homework or to a submission.
class HomeworkFile {
  const HomeworkFile({
    required this.name,
    required this.kind,
    this.sizeBytes,
    this.path,
    this.id,
  });

  /// The server's id for a file it holds; null for a draft's local copy.
  final String? id;

  final String name;
  final HomeworkFileKind kind;
  final int? sizeBytes;

  /// Where it is on this phone - a draft's photo - or null for one that is
  /// only on the server.
  final String? path;

  Map<String, Object?> toJson() => {
    'name': name,
    'kind': kind.name,
    'sizeBytes': ?sizeBytes,
    'path': ?path,
    'id': ?id,
  };

  static HomeworkFile fromJson(Map<String, Object?> j) => HomeworkFile(
    name: j['name'] as String? ?? '',
    kind:
        HomeworkFileKind.values.asNameMap()[j['kind']] ?? HomeworkFileKind.file,
    sizeBytes: (j['sizeBytes'] as num?)?.toInt(),
    path: j['path'] as String?,
    id: j['id'] as String?,
  );
}

enum HomeworkFileKind { photo, pdf, file }

class Homework {
  const Homework({
    required this.id,
    required this.title,
    required this.subjectName,
    required this.setAt,
    required this.dueAt,
    this.kind = HomeworkKind.homework,
    this.instructions = '',
    this.setByName,
    this.sectionName,
    this.maxMarks,
    this.attachments = const [],
    this.accepts = const {SubmissionFormat.text, SubmissionFormat.photo},
  });

  final String id;
  final HomeworkKind kind;
  final String title;
  final String subjectName;
  final String instructions;
  final String? setByName;
  final String? sectionName;
  final DateTime setAt;
  final DateTime dueAt;

  /// Null for work that is checked but not scored.
  final int? maxMarks;
  final List<HomeworkFile> attachments;
  final Set<SubmissionFormat> accepts;
}

/// A pupil's hand-in, as the school holds it.
class Submission {
  const Submission({
    this.state = SubmissionState.notStarted,
    this.submittedAt,
    this.text = '',
    this.files = const [],
    this.marks,
    this.feedback,
    this.markedByName,
    this.markedAt,
  });

  final SubmissionState state;
  final DateTime? submittedAt;
  final String text;
  final List<HomeworkFile> files;
  final num? marks;
  final String? feedback;
  final String? markedByName;
  final DateTime? markedAt;
}

/// When something is due, as a pupil thinks of it.
enum Due { overdue, today, tomorrow, thisWeek, later, done }

/// One piece of homework and where this pupil is with it.
class StudentHomework {
  const StudentHomework({required this.homework, required this.submission});

  final Homework homework;
  final Submission submission;

  bool get handedIn =>
      submission.state != SubmissionState.notStarted &&
      submission.state != SubmissionState.returned;

  bool get late =>
      submission.submittedAt != null &&
      submission.submittedAt!.isAfter(homework.dueAt);

  /// Marked work's score as a share, 0 to 1; null when not scored.
  double? get score {
    final max = homework.maxMarks;
    final marks = submission.marks;
    if (submission.state != SubmissionState.marked ||
        max == null ||
        max <= 0 ||
        marks == null) {
      return null;
    }
    return (marks / max).clamp(0.0, 1.0);
  }

  Due due([DateTime? now]) {
    if (handedIn) return Due.done;
    final at = now ?? clock.now();
    if (homework.dueAt.isBefore(at)) return Due.overdue;
    final today = DateTime(at.year, at.month, at.day);
    final day = DateTime(
      homework.dueAt.year,
      homework.dueAt.month,
      homework.dueAt.day,
    );
    final days = day.difference(today).inDays;
    if (days <= 0) return Due.today;
    if (days == 1) return Due.tomorrow;
    if (days < 7) return Due.thisWeek;
    return Due.later;
  }
}

/// Homework a teacher set, with how the class is getting on.
class HomeworkSet {
  const HomeworkSet({
    required this.homework,
    required this.rosterCount,
    required this.submittedCount,
    required this.markedCount,
    this.oldestUnmarkedAt,
  });

  final Homework homework;
  final int rosterCount;
  final int submittedCount;
  final int markedCount;

  /// The longest-waiting hand-in still to mark.
  final DateTime? oldestUnmarkedAt;

  int get toMark => submittedCount - markedCount;
  int get missing => rosterCount - submittedCount;
}

/// One pupil's submission, in the teacher's marking stack.
class MarkingSubmission {
  const MarkingSubmission({
    required this.id,
    required this.homeworkId,
    required this.studentId,
    required this.studentName,
    required this.submittedAt,
    this.late = false,
    this.text = '',
    this.files = const [],
    this.marks,
    this.feedback,
    this.returned = false,
  });

  final String id;
  final String homeworkId;
  final String studentId;
  final String studentName;
  final DateTime submittedAt;
  final bool late;
  final String text;
  final List<HomeworkFile> files;
  final num? marks;
  final String? feedback;
  final bool returned;

  bool get marked => marks != null || returned;

  MarkingSubmission withMark({num? marks, String? feedback, bool? returned}) =>
      MarkingSubmission(
        id: id,
        homeworkId: homeworkId,
        studentId: studentId,
        studentName: studentName,
        submittedAt: submittedAt,
        late: late,
        text: text,
        files: files,
        marks: marks,
        feedback: feedback,
        returned: returned ?? false,
      );
}

/// What a teacher fills in to set homework.
class NewHomework {
  const NewHomework({
    required this.title,
    required this.subjectName,
    required this.sectionIds,
    required this.dueAt,
    this.subjectId,
    this.kind = HomeworkKind.homework,
    this.instructions = '',
    this.maxMarks,
    this.accepts = const {SubmissionFormat.text, SubmissionFormat.photo},
  });

  final String title;
  final HomeworkKind kind;
  final String subjectName;

  /// The subject's id on the section's campus; null when the teacher typed a
  /// name the school has no subject for (the server takes none then).
  final String? subjectId;
  final List<String> sectionIds;
  final DateTime dueAt;
  final String instructions;
  final int? maxMarks;
  final Set<SubmissionFormat> accepts;

  Map<String, Object?> toJson() => {
    'title': title,
    'kind': kind.name,
    'subjectName': subjectName,
    'subjectId': ?subjectId,
    'sectionIds': sectionIds,
    'dueAt': dueAt.toUtc().toIso8601String(),
    'instructions': instructions,
    'maxMarks': ?maxMarks,
    'accepts': [for (final f in accepts) f.name],
  };

  static NewHomework fromJson(Map<String, Object?> j) => NewHomework(
    title: j['title'] as String? ?? '',
    kind: HomeworkKind.values.asNameMap()[j['kind']] ?? HomeworkKind.homework,
    subjectName: j['subjectName'] as String? ?? '',
    subjectId: j['subjectId'] as String?,
    sectionIds: [for (final s in (j['sectionIds'] as List? ?? [])) '$s'],
    dueAt:
        DateTime.tryParse(j['dueAt'] as String? ?? '')?.toLocal() ??
        clock.now(),
    instructions: j['instructions'] as String? ?? '',
    maxMarks: (j['maxMarks'] as num?)?.toInt(),
    accepts: {
      for (final f in (j['accepts'] as List? ?? []))
        ?SubmissionFormat.values.asNameMap()['$f'],
    },
  );
}

/// What a pupil has written and attached but not handed in. Kept on the
/// phone, so it survives a closed app and no signal.
class SubmissionDraft {
  const SubmissionDraft({
    required this.homeworkId,
    required this.studentId,
    this.text = '',
    this.files = const [],
    this.savedAt,
  });

  final String homeworkId;
  final String studentId;
  final String text;
  final List<HomeworkFile> files;
  final DateTime? savedAt;

  bool get isEmpty => text.trim().isEmpty && files.isEmpty;

  SubmissionDraft copyWith({String? text, List<HomeworkFile>? files}) =>
      SubmissionDraft(
        homeworkId: homeworkId,
        studentId: studentId,
        text: text ?? this.text,
        files: files ?? this.files,
        savedAt: savedAt,
      );

  Map<String, Object?> toJson() => {
    'homeworkId': homeworkId,
    'studentId': studentId,
    'text': text,
    'files': [for (final f in files) f.toJson()],
    'savedAt': ?savedAt?.toUtc().toIso8601String(),
  };

  static SubmissionDraft? fromJson(Object? j) {
    if (j is! Map<String, Object?>) return null;
    final homeworkId = j['homeworkId'];
    final studentId = j['studentId'];
    if (homeworkId is! String || studentId is! String) return null;
    return SubmissionDraft(
      homeworkId: homeworkId,
      studentId: studentId,
      text: j['text'] as String? ?? '',
      files: [
        for (final f in (j['files'] as List? ?? []))
          if (f is Map<String, Object?>) HomeworkFile.fromJson(f),
      ],
      savedAt: DateTime.tryParse(j['savedAt'] as String? ?? '')?.toLocal(),
    );
  }
}
