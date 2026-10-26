import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../preview.dart';
import 'homework_models.dart';

/// Homework and assignments: what is set, what is handed in, what is marked.
///
/// **The API has no homework yet.** The screens are built against this
/// interface; [PreviewHomeworkGateway] serves sample data in a debug build
/// and [UnavailableHomeworkGateway] says "not yet" in a release one. When the
/// endpoints land (apps/mobile/docs/learn.md, "Proposed endpoints"), an
/// `ApiHomeworkGateway` replaces both and nothing above this file changes.
///
/// Reads throw `LearnFailure` or [FeatureUnavailable]. Writes are only ever
/// called by the outbox's handlers (homework_outbox.dart), never by a screen.
abstract interface class HomeworkGateway {
  /// Everything set for [studentId] this term, with their submission.
  Future<List<StudentHomework>> forStudent(String studentId);

  /// Hands in a submission. Idempotent on [idempotencyKey].
  Future<void> submit({
    required String studentId,
    required String homeworkId,
    required String text,
    required List<HomeworkFile> files,
    required String clientTs,
    required String idempotencyKey,
  });

  /// What the signed-in teacher set, newest due first.
  Future<List<HomeworkSet>> forTeacher();

  /// The hand-ins for one piece of homework, in the order they came.
  Future<List<MarkingSubmission>> submissions(String homeworkId);

  /// Marks one hand-in, or sends it back to be done again.
  Future<void> mark({
    required String submissionId,
    num? marks,
    String? feedback,
    bool returnForRedo = false,
    required String clientTs,
    required String idempotencyKey,
  });

  /// Sets new homework for one or more sections.
  Future<void> create(
    NewHomework homework, {
    required String clientTs,
    required String idempotencyKey,
  });
}

/// A release build: the feature is coming, and nothing is invented.
class UnavailableHomeworkGateway implements HomeworkGateway {
  const UnavailableHomeworkGateway();

  static const _no = FeatureUnavailable('homework');

  @override
  Future<List<StudentHomework>> forStudent(String studentId) async => throw _no;
  @override
  Future<void> submit({
    required String studentId,
    required String homeworkId,
    required String text,
    required List<HomeworkFile> files,
    required String clientTs,
    required String idempotencyKey,
  }) async => throw _no;
  @override
  Future<List<HomeworkSet>> forTeacher() async => throw _no;
  @override
  Future<List<MarkingSubmission>> submissions(String homeworkId) async =>
      throw _no;
  @override
  Future<void> mark({
    required String submissionId,
    num? marks,
    String? feedback,
    bool returnForRedo = false,
    required String clientTs,
    required String idempotencyKey,
  }) async => throw _no;
  @override
  Future<void> create(
    NewHomework homework, {
    required String clientTs,
    required String idempotencyKey,
  }) async => throw _no;
}

/// Sample homework, kept in memory for the session so that handing in and
/// marking visibly do something. Dates are relative to the phone's clock,
/// so the screens always have something due today and something overdue.
class PreviewHomeworkGateway implements HomeworkGateway {
  PreviewHomeworkGateway({DateTime? now}) : _now = now;

  final DateTime? _now;

  /// Every call's delay: long enough for a skeleton to be seen in a debug
  /// build, short enough not to annoy.
  Duration latency = Duration.zero;

  DateTime get _today {
    final n = _now ?? clock.now();
    return DateTime(n.year, n.month, n.day);
  }

  DateTime _at(int days, int hour, [int minute = 0]) =>
      _today.add(Duration(days: days, hours: hour, minutes: minute));

