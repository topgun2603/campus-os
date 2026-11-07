import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/community/community.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'community_fakes.dart';
import 'learn_fakes.dart';
import 'support.dart';

/// A course's reviews and doubts in the learning app (S4-MOB-10): the
/// rating summary and the reviews, paged and filtered by star; rating the
/// course; the doubts, filtered; asking one; a thread, replying and marking
/// the answer. What must hold: each filter asks the server again rather than
/// narrowing what the phone holds, a write carries its key, and offline the
/// learner is told their words are kept.

Future<FakeCommunity> openCourse(
  WidgetTester tester, {
  FakeCommunity? community,
}) async {
  final fake = community ?? FakeCommunity();
  phoneSized(tester);
  await pumpApp(
    tester,
    Flavor.learn,
    store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
    learn: FakeLearnGateway(
      catalogueValue: catalogue,
      courses: {motion.id: heldMotion},
      entitlementsValue: const [
        Entitlement(
          courseId: 'course-motion',
          courseTitle: 'Motion and measurement',
          active: true,
        ),
      ],
    ),
    overrides: [communityGatewayProvider.overrideWithValue(fake)],
  );
  await tester.tap(find.byKey(const Key('my-course-course-motion')));
  await tester.pumpAndSettle();
  return fake;
}

Future<void> tapKey(WidgetTester tester, String key) async {
  final f = find.byKey(Key(key));
  await tester.ensureVisible(f);
  await tester.pumpAndSettle();
  await tester.tap(f);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets(
    'the course page: the rating, the reviews paged, a star filters by asking again',
    (tester) async {
      final fake = await openCourse(tester);
      await tapKey(tester, 'course-tab-2'); // Reviews
      await tester.ensureVisible(find.byKey(const Key('rating-summary')));
      expect(
        find.descendant(
          of: find.byKey(const Key('rating-summary')),
          matching: find.text('4.1'),
        ),
        findsOneWidget,
      );
      expect(find.text('12 ratings'), findsOneWidget);
      expect(
        find.text('Clear and patient. The worked examples made it click.'),
        findsOneWidget,
      );
      expect(find.text('Reply from Meera Pillai'), findsOneWidget);
      expect(
        find.byKey(const Key('review-r3')),
        findsNothing,
        reason: 'page two not yet asked for',
      );

      await tapKey(tester, 'reviews-more');
      expect(fake.reviewQueries.last, (page: 2, stars: null));
      expect(find.byKey(const Key('review-r3')), findsOneWidget);

      await tapKey(tester, 'bar-4');
      expect(fake.reviewQueries.last, (page: 1, stars: 4));
      expect(find.byKey(const Key('review-r1')), findsNothing);
      expect(find.byKey(const Key('review-r2')), findsOneWidget);
      await tapKey(tester, 'reviews-all');
      expect(fake.reviewQueries.last.stars, isNull);
    },
  );

  testWidgets(
    'rating the course: stars and words go to the server, and the button shows them',
    (tester) async {
      final fake = await openCourse(tester);
      await tapKey(tester, 'course-tab-2'); // Reviews
      await tapKey(tester, 'rate-course');
      expect(find.text('How was this course?'), findsOneWidget);
      await tester.tap(find.byKey(const Key('rate-save')));
      await tester.pump();
      expect(fake.written, isEmpty, reason: 'no stars, nothing to post');
      await tester.tap(find.byKey(const Key('star-4')));
      await tester.pump();
      expect(find.text('Very good'), findsOneWidget);
      await tester.enterText(
        find.byKey(const Key('rate-words')),
        'Clear lessons',
      );
      await tapKey(tester, 'rate-save');
      expect(fake.written.single, (stars: 4, body: 'Clear lessons'));
      expect(find.text('4 ★ Your rating'), findsOneWidget);
    },
  );

  testWidgets(
    'rating offline: the words are kept on the phone, and the learner is told',
    (tester) async {
      final fake = FakeCommunity()
        ..writeFailure = const LearnFailure(LearnFailureKind.offline);
      await openCourse(tester, community: fake);
      await tapKey(tester, 'course-tab-2'); // Reviews
      await tapKey(tester, 'rate-course');
      await tester.tap(find.byKey(const Key('star-5')));
      await tester.pump();
      await tapKey(tester, 'rate-save');
      expect(
        find.text(
          'Saved on this phone. It will post when you are back online.',
        ),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'doubts: waiting, answered and mine ask the server again; asking carries a key',
    (tester) async {
      final fake = await openCourse(tester);
      await tapKey(tester, 'course-tab-0'); // About, with the doubts
      await tester.ensureVisible(find.byKey(const Key('course-doubts')));
      await tester.pumpAndSettle();
      expect(
        find.text('Why is the discriminant negative here?'),
        findsOneWidget,
      );
      expect(find.text('Waiting 2'), findsOneWidget);

      await tapKey(tester, 'doubts-waiting');
      expect(fake.doubtQueries.last.answered, false);
      expect(find.text('Why is the discriminant negative here?'), findsNothing);
      await tapKey(tester, 'doubts-waiting');
      await tapKey(tester, 'doubts-mine');
      expect(fake.doubtQueries.last.mine, isTrue);
      await tapKey(tester, 'doubts-mine');

      await tapKey(tester, 'ask-doubt');
      await tapKey(tester, 'doubt-post');
      expect(find.text('Write at least 3 characters.'), findsOneWidget);
      expect(fake.asked, isEmpty);
      await tester.enterText(
        find.byKey(const Key('doubt-title')),
        'Why divide by 2a?',
      );
      await tester.enterText(
        find.byKey(const Key('doubt-body')),
        'Where does it come from?',
      );
      await tapKey(tester, 'doubt-post');
      expect(fake.asked.single.title, 'Why divide by 2a?');
      expect(fake.asked.single.key, startsWith('doubt-'));
      // The new doubt's thread opens.
      expect(find.byKey(const Key('doubt-thread')), findsOneWidget);
    },
  );

  testWidgets(
    'a thread: the teacher marked, the answer marked; a reply and a new answer go up',
    (tester) async {
      final fake = await openCourse(tester);
      await tapKey(tester, 'course-tab-0'); // About, with the doubts
      await tapKey(tester, 'doubt-d1');
      expect(find.byKey(const Key('doubt-thread')), findsOneWidget);
      expect(find.text('Teacher'), findsOneWidget);
      expect(find.text('Answer'), findsOneWidget);

      await tester.enterText(
        find.byKey(const Key('reply-field')),
        'Thank you!',
      );
      await tapKey(tester, 'reply-send');
      expect(fake.replies.single.body, 'Thank you!');
      expect(fake.replies.single.key, startsWith('doubt-reply-'));

      await tapKey(tester, 'mark-c1');
      expect(fake.marked.single, 'c1');
    },
  );

  testWidgets('a lesson offers its own doubts: "This lesson" asks by lesson', (
    tester,
  ) async {
    final fake = await openCourse(tester);
    await tapKey(tester, 'course-start');
    await tapKey(tester, 'course-tab-1'); // the lesson's Doubts
    await tapKey(tester, 'doubts-lesson');
    expect(fake.doubtQueries.last.lessonId, 'item-1');
    expect(find.text('Why is the discriminant negative here?'), findsOneWidget);
    expect(find.text('How do I choose the middle-term split?'), findsNothing);
  });
}
