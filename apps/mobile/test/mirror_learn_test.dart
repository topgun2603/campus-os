import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/library/library_models.dart';
import 'package:campus_os_mobile_core/learn/library/library_providers.dart';
import 'package:campus_os_mobile_core/sync/feed.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:clock/clock.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'learn/fakes.dart';
import 'learn/learn_support.dart';
import 'mirror_support.dart';
import 'sync_fakes.dart';

/// The library and the lesson-by-lesson progress read the phone's own copy of
/// the content feeds (S3-MOB-27): shown with no signal and dated when the
/// feed is failing, the offline state only when nothing was ever saved, and
/// an item or a progress row the server dropped gone after a restart.
FeedChange item(String id, String title, {String kind = 'notes'}) =>
    upsert(id, {
      'branchId': null,
      'kind': kind,
      'title': title,
      'description': null,
      'classId': null,
      'subjectId': null,
      'origin': 'teacher',
      'language': 'en',
      'visibility': 'class',
      'durationSeconds': null,
      'reviewState': 'approved',
      'updatedAt': rowTime,
    });

FeedChange progress(String id, String itemId, {bool done = false}) =>
    upsert(id, {
      'studentId': asha.id,
      'contentItemId': itemId,
      'furthestPositionMs': 240000,
      'watchedMs': 240000,
      'completedAt': done ? rowTime : null,
      'scorePercent': null,
      'attempts': 0,
      'updatedAt': rowTime,
    }, studentId: asha.id);

/// A library whose lesson read can be taken away, as the signal goes.
class Lessons extends FakeLibraryGateway {
  Lessons() : super(self: asha);

  bool down = false;

  @override
  Future<List<LessonStep>> lessons(String courseId, String studentId) async {
    if (down) throw const LearnFailure(LearnFailureKind.offline);
    return super.lessons(courseId, studentId);
  }

  @override
  Future<LibraryPage> library({
    String text = '',
    LibraryKind? kind,
    int page = 1,
  }) async {
    if (down) throw const LearnFailure(LearnFailureKind.offline);
    return super.library(text: text, kind: kind, page: page);
  }
}

