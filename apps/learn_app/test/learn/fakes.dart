import 'dart:async';
import 'dart:typed_data';

import 'package:campus_os_mobile_core/learn/doubts/doubts_gateway.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_models.dart';
import 'package:campus_os_mobile_core/learn/homework/attachment_picker.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_gateway.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_models.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart';
import 'package:campus_os_mobile_core/learn/library/library_gateway.dart';
import 'package:campus_os_mobile_core/learn/library/library_models.dart';
import 'package:campus_os_mobile_core/learn/library/pdf_pages.dart';
import 'package:campus_os_mobile_core/learn/practice/practice_gateway.dart';
import 'package:campus_os_mobile_core/learn/practice/practice_models.dart';
import 'package:campus_os_mobile_core/learn/preview.dart';

// ------------------------------------------------------------------ library

const asha = StudentRecord(
  id: 'student-asha',
  fullName: 'Asha Menon',
  className: 'Grade 8',
  sectionName: 'A',
);

final heartVideo = LibraryItem(
  id: 'item-heart-video',
  kind: LibraryKind.video,
  title: 'How the heart pumps',
  subjectId: 'subject-science',
  authorName: 'Mr Rao',
  durationSeconds: 540,
  hasMedia: true,
  createdAt: DateTime(2026, 10, 18),
);

final quadraticNotes = LibraryItem(
  id: 'item-quadratic-notes',
  kind: LibraryKind.notes,
  title: 'Completing the square, step by step',
  description: 'Four worked examples and a page of practice.',
  subjectId: 'subject-maths',
  authorName: 'Ms Iyer',
  hasMedia: true,
  createdAt: DateTime(2026, 10, 19),
);

final aiNotes = LibraryItem(
  id: 'item-ai-notes',
  kind: LibraryKind.notes,
  title: 'Summary: acids and bases',
  subjectId: 'subject-science',
  hasMedia: true,
  fromAi: true,
  createdAt: DateTime(2026, 10, 20),
);

final pendingUpload = LibraryItem(
  id: 'item-pending',
  kind: LibraryKind.video,
  title: 'Probability with dice',
  subjectId: 'subject-maths',
  authorName: 'Ms Iyer',
  durationSeconds: 300,
  hasMedia: true,
  reviewState: ReviewState.pending,
  createdAt: DateTime(2026, 10, 21),
);

const scienceSubjects = [
  NamedFilter(name: 'Maths', ids: {'subject-maths'}),
  NamedFilter(name: 'Science', ids: {'subject-science'}),
];

/// A one-pixel PNG: what the fake PDF renderer draws every page as.
final onePixel = Uint8List.fromList(const [
  0x89,
  0x50,
  0x4E,
  0x47,
  0x0D,
  0x0A,
  0x1A,
  0x0A,
  0x00,
  0x00,
  0x00,
  0x0D,
  0x49,
  0x48,
  0x44,
  0x52,
  0x00,
  0x00,
  0x00,
  0x01,
  0x00,
  0x00,
  0x00,
  0x01,
  0x08,
  0x06,
  0x00,
  0x00,
  0x00,
  0x1F,
  0x15,
  0xC4,
  0x89,
  0x00,
  0x00,
  0x00,
  0x0D,
  0x49,
  0x44,
  0x41,
  0x54,
  0x78,
  0x9C,
  0x63,
  0xF8,
  0xFF,
  0xFF,
  0x3F,
  0x00,
  0x05,
  0xFE,
  0x02,
  0xFE,
  0xA7,
  0x35,
  0x81,
  0x84,
  0x00,
  0x00,
  0x00,
  0x00,
  0x49,
  0x45,
  0x4E,
  0x44,
  0xAE,
  0x42,
  0x60,
  0x82,
]);

class FakeLibraryGateway implements LibraryGateway {
  FakeLibraryGateway({
    List<LibraryItem>? items,
    this.self,
    this.subjectsValue = const [],
  }) : items = items ?? [];

