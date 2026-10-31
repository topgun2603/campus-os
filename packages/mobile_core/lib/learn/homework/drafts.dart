import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../learn_files.dart';
import 'attachment_picker.dart';
import 'homework_models.dart';

/// Which draft: one pupil, one piece of homework.
typedef DraftKey = ({String studentId, String homeworkId});

/// A pupil's unfinished hand-in, kept on the phone as they write it.
///
/// Every change is written to the learning folder at once (a sentence typed
/// on a bus that loses signal is not lost when the app is swiped away), and
/// a photo is copied in when it is picked - the picker's own copy lives in a
/// cache the phone may empty. Handing in deletes the draft; the outbox holds
/// what was handed in until it is sent.
class DraftController extends AsyncNotifier<SubmissionDraft> {
  DraftController(this.key);

  final DraftKey key;

  LearnFiles get _files => ref.read(learnFilesProvider);

  String get _name => fileOf(key);

  /// Where [key]'s draft is kept in the learning folder.
  static String fileOf(DraftKey key) =>
      'drafts/${_safe(key.studentId)}_${_safe(key.homeworkId)}.json';

  /// Writes [draft] straight to [files] - for a screen closing with words
  /// typed since the last save, when the provider may already be gone.
  static Future<void> persist(LearnFiles files, SubmissionDraft draft) {
    final name = fileOf((
      studentId: draft.studentId,
      homeworkId: draft.homeworkId,
    ));
    if (draft.isEmpty) return files.delete(name);
    return files.writeJson(name, draft.toJson());
  }

  static String _safe(String s) => s.replaceAll(RegExp(r'[^A-Za-z0-9-]'), '');

  @override
  Future<SubmissionDraft> build() async {
    final saved = SubmissionDraft.fromJson(
      await ref.watch(learnFilesProvider).readJson(_name),
    );
    return saved ??
        SubmissionDraft(homeworkId: key.homeworkId, studentId: key.studentId);
  }

  Future<SubmissionDraft> _current() async => state.value ?? await future;

  Future<void> _save(SubmissionDraft draft) async {
    final stamped = SubmissionDraft(
      homeworkId: draft.homeworkId,
      studentId: draft.studentId,
      text: draft.text,
      files: draft.files,
      savedAt: clock.now(),
    );
    state = AsyncData(stamped);
    await persist(_files, stamped);
  }

  Future<void> setText(String text) async =>
      _save((await _current()).copyWith(text: text));

  /// Copies [picked] into the learning folder and adds it.
  Future<void> attach(PickedAttachment picked) async {
    final draft = await _current();
    final stamp = clock.now().millisecondsSinceEpoch;
    final name =
        'drafts/files/${_safe(key.studentId)}_${_safe(key.homeworkId)}_${stamp}_${_safeName(picked.name)}';
    final path = await _files.writeBytes(name, picked.bytes);
    await _save(
      draft.copyWith(
        files: [
          ...draft.files,
          HomeworkFile(
            name: picked.name,
            kind: picked.kind,
            sizeBytes: picked.bytes.length,
            path: path,
          ),
        ],
      ),
    );
  }

  static String _safeName(String s) =>
      s.replaceAll(RegExp(r'[^A-Za-z0-9._-]'), '_');

  Future<void> detach(HomeworkFile file) async {
    final draft = await _current();
    await _deleteCopy(file);
    await _save(
      draft.copyWith(
        files: [
          for (final f in draft.files)
            if (f.path != file.path || f.name != file.name) f,
        ],
      ),
    );
  }

  /// After handing in: the words are in the outbox now. The photos stay on
  /// disk until sign-out, because the queued hand-in names them.
  Future<void> clear() async {
    state = AsyncData(
      SubmissionDraft(homeworkId: key.homeworkId, studentId: key.studentId),
    );
    await _files.delete(_name);
  }

  Future<void> _deleteCopy(HomeworkFile file) async {
    final path = file.path;
    if (path == null) return;
    final marker = path.lastIndexOf('drafts/files/');
    final alt = path.lastIndexOf(r'drafts\files\');
    final at = marker >= 0 ? marker : alt;
    if (at < 0) return;
    try {
      await _files.delete(path.substring(at).replaceAll(r'\', '/'));
    } on Object {
      // A copy that would not delete goes at sign-out.
    }
  }
}

final draftProvider = AsyncNotifierProvider.autoDispose
    .family<DraftController, SubmissionDraft, DraftKey>(DraftController.new);