  late final List<Homework> _homework = [
    Homework(
      id: 'hw-quadratics',
      title: 'Quadratics · Exercise 4.2, questions 1–8',
      subjectName: 'Maths',
      setByName: 'Ms Iyer',
      sectionName: '8 A',
      setAt: _at(-2, 9),
      dueAt: _at(0, 20),
      maxMarks: 10,
      instructions:
          'Solve by completing the square. Show every step - a correct '
          'answer with no working gets half the marks. A clear photo of '
          'your notebook is fine.',
      accepts: const {SubmissionFormat.photo, SubmissionFormat.text},
    ),
    Homework(
      id: 'hw-heart',
      kind: HomeworkKind.assignment,
      title: 'Draw and label the human heart',
      subjectName: 'Science',
      setByName: 'Mr Rao',
      sectionName: '8 A',
      setAt: _at(-3, 11),
      dueAt: _at(1, 9),
      maxMarks: 20,
      instructions:
          'A full-page diagram with the four chambers, the valves and the '
          'major vessels labelled. Colour the oxygen-rich side red.',
      attachments: const [
        HomeworkFile(
          name: 'Heart - reference sheet.pdf',
          kind: HomeworkFileKind.pdf,
          sizeBytes: 482000,
        ),
      ],
      accepts: const {SubmissionFormat.photo, SubmissionFormat.file},
    ),
    Homework(
      id: 'hw-letter',
      title: 'Letter to the editor: plastic in our river',
      subjectName: 'English',
      setByName: 'Mrs D’Souza',
      sectionName: '8 A',
      setAt: _at(-1, 10),
      dueAt: _at(3, 18),
      maxMarks: 20,
      instructions:
          'Formal letter format, 150–200 words. Suggest two things the '
          'town could do.',
      accepts: const {SubmissionFormat.text, SubmissionFormat.file},
    ),
    Homework(
      id: 'hw-rivers',
      title: 'Map work: the rivers of India',
      subjectName: 'Social Studies',
      setByName: 'Mr Khan',
      sectionName: '8 A',
      setAt: _at(-6, 9),
      dueAt: _at(-1, 18),
      instructions: 'Mark the Ganga, Yamuna, Godavari, Krishna and Kaveri.',
      accepts: const {SubmissionFormat.photo},
    ),
    Homework(
      id: 'hw-kabir',
      title: 'Kabir ke dohe · summary',
      subjectName: 'Hindi',
      setByName: 'Mrs Sharma',
      sectionName: '8 A',
      setAt: _at(-5, 9),
      dueAt: _at(-1, 9),
      maxMarks: 10,
      accepts: const {SubmissionFormat.text, SubmissionFormat.photo},
    ),
    Homework(
      id: 'hw-linear',
      title: 'Linear equations worksheet',
      subjectName: 'Maths',
      setByName: 'Ms Iyer',
      sectionName: '8 A',
      setAt: _at(-9, 9),
      dueAt: _at(-6, 20),
      maxMarks: 10,
      accepts: const {SubmissionFormat.photo, SubmissionFormat.text},
    ),
    Homework(
      id: 'hw-acids',
      kind: HomeworkKind.assignment,
      title: 'Lab record: acids and bases',
      subjectName: 'Science',
      setByName: 'Mr Rao',
      sectionName: '8 A',
      setAt: _at(-12, 9),
      dueAt: _at(-7, 9),
      maxMarks: 20,
      accepts: const {SubmissionFormat.photo, SubmissionFormat.file},
    ),
    Homework(
      id: 'hw-reading',
      title: 'Reading log · this week',
      subjectName: 'English',
      setByName: 'Mrs D’Souza',
      sectionName: '8 A',
      setAt: _at(-8, 9),
      dueAt: _at(-3, 18),
      accepts: const {SubmissionFormat.text},
    ),
  ];

  late final Map<String, Submission> _mine = {
    'hw-kabir': Submission(
      state: SubmissionState.submitted,
      submittedAt: _at(-2, 19, 40),
      text: 'Kabir says that a true teacher shows us the way to God...',
    ),
    'hw-linear': Submission(
      state: SubmissionState.marked,
      submittedAt: _at(-7, 18, 5),
      files: const [
        HomeworkFile(name: 'IMG_2041.jpg', kind: HomeworkFileKind.photo),
      ],
      marks: 9,
      feedback: 'Neat working. Check the sign in question 7.',
      markedByName: 'Ms Iyer',
      markedAt: _at(-5, 16),
    ),
    'hw-acids': Submission(
      state: SubmissionState.marked,
      submittedAt: _at(-8, 20, 15),
      files: const [
        HomeworkFile(name: 'Lab record.pdf', kind: HomeworkFileKind.pdf),
      ],
      marks: 14,
      feedback: 'Good observations. Your conclusions need one more line each.',
      markedByName: 'Mr Rao',
      markedAt: _at(-4, 12),
    ),
    'hw-reading': Submission(
      state: SubmissionState.returned,
      submittedAt: _at(-4, 17),
      text: 'Read chapters 3 and 4 of Swami and Friends.',
      feedback: 'Please add the page numbers and one line on each chapter.',
      markedByName: 'Mrs D’Souza',
      markedAt: _at(-2, 11),
    ),
  };

  Future<void> _wait() =>
      latency == Duration.zero ? Future.value() : Future.delayed(latency);

  @override
  Future<List<StudentHomework>> forStudent(String studentId) async {
    await _wait();
    return [
      for (final h in _homework)
        StudentHomework(
          homework: h,
          submission: _mine[h.id] ?? const Submission(),
        ),
    ];
  }

  @override
  Future<void> submit({
    required String studentId,
    required String homeworkId,
    required String text,
    required List<HomeworkFile> files,
    required String clientTs,
    required String idempotencyKey,
  }) async {
    await _wait();
    _mine[homeworkId] = Submission(
      state: SubmissionState.submitted,
      submittedAt: DateTime.tryParse(clientTs)?.toLocal() ?? clock.now(),
      text: text,
      files: files,
    );
    final set = _sets.indexWhere((s) => s.homework.id == homeworkId);
    if (set >= 0) {
      final s = _sets[set];
      _sets[set] = HomeworkSet(
        homework: s.homework,
        rosterCount: s.rosterCount,
        submittedCount: s.submittedCount + 1,
        markedCount: s.markedCount,
      );
    }
  }

  // ------------------------------------------------------------ teacher