  List<LibraryItem> items;
  StudentRecord? self;
  List<NamedFilter> subjectsValue;
  Map<String, List<LessonStep>> lessonsValue = {};
  List<TranscriptLine> transcriptValue = const [];
  MediaFile media_ = MediaFile(
    bytes: Uint8List.fromList(const [0x25, 0x50, 0x44, 0x46]),
    contentType: 'application/pdf',
  );

  Object? libraryFailure;
  Object? meFailure;
  Object? mediaFailure;
  Completer<void>? libraryGate;
  final requests = <({String text, LibraryKind? kind})>[];
  int mediaCalls = 0;

  @override
  Future<LibraryPage> library({
    String text = '',
    LibraryKind? kind,
    int page = 1,
  }) async {
    requests.add((text: text, kind: kind));
    await libraryGate?.future;
    if (libraryFailure != null) throw libraryFailure!;
    final shown = [
      for (final i in items)
        if ((kind == null || i.kind == kind) &&
            (text.isEmpty ||
                i.title.toLowerCase().contains(text.toLowerCase())))
          i,
    ];
    return LibraryPage(items: shown, total: shown.length);
  }

  @override
  Future<LibraryDetail> item(String id) async {
    final found = items.where((i) => i.id == id).firstOrNull;
    if (found == null) throw const LearnFailure(LearnFailureKind.notFound);
    return LibraryDetail(
      item: found,
      cueCount: transcriptValue.length,
      reviewedByName: found.fromAi ? 'Mrs Sharma' : null,
    );
  }

  @override
  Future<Transcript> transcript(String id, {String? query}) async => Transcript(
    lines: [
      for (final t in transcriptValue)
        if (query == null || t.body.toLowerCase().contains(query.toLowerCase()))
          t,
    ],
    totalLines: transcriptValue.length,
  );

  @override
  Future<MediaFile> media(String id) async {
    mediaCalls++;
    if (mediaFailure != null) throw mediaFailure!;
    return media_;
  }

  @override
  Future<List<NamedFilter>> subjects() async => subjectsValue;

  @override
  Future<StudentRecord?> me() async {
    if (meFailure != null) throw meFailure!;
    return self;
  }

  @override
  Future<List<LessonStep>> lessons(String courseId, String studentId) async =>
      lessonsValue[courseId] ?? const [];
}

class FakePdfPages implements PdfPages {
  FakePdfPages({this.pages = 2});

  int pages;
  final rendered = <int>[];

  @override
  Future<int> count(String path) async => pages;

  @override
  Future<Uint8List> render(String path, int page, {required int width}) async {
    rendered.add(page);
    return onePixel;
  }
}

class FakePicker implements AttachmentPicker {
  PickedAttachment? next = PickedAttachment(
    name: 'page-1.jpg',
    bytes: Uint8List.fromList(const [1, 2, 3]),
    kind: HomeworkFileKind.photo,
  );
  final asked = <String>[];

  @override
  Future<PickedAttachment?> photo({required bool camera}) async {
    asked.add(camera ? 'camera' : 'gallery');
    return next;
  }

  @override
  Future<PickedAttachment?> document() async {
    asked.add('document');
    return next;
  }
}

// ----------------------------------------------------------------- homework

/// The preview's sample data at a fixed moment, with calls recorded and
/// failures injectable.
class FakeHomeworkGateway implements HomeworkGateway {
  FakeHomeworkGateway({DateTime? now})
    : inner = PreviewHomeworkGateway(now: now ?? DateTime(2026, 10, 22, 9));

  final PreviewHomeworkGateway inner;
  Object? readFailure;
  Object? writeFailure;
  Completer<void>? gate;
  List<StudentHomework>? studentValue;
  final submitted =
      <({String homeworkId, String text, int files, String key})>[];
  final marked =
      <({String submissionId, num? marks, String? feedback, bool returned})>[];
  final created = <NewHomework>[];

