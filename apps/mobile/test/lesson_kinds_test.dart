import 'package:ai_school_mobile_core/learn/learn_failure.dart';
import 'package:ai_school_mobile_core/learn/learn_models.dart';
import 'package:ai_school_mobile_core/learn/lessons/lesson_content.dart';
import 'package:ai_school_mobile_core/learn/lessons/lesson_views.dart';
import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_math_fork/flutter_math.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'learn_fakes.dart';
import 'lesson_content_fakes.dart';
import 'support.dart';

/// The lessons the app shows rather than plays (S4-MOB-09): text, quiz,
/// assignment and file, each finishing the lesson as a video watched to the
/// end does - one completed progress packet.

Future<FakeLearnGateway> _open(
  WidgetTester tester,
  LessonKind kind,
  FakeLessonContent content,
) async {
  final learn = FakeLearnGateway(courses: {motion.id: courseWith(kind)});
  phoneSized(tester);
  await pumpApp(
    tester,
    Flavor.parent,
    store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
    family: FakeFamilyGateway([kavya, arjun]),
    learn: learn,
    videos: FakeVideos(),
    overrides: [lessonContentGatewayProvider.overrideWithValue(content)],
  );
  GoRouter.of(
    tester.element(find.byType(Scaffold).first),
  ).push('/learn/course/course-motion/lesson/item-1');
  await tester.pumpAndSettle();
  return learn;
}

