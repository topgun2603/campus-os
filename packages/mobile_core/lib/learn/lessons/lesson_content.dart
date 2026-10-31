import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api.dart';
import '../../auth/auth_interceptor.dart';
import '../learn_failure.dart';

/// The lessons that are not a film (S4-MOB-09): a written lesson, a quiz and
/// an assignment, read and handed in through the same API the website uses
/// (S4-API-31..33). Plain JSON, as the shorts are: a handful of fields each.
///
/// A learner of the learning app reads the seller's lesson through their
/// purchase (`/v1/open/purchases/{seat}/...`); a school's pupil reads their
/// school's own (`/v1/learning/content/...`). [LessonContentGateway] takes
/// the seat when there is one, and chooses.

// ------------------------------------------------------------------- models

/// A text lesson's body, and its pictures' short-lived links by id.
class LessonTextBody {
  const LessonTextBody({
    required this.body,
    required this.images,
    this.wordCount = 0,
  });

  factory LessonTextBody.fromJson(Map<String, dynamic> j) => LessonTextBody(
    body: (j['body'] as String?) ?? '',
    wordCount: (j['wordCount'] as num?)?.toInt() ?? 0,
    images: {
      for (final i in (j['images'] as List?) ?? const [])
        if ((i as Map)['id'] is String && i['url'] is String)
          i['id'] as String: i['url'] as String,
    },
  );

  final String body;
  final int wordCount;
  final Map<String, String> images;
}

enum QuizQuestionKind { single, multiple, trueFalse, short }

QuizQuestionKind? _kindOf(Object? v) => switch (v) {
  'single' => QuizQuestionKind.single,
  'multiple' => QuizQuestionKind.multiple,
  'true_false' => QuizQuestionKind.trueFalse,
  'short' => QuizQuestionKind.short,
  _ => null,
};

class QuizOption {
  const QuizOption(this.id, this.text);
  final String id;
  final String text;
}

/// A question as a learner sees it: no key.
class QuizQuestion {
  const QuizQuestion({
    required this.id,
    required this.kind,
    required this.prompt,
    required this.options,
    required this.points,
  });
  final String id;
  final QuizQuestionKind kind;
  final String prompt;
  final List<QuizOption> options;
  final int points;
}

class LearnerQuiz {
  const LearnerQuiz({
    required this.passMarkPct,
    required this.attemptsUsed,
    required this.questions,
    this.attemptsLeft,
    this.bestPct,
    this.bestPassed = false,
  });

  factory LearnerQuiz.fromJson(Map<String, dynamic> j) {
    final best = (j['best'] as Map?)?.cast<String, dynamic>();
    return LearnerQuiz(
      passMarkPct: (j['passMarkPct'] as num?)?.toInt() ?? 60,
      attemptsUsed: (j['attemptsUsed'] as num?)?.toInt() ?? 0,
      attemptsLeft: (j['attemptsLeft'] as num?)?.toInt(),
      bestPct: (best?['scorePct'] as num?)?.toInt(),
      bestPassed: best?['passed'] == true,
      questions: [
        for (final raw in (j['questions'] as List?) ?? const [])
          if (_kindOf((raw as Map)['kind']) case final kind?)
            QuizQuestion(
              id: raw['id'] as String,
              kind: kind,
              prompt: (raw['prompt'] as String?) ?? '',
              points: (raw['points'] as num?)?.toInt() ?? 1,
              options: [
                for (final o in (raw['options'] as List?) ?? const [])
                  QuizOption(
                    (o as Map)['id'] as String,
                    (o['text'] as String?) ?? '',
                  ),
              ],
            ),
      ],
    );
  }

  final int passMarkPct;
  final int attemptsUsed;

  /// Null when there is no limit.
  final int? attemptsLeft;
  final int? bestPct;
  final bool bestPassed;
  final List<QuizQuestion> questions;
}

/// One question's result, after an attempt: right or not, and the key.
class RevealedAnswer {
  const RevealedAnswer({
    required this.id,
    required this.right,
    required this.correctOptions,
    required this.acceptedAnswers,
    this.correctAnswer,
    this.explanation,
  });

