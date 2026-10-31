import 'dart:async';

import 'package:drift/drift.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../sync/local_database.dart';
import '../../sync/local_first.dart';
import '../../sync/sync_providers.dart';
import '../learn_failure.dart';
import 'library_gateway.dart';
import 'library_models.dart';

/// Where the library and the lesson-by-lesson progress come from (S3-MOB-27):
/// the phone's own copy of the content-items and content-progress feeds,
/// dressed with what the API last said. A seam so a widget test can hand them
/// in without a database.
abstract interface class LibrarySource {
  /// The library for [request], filtered on the phone.
  Stream<LibraryPage> page(LibraryRequest request);

  /// One child's lessons on one course, in order.
  Stream<List<LessonStep>> lessons(String courseId, String studentId);
}

class MirrorLibrarySource implements LibrarySource {
  MirrorLibrarySource(this.ref);

  final Ref ref;

  static LearnFailure _miss(MirrorMiss miss) => LearnFailure(switch (miss) {
    MirrorMiss.denied => LearnFailureKind.forbidden,
    MirrorMiss.offline => LearnFailureKind.offline,
    MirrorMiss.failed => LearnFailureKind.server,
  });

  // ------------------------------------------------------------ library

  /// Who wrote each item: the feed does not carry it. Optional.
  static const authorsKey = 'library.authors';

  @override
  Stream<LibraryPage> page(LibraryRequest request) {
    final db = ref.watch(localDatabaseProvider);
    if (db == null) return const Stream.empty();
    final offline = ref.watch(syncControllerProvider.select((s) => s.offline));
    unawaited(_dressAuthors(db));
    final text = request.text.trim().toLowerCase();
    return watchMirror<LibraryPage, _LibraryRead>(
      db,
      feeds: const [contentItemsFeed],
      offline: offline,
      tables: [db.contentItems, db.readCaches],
      read: () async {
        final rows =
            await (db.select(db.contentItems)..orderBy([
                  (c) => OrderingTerm(
                    expression: c.updatedAt,
                    mode: OrderingMode.desc,
                  ),
                ]))
                .get();
        final cached = (await db.readCached(authorsKey))?.json;
        return _LibraryRead(rows, cached is Map ? cached : const {});
      },
      // "Nothing matched" is an answer, "nothing held yet" is not.
      isEmpty: (r) => r.rows.isEmpty,
      miss: _miss,
      build: (r, _) {
        final items = [
          for (final row in r.rows)
            if ((request.kind == null || _kind(row.kind) == request.kind) &&
                (text.isEmpty ||
                    row.title.toLowerCase().contains(text) ||
                    (row.description ?? '').toLowerCase().contains(text)))
              _item(row, r.authors[row.id] as String?),
        ];
        return LibraryPage(items: items, total: items.length);
      },
    );
  }

  static LibraryKind _kind(String wire) => switch (wire) {
    'video' => LibraryKind.video,
    'notes' => LibraryKind.notes,
    'question_bank' || 'questionBank' => LibraryKind.questionBank,
    'pack' => LibraryKind.pack,
    _ => LibraryKind.checkpoint,
  };

  static LibraryItem _item(LocalContentItem c, String? author) => LibraryItem(
    id: c.id,
    kind: _kind(c.kind),
    title: c.title,
    description: c.description,
    classId: c.classId,
    subjectId: c.subjectId,
    authorName: author,
    language: c.language,
    durationSeconds: c.durationSeconds,
    reviewState: switch (c.reviewState) {
      'pending' => ReviewState.pending,
      'rejected' => ReviewState.rejected,
      _ => ReviewState.approved,
    },
    fromAi: c.origin == 'ai',
    premium: c.visibility == 'premium',
    createdAt: DateTime.tryParse(c.updatedAt) ?? DateTime(2000),
  );

  Future<void> _dressAuthors(LocalDatabase db) async {
    try {
      final page = await ref.read(libraryGatewayProvider).library();
      await db.writeCached(authorsKey, {
        for (final i in page.items)
          if (i.authorName != null) i.id: i.authorName,
      });
    } on Object {
      // Optional dressing: the mirror stands without it.
    }
  }

  // ------------------------------------------------------------ lessons

  /// The shape of a course for one child (the order, the titles, what is
  /// locked), from the last time the API answered. The progress on each
  /// lesson is the mirror's.
  static String lessonsKey(String courseId, String studentId) =>
      'learn.lessons.$courseId.$studentId';