void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;

  Future<void> fixed(Future<void> Function() body) =>
      withClock(Clock.fixed(at), body);

  group('the library', () {
    FakeFeed scripted() => FakeFeed()
      ..script('content-items', [
        done([item('item-a', 'Heart notes'), item('item-b', 'Quadratics')]),
      ]);

    Future<ProviderContainer> open(WidgetTester tester, FakeFeed feed) async {
      final c = await pumpLearn(
        tester,
        Flavor.student,
        mirrors: true,
        overrides: [feedGatewayProvider.overrideWithValue(feed)],
      );
      await pull(tester, c);
      await openTab(tester, 'learn');
      await settle(tester);
      return c;
    }

    testWidgets('lists what the mirror holds', (tester) async {
      await fixed(() async {
        await open(tester, scripted());
        expect(find.byKey(const Key('library-item-a')), findsOneWidget);
        expect(find.byKey(const Key('library-item-b')), findsOneWidget);
        expect(find.byKey(const Key('offline-banner')), findsNothing);
        expect(find.byKey(const Key('stale-hint')), findsNothing);
      });
    });

    testWidgets('searches the phone\'s own copy', (tester) async {
      await fixed(() async {
        await open(tester, scripted());
        await tester.enterText(
          find.byKey(const Key('library-search')),
          'heart',
        );
        await tester.pump(const Duration(milliseconds: 400));
        await settle(tester);
        expect(find.byKey(const Key('library-item-a')), findsOneWidget);
        expect(find.byKey(const Key('library-item-b')), findsNothing);
      });
    });

    testWidgets(
      'offline with a copy: the items stay, with when they were saved',
      (tester) async {
        await fixed(() async {
          final feed = scripted();
          final c = await open(tester, feed);
          feed.script('classes', [offline]);
          await pull(tester, c);

          expect(find.byKey(const Key('state-offline')), findsNothing);
          expect(find.byKey(const Key('library-item-a')), findsOneWidget);
          expect(find.byKey(const Key('offline-banner')), findsOneWidget);
        });
      },
    );

    testWidgets('offline with nothing saved is still the offline state', (
      tester,
    ) async {
      await fixed(() async {
        await open(tester, FakeFeed()..script('classes', [offline]));
        expect(find.byKey(const Key('state-offline')), findsOneWidget);
      });
    });

    testWidgets('a failing feed keeps the items and dates them', (
      tester,
    ) async {
      await fixed(() async {
        final feed = scripted();
        final c = await open(tester, feed);
        feed.script('content-items', [serverError]);
        await pull(tester, c);

        expect(find.byKey(const Key('state-error')), findsNothing);
        expect(find.byKey(const Key('library-item-a')), findsOneWidget);
        expect(find.byKey(const Key('stale-hint')), findsOneWidget);
      });
    });

    testWidgets('a forced full resync drops the item the server pruned', (
      tester,
    ) async {
      await fixed(() async {
        final feed = scripted();
        final c = await open(tester, feed);
        expect(find.byKey(const Key('library-item-b')), findsOneWidget);

        feed.script('content-items', [
          restart([item('item-a', 'Heart notes')]),
        ]);
        await pull(tester, c);

        expect(find.byKey(const Key('library-item-a')), findsOneWidget);
        expect(find.byKey(const Key('library-item-b')), findsNothing);
      });
    });
  });

  group('lesson by lesson', () {
    const path = '/learning/progress/course-motion/student-asha';
    const steps = [
      LessonStep(
        contentItemId: 'item-1',
        position: 1,
        title: 'What is speed?',
        kind: LibraryKind.video,
        open: true,
        durationSeconds: 600,
      ),
      LessonStep(
        contentItemId: 'item-2',
        position: 2,
        title: 'Measuring a journey',
        kind: LibraryKind.video,
        open: true,
        durationSeconds: 480,
      ),
      LessonStep(
        contentItemId: 'item-3',
        position: 3,
        title: 'Speed check',
        kind: LibraryKind.checkpoint,
        open: false,
      ),
    ];

    FakeFeed scripted() => FakeFeed()
      ..script('content-progress', [
        done([progress('p1', 'item-1', done: true), progress('p2', 'item-2')]),
      ]);

    Future<(ProviderContainer, Lessons)> open(
      WidgetTester tester,
      FakeFeed feed, {
      bool down = false,
    }) async {
      final library = Lessons()
        ..lessonsValue = {'course-motion': steps}
        ..down = down;
      final c = await pumpLearn(
        tester,
        Flavor.student,
        library: library,
        mirrors: true,
        overrides: [feedGatewayProvider.overrideWithValue(feed)],
      );
      await pull(tester, c);
      await push(tester, path);
      return (c, library);
    }

    testWidgets('progress is the mirror\'s, the shape is the API\'s', (
      tester,
    ) async {
      await fixed(() async {
        await open(tester, scripted());
        expect(find.text('1 of 3 required lessons done.'), findsOneWidget);
        expect(
          find.text('1. What is speed?', skipOffstage: false),
          findsOneWidget,
        );
      });
    });

    testWidgets('offline with a copy: the lessons stay, with progress', (
      tester,
    ) async {
      await fixed(() async {
        final feed = scripted();
        final (c, library) = await open(tester, feed);
        library.down = true;
        feed.script('classes', [offline]);
        await pull(tester, c);
        c.invalidate(
          lessonStepsProvider((
            courseId: 'course-motion',
            studentId: 'student-asha',
          )),
        );
        await settle(tester);

        expect(find.byKey(const Key('state-offline')), findsNothing);
        expect(find.text('1 of 3 required lessons done.'), findsOneWidget);
        expect(find.byKey(const Key('offline-banner')), findsOneWidget);
      });
    });

    testWidgets('offline with nothing saved is still the offline state', (
      tester,
    ) async {
      await fixed(() async {
        await open(
          tester,
          FakeFeed()..script('classes', [offline]),
          down: true,
        );
        expect(find.byKey(const Key('state-offline')), findsOneWidget);
      });
    });

    testWidgets('a failing feed keeps the progress and dates it', (
      tester,
    ) async {
      await fixed(() async {
        final feed = scripted();
        final (c, _) = await open(tester, feed);
        feed.script('content-progress', [serverError]);
        await pull(tester, c);

        expect(find.text('1 of 3 required lessons done.'), findsOneWidget);
        expect(find.byKey(const Key('stale-hint')), findsOneWidget);
      });
    });

    testWidgets('a forced full resync drops progress the server pruned', (
      tester,
    ) async {
      await fixed(() async {
        final feed = scripted();
        final (c, _) = await open(tester, feed);
        expect(find.text('1 of 3 required lessons done.'), findsOneWidget);

        feed.script('content-progress', [
          restart([progress('p2', 'item-2')]),
        ]);
        await pull(tester, c);

        expect(find.text('0 of 3 required lessons done.'), findsOneWidget);
      });
    });
  });
}