Future<void> _tapVisible(WidgetTester tester, Finder f) async {
  await tester.ensureVisible(f);
  await tester.pumpAndSettle();
  await tester.tap(f);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('a text lesson reads with its maths, and finishing it records '
      'the lesson done - no video asked for', (tester) async {
    final content = FakeLessonContent();
    final learn = await _open(tester, LessonKind.text, content);

    expect(find.byKey(const Key('lesson-text')), findsOneWidget);
    expect(find.text('Speed'), findsOneWidget);
    expect(find.byType(Math), findsOneWidget);
    expect(find.text('2 min read'), findsOneWidget);
    expect(learn.playbackCalls, 0, reason: 'nothing to stream');
    expect(content.seats, [null], reason: 'a school pupil: no purchase');

    await _tapVisible(tester, find.byKey(const Key('text-read')));
    final packet = learn.synced.single.single;
    expect(packet.contentItemId, 'item-1');
    expect(packet.completed, isTrue);
    expect(find.byKey(const Key('lesson-complete')), findsOneWidget);
  });

  testWidgets('a text lesson that cannot load says so, and retries', (
    tester,
  ) async {
    final content = FakeLessonContent()
      ..failure = const LearnFailure(LearnFailureKind.server);
    await _open(tester, LessonKind.text, content);
    expect(find.byKey(const Key('lesson-text')), findsNothing);

    content.failure = null;
    await _tapVisible(tester, find.text('Try again'));
    expect(find.byKey(const Key('lesson-text')), findsOneWidget);
  });

  testWidgets('a quiz: unanswered is not sent; a miss shows the key and '
      'offers another go; a pass finishes the lesson', (tester) async {
    final content = FakeLessonContent();
    final learn = await _open(tester, LessonKind.quiz, content);
    expect(find.byKey(const Key('lesson-quiz')), findsOneWidget);
    expect(find.text('Pass mark 50%'), findsOneWidget);

    await _tapVisible(tester, find.byKey(const Key('quiz-submit')));
    expect(content.attempts, isEmpty);
    expect(find.text('Answer every question first.'), findsOneWidget);

    await _tapVisible(tester, find.byKey(const Key('opt-b')));
    await _tapVisible(tester, find.byKey(const Key('opt-false')));
    await _tapVisible(tester, find.byKey(const Key('quiz-submit')));
    expect(content.attempts.single, {'q1': 'b', 'q2': false});
    expect(find.text('You scored 50% (1 of 2)'), findsOneWidget);
    expect(find.text('100 ÷ 2 = 50.'), findsOneWidget);
    expect(learn.synced, isEmpty, reason: 'not passed, not done');

    await _tapVisible(tester, find.byKey(const Key('quiz-again')));
    await _tapVisible(tester, find.byKey(const Key('opt-a')));
    await _tapVisible(tester, find.byKey(const Key('opt-false')));
    await _tapVisible(tester, find.byKey(const Key('quiz-submit')));
    expect(find.text('You scored 100% (2 of 2)'), findsOneWidget);
    expect(learn.synced.single.single.completed, isTrue);
  });

  testWidgets('a quiz sent offline keeps the answers, says so, and the '
      'second send is the same attempt', (tester) async {
    final content = FakeLessonContent()
      ..sendFailure = const LearnFailure(LearnFailureKind.offline);
    final learn = await _open(tester, LessonKind.quiz, content);

    await _tapVisible(tester, find.byKey(const Key('opt-a')));
    await _tapVisible(tester, find.byKey(const Key('opt-false')));
    await _tapVisible(tester, find.byKey(const Key('quiz-submit')));
    expect(content.attempts, isEmpty);
    expect(find.byKey(const Key('quiz-result')), findsNothing);
    expect(
      find.text(
        'You are offline. Your answers are kept here - check them when you '
        'are back online.',
      ),
      findsOneWidget,
    );

    await _tapVisible(tester, find.byKey(const Key('quiz-submit')));
    expect(content.attempts.single, {'q1': 'a', 'q2': false});
    expect(content.attemptKeys.toSet(), hasLength(1), reason: 'one attempt');
    expect(learn.synced.single.single.completed, isTrue);
  });

  testWidgets('an assignment: nothing to hand in is refused here; words go '
      'in and it waits for the teacher', (tester) async {
    final content = FakeLessonContent();
    final learn = await _open(tester, LessonKind.assignment, content);
    expect(find.text('3 days'), findsOneWidget);

    await _tapVisible(tester, find.byKey(const Key('assignment-hand-in')));
    expect(content.handIns, isEmpty);
    expect(find.text('Write something or add a file first.'), findsOneWidget);

    await tester.enterText(
      find.byKey(const Key('assignment-words')),
      '  1.2 km in 15 minutes: 4.8 km/h  ',
    );
    await _tapVisible(tester, find.byKey(const Key('assignment-hand-in')));
    expect(content.handIns.single, '1.2 km in 15 minutes: 4.8 km/h');
    expect(
      find.text('Handed in. Your teacher will review it.'),
      findsOneWidget,
    );
    expect(learn.synced, isEmpty, reason: 'done when the teacher passes it');
  });

  testWidgets('an assignment the teacher passed shows their word, closes the '
      'form, and finishes the lesson', (tester) async {
    final content = FakeLessonContent()
      ..assignmentValue = const LearnerAssignment(
        brief: 'Time a walk.',
        images: {},
        acceptsText: true,
        acceptsFiles: false,
        state: SubmissionState.passed,
        rounds: [
          AssignmentRound(
            round: 1,
            state: SubmissionState.passed,
            body: '4.8 km/h',
            files: [],
            feedback: 'Well measured.',
            scorePct: 90,
          ),
        ],
      );
    final learn = await _open(tester, LessonKind.assignment, content);
    expect(find.text('Passed with 90% - this lesson is done.'), findsOneWidget);
    expect(find.text('Well measured.'), findsOneWidget);
    expect(find.byKey(const Key('assignment-form')), findsNothing);
    expect(learn.synced.single.single.completed, isTrue);
  });

  testWidgets('a file lesson is offered to open, not shown as unplayable', (
    tester,
  ) async {
    final content = FakeLessonContent();
    final learn =
        FakeLearnGateway(courses: {motion.id: courseWith(LessonKind.notes)})
          ..grant = PlaybackGrant(
            url: '/v1/learning/media/grant-pdf',
            contentType: 'application/pdf',
            expiresAt: DateTime.utc(2026, 10, 29, 10, 10),
          );
    phoneSized(tester);
    await pumpApp(
      tester,
      Flavor.parent,
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      family: FakeFamilyGateway([kavya, arjun]),
      learn: learn,
      videos: FakeVideos(),
      overrides: [lessonContentGatewayProvider.overrideWithValue(content)],
    );
    GoRouter.of(
      tester.element(find.byType(Scaffold).first),
    ).push('/learn/course/course-motion/lesson/item-1');
    await tester.pumpAndSettle();

    expect(find.byType(FileLessonCard), findsOneWidget);
    expect(find.text('PDF'), findsOneWidget);
    expect(find.text('Open the file'), findsOneWidget);
  });
}
