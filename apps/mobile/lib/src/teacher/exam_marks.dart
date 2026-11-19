import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_interceptor.dart';
import 'package:campus_os_mobile_core/exams/exam_marks_outbox.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/local_first.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import '../parent/parent_providers.dart' show Fetched;

export 'package:campus_os_mobile_core/exams/exam_marks_outbox.dart'
    show ExamMarkInput, ExamMarksHandler, ExamMarksOutbox;

/// A teacher's exam marks on the phone (S4-MOB-40): the papers they mark
/// (`GET /v1/exams/marking`), one paper's sheet (`GET .../marks`), and saving
/// marks (`PUT .../marks`, all or nothing, safe to replay).
///
/// The list and the sheets are not in the change feed, so the last answer of
/// each is kept in the read cache and shown, with its age, when the phone
/// cannot reach the server - a teacher can open a sheet in a corridor with no
/// signal, type the marks, and Save queues them in the outbox.

/// The modules behind marks entry, as the API gates it (exams_grading W).
const examMarksModules = {'exams_grading'};

/// Where a sheet stands, as the API says it.
enum SheetStatus {
  entering,
  submitted,
  signedOff,
  published;

  static SheetStatus of(Object? raw) => switch (raw) {
    'submitted' => submitted,
    'signed_off' => signedOff,
    'published' => published,
    _ => entering,
  };
}

/// One paper this teacher marks.
class MarkingPaper {
  const MarkingPaper({
    required this.paperId,
    required this.examId,
    required this.examName,
    required this.className,
    required this.subjectName,
    required this.totalMarks,
    required this.status,
    required this.open,
    required this.sections,
    required this.children,
    required this.entered,
    this.sitsOn,
    this.startsAt,
    this.durationMinutes = 0,
  });

  final String paperId;
  final String examId;
  final String examName;
  final String className;
  final String subjectName;
  final num totalMarks;

  /// `yyyy-mm-dd`, when the paper is written; null when not on a date sheet.
  final String? sitsOn;

  /// `HH:mm` the paper starts, and how long it is (S4-MOB-41).
  final String? startsAt;
  final int durationMinutes;
  final SheetStatus status;

  /// Marks can be entered now.
  final bool open;

  /// The sections this teacher teaches it to: id and name ("A").
  final List<({String id, String name})> sections;
  final int children;
  final int entered;

  /// Open, with children still to mark.
  bool get waiting => open && entered < children;

  /// "Grade 8 · A, B".
  String get classLabel => sections.isEmpty
      ? className
      : '$className · ${sections.map((s) => s.name).join(', ')}';

  String? sectionName(String? id) =>
      sections.where((s) => s.id == id).firstOrNull?.name;
}

/// The papers in the API's order: open first, then the latest sitting.
List<MarkingPaper> markingPapersFromJson(Object? json) {
  try {
    int n(Object? v) => (v as num?)?.toInt() ?? 0;
    return [
      for (final p in (json! as List).cast<Map<Object?, Object?>>())
        MarkingPaper(
          paperId: p['paperId']! as String,
          examId: p['examId'] as String? ?? '',
          examName: p['examName'] as String? ?? '',
          className: p['className'] as String? ?? '',
          subjectName: p['subjectName'] as String? ?? '',
          totalMarks: p['totalMarks'] as num? ?? 0,
          sitsOn: p['sitsOn'] as String?,
          startsAt: p['startsAt'] as String?,
          durationMinutes: n(p['durationMinutes']),
          status: SheetStatus.of(p['sheetStatus']),
          open: p['open'] == true,
          sections: [
            for (final s in (p['sections'] as List? ?? const []).cast<Map>())
              (id: s['sectionId'] as String, name: s['name'] as String? ?? ''),
          ],
          children: n(p['children']),
          entered: n(p['entered']),
        ),
    ];
  } on Object catch (error) {
    throw ParentFailure(ParentFailureKind.server, cause: error);
  }
}

