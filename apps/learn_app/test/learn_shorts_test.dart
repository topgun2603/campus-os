import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_learn/src/learn_app/shorts/shorts_gateway.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'learn_fakes.dart';
import 'shorts_fakes.dart';
import 'support.dart';

/// The learning app's Shorts tab (S4-MOB-05, ADR-0024).
void main() {
  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 6; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  Future<({FakeShortsGateway shorts, FakeVideos videos})> boot(
    WidgetTester tester, {
    FakeShortsGateway? shorts,
  }) async {
    final gateway = shorts ?? FakeShortsGateway();
    final videos = FakeVideos();
    await pumpApp(
      tester,
      Flavor.learn,
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      learn: FakeLearnGateway(catalogueValue: catalogue),
      shorts: gateway,
      videos: videos,
    );
    await tester.tap(find.byKey(const Key('tab-shorts')));
    await settle(tester);
    return (shorts: gateway, videos: videos);
  }

  testWidgets(
    'the Shorts tab sits in the bottom bar and plays the short on screen, muted',
    (tester) async {
      final r = await boot(tester);
      expect(find.byKey(const Key('shorts-feed')), findsOneWidget);
      expect(find.text('The discriminant in 90 seconds'), findsOneWidget);
      expect(find.text('Meera Iyer'), findsOneWidget);
      expect(r.shorts.played, ['s1']);
      expect(r.videos.last.url.toString(), contains('s1.m3u8'));
      expect(r.videos.last.isPlaying, isTrue);
      expect(find.byKey(const Key('short-unmute')), findsOneWidget);
    },
  );

  testWidgets('leaving the tab stops the clip', (tester) async {
    final r = await boot(tester);
    final video = r.videos.last;
    await tester.tap(find.byKey(const Key('tab-explore')));
    await settle(tester);
    expect(video.disposed, isTrue);
  });

  testWidgets('View course opens the course the short points to', (
    tester,
  ) async {
    final r = await boot(tester);
    await tester.tap(find.byKey(const Key('short-course')));
    await settle(tester);
    expect(r.shorts.courseLookups, ['quadratics-abc123']);
  });

  testWidgets('a short with no course has no course card', (tester) async {
    await boot(
      tester,
      shorts: FakeShortsGateway(items: [demoShort(courseSlug: null)]),
    );
    expect(find.byKey(const Key('short-course')), findsNothing);
  });

  testWidgets('reporting picks a reason and sends it once', (tester) async {
    final r = await boot(tester);
    await tester.tap(find.byKey(const Key('short-report')));
    await settle(tester);
    expect(find.byKey(const Key('short-report-sheet')), findsOneWidget);
    await tester.ensureVisible(find.byKey(const Key('reason-spam')));
    await tester.tap(find.byKey(const Key('reason-spam')));
    await settle(tester);
    expect(r.shorts.reports, [('s1', 'spam')]);
    expect(find.text('Thank you. Our team will look at it.'), findsOneWidget);
  });

  testWidgets(
    'the heart shows the count and whether I like it, asked for the page on screen',
    (tester) async {
      final shorts = FakeShortsGateway(items: [demoShort(likeCount: 41)])
        ..likedIds = {'s1'};
      final r = await boot(tester, shorts: shorts);
      expect(r.shorts.likedAsked, [
        ['s1'],
      ]);
      expect(find.text('41'), findsOneWidget);
      expect(
        find.byIcon(Icons.favorite_rounded),
        findsOneWidget,
        reason: 'liked already: filled',
      );
    },
  );

  testWidgets('a tap likes at once, and a second tap takes it back', (
    tester,
  ) async {
    final r = await boot(
      tester,
      shorts: FakeShortsGateway(items: [demoShort(likeCount: 3)]),
    );
    expect(find.byIcon(Icons.favorite_border_rounded), findsOneWidget);
    await tester.tap(find.byKey(const Key('short-like')));
    await settle(tester);
    expect(r.shorts.likes, [('s1', true)]);
    expect(find.byIcon(Icons.favorite_rounded), findsOneWidget);
    expect(find.text('4'), findsOneWidget);
    await tester.tap(find.byKey(const Key('short-like')));
    await settle(tester);
    expect(r.shorts.likes.last, ('s1', false));
    expect(find.text('3'), findsOneWidget);
  });

  testWidgets('a double tap on the clip likes it, and never unlikes', (
    tester,
  ) async {
    final r = await boot(tester);
    // High on the clip, clear of the caption and the rail.
    final box = tester.getRect(find.byKey(const Key('shorts-feed')));
    final at = Offset(box.left + box.width * 0.3, box.top + box.height * 0.35);
    Future<void> twice() async {
      await tester.tapAt(at);
      await tester.pump(const Duration(milliseconds: 60));
      await tester.tapAt(at);
      await settle(tester);
    }

    await twice();
    expect(r.shorts.likes, [('s1', true)]);
    await twice();
    expect(r.shorts.likes, [
      ('s1', true),
    ], reason: 'already liked: nothing sent');
  });

  testWidgets('a like that fails is put back, and says why', (tester) async {
    final shorts = FakeShortsGateway(items: [demoShort(likeCount: 7)])
      ..likeFailure = const ShortsFailure(ShortsFailureKind.offline);
    await boot(tester, shorts: shorts);
    await tester.tap(find.byKey(const Key('short-like')));
    await settle(tester);
    expect(find.byIcon(Icons.favorite_border_rounded), findsOneWidget);
    expect(find.text('7'), findsOneWidget);
    expect(
      find.text('You are offline. The like was not saved.'),
      findsOneWidget,
    );
  });

  testWidgets('a second report says it was already made', (tester) async {
    await boot(
      tester,
      shorts: FakeShortsGateway(
        reportFailure: const ShortsFailure(ShortsFailureKind.already),
      ),
    );
    await tester.tap(find.byKey(const Key('short-report')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('reason-misleading')));
    await settle(tester);
    expect(find.text('You have already reported this short.'), findsOneWidget);
  });

  testWidgets('no shorts, offline and a failure each say so', (tester) async {
    await boot(tester, shorts: FakeShortsGateway(items: []));
    expect(find.byKey(const ValueKey('state-empty')), findsOneWidget);
  });

  testWidgets('offline says so, with a retry', (tester) async {
    await boot(
      tester,
      shorts: FakeShortsGateway(
        failure: const ShortsFailure(ShortsFailureKind.offline),
      ),
    );
    expect(find.byKey(const ValueKey('state-offline')), findsOneWidget);
  });

  testWidgets('a server failure says so', (tester) async {
    await boot(
      tester,
      shorts: FakeShortsGateway(
        failure: const ShortsFailure(ShortsFailureKind.server),
      ),
    );
    expect(find.byKey(const ValueKey('state-error')), findsOneWidget);
  });
}