  final String id;
  final bool right;
  final List<String> correctOptions;
  final bool? correctAnswer;
  final List<String> acceptedAnswers;
  final String? explanation;
}

class QuizResult {
  const QuizResult({
    required this.scorePct,
    required this.earned,
    required this.total,
    required this.passed,
    required this.revealed,
    this.attemptsLeft,
  });

  factory QuizResult.fromJson(Map<String, dynamic> j) => QuizResult(
    scorePct: (j['scorePct'] as num?)?.toInt() ?? 0,
    earned: (j['earned'] as num?)?.toInt() ?? 0,
    total: (j['total'] as num?)?.toInt() ?? 0,
    passed: j['passed'] == true,
    attemptsLeft: (j['attemptsLeft'] as num?)?.toInt(),
    revealed: [
      for (final q in (j['questions'] as List?) ?? const [])
        RevealedAnswer(
          id: (q as Map)['id'] as String,
          right: q['right'] == true,
          correctOptions: [
            for (final o in (q['correctOptions'] as List?) ?? const [])
              o as String,
          ],
          correctAnswer: q['correctAnswer'] as bool?,
          acceptedAnswers: [
            for (final a in (q['acceptedAnswers'] as List?) ?? const [])
              a as String,
          ],
          explanation: q['explanation'] as String?,
        ),
    ],
  );

  final int scorePct;
  final int earned;
  final int total;
  final bool passed;
  final int? attemptsLeft;
  final List<RevealedAnswer> revealed;
}

enum SubmissionState { notStarted, submitted, needsWork, passed }

SubmissionState _stateOf(Object? v) => switch (v) {
  'submitted' => SubmissionState.submitted,
  'needs_work' => SubmissionState.needsWork,
  'passed' => SubmissionState.passed,
  _ => SubmissionState.notStarted,
};

class HandedFile {
  const HandedFile(this.name, this.url);
  final String name;
  final String url;
}

class AssignmentRound {
  const AssignmentRound({
    required this.round,
    required this.state,
    required this.files,
    this.body,
    this.feedback,
    this.scorePct,
  });
  final int round;
  final SubmissionState state;
  final String? body;
  final List<HandedFile> files;
  final String? feedback;
  final int? scorePct;
}

class LearnerAssignment {
  const LearnerAssignment({
    required this.brief,
    required this.images,
    required this.acceptsText,
    required this.acceptsFiles,
    required this.state,
    required this.rounds,
    this.suggestedDays,
  });

  factory LearnerAssignment.fromJson(Map<String, dynamic> j) =>
      LearnerAssignment(
        brief: (j['brief'] as String?) ?? '',
        images: {
          for (final i in (j['images'] as List?) ?? const [])
            if ((i as Map)['id'] is String && i['url'] is String)
              i['id'] as String: i['url'] as String,
        },
        acceptsText: j['acceptsText'] != false,
        acceptsFiles: j['acceptsFiles'] != false,
        suggestedDays: (j['suggestedDays'] as num?)?.toInt(),
        state: _stateOf(j['state']),
        rounds: [
          for (final r in (j['rounds'] as List?) ?? const [])
            AssignmentRound(
              round: ((r as Map)['round'] as num?)?.toInt() ?? 1,
              state: _stateOf(r['state']),
              body: r['body'] as String?,
              feedback: r['feedback'] as String?,
              scorePct: (r['scorePct'] as num?)?.toInt(),
              files: [
                for (final f in (r['files'] as List?) ?? const [])
                  HandedFile(
                    ((f as Map)['name'] as String?) ?? 'file',
                    (f['url'] as String?) ?? '',
                  ),
              ],
            ),
        ],
      );

  final String brief;
  final Map<String, String> images;
  final bool acceptsText;
  final bool acceptsFiles;
  final int? suggestedDays;
  final SubmissionState state;

  /// Latest first.
  final List<AssignmentRound> rounds;
}

/// A file picked to hand in.
class PickedFile {
  const PickedFile({
    required this.name,
    required this.bytes,
    required this.contentType,
  });
  final String name;
  final List<int> bytes;
  final String contentType;
}