  static const _names = [
    'Aarav Sharma',
    'Ananya Reddy',
    'Diya Menon',
    'Ishaan Gupta',
    'Kavya Iyer',
    'Rohan Das',
    'Saanvi Nair',
    'Vihaan Joshi',
    'Meera Pillai',
    'Arjun Singh',
    'Zara Khan',
    'Kabir Malhotra',
  ];

  late final List<HomeworkSet> _sets = [
    HomeworkSet(
      homework: _homework[0],
      rosterCount: 32,
      submittedCount: 6,
      markedCount: 0,
    ),
    HomeworkSet(
      homework: Homework(
        id: 'hw-probability',
        title: 'Probability · warm-up',
        subjectName: 'Maths',
        setByName: 'Ms Iyer',
        sectionName: '8 B',
        setAt: _at(-1, 9),
        dueAt: _at(2, 20),
        maxMarks: 10,
      ),
      rosterCount: 30,
      submittedCount: 4,
      markedCount: 1,
    ),
    HomeworkSet(
      homework: Homework(
        id: 'hw-mensuration',
        kind: HomeworkKind.assignment,
        title: 'Mensuration project: our classroom',
        subjectName: 'Maths',
        setByName: 'Ms Iyer',
        sectionName: '8 A',
        setAt: _at(0, 8),
        dueAt: _at(8, 20),
        maxMarks: 25,
      ),
      rosterCount: 32,
      submittedCount: 0,
      markedCount: 0,
    ),
    HomeworkSet(
      homework: _homework[5],
      rosterCount: 30,
      submittedCount: 28,
      markedCount: 28,
    ),
  ];

  late final Map<String, List<MarkingSubmission>> _stacks = {
    for (final s in _sets)
      s.homework.id: [
        for (var i = 0; i < s.submittedCount; i++)
          MarkingSubmission(
            id: '${s.homework.id}-sub-$i',
            homeworkId: s.homework.id,
            studentId: 'student-$i',
            studentName: _names[i % _names.length],
            submittedAt: s.homework.setAt.add(Duration(hours: 10 + i * 3)),
            late: i == 3,
            text: i.isEven
                ? 'x² + 6x + 5 = 0 → (x + 3)² = 4 → x = −1 or x = −5'
                : '',
            files: i.isOdd
                ? [
                    HomeworkFile(
                      name: 'Page ${i + 1}.jpg',
                      kind: HomeworkFileKind.photo,
                    ),
                  ]
                : const [],
            marks: i < s.markedCount
                ? (s.homework.maxMarks ?? 10) - i % 3
                : null,
            feedback: i < s.markedCount ? 'Well done.' : null,
          ),
      ],
  };

  @override
  Future<List<HomeworkSet>> forTeacher() async {
    await _wait();
    return List.of(_sets);
  }

  @override
  Future<List<MarkingSubmission>> submissions(String homeworkId) async {
    await _wait();
    return List.of(_stacks[homeworkId] ?? const []);
  }

  @override
  Future<void> mark({
    required String submissionId,
    num? marks,
    String? feedback,
    bool returnForRedo = false,
    required String clientTs,
    required String idempotencyKey,
  }) async {
    await _wait();
    for (final entry in _stacks.entries) {
      final i = entry.value.indexWhere((s) => s.id == submissionId);
      if (i < 0) continue;
      final before = entry.value[i];
      entry.value[i] = before.withMark(
        marks: returnForRedo ? null : marks,
        feedback: feedback,
        returned: returnForRedo,
      );
      if (!before.marked) {
        final set = _sets.indexWhere((s) => s.homework.id == entry.key);
        if (set >= 0) {
          final s = _sets[set];
          _sets[set] = HomeworkSet(
            homework: s.homework,
            rosterCount: s.rosterCount,
            submittedCount: s.submittedCount,
            markedCount: s.markedCount + 1,
          );
        }
      }
      return;
    }
  }

  @override
  Future<void> create(
    NewHomework homework, {
    required String clientTs,
    required String idempotencyKey,
  }) async {
    await _wait();
    // A replay of the same key sets nothing twice, as the server would.
    if (_sets.any((s) => s.homework.id == 'hw-$idempotencyKey')) return;
    _sets.insert(
      0,
      HomeworkSet(
        homework: Homework(
          id: 'hw-$idempotencyKey',
          kind: homework.kind,
          title: homework.title,
          subjectName: homework.subjectName,
          instructions: homework.instructions,
          setByName: null,
          setAt: DateTime.tryParse(clientTs)?.toLocal() ?? clock.now(),
          dueAt: homework.dueAt,
          maxMarks: homework.maxMarks,
          accepts: homework.accepts,
        ),
        rosterCount: 30 * homework.sectionIds.length,
        submittedCount: 0,
        markedCount: 0,
      ),
    );
  }
}

/// Homework's gateway: sample data where the build previews, "coming"
/// where it does not. A test overrides it with a fake.
final homeworkGatewayProvider = Provider<HomeworkGateway>(
  (ref) => ref.watch(learnPreviewProvider)
      ? PreviewHomeworkGateway()
      : const UnavailableHomeworkGateway(),
);