/// One child's row on a sheet.
class SheetRow {
  const SheetRow({
    required this.studentId,
    required this.studentName,
    required this.admissionNo,
    required this.sectionId,
    required this.marks,
    required this.absent,
    required this.entered,
    required this.writable,
    this.grade,
    this.passed,
  });

  final String studentId;
  final String studentName;
  final String admissionNo;
  final String? sectionId;
  final num? marks;
  final bool absent;
  final bool entered;

  /// This teacher may change it now.
  final bool writable;
  final String? grade;
  final bool? passed;
}

/// One paper's marks, the rows this teacher may see.
class MarkSheet {
  const MarkSheet({
    required this.paperId,
    required this.totalMarks,
    required this.status,
    required this.open,
    required this.rows,
  });

  final String paperId;
  final num totalMarks;
  final SheetStatus status;
  final bool open;
  final List<SheetRow> rows;

  /// Anything on it the teacher can change.
  bool get editable => open && rows.any((r) => r.writable);

  static MarkSheet fromJson(Object? json) {
    try {
      final j = json! as Map;
      return MarkSheet(
        paperId: j['paperId']! as String,
        totalMarks: j['totalMarks'] as num? ?? 0,
        status: SheetStatus.of(j['status']),
        open: j['open'] == true,
        rows: [
          for (final r in (j['rows'] as List? ?? const []).cast<Map>())
            SheetRow(
              studentId: r['studentId']! as String,
              studentName: r['studentName'] as String? ?? '',
              admissionNo: r['admissionNo'] as String? ?? '',
              sectionId: r['sectionId'] as String?,
              marks: r['marks'] as num?,
              absent: r['absent'] == true,
              entered: r['entered'] == true,
              writable: r['writable'] == true,
              grade: r['grade'] as String?,
              passed: r['passed'] as bool?,
            ),
        ],
      );
    } on Object catch (error) {
      throw ParentFailure(ParentFailureKind.server, cause: error);
    }
  }
}

/// A failed marks call: why, and the API's own sentence when it wrote one.
class MarksFailure extends ParentFailure {
  const MarksFailure(super.kind, {this.sentence, super.traceId, super.cause});

  /// "Marks for this paper are handed in" - the refusal in the API's words.
  final String? sentence;

  factory MarksFailure.of(Object error) {
    if (error is MarksFailure) return error;
    final f = ParentFailure.of(error);
    return MarksFailure(
      f.kind,
      sentence: apiSentence(error),
      traceId: f.traceId,
      cause: error,
    );
  }

  /// 409: the sheet is handed in, signed off or published.
  bool get locked => kind == ParentFailureKind.alreadyPaid;
}

/// The calls behind the screens, behind an interface a test can fake. Throws
/// [MarksFailure] and nothing else. The reads return the body as sent, so the
/// phone keeps exactly what the server said.
abstract interface class ExamMarksGateway {
  Future<Object?> myMarking();
  Future<Object?> sheet(String paperId);
  Future<Object?> enter(String paperId, List<ExamMarkInput> entries);
}

class ApiExamMarksGateway implements ExamMarksGateway {
  ApiExamMarksGateway(api.CampusOsApi client) : _dio = signedInDio(client.dio);

  final Dio _dio;

  Future<Object?> _call(Future<Response<Object?>> Function() call) async {
    try {
      return (await call()).data;
    } on Object catch (error) {
      throw MarksFailure.of(error);
    }
  }

  String _marks(String paperId) =>
      '/v1/exams/papers/${Uri.encodeComponent(paperId)}/marks';

  @override
  Future<Object?> myMarking() => _call(() => _dio.get('/v1/exams/marking'));

  @override
  Future<Object?> sheet(String paperId) =>
      _call(() => _dio.get(_marks(paperId)));

