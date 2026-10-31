import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/learn/learn_models.dart';
import 'package:ai_school_learn/src/learn_app/learn_arrival.dart';
import 'package:ai_school_learn/src/learn_app/learn_home.dart';
import 'package:ai_school_mobile_core/learn_app/learn_kit.dart';
import 'package:ai_school_mobile_core/learn_app/learn_motion.dart';
import 'package:ai_school_learn/src/learn_app/learn_nav_bar.dart';
import 'package:ai_school_learn/src/learn_app/welcome_screen.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/theme/learn_transitions.dart';
import 'package:ai_school_mobile_core/theme/theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'learn/fakes.dart';
import 'learn_fakes.dart';
import 'support.dart';

/// The learning app's motion (S3-MOB-20): every animation arrives, comes to
/// rest and leaves nothing ticking, and under "remove animations" the final
/// state is drawn at once with no frame left to run.
void main() {
  /// [child] in the learning app's theme, with the phone asking for less
  /// motion when [reduce].
  Widget harness(Widget child, {bool reduce = false}) => MaterialApp(
    theme: aisTheme(Brightness.light, brand: AisBrands.learn),
    home: Builder(
      builder: (context) => MediaQuery(
        data: MediaQuery.of(context).copyWith(disableAnimations: reduce),
        child: Scaffold(body: Center(child: child)),
      ),
    ),
  );

  double opacityIn(WidgetTester tester, Finder of) => tester
      .widget<Opacity>(
        find.descendant(of: of, matching: find.byType(Opacity)).first,
      )
      .opacity;

  double progressShown(WidgetTester tester) => tester
      .widget<FractionallySizedBox>(
        find.descendant(
          of: find.byType(LearnProgress),
          matching: find.byType(FractionallySizedBox),
        ),
      )
      .widthFactor!;

  group('the pieces', () {
    testWidgets('a sheet rises in, and settles fully shown', (tester) async {
      await tester.pumpWidget(
        harness(const _OneShot(child: SizedBox(key: Key('sheet'), height: 40))),
      );
      await tester.pump(const Duration(milliseconds: 60));
      expect(opacityIn(tester, find.byType(RiseIn)), lessThan(1));
      await tester.pumpAndSettle();
      expect(opacityIn(tester, find.byType(RiseIn)), 1);
      expect(tester.hasRunningAnimations, isFalse);
    });

    testWidgets('reduced motion shows the sheet at once, with no frame left', (
      tester,
    ) async {
      await tester.pumpWidget(
        harness(
          const _OneShot(child: SizedBox(key: Key('sheet'), height: 40)),
          reduce: true,
        ),
      );
      expect(opacityIn(tester, find.byType(RiseIn)), 1);
      expect(tester.hasRunningAnimations, isFalse);
    });

    testWidgets('a pulse swells and ends at exactly its own size', (
      tester,
    ) async {
      await tester.pumpWidget(harness(const Pulse(child: Text('Go'))));
      double scale() => tester
          .widget<Transform>(
            find
                .descendant(
                  of: find.byType(Pulse),
                  matching: find.byType(Transform),
                )
                .first,
          )
          .transform
          .getMaxScaleOnAxis();
      await tester.pump(Pulse.beat ~/ 2);
      expect(scale(), greaterThan(1));
      await tester.pumpAndSettle();
      expect(scale(), 1);
    });

    testWidgets('the scene floats for a few breaths, then rests', (
      tester,
    ) async {
      await tester.pumpWidget(harness(const LearnScene(size: 120)));
      await tester.pump(LearnFloat.cycle);
      expect(tester.hasRunningAnimations, isTrue);
      await tester.pumpAndSettle();
      expect(tester.hasRunningAnimations, isFalse);
      // At rest, every floating piece is back where it was drawn.
      expect(LearnFloat.at(1), 0);
      expect(LearnFloat.at(0), 0);
    });

    testWidgets('the scene holds still under reduced motion', (tester) async {
      await tester.pumpWidget(
        harness(const LearnScene(size: 120), reduce: true),
      );
      expect(tester.hasRunningAnimations, isFalse);
    });

    testWidgets('a progress bar fills to its value', (tester) async {
      await tester.pumpWidget(
        harness(const SizedBox(width: 200, child: LearnProgress(value: 0.5))),
      );
      await tester.pump(AisMobileMotion.fill ~/ 4);
      expect(progressShown(tester), inExclusiveRange(0, 0.5));
      await tester.pumpAndSettle();
      expect(progressShown(tester), 0.5);
    });

    testWidgets('reduced motion draws the bar full at once', (tester) async {
      await tester.pumpWidget(
        harness(
          const SizedBox(width: 200, child: LearnProgress(value: 0.5)),
          reduce: true,
        ),
      );
      expect(progressShown(tester), 0.5);
      expect(tester.hasRunningAnimations, isFalse);
    });

    testWidgets('confetti falls once, then says it is done', (tester) async {
      var done = 0;
      await tester.pumpWidget(harness(LearnConfetti(onDone: () => done++)));
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.byKey(const Key('learn-confetti')), findsOneWidget);
      expect(done, 0);
      await tester.pumpAndSettle();
      expect(done, 1);
    });

    testWidgets('reduced motion has no confetti, and is done at once', (
      tester,
    ) async {
      var done = 0;
      await tester.pumpWidget(
        harness(LearnConfetti(onDone: () => done++), reduce: true),
      );
      expect(find.byKey(const Key('learn-confetti')), findsNothing);
      await tester.pump();
      expect(done, 1);
      expect(tester.hasRunningAnimations, isFalse);
    });
  });

  group('page transitions', () {
    testWidgets('are the learning app\'s own, and only its own', (
      tester,
    ) async {
      final learn = aisTheme(Brightness.light, brand: AisBrands.learn);
      final school = aisTheme(Brightness.light, accent: AisAccents.indigo);
      for (final p in [TargetPlatform.android, TargetPlatform.iOS]) {
        expect(
          learn.pageTransitionsTheme.builders[p],
          isA<LearnPageTransitionsBuilder>(),
        );
        expect(
          school.pageTransitionsTheme.builders[p],
          isNot(isA<LearnPageTransitionsBuilder>()),
        );
      }
    });

    testWidgets('step aside under reduced motion: the page is simply there', (
      tester,
    ) async {
      late Widget shown;
      const page = SizedBox(key: Key('page'));
      await tester.pumpWidget(
        MediaQuery(
          data: const MediaQueryData(disableAnimations: true),
          child: Builder(
            builder: (context) {
              shown = const LearnPageTransitionsBuilder().buildTransitions(
                MaterialPageRoute<void>(builder: (_) => page),
                context,
                const AlwaysStoppedAnimation(0.3),
                kAlwaysDismissedAnimation,
                page,
              );
              return const SizedBox();
            },
          ),
        ),
      );
      expect(identical(shown, page), isTrue);
    });
  });

  group('in the app, with motion on', () {
    MemoryKeyValueStore signedIn() =>
        MemoryKeyValueStore({StoreKeys.session: storedSession()});

    testWidgets('the welcome arrives and comes to rest', (tester) async {
      await pumpApp(tester, Flavor.learn, reduceMotion: false);
      expect(find.byType(WelcomeScreen), findsOneWidget);
      expect(opacityIn(tester, find.byType(RiseIn)), 1);
      expect(tester.hasRunningAnimations, isFalse);
      await tester.tap(find.byKey(const Key('welcome-start')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('adult-confirm')), findsOneWidget);
    });

    testWidgets('the continue card counts up to how far along it is', (
      tester,
    ) async {
      await pumpApp(
        tester,
        Flavor.learn,
        reduceMotion: false,
        store: signedIn(),
        learn: FakeLearnGateway(
          catalogueValue: catalogue,
          entitlementsValue: [
            Entitlement(
              courseId: motion.id,
              courseTitle: motion.title,
              active: true,
            ),
          ],
          progressValue: {
            motion.id: [ChildProgressFixture.of('self', 1, 2)],
          },
        ),
      );
      expect(find.text('50%'), findsOneWidget);
      expect(progressShown(tester), 0.5);
      expect(tester.hasRunningAnimations, isFalse);
    });

    testWidgets('the bar\'s sunflower travels to the tab, stretching on the '
        'way', (tester) async {
      await pumpApp(
        tester,
        Flavor.learn,
        reduceMotion: false,
        store: signedIn(),
        learn: FakeLearnGateway(catalogueValue: catalogue),
      );
      final sun = find.byKey(const Key('learn-nav-sun'));
      final before = tester.getRect(sun);
      await tester.tap(find.byKey(const Key('tab-explore')));
      await tester.pump();
      await tester.pump(LearnNavBar.travel ~/ 3);
      final during = tester.getRect(sun);
      await tester.pumpAndSettle();
      final after = tester.getRect(sun);
      expect(during.center.dx, greaterThan(before.center.dx));
      expect(after.center.dx, greaterThan(during.center.dx));
      // Wider in flight than at rest, and the same size on either tab.
      expect(during.width, greaterThan(before.width));
      expect(after.size, before.size);
      // It lands under the chosen tab.
      expect(
        after.center.dx,
        moreOrLessEquals(
          tester.getCenter(find.byKey(const Key('tab-explore'))).dx,
          epsilon: 0.5,
        ),
      );
      expect(find.byKey(const Key('explore')), findsOneWidget);
      expect(tester.hasRunningAnimations, isFalse);
    });

    testWidgets('with reduced motion the sunflower is simply there', (
      tester,
    ) async {
      await pumpApp(
        tester,
        Flavor.learn,
        store: signedIn(),
        learn: FakeLearnGateway(catalogueValue: catalogue),
      );
      final sun = find.byKey(const Key('learn-nav-sun'));
      final before = tester.getRect(sun);
      await tester.tap(find.byKey(const Key('tab-you')));
      // One frame, and the lozenge is already home: no travel to watch.
      await tester.pump();
      final after = tester.getRect(sun);
      expect(after.size, before.size);
      expect(
        after.center.dx,
        moreOrLessEquals(
          tester.getCenter(find.byKey(const Key('tab-you'))).dx,
          epsilon: 0.5,
        ),
      );
    });

    testWidgets('a course opens through the transition, cover and all', (
      tester,
    ) async {
      await pumpApp(
        tester,
        Flavor.learn,
        reduceMotion: false,
        store: signedIn(),
        learn: FakeLearnGateway(catalogueValue: catalogue),
      );
      await tester.tap(find.byKey(const Key('tab-explore')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key('course-${motion.id}')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      // Mid-flight: the cover is on its way and the page is fading in.
      expect(tester.hasRunningAnimations, isTrue);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('buy')), findsOneWidget);
      expect(find.byKey(const Key('course-price')), findsOneWidget);
      expect(tester.hasRunningAnimations, isFalse);
    });

    testWidgets('signing in is greeted with confetti, once', (tester) async {
      final container = await pumpApp(
        tester,
        Flavor.learn,
        reduceMotion: false,
      );
      await tester.tap(find.byKey(const Key('welcome-start')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('name-field')), 'Priya');
      await tester.enterText(
        find.byKey(const Key('phone-field')),
        '9876543210',
      );
      await tester.ensureVisible(find.byKey(const Key('adult-confirm')));
      await tester.tap(find.byKey(const Key('adult-confirm')));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const Key('phone-send')));
      await tester.tap(find.byKey(const Key('phone-send')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('code-field')), '123456');
      await tester.tap(find.byKey(const Key('code-verify')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      expect(find.byType(LearnHome), findsOneWidget);
      expect(find.byKey(const Key('learn-confetti')), findsOneWidget);

      await tester.pumpAndSettle();
      expect(find.byKey(const Key('learn-confetti')), findsNothing);
      expect(container.read(learnArrivalProvider), isFalse);
    });
  });

  group('in the app, with motion off', () {
    testWidgets('signing in still says welcome, without the burst', (
      tester,
    ) async {
      final container = await pumpApp(tester, Flavor.learn);
      await tester.tap(find.byKey(const Key('welcome-start')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('name-field')), 'Priya');
      await tester.enterText(
        find.byKey(const Key('phone-field')),
        '9876543210',
      );
      await tester.ensureVisible(find.byKey(const Key('adult-confirm')));
      await tester.tap(find.byKey(const Key('adult-confirm')));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const Key('phone-send')));
      await tester.tap(find.byKey(const Key('phone-send')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('code-field')), '123456');
      await tester.tap(find.byKey(const Key('code-verify')));
      await tester.pumpAndSettle();
      expect(find.byType(LearnHome), findsOneWidget);
      expect(find.byKey(const Key('learn-confetti')), findsNothing);
      expect(container.read(learnArrivalProvider), isFalse);
      expect(tester.hasRunningAnimations, isFalse);
    });
  });
}

/// A [RiseIn] driven by its own one-shot, as the screens drive theirs.
class _OneShot extends StatefulWidget {
  const _OneShot({required this.child});

  final Widget child;

  @override
  State<_OneShot> createState() => _OneShotState();
}

class _OneShotState extends State<_OneShot>
    with SingleTickerProviderStateMixin, LearnOneShot<_OneShot> {
  @override
  Duration get oneShotDuration => const Duration(milliseconds: 400);

  @override
  Widget build(BuildContext context) =>
      RiseIn(animation: this.motion, child: widget.child);
}
