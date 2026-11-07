import 'dart:io';

import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:built_collection/built_collection.dart';
import 'package:dio/dio.dart';

import '../learn_failure.dart';
import 'homework_gateway.dart';
import 'homework_models.dart';

/// Homework over the generated client (S3-API-35; the contract is
/// services/api/src/learning/HOMEWORK.md). Every method throws
/// [LearnFailure].
class ApiHomeworkGateway implements HomeworkGateway {
  ApiHomeworkGateway(this.client);

  final api.CampusOsApi client;

  api.HomeworkApi get _api => client.getHomeworkApi();

  /// Local file path to the id the server gave it, so a hand-in retried
  /// after a failure further on does not upload its photos again.
  final _uploaded = <String, String>{};

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw LearnFailure.of(error);
    }
  }

  static T _body<T>(T? data) =>
      data ?? (throw const LearnFailure(LearnFailureKind.server));

  static DateTime _time(String iso) =>
      DateTime.tryParse(iso)?.toLocal() ??
      DateTime.fromMillisecondsSinceEpoch(0);

  static HomeworkFile fileOf(api.HomeworkFileInfo f) => HomeworkFile(
    id: f.id,
    name: f.name,
    kind: f.kind.name == 'pdf' ? HomeworkFileKind.pdf : HomeworkFileKind.photo,
    sizeBytes: f.sizeBytes.toInt(),
  );

  static Homework homeworkOf(api.HomeworkDetail h) => Homework(
    id: h.id,
    kind: h.kind.name == 'assignment'
        ? HomeworkKind.assignment
        : HomeworkKind.homework,
    title: h.title,
    subjectName: h.subjectName ?? '',
    instructions: h.instructions,
    setByName: h.setByName,
    sectionName: h.sectionName,
    setAt: _time(h.setAt),
    dueAt: _time(h.dueAt),
    maxMarks: h.maxMarks?.toInt(),
    attachments: [for (final f in h.attachments) fileOf(f)],
    accepts: {
      for (final a in h.accepts) ?SubmissionFormat.values.asNameMap()[a.name],
    },
  );

  static StudentHomework studentOf(api.HomeworkForStudent r) {
    final s = r.submission;
    return StudentHomework(
      homework: homeworkOf(r.homework),
      submission: Submission(
        state: switch (s.state.name) {
          'submitted' => SubmissionState.submitted,
          'returned' => SubmissionState.returned,
          'marked' => SubmissionState.marked,
          // "missing" is "not started" once due has passed, which
          // StudentHomework.due already works out from dueAt.
          _ => SubmissionState.notStarted,
        },
        submittedAt: s.submittedAt == null ? null : _time(s.submittedAt!),
        text: s.text,
        files: [for (final f in s.files) fileOf(f)],
        marks: s.marks,
        feedback: s.feedback,
        markedByName: s.markedByName,
        markedAt: s.markedAt == null ? null : _time(s.markedAt!),
      ),
    );
  }

  static MarkingSubmission markingOf(api.HomeworkMarkingEntry e) =>
      MarkingSubmission(
        id: e.id,
        homeworkId: e.homeworkId,
        studentId: e.studentId,
        studentName: e.studentName,
        submittedAt: _time(e.submittedAt),
        late: e.late_,
        text: e.text,
        files: [for (final f in e.files) fileOf(f)],
        marks: e.marks,
        feedback: e.feedback,
        returned: e.returned,
      );

  @override
  Future<List<StudentHomework>> forStudent(String studentId) =>
      _guard(() async {
        final rows = _body(
          (await _api.listHomeworkForStudent(studentId: studentId)).data,
        );
        return [for (final r in rows) studentOf(r)];
      });

  /// Uploads a draft's local file, once, and names it for the hand-in.
  Future<String> _upload(HomeworkFile f) async {
    final path = f.path;
    if (path == null) {
      final id = f.id;
      if (id != null) return id;
      throw const LearnFailure(LearnFailureKind.server);
    }
    final known = _uploaded[path];
    if (known != null) return known;
    final bytes = await File(path).readAsBytes();
    final result = _body(
      (await _api.uploadHomeworkFile(
        file: MultipartFile.fromBytes(bytes, filename: f.name),
      )).data,
    );
    return _uploaded[path] = result.uploadId;
  }

  @override
  Future<void> submit({
    required String studentId,
    required String homeworkId,
    required String text,
    required List<HomeworkFile> files,
    required String clientTs,
    required String idempotencyKey,
  }) => _guard(() async {
    final ids = <String>[for (final f in files) await _upload(f)];
    await _api.handInHomework(
      homeworkId: homeworkId,
      handInHomework: api.HandInHomework(
        (b) => b
          ..studentId = studentId
          ..text = text.trim().isEmpty ? null : text
          ..files = ListBuilder([
            for (final id in ids) api.HomeworkFileRef((r) => r.uploadId = id),
          ])
          ..clientTs = clientTs
          ..idempotencyKey = idempotencyKey,
      ),
    );
  });

  @override
  Future<List<HomeworkSet>> forTeacher() => _guard(() async {
    final rows = _body((await _api.listMyHomework()).data);
    return [
      for (final r in rows)
        HomeworkSet(
          homework: homeworkOf(r.homework),
          rosterCount: r.rosterCount.toInt(),
          submittedCount: r.submittedCount.toInt(),
          markedCount: r.markedCount.toInt(),
          oldestUnmarkedAt: r.oldestUnmarkedAt == null
              ? null
              : _time(r.oldestUnmarkedAt!),
        ),
    ];
  });

  @override
  Future<List<MarkingSubmission>> submissions(String homeworkId) =>
      _guard(() async {
        final rows = _body(
          (await _api.listHomeworkSubmissions(homeworkId: homeworkId)).data,
        );
        return [for (final r in rows) markingOf(r)];
      });

  @override
  Future<void> mark({
    required String submissionId,
    num? marks,
    String? feedback,
    bool returnForRedo = false,
    required String clientTs,
    required String idempotencyKey,
  }) => _guard(() async {
    await _api.markHomework(
      submissionId: submissionId,
      markHomework: api.MarkHomework(
        (b) => b
          ..marks = returnForRedo ? null : marks
          ..feedback = feedback
          ..returnForRedo = returnForRedo
          ..clientTs = clientTs
          ..idempotencyKey = idempotencyKey,
      ),
    );
  });

  @override
  Future<void> create(
    NewHomework homework, {
    required String clientTs,
    required String idempotencyKey,
  }) => _guard(() async {
    await _api.setHomework(
      setHomework: api.SetHomework(
        (b) => b
          ..title = homework.title
          ..kind = homework.kind == HomeworkKind.assignment
              ? api.SetHomeworkKind.assignment
              : api.SetHomeworkKind.homework
          ..subjectId = homework.subjectId
          ..sectionIds = SetBuilder(homework.sectionIds)
          ..dueAt = homework.dueAt.toUtc().toIso8601String()
          ..instructions = homework.instructions.isEmpty
              ? null
              : homework.instructions
          ..maxMarks = homework.maxMarks
          ..accepts = SetBuilder([
            for (final f in homework.accepts)
              api.HomeworkDetailAcceptsInner.valueOf(f.name),
          ])
          ..clientTs = clientTs
          ..idempotencyKey = idempotencyKey,
      ),
    );
  });
}
