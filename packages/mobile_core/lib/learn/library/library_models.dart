/// The class library and per-lesson progress as the screens see them: plain
/// values, so a test builds them without the generated client.
library;

import 'dart:typed_data';

enum LibraryKind { video, notes, questionBank, pack, checkpoint }

/// A school's review of a library item. A pupil and a parent only ever see
/// approved ones (the API filters); a teacher with write access sees their
/// pending and turned-down uploads too.
enum ReviewState { pending, approved, rejected }

class LibraryItem {
  const LibraryItem({
    required this.id,
    required this.kind,
    required this.title,
    required this.createdAt,
    this.description,
    this.classId,
    this.subjectId,
    this.authorName,
    this.language = 'en',
    this.durationSeconds,
    this.hasMedia = false,
    this.reviewState = ReviewState.approved,
    this.fromAi = false,
    this.premium = false,
  });

  final String id;
  final LibraryKind kind;
  final String title;
  final String? description;
  final String? classId;
  final String? subjectId;
  final String? authorName;
  final String language;
  final int? durationSeconds;
  final bool hasMedia;
  final ReviewState reviewState;

  /// The model's auto-notes - shown with an "AI" mark, and only once a
  /// named person approved them.
  final bool fromAi;

  /// Part of a paid course: playing it needs a seat.
  final bool premium;
  final DateTime createdAt;

  /// Something a person reads rather than watches: what can be downloaded
  /// and opened offline.
  bool get readable =>
      hasMedia && (kind == LibraryKind.notes || kind == LibraryKind.pack);
}

class LibraryDetail {
  const LibraryDetail({
    required this.item,
    this.reviewedByName,
    this.reviewNote,
    this.cueCount = 0,
    this.usedInCourses = 0,
  });

  final LibraryItem item;
  final String? reviewedByName;

  /// Why it was turned down, for the teacher who uploaded it.
  final String? reviewNote;

  /// Lines of transcript: "Search inside this lesson" when above zero.
  final int cueCount;
  final int usedInCourses;
}

class LibraryPage {
  const LibraryPage({required this.items, required this.total});

  final List<LibraryItem> items;

  /// Everything that matched, across pages.
  final int total;
}

/// What the library screen asks the server for. Equal requests share one
/// fetch (it keys a provider family).
class LibraryRequest {
  const LibraryRequest({this.text = '', this.kind});

  final String text;
  final LibraryKind? kind;

  @override
  bool operator ==(Object other) =>
      other is LibraryRequest && other.text == text && other.kind == kind;

  @override
  int get hashCode => Object.hash(text, kind);
}

class TranscriptLine {
  const TranscriptLine({
    required this.startsAtMs,
    required this.body,
    this.speaker,
  });

  final int startsAtMs;
  final String body;
  final String? speaker;
}

class Transcript {
  const Transcript({required this.lines, required this.totalLines});

  final List<TranscriptLine> lines;

  /// The whole transcript's length whatever matched: "nothing matches" and
  /// "no transcript" are different things to say.
  final int totalLines;
}

/// The bytes behind a library item, fetched through a playback grant.
class MediaFile {
  const MediaFile({required this.bytes, required this.contentType});

  final Uint8List bytes;
  final String contentType;

  bool get isPdf => contentType == 'application/pdf';
}

/// A pupil's own student record (`GET /v1/me/student`).
class StudentRecord {
  const StudentRecord({
    required this.id,
    required this.fullName,
    this.className,
    this.sectionName,
  });

  final String id;
  final String fullName;
  final String? className;
  final String? sectionName;
}

/// One lesson of a course for one child (S3-API-15's per-lesson route).
class LessonStep {
  const LessonStep({
    required this.contentItemId,
    required this.position,
    required this.title,
    required this.kind,
    required this.open,
    this.durationSeconds,
    this.isRequired = true,
    this.completed = false,
    this.started = false,
    this.furthestMs = 0,
    this.watchedMs = 0,
    this.scorePercent,
    this.attempts = 0,
  });

  final String contentItemId;
  final int position;
  final String title;
  final LibraryKind kind;
  final int? durationSeconds;
  final bool isRequired;

  /// False for a lesson locked until the one before it is complete.
  final bool open;
  final bool completed;

  /// Whether anything was recorded at all.
  final bool started;
  final int furthestMs;
  final int watchedMs;

  /// A checkpoint's best score.
  final int? scorePercent;
  final int attempts;

  /// How far through, 0 to 1: finished is 1, a video is its furthest point.
  double get share {
    if (completed) return 1;
    final total = (durationSeconds ?? 0) * 1000;
    if (total <= 0) return started ? 0.5 : 0;
    return (furthestMs / total).clamp(0.0, 1.0);
  }
}