  @override
  Future<List<StudentHomework>> forStudent(String studentId) async {
    await gate?.future;
    if (readFailure != null) throw readFailure!;
    return studentValue ?? inner.forStudent(studentId);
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
    if (writeFailure != null) throw writeFailure!;
    submitted.add((
      homeworkId: homeworkId,
      text: text,
      files: files.length,
      key: idempotencyKey,
    ));
    await inner.submit(
      studentId: studentId,
      homeworkId: homeworkId,
      text: text,
      files: files,
      clientTs: clientTs,
      idempotencyKey: idempotencyKey,
    );
  }

  @override
  Future<List<HomeworkSet>> forTeacher() async {
    await gate?.future;
    if (readFailure != null) throw readFailure!;
    return inner.forTeacher();
  }

  @override
  Future<List<MarkingSubmission>> submissions(String homeworkId) async {
    if (readFailure != null) throw readFailure!;
    return inner.submissions(homeworkId);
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
    if (writeFailure != null) throw writeFailure!;
    marked.add((
      submissionId: submissionId,
      marks: marks,
      feedback: feedback,
      returned: returnForRedo,
    ));
    await inner.mark(
      submissionId: submissionId,
      marks: marks,
      feedback: feedback,
      returnForRedo: returnForRedo,
      clientTs: clientTs,
      idempotencyKey: idempotencyKey,
    );
  }

  @override
  Future<void> create(
    NewHomework homework, {
    required String clientTs,
    required String idempotencyKey,
  }) async {
    if (writeFailure != null) throw writeFailure!;
    created.add(homework);
    await inner.create(
      homework,
      clientTs: clientTs,
      idempotencyKey: idempotencyKey,
    );
  }
}

class FakePracticeGateway implements PracticeGateway {
  FakePracticeGateway([List<PracticeSet>? sets])
    : sets_ = sets ?? PreviewPracticeGateway.previewSets;

  List<PracticeSet> sets_;
  Object? failure;

  /// Every attempt sent, with its key; [attemptFailure] makes the next ones
  /// fail, and [reveal] is what the server answers with.
  final attempts = <({String setId, Map<String, int?> choices, String key})>[];
  Object? attemptFailure;
  PracticeResult? reveal;

  @override
  Future<PracticeResult> attempt({
    required String studentId,
    required String setId,
    required Map<String, int?> choices,
    required String clientTs,
    required String idempotencyKey,
  }) async {
    attempts.add((setId: setId, choices: choices, key: idempotencyKey));
    if (attemptFailure != null) throw attemptFailure!;
    final set = sets_.firstWhere((s) => s.id == setId);
    return reveal ??
        PracticeResult(
          correct: [
            for (final q in set.questions)
              if (choices[q.id] == q.answer) q,
          ].length,
          total: set.questions.length,
          revealed: set.questions,
        );
  }

  @override
  Future<List<PracticeSet>> sets(String studentId) async {
    if (failure != null) throw failure!;
    return sets_;
  }
}

/// A short set whose answer is always the first option, recorded as a
/// course checkpoint.
const checkpointSet = PracticeSet(
  id: 'ps-checkpoint',
  title: 'Speed check',
  subjectName: 'Physics',
  checkpointItemId: 'item-checkpoint',
  questions: [
    PracticeQuestion(
      id: 'c1',
      prompt: 'Speed is distance divided by…',
      options: ['time', 'mass'],
      answer: 0,
      explanation: 'Speed = distance ÷ time.',
    ),
    PracticeQuestion(
      id: 'c2',
      prompt: '100 m in 20 s is…',
      options: ['5 m/s', '2 m/s'],
      answer: 0,
    ),
  ],
);