  @override
  Stream<List<LessonStep>> lessons(String courseId, String studentId) {
    final db = ref.watch(localDatabaseProvider);
    if (db == null) return const Stream.empty();
    final offline = ref.watch(syncControllerProvider.select((s) => s.offline));
    final key = lessonsKey(courseId, studentId);
    final tried = _dressLessons(db, key, courseId, studentId);
    return watchMirror<List<LessonStep>, _LessonsRead>(
      db,
      feeds: const [contentProgressFeed],
      offline: offline,
      tables: [db.contentProgressRows, db.readCaches],
      read: () async {
        final progress = await (db.select(
          db.contentProgressRows,
        )..where((p) => p.studentId.equals(studentId))).get();
        final cached = (await db.readCached(key))?.json;
        return _LessonsRead(
          [
            if (cached is List)
              for (final s in cached)
                if (s is Map) s,
          ],
          {for (final p in progress) p.contentItemId: p},
        );
      },
      // Without the shape of the course there is nothing to draw, however
      // current the progress is.
      isEmpty: (r) => r.steps.isEmpty,
      miss: _miss,
      build: (r, feed) async {
        if (r.steps.isEmpty) {
          final failure = await tried;
          if (failure != null) throw failure;
          return null;
        }
        return [for (final s in r.steps) _step(s, r.progress, feed.settled)];
      },
    );
  }

  /// A step as the mirror knows it. While the progress feed is settled the
  /// mirror is the whole truth, so a lesson it holds nothing for is not
  /// started - even if the API once said it was: that row was pruned or taken
  /// out of reach. Before then, the API's last word fills the gap.
  static LessonStep _step(
    Map<Object?, Object?> s,
    Map<String, LocalContentProgress> progress,
    bool settled,
  ) {
    final id = s['contentItemId'] as String;
    final p = progress[id];
    final lastSaid = settled || p != null;
    return LessonStep(
      contentItemId: id,
      position: (s['position'] as num).toInt(),
      title: s['title'] as String,
      kind: _kind(s['kind'] as String),
      durationSeconds: (s['durationSeconds'] as num?)?.toInt(),
      isRequired: s['isRequired'] != false,
      open: s['open'] != false,
      started: p != null || (!lastSaid && s['started'] == true),
      completed: p != null
          ? p.completedAt != null
          : (!lastSaid && s['completed'] == true),
      furthestMs:
          p?.furthestPositionMs ??
          (lastSaid ? 0 : (s['furthestMs'] as num?)?.toInt() ?? 0),
      watchedMs:
          p?.watchedMs ??
          (lastSaid ? 0 : (s['watchedMs'] as num?)?.toInt() ?? 0),
      scorePercent: p != null
          ? p.scorePercent
          : (lastSaid ? null : (s['scorePercent'] as num?)?.toInt()),
      attempts:
          p?.attempts ?? (lastSaid ? 0 : (s['attempts'] as num?)?.toInt() ?? 0),
    );
  }

  Future<LearnFailure?> _dressLessons(
    LocalDatabase db,
    String key,
    String courseId,
    String studentId,
  ) async {
    try {
      final steps = await ref
          .read(libraryGatewayProvider)
          .lessons(courseId, studentId);
      await db.writeCached(key, [
        for (final s in steps)
          {
            'contentItemId': s.contentItemId,
            'position': s.position,
            'title': s.title,
            'kind': switch (s.kind) {
              LibraryKind.questionBank => 'question_bank',
              final k => k.name,
            },
            'durationSeconds': s.durationSeconds,
            'isRequired': s.isRequired,
            'open': s.open,
            'started': s.started,
            'completed': s.completed,
            'furthestMs': s.furthestMs,
            'watchedMs': s.watchedMs,
            'scorePercent': s.scorePercent,
            'attempts': s.attempts,
          },
      ]);
      return null;
    } on Object catch (error) {
      return LearnFailure.of(error);
    }
  }
}

class _LibraryRead {
  const _LibraryRead(this.rows, this.authors);

  final List<LocalContentItem> rows;
  final Map<Object?, Object?> authors;
}

class _LessonsRead {
  const _LessonsRead(this.steps, this.progress);

  final List<Map<Object?, Object?>> steps;
  final Map<String, LocalContentProgress> progress;
}

final librarySourceProvider = Provider.autoDispose<LibrarySource>(
  MirrorLibrarySource.new,
);
