import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../sync/local_first.dart';
import '../../sync/outbox_handlers.dart';
import '../../sync/outbox_providers.dart';
import '../learn_files.dart';
import '../learn_models.dart';
import 'library_gateway.dart';
import 'library_mirror.dart';
import 'library_models.dart';

/// One page of the library for a request, from the phone's own copy of the
/// content-items feed (S3-MOB-27). autoDispose with no automatic retry: the
/// screen says what went wrong and offers "Try again".
final libraryProvider = StreamProvider.autoDispose
    .family<LibraryPage, LibraryRequest>(
      (ref, r) => ref.watch(librarySourceProvider).page(r),
      retry: (_, _) => null,
    );

/// How current the library on this phone is, for the "last updated" line.
final libraryFeedProvider = Provider.autoDispose<FeedCondition>(
  (ref) => ref.watch(feedConditionProvider(contentItemsFeed)),
);

/// The school's subjects. They decorate the library rather than gate it: a
/// person who may not read the year's structure still gets the library,
/// without the chips.
final librarySubjectsProvider = FutureProvider.autoDispose<List<NamedFilter>>((
  ref,
) async {
  try {
    return await ref.watch(libraryGatewayProvider).subjects();
  } on Object {
    return const [];
  }
}, retry: (_, _) => null);

final libraryItemProvider = FutureProvider.autoDispose
    .family<LibraryDetail, String>(
      (ref, id) => ref.watch(libraryGatewayProvider).item(id),
      retry: (_, _) => null,
    );

typedef TranscriptRequest = ({String id, String query});

final transcriptProvider = FutureProvider.autoDispose
    .family<Transcript, TranscriptRequest>(
      (ref, r) =>
          ref.watch(libraryGatewayProvider).transcript(r.id, query: r.query),
      retry: (_, _) => null,
    );

typedef LessonsRequest = ({String courseId, String studentId});

/// One child's lessons on one course, in order (S3-API-15): the shape of the
/// course as the API last said, the progress on each from the phone's own
/// copy of the content-progress feed (S3-MOB-27).
final lessonStepsProvider = StreamProvider.autoDispose
    .family<List<LessonStep>, LessonsRequest>(
      (ref, r) =>
          ref.watch(librarySourceProvider).lessons(r.courseId, r.studentId),
      retry: (_, _) => null,
    );

/// How current the progress on this phone is.
final lessonsFeedProvider = Provider.autoDispose<FeedCondition>(
  (ref) => ref.watch(feedConditionProvider(contentProgressFeed)),
);

/// What this phone recorded of a library item for a child: the lesson
/// tally the player keeps (S3-MOB-12), whether or not the server has it yet.
final localTallyProvider = FutureProvider.autoDispose
    .family<
      ({int furthestMs, bool completed})?,
      ({String studentId, String itemId})
    >((ref, r) async {
      final outbox = ref.watch(outboxProvider);
      if (outbox == null) return null;
      final row = await outbox.db.tallyOf(r.studentId, r.itemId);
      return row == null
          ? null
          : (furthestMs: row.furthestPositionMs, completed: row.completed);
    });

// ------------------------------------------------------------- downloads

/// A library item kept on the phone for reading offline.
class DownloadedItem {
  const DownloadedItem({
    required this.id,
    required this.title,
    required this.contentType,
    required this.sizeBytes,
    required this.savedAt,
    required this.file,
  });

  final String id;
  final String title;
  final String contentType;
  final int sizeBytes;
  final DateTime savedAt;

  /// Its name in the learning folder.
  final String file;

  Map<String, Object?> toJson() => {
    'id': id,
    'title': title,
    'contentType': contentType,
    'sizeBytes': sizeBytes,
    'savedAt': savedAt.toUtc().toIso8601String(),
    'file': file,
  };

  static DownloadedItem? fromJson(Object? j) {
    if (j is! Map) return null;
    final id = j['id'];
    final file = j['file'];
    if (id is! String || file is! String) return null;
    return DownloadedItem(
      id: id,
      title: j['title'] as String? ?? '',
      contentType: j['contentType'] as String? ?? '',
      sizeBytes: (j['sizeBytes'] as num?)?.toInt() ?? 0,
      savedAt: DateTime.tryParse('${j['savedAt']}')?.toLocal() ?? clock.now(),
      file: file,
    );
  }
}

/// The reading this person saved, by item id: an index in
/// `downloads.json` and the bytes in `downloads/<id>`. On the phone until
/// removed, or until sign-out.
class DownloadsController extends AsyncNotifier<Map<String, DownloadedItem>> {
  static const _index = 'downloads.json';

  @override
  Future<Map<String, DownloadedItem>> build() async {
    final j = await ref.watch(learnFilesProvider).readJson(_index);
    final items = [
      for (final e in (j is List ? j : const [])) ?DownloadedItem.fromJson(e),
    ];
    return {for (final d in items) d.id: d};
  }

  Future<void> _write(Map<String, DownloadedItem> all) async {
    state = AsyncData(all);
    await ref.read(learnFilesProvider).writeJson(_index, [
      for (final d in all.values) d.toJson(),
    ]);
  }

  /// Fetches [item]'s media and keeps it. Throws `LearnFailure` when it
  /// could not be fetched; nothing is kept then.
  Future<DownloadedItem> download(LibraryItem item) async {
    final media = await ref.read(libraryGatewayProvider).media(item.id);
    final ext = media.isPdf ? 'pdf' : 'bin';
    final file = 'downloads/${item.id}.$ext';
    await ref.read(learnFilesProvider).writeBytes(file, media.bytes);
    final saved = DownloadedItem(
      id: item.id,
      title: item.title,
      contentType: media.contentType,
      sizeBytes: media.bytes.length,
      savedAt: clock.now(),
      file: file,
    );
    await _write({...(state.value ?? await future), item.id: saved});
    return saved;
  }

  Future<void> remove(String id) async {
    final all = {...(state.value ?? await future)};
    final gone = all.remove(id);
    if (gone != null) await ref.read(learnFilesProvider).delete(gone.file);
    await _write(all);
  }
}

final downloadsProvider =
    AsyncNotifierProvider<DownloadsController, Map<String, DownloadedItem>>(
      DownloadsController.new,
    );
