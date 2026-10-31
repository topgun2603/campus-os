import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:built_collection/built_collection.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api.dart';
import '../learn_failure.dart';
import '../preview.dart';
import 'practice_models.dart';

/// Practice sets (S3-API-36): questions a pupil answers, marked by the
/// server. [ApiPracticeGateway] is what the app runs on; the preview and
/// unavailable gateways are fixtures for tests and the gallery.
///
/// The server serves a set with no answers or explanations: those come back
/// with a recorded attempt, so [attempt] is how a pupil learns what was right.
abstract interface class PracticeGateway {
  /// The sets offered to [studentId]: the teacher's, then suggested ones.
  Future<List<PracticeSet>> sets(String studentId);

  /// Records one go and returns the server's marking. Idempotent on
  /// [idempotencyKey]: a replay returns the same attempt.
  Future<PracticeResult> attempt({
    required String studentId,
    required String setId,
    required Map<String, int?> choices,
    required String clientTs,
    required String idempotencyKey,
  });
}

class UnavailablePracticeGateway implements PracticeGateway {
  const UnavailablePracticeGateway();

  @override
  Future<List<PracticeSet>> sets(String studentId) async =>
      throw const FeatureUnavailable('practice');

  @override
  Future<PracticeResult> attempt({
    required String studentId,
    required String setId,
    required Map<String, int?> choices,
    required String clientTs,
    required String idempotencyKey,
  }) async => throw const FeatureUnavailable('practice');
}

/// Over the generated client. Every method throws [LearnFailure].
class ApiPracticeGateway implements PracticeGateway {
  ApiPracticeGateway(this.client);

  final api.AiSchoolApi client;

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw LearnFailure.of(error);
    }
  }

  static T _body<T>(T? data) =>
      data ?? (throw const LearnFailure(LearnFailureKind.server));

  @override
  Future<List<PracticeSet>> sets(String studentId) => _guard(() async {
    final rows = _body(
      (await client.getLearningApi().listPracticeSets(
        studentId: studentId,
      )).data,
    );
    return [
      for (final r in rows)
        PracticeSet(
          id: r.id,
          title: r.title,
          subjectName: r.subjectName,
          topic: r.topic,
          source: r.source_.name == 'suggested'
              ? PracticeSource.suggested
              : PracticeSource.teacher,
          reason: r.reason,
          questions: [
            for (final q in r.questions)
              PracticeQuestion(
                id: q.id,
                prompt: q.prompt,
                options: q.options.toList(),
              ),
          ],
        ),
    ];
  });

  @override
  Future<PracticeResult> attempt({
    required String studentId,
    required String setId,
    required Map<String, int?> choices,
    required String clientTs,
    required String idempotencyKey,
  }) => _guard(() async {
    final record = _body(
      (await client.getLearningApi().recordPracticeAttempt(
        setId: setId,
        recordPracticeAttempt: api.RecordPracticeAttempt(
          (b) => b
            ..studentId = studentId
            ..responses = ListBuilder([
              for (final e in choices.entries)
                api.PracticeResponse(
                  (r) => r
                    ..questionId = e.key
                    ..choice = e.value,
                ),
            ])
            ..clientTs = clientTs
            ..idempotencyKey = idempotencyKey,
        ),
      )).data,
    );
    return PracticeResult(
      correct: record.correct.toInt(),
      total: record.total.toInt(),
      revealed: [
        for (final i in record.review)
          PracticeQuestion(
            id: i.questionId,
            prompt: i.prompt,
            options: i.options.toList(),
            answer: i.answer.toInt(),
            explanation: i.explanation,
          ),
      ],
    );
  });
}

class PreviewPracticeGateway implements PracticeGateway {
  const PreviewPracticeGateway();

  @override
  Future<List<PracticeSet>> sets(String studentId) async => previewSets;

  @override
  Future<PracticeResult> attempt({
    required String studentId,
    required String setId,
    required Map<String, int?> choices,
    required String clientTs,
    required String idempotencyKey,
  }) async {
    final set = previewSets.firstWhere((s) => s.id == setId);
    return PracticeResult(
      correct: [
        for (final q in set.questions)
          if (choices[q.id] == q.answer) q,
      ].length,
      total: set.questions.length,
      revealed: set.questions,
    );
  }