  @override
  Future<Object?> enter(String paperId, List<ExamMarkInput> entries) => _call(
    () => _dio.put(
      _marks(paperId),
      data: {
        'entries': [for (final e in entries) e.toJson()],
      },
    ),
  );
}

final examMarksGatewayProvider = Provider<ExamMarksGateway>(
  (ref) => ApiExamMarksGateway(ref.watch(apiProvider)),
);

/// Asks the server; keeps the answer on the phone; and when the server cannot
/// be reached (or fails), shows what was kept, with when it was saved. A
/// refusal (403/404) is never covered by an older copy.
abstract class _KeptNotifier<T> extends AsyncNotifier<Fetched<T>> {
  String get cacheKey;
  Future<Object?> fetchBody();
  T parse(Object? body);

  @override
  Future<Fetched<T>> build() => _load();

  Future<Fetched<T>> _load() async {
    final db = ref.read(localDatabaseProvider);
    try {
      final body = await fetchBody();
      final value = parse(body);
      await db?.writeCached(cacheKey, body);
      return Fetched(value, clock.now());
    } on ParentFailure catch (failure) {
      final kept = switch (failure.kind) {
        ParentFailureKind.offline ||
        ParentFailureKind.server => await db?.readCached(cacheKey),
        _ => null,
      };
      if (kept == null) rethrow;
      return Fetched(parse(kept.json), kept.savedAt, failure: failure);
    }
  }

  /// Pull-to-refresh and "Try again". What is shown stays if it fails.
  Future<void> refresh() async {
    final old = state.value;
    try {
      final fresh = await _load();
      if (!ref.mounted) return;
      state = AsyncData(fresh);
    } on ParentFailure catch (failure, stack) {
      if (!ref.mounted) return;
      state = old == null
          ? AsyncError(failure, stack)
          : AsyncData(Fetched(old.value, old.at, failure: failure));
    }
  }

  /// A body the server just answered with (a save's sheet): shown and kept.
  Future<void> replace(Object? body) async {
    state = AsyncData(Fetched(parse(body), clock.now()));
    await ref.read(localDatabaseProvider)?.writeCached(cacheKey, body);
  }
}

final myMarkingProvider =
    AsyncNotifierProvider.autoDispose<
      MyMarkingNotifier,
      Fetched<List<MarkingPaper>>
    >(MyMarkingNotifier.new, retry: (_, _) => null);

class MyMarkingNotifier extends _KeptNotifier<List<MarkingPaper>> {
  @override
  String get cacheKey => 'exams.marking.me';

  @override
  Future<Object?> fetchBody() => ref.read(examMarksGatewayProvider).myMarking();

  @override
  List<MarkingPaper> parse(Object? body) => markingPapersFromJson(body);
}

final markSheetProvider = AsyncNotifierProvider.autoDispose
    .family<MarkSheetNotifier, Fetched<MarkSheet>, String>(
      MarkSheetNotifier.new,
      retry: (_, _) => null,
    );

class MarkSheetNotifier extends _KeptNotifier<MarkSheet> {
  MarkSheetNotifier(this.paperId);

  final String paperId;

  @override
  String get cacheKey => 'exams.sheet.$paperId';

  @override
  Future<Object?> fetchBody() =>
      ref.read(examMarksGatewayProvider).sheet(paperId);

  @override
  MarkSheet parse(Object? body) => MarkSheet.fromJson(body);
}

/// This paper's marks waiting in the outbox, oldest entry first.
final queuedExamMarksProvider = Provider.autoDispose
    .family<AsyncValue<List<OutboxEntry>>, String>((ref, paperId) {
      final entity = ExamMarksHandler.entityOf(paperId);
      return ref
          .watch(outboxUnsentProvider(ExamMarksHandler.kindName))
          .whenData(
            (all) => [
              for (final e in all)
                if (e.entity == entity) e,
            ],
          );
    });

// -------------------------------------------------------------- the draft

/// What typing into a marks box may produce.
enum MarkTyped { ok, over, format }