/// What a learner may hand in, by extension - as the API takes it.
const handedInTypes = {
  'pdf': 'application/pdf',
  'docx':
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'pptx':
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'png': 'image/png',
  'jpg': 'image/jpeg',
  'jpeg': 'image/jpeg',
  'webp': 'image/webp',
};
const maxHandedInFiles = 5;
const maxHandedInBytes = 20 * 1024 * 1024;

// ------------------------------------------------------------------ gateway

abstract interface class LessonContentGateway {
  /// [seatId] is the learning app's purchase of the course; null for a school's own lesson.
  Future<LessonTextBody> text(String lessonId, {String? seatId});
  Future<LearnerQuiz> quiz(String lessonId, {String? seatId});
  Future<QuizResult> submitQuiz(
    String lessonId,
    Map<String, Object> answers,
    String idempotencyKey, {
    String? seatId,
  });
  Future<LearnerAssignment> assignment(String lessonId, {String? seatId});
  Future<LearnerAssignment> handIn(
    String lessonId, {
    String? body,
    List<PickedFile> files,
    required String idempotencyKey,
    String? seatId,
  });
}

final lessonContentGatewayProvider = Provider<LessonContentGateway>(
  (ref) => ApiLessonContentGateway(ref.watch(apiProvider)),
);

class ApiLessonContentGateway implements LessonContentGateway {
  ApiLessonContentGateway(api.AiSchoolApi client)
    : _dio = signedInDio(client.dio);

  final Dio _dio;

  String _base(String lessonId, String? seatId) => seatId == null
      ? '/v1/learning/content/$lessonId'
      : '/v1/open/purchases/$seatId/lessons/$lessonId';

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      // 409 reads as alreadyHeld: no attempts left, or the assignment is already passed.
      throw LearnFailure.of(error);
    }
  }

  Map<String, dynamic> _map(Response<dynamic> r) =>
      (r.data as Map).cast<String, dynamic>();

  @override
  Future<LessonTextBody> text(String lessonId, {String? seatId}) => _guard(
    () async => LessonTextBody.fromJson(
      _map(await _dio.get<dynamic>('${_base(lessonId, seatId)}/text')),
    ),
  );

  @override
  Future<LearnerQuiz> quiz(String lessonId, {String? seatId}) => _guard(
    () async => LearnerQuiz.fromJson(
      _map(await _dio.get<dynamic>('${_base(lessonId, seatId)}/quiz')),
    ),
  );

  @override
  Future<QuizResult> submitQuiz(
    String lessonId,
    Map<String, Object> answers,
    String idempotencyKey, {
    String? seatId,
  }) => _guard(() async {
    final r = await _dio.post<dynamic>(
      '${_base(lessonId, seatId)}/quiz/attempts',
      data: {'answers': answers, 'idempotencyKey': idempotencyKey},
    );
    return QuizResult.fromJson(_map(r));
  });

  @override
  Future<LearnerAssignment> assignment(String lessonId, {String? seatId}) =>
      _guard(
        () async => LearnerAssignment.fromJson(
          _map(
            await _dio.get<dynamic>('${_base(lessonId, seatId)}/assignment'),
          ),
        ),
      );

  @override
  Future<LearnerAssignment> handIn(
    String lessonId, {
    String? body,
    List<PickedFile> files = const [],
    required String idempotencyKey,
    String? seatId,
  }) => _guard(() async {
    final form = FormData.fromMap({
      if (body != null && body.trim().isNotEmpty) 'body': body.trim(),
      'idempotencyKey': idempotencyKey,
      'files': [
        for (final f in files)
          MultipartFile.fromBytes(
            f.bytes,
            filename: f.name,
            contentType: DioMediaType.parse(f.contentType),
          ),
      ],
    });
    final r = await _dio.post<dynamic>(
      '${_base(lessonId, seatId)}/assignment/submissions',
      data: form,
      options: Options(
        sendTimeout: const Duration(minutes: 2),
        receiveTimeout: const Duration(minutes: 2),
      ),
    );
    return LearnerAssignment.fromJson(_map(r));
  });
}
