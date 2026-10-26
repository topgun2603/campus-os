import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/learn/learn_failure.dart';
import 'package:ai_school_mobile/src/learn/learn_models.dart';
import 'package:ai_school_mobile/src/learn/store_screen.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'learn_fakes.dart';
import 'support.dart';

MemoryKeyValueStore signedIn() =>
    MemoryKeyValueStore({StoreKeys.session: storedSession()});

ChildProgress kavyaOn(
  int done,
  int total, {
  int watchedMs = 0,
  DateTime? finished,
}) => ChildProgress(
  studentId: kavya.id,
  studentName: kavya.fullName,
  requiredComplete: done,
  requiredTotal: total,
  watchedMs: watchedMs,
  completedAt: finished,
);

void main() {
  testWidgets(
    'the parent home shows the selected child’s courses and how far they got',
    (tester) async {
      phoneSized(tester);
      final learn = FakeLearnGateway(
        entitlementsValue: [
          held(motion.id, studentId: kavya.id, name: kavya.fullName),
          held(quadratics.id, studentId: arjun.id, name: arjun.fullName),
        ],
        progressValue: {
          motion.id: [kavyaOn(1, 2, watchedMs: 12 * 60000)],
        },
      );
      await pumpApp(
        tester,
        Flavor.parent,
        store: signedIn(),
        family: FakeFamilyGateway([kavya, arjun]),
        learn: learn,
      );

      expect(find.text('Kavya Iyer\'s courses'), findsOneWidget);
      expect(find.byKey(Key('my-course-${motion.id}')), findsOneWidget);
      expect(find.text('1 of 2 lessons done · 12 min watched'), findsOneWidget);
      // Arjun's course is not Kavya's.
      expect(find.byKey(Key('my-course-${quadratics.id}')), findsNothing);
    },
  );

  testWidgets('switching child switches the courses with it', (tester) async {
    phoneSized(tester);
    final learn = FakeLearnGateway(
      entitlementsValue: [held(motion.id, studentId: kavya.id)],
    );
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya, arjun]),
      learn: learn,
    );
    expect(find.byKey(Key('my-course-${motion.id}')), findsOneWidget);

    await tester.tap(find.byKey(const Key('switch-child')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(Key('child-${arjun.id}')));
    await tester.pumpAndSettle();

    expect(find.text('Arjun Iyer\'s courses'), findsOneWidget);
    expect(find.byKey(Key('my-course-${motion.id}')), findsNothing);
    expect(find.text('No courses bought for Arjun Iyer yet.'), findsOneWidget);
  });

  testWidgets('a finished course says finished', (tester) async {
    phoneSized(tester);
    final learn = FakeLearnGateway(
      entitlementsValue: [held(motion.id, studentId: kavya.id)],
      progressValue: {
        motion.id: [kavyaOn(2, 2, finished: DateTime.utc(2026, 10, 20))],
      },
    );
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya]),
      learn: learn,
    );
    expect(find.text('Finished'), findsWidgets);
  });

  testWidgets(
    'courses that cannot load offline say offline, beside the child',
    (tester) async {
      phoneSized(tester);
      final learn = FakeLearnGateway()
        ..entitlementsFailure = const LearnFailure(LearnFailureKind.offline);
      await pumpApp(
        tester,
        Flavor.parent,
        store: signedIn(),
        family: FakeFamilyGateway([kavya]),
        learn: learn,
      );
      // The child card is still there: school data and courses fail apart.
      expect(find.byKey(const Key('selected-child')), findsOneWidget);
      expect(find.byKey(const Key('state-offline')), findsOneWidget);

      learn.entitlementsFailure = null;
      // The courses sit under the parent's insight cards (S3-MOB-06).
      await tester.ensureVisible(find.text('Try again'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(
        find.text('No courses bought for Kavya Iyer yet.'),
        findsOneWidget,
      );
    },
  );

  testWidgets('a parent with no child linked gets no courses card', (
    tester,
  ) async {
    phoneSized(tester);
    final learn = FakeLearnGateway();
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([]),
      learn: learn,
    );
    expect(find.text('No children linked yet'), findsOneWidget);
    expect(find.byKey(const Key('my-courses')), findsNothing);
  });

  testWidgets('the student home lists their own courses and opens the store', (
    tester,
  ) async {
    phoneSized(tester);
    final learn = FakeLearnGateway(
      catalogueValue: catalogue,
      entitlementsValue: [held(motion.id)],
    );
    await pumpApp(tester, Flavor.student, store: signedIn(), learn: learn);

    // Today leads with the day, homework and results (S3-MOB-07); the
    // courses are further down the scroll.
    await tester.ensureVisible(find.byKey(const Key('browse-courses')));
    await tester.pumpAndSettle();
    expect(find.text('Your courses'), findsOneWidget);
    expect(find.byKey(Key('my-course-${motion.id}')), findsOneWidget);

    await tester.tap(find.byKey(const Key('browse-courses')));
    await tester.pumpAndSettle();
    expect(find.byType(StoreScreen), findsOneWidget);
    // No child to seed a class from: every course.
    expect(find.byKey(Key('course-${counting.id}')), findsOneWidget);
  });

  testWidgets('the teacher app has no course store', (tester) async {
    phoneSized(tester);
    final learn = FakeLearnGateway(catalogueValue: catalogue);
    await pumpApp(tester, Flavor.teacher, store: signedIn(), learn: learn);
    expect(find.byKey(const Key('my-courses')), findsNothing);
    expect(learn.entitlementCalls, 0);

    // Not merely unlinked: the route does not exist in this flavor.
    GoRouter.of(tester.element(find.byType(Scaffold).first)).go('/learn');
    await tester.pumpAndSettle();
    expect(find.byType(StoreScreen), findsNothing);
    expect(learn.catalogueCalls, 0);
    // The teacher's home (S3-MOB-08) reads the local database; leaving it
    // closes its queries, which the database finishes on a zero-length timer.
    await tester.pump(const Duration(milliseconds: 1));
  });
}
