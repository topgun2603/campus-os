import 'dart:typed_data';

import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api.dart';
import '../learn_failure.dart';
import '../learn_models.dart';
import 'library_models.dart';

/// The class library (S3-API-02), the per-lesson progress route (S3-API-15)
/// and the pupil's own record, behind an interface a test can fake. Every
/// method throws [LearnFailure] and nothing else.
abstract interface class LibraryGateway {
  /// One page of the library, newest first: approved items for a reader,
  /// everything for an author.
  Future<LibraryPage> library({
    String text = '',
    LibraryKind? kind,
    int page = 1,
  });

  Future<LibraryDetail> item(String id);

  /// The transcript, whole or searched.
  Future<Transcript> transcript(String id, {String? query});

  /// The media itself, through a short-lived playback grant - for a reader
  /// that keeps it on the phone.
  Future<MediaFile> media(String id);

  /// The school's subjects, by name (two campuses' "Maths" are one filter).
  Future<List<NamedFilter>> subjects();

  /// The signed-in pupil's own student record; null for anybody else.
  Future<StudentRecord?> me();

  /// Every lesson of [courseId] for [studentId], in order, with what was
  /// recorded.
  Future<List<LessonStep>> lessons(String courseId, String studentId);
}

class ApiLibraryGateway implements LibraryGateway {
  ApiLibraryGateway(this.client);

  final api.AiSchoolApi client;

