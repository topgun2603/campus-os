import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/learn/learn_failure.dart';
import 'package:ai_school_mobile/src/learn/learn_models.dart';
import 'package:ai_school_mobile/src/learn/lesson_screen.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'learn_fakes.dart';
import 'support.dart';

const lessonPath = '/learn/course/course-motion/lesson/item-1';

/// Signed in to the parent app with Kavya selected, on the first lesson.
Future<MemoryKeyValueStore> openLesson(
  WidgetTester tester, {
  required FakeLearnGateway learn,
  required FakeVideos videos,
  Flavor flavor = Flavor.parent,
  MemoryKeyValueStore? store,
}) async {
  final kept =
      store ?? MemoryKeyValueStore({StoreKeys.session: storedSession()});
  phoneSized(tester);
  await pumpApp(
    tester,
    flavor,
    store: kept,
    family: FakeFamilyGateway([kavya, arjun]),
    learn: learn,
    videos: videos,
  );
  GoRouter.of(tester.element(find.byType(Scaffold).first)).push(lessonPath);
  await tester.pumpAndSettle();
  return kept;
}

/// Plays from [from] to [to] seconds, a second at a time, then pauses.
Future<void> watch(
  WidgetTester tester,
  FakeLessonVideo video,
  int from,
  int to,
) async {
  await tester.tap(find.byKey(const Key('play-pause')));
  await tester.pump();
  for (var s = from; s <= to; s++) {
    video.at(Duration(seconds: s));
    await tester.pump();
  }
  await tester.tap(find.byKey(const Key('play-pause')));
  await tester.pumpAndSettle();
}