/// Up to two decimals, never above the paper's total - the web's rule.
MarkTyped typedMark(String text, num total) {
  final v = text.trim();
  if (v.isEmpty) return MarkTyped.ok;
  if (!RegExp(r'^\d{1,4}(\.\d{0,2})?$').hasMatch(v)) return MarkTyped.format;
  if (num.parse(v.endsWith('.') ? '${v}0' : v) > total) return MarkTyped.over;
  return MarkTyped.ok;
}

/// A mark as the box writes it: "42", "42.5".
String markText(num? marks) {
  if (marks == null) return '';
  if (marks == marks.roundToDouble()) return marks.toInt().toString();
  return marks.toString();
}

/// One row as the teacher is editing it.
class MarkDraft {
  const MarkDraft({required this.text, required this.absent});

  factory MarkDraft.of(SheetRow row) => MarkDraft(
    text: row.absent ? '' : markText(row.marks),
    absent: row.absent,
  );

  factory MarkDraft.ofInput(ExamMarkInput e) => MarkDraft(
    text: e.absent == true ? '' : markText(e.marks),
    absent: e.absent == true,
  );

  final String text;
  final bool absent;

  num? get value {
    final v = text.trim();
    if (v.isEmpty) return null;
    return num.tryParse(v.endsWith('.') ? '${v}0' : v);
  }

  /// The same mark, however it was typed ("42" and "42.0").
  bool same(MarkDraft other) =>
      absent == other.absent && (absent || value == other.value);

  MarkDraft copyWith({String? text, bool? absent}) =>
      MarkDraft(text: text ?? this.text, absent: absent ?? this.absent);
}

/// What the phone holds for a row before the teacher touches it: the server's
/// mark, or what is queued for it on this phone.
Map<String, MarkDraft> baseDrafts(MarkSheet sheet, List<OutboxEntry> queued) {
  final out = {for (final r in sheet.rows) r.studentId: MarkDraft.of(r)};
  for (final e in queued) {
    for (final input in ExamMarksHandler.entriesOf(e)) {
      if (out.containsKey(input.studentId)) {
        out[input.studentId] = MarkDraft.ofInput(input);
      }
    }
  }
  return out;
}

/// What Save would do with the teacher's [edits] over [base].
class DraftPlan {
  const DraftPlan({
    required this.entries,
    required this.invalid,
    required this.incomplete,
  });

  /// Changed, writable, valid rows, as the endpoint takes them.
  final List<ExamMarkInput> entries;

  /// Rows whose box holds something the endpoint would refuse.
  final Set<String> invalid;

  /// Changed rows with neither a mark nor an absence: a mark is not cleared
  /// back to blank, so Save waits until the teacher settles them.
  final Set<String> incomplete;

  int get changes => entries.length + invalid.length + incomplete.length;
  bool get canSave =>
      entries.isNotEmpty && invalid.isEmpty && incomplete.isEmpty;
}

DraftPlan planOf(
  MarkSheet sheet,
  Map<String, MarkDraft> base,
  Map<String, MarkDraft> edits,
) {
  final entries = <ExamMarkInput>[];
  final invalid = <String>{};
  final incomplete = <String>{};
  for (final row in sheet.rows) {
    final d = edits[row.studentId];
    final was = base[row.studentId];
    if (d == null || was == null || !row.writable) continue;
    if (!d.absent && typedMark(d.text, sheet.totalMarks) != MarkTyped.ok) {
      invalid.add(row.studentId);
      continue;
    }
    if (d.same(was)) continue;
    if (d.absent) {
      entries.add(ExamMarkInput(studentId: row.studentId, absent: true));
    } else if (d.value != null) {
      entries.add(ExamMarkInput(studentId: row.studentId, marks: d.value));
    } else {
      incomplete.add(row.studentId);
    }
  }
  return DraftPlan(entries: entries, invalid: invalid, incomplete: incomplete);
}