  api.LearningApi get _learning => client.getLearningApi();

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw LearnFailure.of(error);
    }
  }

  static T _body<T>(T? data) =>
      data ?? (throw const LearnFailure(LearnFailureKind.server));

  /// The page size asked for: a school's library for one person's classes
  /// is a few hundred items at most, and the subject chips filter on the
  /// phone over what came back.
  static const pageSize = 100;

  @override
  Future<LibraryPage> library({
    String text = '',
    LibraryKind? kind,
    int page = 1,
  }) => _guard(() async {
    final q = text.trim();
    final r = _body(
      (await _learning.listLibrary(
        q: q.isEmpty ? null : q,
        kind: kind == null ? null : _wireKind(kind),
        page: page,
        pageSize: pageSize,
      )).data,
    );
    return LibraryPage(
      items: [for (final c in r.items) _summary(c)],
      total: r.total.toInt(),
    );
  });

  static api.ListLibraryKindParameter _wireKind(LibraryKind kind) =>
      switch (kind) {
        LibraryKind.video => api.ListLibraryKindParameter.video,
        LibraryKind.notes => api.ListLibraryKindParameter.notes,
        LibraryKind.questionBank => api.ListLibraryKindParameter.questionBank,
        LibraryKind.pack => api.ListLibraryKindParameter.pack,
        LibraryKind.checkpoint => api.ListLibraryKindParameter.checkpoint,
      };

  static LibraryKind _kind(api.ListLibraryKindParameter kind) => switch (kind) {
    api.ListLibraryKindParameter.video => LibraryKind.video,
    api.ListLibraryKindParameter.notes => LibraryKind.notes,
    api.ListLibraryKindParameter.questionBank => LibraryKind.questionBank,
    api.ListLibraryKindParameter.pack => LibraryKind.pack,
    _ => LibraryKind.checkpoint,
  };

  static ReviewState _review(api.ListLibraryReviewStateParameter s) =>
      switch (s) {
        api.ListLibraryReviewStateParameter.pending => ReviewState.pending,
        api.ListLibraryReviewStateParameter.rejected => ReviewState.rejected,
        _ => ReviewState.approved,
      };

  static LibraryItem _summary(api.ContentSummary c) => LibraryItem(
    id: c.id,
    kind: _kind(c.kind),
    title: c.title,
    description: c.description,
    classId: c.classId,
    subjectId: c.subjectId,
    authorName: c.authorName,
    language: c.language,
    durationSeconds: c.durationSeconds?.toInt(),
    hasMedia: c.hasMedia,
    reviewState: _review(c.schoolReviewState),
    fromAi: c.origin == api.ContentDetailOrigin.ai,
    premium: c.visibility == api.ListLibraryVisibilityParameter.premium,
    createdAt: DateTime.tryParse(c.createdAt) ?? DateTime(2000),
  );

  @override
  Future<LibraryDetail> item(String id) => _guard(() async {
    final c = _body((await _learning.getContentItem(id: id)).data);
    return LibraryDetail(
      item: LibraryItem(
        id: c.id,
        kind: _kind(c.kind),
        title: c.title,
        description: c.description,
        classId: c.classId,
        subjectId: c.subjectId,
        authorName: c.authorName,
        language: c.language,
        durationSeconds: c.durationSeconds?.toInt(),
        hasMedia: c.hasMedia,
        reviewState: _review(c.schoolReviewState),
        fromAi: c.origin == api.ContentDetailOrigin.ai,
        premium: c.visibility == api.ListLibraryVisibilityParameter.premium,
        createdAt: DateTime.tryParse(c.createdAt) ?? DateTime(2000),
      ),
      reviewedByName: c.reviewedByName,
      reviewNote: c.reviewNote,
      cueCount: c.cueCount.toInt(),
      usedInCourses: c.usedInCourses.toInt(),
    );
  });

  @override
  Future<Transcript> transcript(String id, {String? query}) => _guard(() async {
    final q = query?.trim();
    final t = _body(
      (await _learning.getLessonTranscript(
        id: id,
        q: q == null || q.isEmpty ? null : q,
      )).data,
    );
    return Transcript(
      lines: [
        for (final c in t.cues)
          TranscriptLine(
            startsAtMs: c.startsAtMs.toInt(),
            body: c.body,
            speaker: c.speaker,
          ),
      ],
      totalLines: t.totalCues.toInt(),
    );
  });

  @override
  Future<MediaFile> media(String id) => _guard(() async {
    final grant = _body((await _learning.getPlaybackGrant(id: id)).data);
    // The grant's link is relative to the API (PlaybackGrant.url) and signed
    // on its own; the client's Dio resolves it against the same host.
    final response = await client.dio.get<List<int>>(
      grant.url,
      options: Options(responseType: ResponseType.bytes),
    );
    return MediaFile(
      bytes: Uint8List.fromList(_body(response.data)),
      contentType: grant.contentType,
    );
  });

  @override
  Future<List<NamedFilter>> subjects() => _guard(() async {
    final year = _body((await client.getAcademicApi().getAcademicYear()).data);
    final ids = <String, Set<String>>{};
    final order = <String, num>{};
    for (final s in year.subjects.where((s) => s.active)) {
      (ids[s.name] ??= {}).add(s.id);
      final at = order[s.name];
      if (at == null || s.ordinal < at) order[s.name] = s.ordinal;
    }
    final names = ids.keys.toList()
      ..sort((a, b) {
        final byOrder = order[a]!.compareTo(order[b]!);
        return byOrder != 0 ? byOrder : a.compareTo(b);
      });
    return [for (final n in names) NamedFilter(name: n, ids: ids[n]!)];
  });

  @override
  Future<StudentRecord?> me() async {
    try {
      final r = _body((await client.getMeApi().getMyStudentRecord()).data);
      return StudentRecord(
        id: r.id,
        fullName: r.fullName,
        className: r.className,
        sectionName: r.sectionName,
      );
    } on Object catch (error) {
      final failure = LearnFailure.of(error);
      // 404 is the API's "this login is not a pupil's own", which is a fact
      // about the person rather than a failure.
      if (failure.kind == LearnFailureKind.notFound) return null;
      throw failure;
    }
  }

  @override
  Future<List<LessonStep>> lessons(String courseId, String studentId) =>
      _guard(() async {
        final r = _body(
          (await _learning.getStudentCourseProgress(
            id: courseId,
            studentId: studentId,
          )).data,
        );
        return [
          for (final l
              in r.lessons.toList()
                ..sort((a, b) => a.position.compareTo(b.position)))
            LessonStep(
              contentItemId: l.contentItemId,
              position: l.position.toInt(),
              title: l.title,
              kind: _kind(l.kind),
              durationSeconds: l.durationSeconds?.toInt(),
              isRequired: l.isRequired,
              open: l.open,
              started: l.progress != null,
              completed: l.progress?.completedAt != null,
              furthestMs: l.progress?.furthestPositionMs.toInt() ?? 0,
              watchedMs: l.progress?.watchedMs.toInt() ?? 0,
              scorePercent: l.progress?.scorePercent?.toInt(),
              attempts: l.progress?.attempts.toInt() ?? 0,
            ),
        ];
      });
}

final libraryGatewayProvider = Provider<LibraryGateway>(
  (ref) => ApiLibraryGateway(ref.watch(apiProvider)),
);