/// The same two questions as [checkpointSet], as the server serves them: no
/// answers, no explanations.
const unmarkedSet = PracticeSet(
  id: 'ps-unmarked',
  title: 'Speed check',
  subjectName: 'Physics',
  questions: [
    PracticeQuestion(
      id: 'u1',
      prompt: 'Speed is distance divided by…',
      options: ['time', 'mass'],
    ),
    PracticeQuestion(
      id: 'u2',
      prompt: '100 m in 20 s is…',
      options: ['5 m/s', '2 m/s'],
    ),
  ],
);

/// What the server reveals once those are attempted.
const unmarkedRevealed = [
  PracticeQuestion(
    id: 'u1',
    prompt: 'Speed is distance divided by…',
    options: ['time', 'mass'],
    answer: 0,
  ),
  PracticeQuestion(
    id: 'u2',
    prompt: '100 m in 20 s is…',
    options: ['5 m/s', '2 m/s'],
    answer: 0,
    explanation: 'Dividing 100 by 20 gives 5.',
  ),
];

const unavailable = FeatureUnavailable('homework');

// ------------------------------------------------------------------- doubts

const me = 'user-me';
const teacher = 'user-iyer';
const classmate = 'user-ravi';

const classChannel = LearnChannel(
  id: 'ch-8a',
  kind: ChannelKind.section,
  name: 'Grade 8 A',
  branchId: 'branch-anna',
  myRole: SeatRole.member,
  moderatorUserId: teacher,
);

const boardGroup = LearnChannel(
  id: 'ch-board',
  kind: ChannelKind.group,
  name: 'Board practice',
  branchId: 'branch-anna',
  topic: 'Weekend practice before the boards',
  myRole: SeatRole.member,
  moderatorUserId: teacher,
  unread: 2,
);

const members = [
  ChannelMember(
    userId: me,
    label: 'Asha Menon',
    party: PartyKind.student,
    role: SeatRole.member,
  ),
  ChannelMember(
    userId: classmate,
    label: 'Ravi Kumar',
    party: PartyKind.student,
    role: SeatRole.member,
  ),
  ChannelMember(
    userId: teacher,
    label: 'Ms Iyer',
    party: PartyKind.staff,
    role: SeatRole.moderator,
  ),
];

ChannelMessage msg(
  String id,
  String author,
  String label,
  String body,
  DateTime at, {
  String? replyTo,
  String channel = 'ch-8a',
  bool withdrawn = false,
}) => ChannelMessage(
  id: id,
  channelId: channel,
  authorUserId: author,
  authorLabel: label,
  body: body,
  receivedAt: at,
  replyToMessageId: replyTo,
  withdrawn: withdrawn,
);

class FakeDoubtsGateway implements DoubtsGateway {
  FakeDoubtsGateway({
    List<LearnChannel>? channels,
    Map<String, ChannelThread>? threads,
    List<LearnChannel>? awaiting,
  }) : channelsValue = channels ?? [],
       threads = threads ?? {},
       awaitingValue = awaiting ?? [];

  List<LearnChannel> channelsValue;
  Map<String, ChannelThread> threads;
  List<LearnChannel> awaitingValue;

  /// What the server counts as unanswered for this teacher.
  int unanswered = 0;
  Object? failure;

  @override
  Future<int> unansweredCount() async {
    if (failure != null) throw failure!;
    return unanswered;
  }

  Object? writeFailure;
  final requested = <({String branchId, String name, String? topic})>[];
  final takenOn = <({String channelId, String userId})>[];
  final withdrawn = <({String messageId, String reason})>[];

  @override
  Future<List<LearnChannel>> channels() async {
    if (failure != null) throw failure!;
    return channelsValue;
  }

  @override
  Future<ChannelThread> thread(String channelId) async {
    if (failure != null) throw failure!;
    return threads[channelId] ??
        (throw const LearnFailure(LearnFailureKind.notFound));
  }

  @override
  Future<List<LearnChannel>> awaitingModerator() async {
    if (failure != null) throw failure!;
    return awaitingValue;
  }