void main() {
  group('WatchTally', () {
    test('counts forward play a step at a time, not seeks or pauses', () {
      final tally = WatchTally()
        ..tick(position: Duration.zero, playing: true)
        ..tick(position: const Duration(seconds: 1), playing: true)
        ..tick(position: const Duration(seconds: 2), playing: true)
        // Dragged to near the end: not ten minutes watched.
        ..tick(position: const Duration(minutes: 9), playing: true)
        ..tick(position: const Duration(minutes: 9, seconds: 1), playing: true)
        // Paused, and the position reported again.
        ..tick(position: const Duration(minutes: 9, seconds: 2), playing: false)
        // Rewound to rewatch: furthest stays where it was.
        ..tick(position: const Duration(seconds: 30), playing: true)
        ..tick(position: const Duration(seconds: 31), playing: true);

      expect(tally.take(), 4000);
      expect(tally.take(), 0, reason: 'taken once');
      expect(
        tally.furthestMs,
        const Duration(minutes: 9, seconds: 2).inMilliseconds,
      );
    });
  });

  testWidgets('plays the grant’s link, resolved against this build’s API', (
    tester,
  ) async {
    final videos = FakeVideos();
    await openLesson(tester, learn: FakeLearnGateway(), videos: videos);

    expect(find.byType(LessonScreen), findsOneWidget);
    expect(
      videos.last.url.toString(),
      'https://api.example.test/v1/learning/media/grant-abc',
    );
    expect(find.byKey(const Key('video-view')), findsOneWidget);
    expect(find.text('Lesson 1 of 2'), findsOneWidget);

    await tester.tap(find.byKey(const Key('play-pause')));
    await tester.pump();
    expect(videos.last.isPlaying, isTrue);
  });

  testWidgets('pausing sends the child’s progress, under a stable key', (
    tester,
  ) async {
    final learn = FakeLearnGateway();
    final videos = FakeVideos();
    final store = await openLesson(tester, learn: learn, videos: videos);

    await watch(tester, videos.last, 0, 5);

    final packet = learn.synced.single.single;
    expect(packet.studentId, kavya.id);
    expect(packet.contentItemId, 'item-1');
    expect(packet.watchedMs, 5000);
    expect(packet.furthestPositionMs, 5000);
    expect(packet.completed, isFalse);
    expect(packet.idempotencyKey, 'progress:child-kavya:item-1:1');
    // The tally lives in the local database and goes through the outbox
    // (S3-MOB-04), not the key-value store.
    expect(store.values.containsKey(StoreKeys.learnProgress), isFalse);
    expect(find.byKey(const Key('progress-notice')), findsNothing);
  });

  testWidgets(
    'offline, progress waits on the phone and the replay is the same packet',
    (tester) async {
      final learn = FakeLearnGateway()
        ..syncFailure = const LearnFailure(LearnFailureKind.offline);
      final videos = FakeVideos();
      await openLesson(tester, learn: learn, videos: videos);

      await watch(tester, videos.last, 0, 3);
      expect(
        find.text(
          'Progress is saved on this phone and sent when you are back online.',
        ),
        findsOneWidget,
      );
      final first = learn.synced.single.single;

      // Back online; the same tally goes again, under the same key, so a server
      // that did hear the first one keeps one row and moves nothing.
      learn.syncFailure = null;
      await tester.tap(find.byKey(const Key('play-pause')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('play-pause')));
      await tester.pumpAndSettle();

      final replay = learn.synced.last.single;
      expect(replay.idempotencyKey, first.idempotencyKey);
      expect(replay.watchedMs, first.watchedMs);
      expect(find.byKey(const Key('progress-notice')), findsNothing);
    },
  );

  testWidgets('a refusal keeps the progress and says why', (tester) async {
    final learn = FakeLearnGateway()
      ..syncFailure = const LearnFailure(LearnFailureKind.forbidden);
    final videos = FakeVideos();
    await openLesson(tester, learn: learn, videos: videos);

    await watch(tester, videos.last, 0, 2);
    expect(
      find.textContaining("Kavya Iyer's progress is saved on this phone"),
      findsOneWidget,
    );
    // Kept, not dropped: it goes once the API lets guardians record it.
    expect(learn.synced.single.single.watchedMs, 2000);
  });

  testWidgets('reaching the end marks the lesson finished', (tester) async {
    final learn = FakeLearnGateway();
    final videos = FakeVideos();
    await openLesson(tester, learn: learn, videos: videos);
    final video = videos.last..total = const Duration(seconds: 20);

    await watch(tester, video, 0, 20);
    expect(learn.synced.first.single.completed, isTrue);
  });

  testWidgets('the student app records nothing against a child', (
    tester,
  ) async {
    final learn = FakeLearnGateway();
    final videos = FakeVideos();
    await openLesson(
      tester,
      learn: learn,
      videos: videos,
      flavor: Flavor.student,
    );

    await watch(tester, videos.last, 0, 3);
    expect(learn.synced, isEmpty);
  });

  testWidgets(
    'an expired link is fetched again, once, and resumes where it was',
    (tester) async {
      final learn = FakeLearnGateway();
      final videos = FakeVideos();
      await openLesson(tester, learn: learn, videos: videos);

      videos.last.at(const Duration(seconds: 42), playing: true, error: true);
      await tester.pumpAndSettle();

      expect(learn.playbackCalls, 2);
      expect(videos.made, hasLength(2));
      expect(videos.made.first.disposed, isTrue);
      expect(videos.last.seeks, [const Duration(seconds: 42)]);
      expect(find.byKey(const Key('video-view')), findsOneWidget);

      // A second failure is an error, with a way to try again.
      videos.last.at(const Duration(seconds: 43), error: true);
      await tester.pumpAndSettle();
      expect(learn.playbackCalls, 2);
      expect(find.byKey(const Key('state-error')), findsOneWidget);
    },
  );

  testWidgets('a premium lesson without a seat sends them back to buy', (
    tester,
  ) async {
    final learn = FakeLearnGateway()
      ..playbackFailure = const LearnFailure(LearnFailureKind.notEntitled);
    phoneSized(tester);
    await pumpApp(
      tester,
      Flavor.parent,
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      family: FakeFamilyGateway([kavya]),
      learn: learn,
    );
    GoRouter.of(
      tester.element(find.byType(Scaffold).first),
    ).push('/learn/course/course-motion');
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('lesson-item-1')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('state-noPermission')), findsOneWidget);
    expect(find.text('This lesson is part of a paid course'), findsOneWidget);
    await tester.tap(find.text('Back to the course'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('buy')), findsOneWidget);
  });

  testWidgets('offline before the lesson loads is the offline state', (
    tester,
  ) async {
    final learn = FakeLearnGateway()
      ..playbackFailure = const LearnFailure(LearnFailureKind.offline);
    final videos = FakeVideos();
    await openLesson(tester, learn: learn, videos: videos);
    expect(find.byKey(const Key('state-offline')), findsOneWidget);

    learn.playbackFailure = null;
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('video-view')), findsOneWidget);
  });

  testWidgets('a lesson with no media yet says so', (tester) async {
    final learn = FakeLearnGateway()
      ..playbackFailure = const LearnFailure(LearnFailureKind.notFound);
    await openLesson(tester, learn: learn, videos: FakeVideos());
    expect(find.text('No video for this lesson yet'), findsOneWidget);
  });

  testWidgets('notes are not played as a video, but offered to open', (
    tester,
  ) async {
    final learn = FakeLearnGateway()
      ..grant = PlaybackGrant(
        url: '/v1/learning/media/notes',
        contentType: 'application/pdf',
        expiresAt: DateTime.utc(2026),
      );
    final videos = FakeVideos();
    await openLesson(tester, learn: learn, videos: videos);
    expect(videos.made, isEmpty);
    // S4-MOB-09: a file lesson opens in the phone's own viewer.
    expect(find.text('Open the file'), findsOneWidget);
  });

  testWidgets('next goes to the following lesson', (tester) async {
    final learn = FakeLearnGateway();
    final videos = FakeVideos();
    await openLesson(tester, learn: learn, videos: videos);

    await tester.ensureVisible(find.byKey(const Key('next-lesson')));
    await tester.tap(find.byKey(const Key('next-lesson')));
    await tester.pumpAndSettle();
    expect(find.text('Lesson 2 of 2'), findsOneWidget);
    expect(find.byKey(const Key('next-lesson')), findsNothing);
  });

  group('a vertical lesson (S4-MOB-06)', () {
    CourseDetail withFirst({required bool vertical}) => CourseDetail(
      course: motion,
      ownerName: 'Meera Pillai',
      lessons: [
        Lesson(
          contentItemId: lessonOne.contentItemId,
          position: 1,
          title: lessonOne.title,
          kind: LessonKind.video,
          durationSeconds: 60,
          vertical: vertical,
        ),
        lessonTwo,
      ],
    );

    testWidgets('fills the screen in a 9:16 frame in the learning app', (
      tester,
    ) async {
      await openLesson(
        tester,
        flavor: Flavor.learn,
        learn: FakeLearnGateway(
          courses: {motion.id: withFirst(vertical: true)},
        ),
        videos: FakeVideos(),
      );
      final frame = find.byKey(const Key('lesson-vertical'));
      expect(frame, findsOneWidget);
      final picture = tester.getSize(
        find.descendant(of: frame, matching: find.byType(SizedBox)).first,
      );
      expect(picture.height / picture.width, closeTo(16 / 9, 0.01));
      // Taller than the wide frame would be, and near the screen's height.
      final screen = tester.view.physicalSize / tester.view.devicePixelRatio;
      expect(picture.height, greaterThan(screen.height * 0.6));
    });

    testWidgets('a wide lesson keeps the wide frame', (tester) async {
      await openLesson(
        tester,
        flavor: Flavor.learn,
        learn: FakeLearnGateway(
          courses: {motion.id: withFirst(vertical: false)},
        ),
        videos: FakeVideos(),
      );
      expect(find.byKey(const Key('lesson-vertical')), findsNothing);
    });
  });
}
