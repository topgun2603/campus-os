import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart';
import 'package:campus_os_mobile_core/store.dart';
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

// The Learn app's vertical lessons (S4-MOB-06), moved from apps/mobile's
// lesson_test.dart with the Learn app (S4-MOB-07).
void main() {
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
