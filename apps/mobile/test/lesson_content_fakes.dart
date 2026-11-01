import 'package:ai_school_mobile_core/learn/learn_failure.dart';
import 'package:ai_school_mobile_core/learn/learn_models.dart';
import 'package:ai_school_mobile_core/learn/lessons/lesson_content.dart';

import 'learn_fakes.dart';

/// The written, quiz and assignment lessons' API (S4-MOB-09), faked: a
/// two-question quiz marked as the server marks it, and hand-ins kept.
class FakeLessonContent implements LessonContentGateway {
  LessonTextBody textValue = const LessonTextBody(
    body: '# Speed\n\nSpeed is distance over time: \$v = \\frac{d}{t}\$.',
    wordCount: 420,
    images: {},
  );
  LearnerQuiz quizValue = const LearnerQuiz(
    passMarkPct: 50,
    attemptsUsed: 0,
    attemptsLeft: 3,
    questions: [
      QuizQuestion(
        id: 'q1',
        kind: QuizQuestionKind.single,
        prompt: 'A car goes 100 km in 2 hours. Its speed?',
        points: 1,
        options: [QuizOption('a', '50 km/h'), QuizOption('b', '200 km/h')],
      ),
      QuizQuestion(
        id: 'q2',
        kind: QuizQuestionKind.trueFalse,
        prompt: 'Speed has a direction.',
        points: 1,
        options: [],
      ),
    ],
  );
  LearnerAssignment assignmentValue = const LearnerAssignment(
    brief: 'Time a walk to school and work out your speed.',
    images: {},
    acceptsText: true,
    acceptsFiles: true,
    suggestedDays: 3,
    state: SubmissionState.notStarted,
    rounds: [],
  );
  LearnFailure? failure;
  final attempts = <Map<String, Object>>[];

  /// What the next quiz send throws, once; and every key it was sent under.
  LearnFailure? sendFailure;
  final attemptKeys = <String>[];
  final handIns = <String?>[];
  final seats = <String?>[];

  void _check(String? seatId) {
    seats.add(seatId);
    if (failure != null) throw failure!;
  }

  @override
  Future<LessonTextBody> text(String lessonId, {String? seatId}) async {
    _check(seatId);
    return textValue;
  }

  @override
  Future<LearnerQuiz> quiz(String lessonId, {String? seatId}) async {
    _check(seatId);
    return quizValue;
  }

  @override
  Future<QuizResult> submitQuiz(
    String lessonId,
    Map<String, Object> answers,
    String idempotencyKey, {
    String? seatId,
  }) async {
    attemptKeys.add(idempotencyKey);
    if (sendFailure case final f?) {
      sendFailure = null;
      throw f;
    }
    attempts.add(answers);
    final right = {'q1': answers['q1'] == 'a', 'q2': answers['q2'] == false};
    final earned = right.values.where((x) => x).length;
    return QuizResult(
      scorePct: earned * 50,
      earned: earned,
      total: 2,
      passed: earned * 50 >= 50 && earned == 2,
      attemptsLeft: 3 - attempts.length,
      revealed: [
        RevealedAnswer(
          id: 'q1',
          right: right['q1']!,
          correctOptions: const ['a'],
          acceptedAnswers: const [],
          explanation: '100 ÷ 2 = 50.',
        ),
        RevealedAnswer(
          id: 'q2',
          right: right['q2']!,
          correctOptions: const [],
          correctAnswer: false,
          acceptedAnswers: const [],
        ),
      ],
    );
  }

  @override
  Future<LearnerAssignment> assignment(
    String lessonId, {
    String? seatId,
  }) async {
    _check(seatId);
    return assignmentValue;
  }

  @override
  Future<LearnerAssignment> handIn(
    String lessonId, {
    String? body,
    List<PickedFile> files = const [],
    required String idempotencyKey,
    String? seatId,
  }) async {
    handIns.add(body);
    return LearnerAssignment(
      brief: assignmentValue.brief,
      images: const {},
      acceptsText: true,
      acceptsFiles: true,
      state: SubmissionState.submitted,
      rounds: [
        AssignmentRound(
          round: 1,
          state: SubmissionState.submitted,
          body: body,
          files: const [],
        ),
      ],
    );
  }
}

/// The motion course with its first lesson of [kind].
CourseDetail courseWith(LessonKind kind) => CourseDetail(
  course: motion,
  ownerName: 'Meera Pillai',
  lessons: [
    Lesson(
      contentItemId: 'item-1',
      position: 1,
      title: 'What is speed?',
      kind: kind,
    ),
    lessonTwo,
  ],
);
