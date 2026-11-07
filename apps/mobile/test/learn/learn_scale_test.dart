import 'package:campus_os_mobile_core/flavor.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn_fakes.dart';
import '../support.dart';
import 'fakes.dart';
import 'learn_support.dart';

/// Every learning screen at the phone's largest text, in both languages: a
/// taller layout, never a clipped one. An overflow fails the test with the
/// widget named.
void main() {
  Future<void> large(WidgetTester tester) async {
    phoneSized(tester);
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  }

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  Future<void> back(WidgetTester tester) async {
    GoRouter.of(tester.element(find.byType(Scaffold).last)).pop();
    await tester.pumpAndSettle();
  }

  FakeDoubtsGateway doubts() {
    final asked = DateTime(2026, 10, 21, 19);
    return FakeDoubtsGateway(
      channels: [classChannel, boardGroup],
      threads: {
        classChannel.id: ChannelThreadFixture.classThread(asked),
        boardGroup.id: ChannelThreadFixture.groupThread(asked),
      },
    );
  }

  for (final language in ['en', 'hi']) {
    final locale = Locale(language);

    Future<void> fixed(Future<void> Function() body) =>
        withClock(Clock.fixed(at), body);

    testWidgets('student homework, detail and practice at 200% · $language', (
      tester,
    ) async {
      await fixed(() async {
        await large(tester);
        await pumpLearn(
          tester,
          Flavor.student,
          locale: locale,
          phone: false,
          tab: 'homework',
        );
        expect(find.byKey(const Key('homework-week')), findsOneWidget);
        await go(tester, '/learning/homework/hw-heart');
        expect(find.byKey(const Key('homework-composer')), findsOneWidget);
        await go(tester, '/learning/homework/hw-linear');
        expect(find.byKey(const Key('homework-result')), findsOneWidget);
        await back(tester);
        await back(tester);
        await openTab(tester, 'practice');
        expect(find.byKey(const Key('practice-streak')), findsOneWidget);
        await go(tester, '/learning/practice/ps-heart');
        await tapIn(tester, find.byKey(const Key('option-0')));
        expect(find.byKey(const Key('practice-feedback')), findsOneWidget);
      });
    });

    testWidgets('student Learn, all four sections, at 200% · $language', (
      tester,
    ) async {
      await fixed(() async {
        await large(tester);
        await pumpLearn(
          tester,
          Flavor.student,
          locale: locale,
          phone: false,
          library: FakeLibraryGateway(
            self: asha,
            items: [heartVideo, quadraticNotes, aiNotes],
            subjectsValue: scienceSubjects,
          ),
          learn: FakeLearnGateway(
            catalogueValue: catalogue,
            progressValue: {
              motion.id: [ChildProgressFixture.of(asha.id, 1, 2)],
            },
          ),
          doubts: doubts(),
          tab: 'learn',
        );
        expect(find.byKey(Key('library-${heartVideo.id}')), findsOneWidget);
        for (final s in ['courses', 'doubts', 'groups']) {
          await tester.tap(find.byKey(Key('segment-$s')));
          await tester.pumpAndSettle();
        }
        await go(tester, '/learning/groups/${boardGroup.id}');
        await go(tester, '/learning/library/${quadraticNotes.id}');
        expect(find.byKey(const Key('library-open')), findsOneWidget);
      });
    });

    testWidgets(
      'teacher homework, marking, setting and library at 200% · $language',
      (tester) async {
        await fixed(() async {
          await large(tester);
          await pumpLearn(
            tester,
            Flavor.teacher,
            locale: locale,
            phone: false,
            library: FakeLibraryGateway(items: [pendingUpload, heartVideo]),
            doubts: doubts(),
            tab: 'homework',
          );
          expect(find.byKey(const Key('marking-insight')), findsOneWidget);
          await go(tester, '/learning/homework/hw-quadratics/mark');
          expect(find.byKey(const Key('marking-pages')), findsOneWidget);
          await back(tester);
          await go(tester, '/learning/homework/new');
          expect(find.byKey(const Key('set-title')), findsOneWidget);
          await back(tester);
          await openTab(tester, 'library');
          for (final s in ['doubts', 'groups']) {
            await tester.tap(find.byKey(Key('segment-$s')));
            await tester.pumpAndSettle();
          }
        });
      },
    );

    testWidgets('parent Learn and lesson by lesson at 200% · $language', (
      tester,
    ) async {
      await fixed(() async {
        await large(tester);
        await pumpLearn(
          tester,
          Flavor.parent,
          locale: locale,
          phone: false,
          family: FakeFamilyGateway([kavya, arjun]),
          learn: FakeLearnGateway(
            catalogueValue: catalogue,
            progressValue: {
              motion.id: [ChildProgressFixture.of(kavya.id, 1, 2)],
            },
          ),
          tab: 'learn',
        );
        expect(find.byKey(const Key('parent-due')), findsOneWidget);
        await go(tester, '/learning/progress/${motion.id}/${kavya.id}');
        expect(find.byKey(const Key('course-lessons-summary')), findsOneWidget);
      });
    });
  }
}