  @override
  Future<void> requestGroup({
    required String branchId,
    required String name,
    String? topic,
  }) async {
    if (writeFailure != null) throw writeFailure!;
    requested.add((branchId: branchId, name: name, topic: topic));
  }

  @override
  Future<void> takeOn(String channelId, String userId) async {
    if (writeFailure != null) throw writeFailure!;
    takenOn.add((channelId: channelId, userId: userId));
    awaitingValue = [
      for (final c in awaitingValue)
        if (c.id != channelId) c,
    ];
  }

  @override
  Future<void> withdraw(String messageId, String reason) async {
    if (writeFailure != null) throw writeFailure!;
    withdrawn.add((messageId: messageId, reason: reason));
  }
}

/// The threads the doubts tests read: a class channel with two doubts (one
/// answered by the teacher, one only by a classmate), a notice and a
/// withdrawn question; and a study group's chat.
abstract final class ChannelThreadFixture {
  static ChannelThread classThread(DateTime asked) => ChannelThread(
    channel: classChannel,
    members: members,
    messages: [
      msg('q1', me, 'Asha Menon', 'Why is the discriminant b² - 4ac?', asked),
      msg(
        'q2',
        classmate,
        'Ravi Kumar',
        'What is a root?',
        asked.add(const Duration(minutes: 5)),
      ),
      msg(
        'a1',
        classmate,
        'Ravi Kumar',
        'Where it crosses zero',
        asked.add(const Duration(minutes: 6)),
        replyTo: 'q2',
      ),
      msg(
        'a2',
        teacher,
        'Ms Iyer',
        'It comes from completing the square.',
        asked.add(const Duration(minutes: 30)),
        replyTo: 'q1',
      ),
      msg(
        'n1',
        teacher,
        'Ms Iyer',
        'Test on Friday.',
        asked.add(const Duration(hours: 1)),
      ),
      msg(
        'q3',
        me,
        'Asha Menon',
        'Taken back',
        asked.add(const Duration(hours: 2)),
        withdrawn: true,
      ),
    ],
  );

  static ChannelThread groupThread(
    DateTime asked, {
    SeatRole role = SeatRole.member,
  }) => ChannelThread(
    channel: LearnChannel(
      id: boardGroup.id,
      kind: ChannelKind.group,
      name: boardGroup.name,
      branchId: boardGroup.branchId,
      topic: boardGroup.topic,
      myRole: role,
      moderatorUserId: teacher,
    ),
    members: members,
    messages: [
      msg(
        'g1',
        classmate,
        'Ravi Kumar',
        'Shall we do chapter 4?',
        asked,
        channel: boardGroup.id,
      ),
      msg(
        'g2',
        me,
        'Asha Menon',
        'Yes!',
        asked.add(const Duration(minutes: 1)),
        channel: boardGroup.id,
      ),
    ],
  );
}

/// The motion course's lessons for one child: one done, one half watched,
/// one locked.
const lessonFixture = {
  'course-motion': [
    LessonStep(
      contentItemId: 'item-1',
      position: 1,
      title: 'What is speed?',
      kind: LibraryKind.video,
      open: true,
      started: true,
      completed: true,
      durationSeconds: 600,
    ),
    LessonStep(
      contentItemId: 'item-2',
      position: 2,
      title: 'Measuring a journey',
      kind: LibraryKind.video,
      open: true,
      started: true,
      furthestMs: 240000,
      watchedMs: 240000,
      durationSeconds: 480,
    ),
    LessonStep(
      contentItemId: 'item-3',
      position: 3,
      title: 'Speed check',
      kind: LibraryKind.checkpoint,
      open: false,
    ),
  ],
};

abstract final class ChildProgressFixture {
  static ChildProgress of(String studentId, int done, int total) =>
      ChildProgress(
        studentId: studentId,
        studentName: 'x',
        requiredComplete: done,
        requiredTotal: total,
        watchedMs: 12 * 60000,
      );
}