  static const previewSets = [
    PracticeSet(
      id: 'ps-quadratics',
      title: 'Quadratics · quick six',
      subjectName: 'Maths',
      topic: 'Quadratic equations',
      questions: [
        PracticeQuestion(
          id: 'q1',
          prompt: 'What are the roots of x² − 5x + 6 = 0?',
          options: ['2 and 3', '−2 and −3', '1 and 6', '−1 and 6'],
          answer: 0,
          explanation: 'x² − 5x + 6 = (x − 2)(x − 3), so x = 2 or x = 3.',
        ),
        PracticeQuestion(
          id: 'q2',
          prompt: 'The discriminant of x² + 4x + 4 is…',
          options: ['0', '4', '8', '−8'],
          answer: 0,
          explanation:
              'b² − 4ac = 16 − 16 = 0, so the equation has one repeated root.',
        ),
        PracticeQuestion(
          id: 'q3',
          prompt: 'To complete the square on x² + 6x, add…',
          options: ['9', '6', '3', '36'],
          answer: 0,
          explanation: 'Half of 6 is 3, and 3² = 9: x² + 6x + 9 = (x + 3)².',
        ),
        PracticeQuestion(
          id: 'q4',
          prompt: 'How many real roots does x² + 1 = 0 have?',
          options: ['None', 'One', 'Two', 'Infinitely many'],
          answer: 0,
          explanation:
              'x² = −1 has no real solution: a square is never negative.',
        ),
        PracticeQuestion(
          id: 'q5',
          prompt: 'If one root of x² − 7x + k = 0 is 2, then k is…',
          options: ['10', '5', '14', '−10'],
          answer: 0,
          explanation: 'Put x = 2: 4 − 14 + k = 0, so k = 10.',
        ),
        PracticeQuestion(
          id: 'q6',
          prompt: 'The sum of the roots of 2x² − 8x + 3 = 0 is…',
          options: ['4', '−4', '8', '3/2'],
          answer: 0,
          explanation: 'Sum of roots = −b/a = 8/2 = 4.',
        ),
      ],
    ),
    PracticeSet(
      id: 'ps-fractions',
      title: 'Fractions, one more time',
      subjectName: 'Maths',
      topic: 'Fractions',
      source: PracticeSource.suggested,
      reason: 'Fractions tripped you up in last week’s class test.',
      questions: [
        PracticeQuestion(
          id: 'f1',
          prompt: '3/4 + 1/8 = ?',
          options: ['7/8', '4/12', '1/2', '5/8'],
          answer: 0,
          explanation: '3/4 is 6/8, and 6/8 + 1/8 = 7/8.',
        ),
        PracticeQuestion(
          id: 'f2',
          prompt: 'Which is the largest?',
          options: ['5/6', '3/4', '2/3', '7/12'],
          answer: 0,
          explanation: 'In twelfths: 10/12, 9/12, 8/12, 7/12.',
        ),
        PracticeQuestion(
          id: 'f3',
          prompt: '2/3 × 9/10 = ?',
          options: ['3/5', '18/13', '11/13', '6/5'],
          answer: 0,
          explanation: '(2 × 9)/(3 × 10) = 18/30 = 3/5.',
        ),
        PracticeQuestion(
          id: 'f4',
          prompt: '1 ÷ 1/4 = ?',
          options: ['4', '1/4', '0.4', '2'],
          answer: 0,
          explanation: 'Dividing by 1/4 is multiplying by 4.',
        ),
      ],
    ),
    PracticeSet(
      id: 'ps-heart',
      title: 'Parts of the heart',
      subjectName: 'Science',
      topic: 'Circulation',
      questions: [
        PracticeQuestion(
          id: 'h1',
          prompt: 'Which chamber pumps blood to the whole body?',
          options: [
            'Left ventricle',
            'Right ventricle',
            'Left atrium',
            'Right atrium',
          ],
          answer: 0,
          explanation:
              'The left ventricle has the thickest wall: it pushes blood out '
              'through the aorta.',
        ),
        PracticeQuestion(
          id: 'h2',
          prompt: 'Blood going to the lungs leaves the heart through the…',
          options: ['Pulmonary artery', 'Aorta', 'Vena cava', 'Pulmonary vein'],
          answer: 0,
          explanation:
              'The pulmonary artery is the one artery that carries '
              'oxygen-poor blood.',
        ),
        PracticeQuestion(
          id: 'h3',
          prompt: 'How many chambers does a human heart have?',
          options: ['Four', 'Two', 'Three', 'Six'],
          answer: 0,
          explanation: 'Two atria on top, two ventricles below.',
        ),
      ],
    ),
    PracticeSet(
      id: 'ps-tenses',
      title: 'Tenses warm-up',
      subjectName: 'English',
      topic: 'Grammar',
      questions: [
        PracticeQuestion(
          id: 't1',
          prompt: 'She ___ to school every day.',
          options: ['walks', 'walk', 'walking', 'is walk'],
          answer: 0,
          explanation: 'A habit in the present: the simple present, "walks".',
        ),
        PracticeQuestion(
          id: 't2',
          prompt: 'By next June we ___ our exams.',
          options: [
            'will have finished',
            'finished',
            'are finishing',
            'have finish',
          ],
          answer: 0,
          explanation:
              'Something complete before a time in the future: the future '
              'perfect.',
        ),
        PracticeQuestion(
          id: 't3',
          prompt: 'They ___ cricket when it started to rain.',
          options: ['were playing', 'played', 'play', 'have played'],
          answer: 0,
          explanation:
              'An action in progress, interrupted: the past continuous.',
        ),
      ],
    ),
  ];
}

final practiceGatewayProvider = Provider<PracticeGateway>(
  (ref) => ApiPracticeGateway(ref.watch(apiProvider)),
);
