import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/learn/learn_models.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn/fakes.dart';
import '../learn_fakes.dart';
import '../learn_open_fakes.dart';
import '../support.dart';

/// Every screen of the learning app (S4-MOB-01) at the narrowest phones we
/// sell to and the largest text they offer, in English, Hindi and Tamil
/// (whose words run longest): 320 and 360 dp wide, at text scale 1.0, 1.3
/// and 2.0. A screen may grow taller and scroll; it may never overflow. Any
/// overflow fails the test, naming the screen, the width, the scale and the
/// widget.
///
/// It lives beside the goldens so it lays out with the real faces (Noto Sans
/// Tamil and Devanagari), whose widths are what a phone measures - the test
/// font's square glyphs would pass or fail for the wrong reasons.
void main() {
  const widths = [320.0, 360.0];
  const scales = [1.0, 1.3, 2.0];
  const languages = ['en', 'hi', 'ta'];

  final signedIn = {StoreKeys.session: storedSession()};

  FakeLearnGateway courses() => FakeLearnGateway(
    catalogueValue: catalogue,
    entitlementsValue: const [
      Entitlement(
        courseId: 'course-motion',
        courseTitle: 'Motion and measurement',
        active: true,
      ),
    ],
    progressValue: {
      'course-motion': [ChildProgressFixture.of('self', 1, 2)],
    },
  );

  Future<void> tapKey(WidgetTester tester, String key) async {
    final finder = find.byKey(Key(key));
    await tester.ensureVisible(finder);
    await tester.pumpAndSettle();
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  Future<void> push(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  Future<void> signedInApp(
    WidgetTester tester,
    Locale locale, {
    FakeLearnGateway? learn,
    FakeOpenGateway? open,
  }) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: MemoryKeyValueStore(Map.of(signedIn)),
      learn: learn ?? courses(),
      open: open,
    );
  }

  Future<void> signUp(WidgetTester tester, Locale locale) async {
    await pumpApp(tester, Flavor.learn, locale: locale);
    await tapKey(tester, 'welcome-start');
  }

  /// Text squeezed into a box shorter than its lines - a fixed height, a
  /// row that does not grow - throws nothing: it is cut off, or paints over
  /// whatever is below. Each paragraph on screen must be as tall as its own
  /// lines (its maxLines, when it has one).
  void checkText(WidgetTester tester, String where, Set<String> found) {
    for (final paragraph in tester.renderObjectList<RenderParagraph>(
      find.byType(RichText),
    )) {
      if (!paragraph.hasSize || paragraph.size.isEmpty) continue;
      // A hair over its own width: a line shrink-wrapped to its glyphs can
      // round to just under them and wrap when measured again.
      final needs = paragraph.getMinIntrinsicHeight(paragraph.size.width + 1);
      if (needs > paragraph.size.height + 1) {
        final text = paragraph.text.toPlainText();
        found.add(
          '$where: text cut to ${paragraph.size.height.toStringAsFixed(0)} '
          'of ${needs.toStringAsFixed(0)} px: '
          '"${text.length > 40 ? '${text.substring(0, 40)}…' : text}"',
        );
      }
    }
  }

  /// Lays out every part of every vertical list, not only what is on screen:
  /// a list builds lazily, so a row below the fold is never measured unless
  /// it is scrolled to.
  Future<void> scrollThrough(WidgetTester tester, void Function() check) async {
    check();
    final positions = tester
        .stateList<ScrollableState>(find.byType(Scrollable))
        .where((s) => s.axisDirection == AxisDirection.down)
        .map((s) => s.position)
        .toList();
    for (final position in positions) {
      if (!position.hasContentDimensions) continue;
      final start = position.pixels;
      final step = position.viewportDimension * 0.8;
      for (
        var at = position.minScrollExtent;
        at < position.maxScrollExtent + step;
        at += step
      ) {
        position.jumpTo(at.clamp(0, position.maxScrollExtent));
        await tester.pump();
        check();
      }
      position.jumpTo(start);
      await tester.pumpAndSettle();
    }
  }

  void fits(
    String name,
    Future<void> Function(WidgetTester tester, Locale locale) open,
  ) {
    for (final language in languages) {
      testWidgets('$name holds at 320-360 dp and 1.0-2.0 text · $language', (
        tester,
      ) async {
        final overflows = <String>[];
        final cut = <String>{};
        var where = 'opening';
        final report = FlutterError.onError;
        FlutterError.onError = (details) {
          final text = details.exceptionAsString();
          if (text.contains('overflowed')) {
            overflows.add(
              '$where: ${text.split('\n').first}\n'
              '  ${details.informationCollector?.call().take(3).join('\n  ')}',
            );
          } else {
            report?.call(details);
          }
        };
        addTearDown(() => FlutterError.onError = report);

        tester.view
          ..physicalSize = const Size(1080, 2340)
          ..devicePixelRatio = 3;
        addTearDown(tester.view.reset);
        addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);

        await withClock(Clock.fixed(DateTime(2026, 10, 22, 9)), () async {
          await open(tester, Locale(language));
          for (final width in widths) {
            for (final scale in scales) {
              where = '$name · $language · ${width.toInt()} dp · ${scale}x';
              tester.view.physicalSize = Size(width * 3, 780 * 3);
              tester.platformDispatcher.textScaleFactorTestValue = scale;
              await tester.pumpAndSettle();
              await scrollThrough(tester, () => checkText(tester, where, cut));
            }
          }
        });

        FlutterError.onError = report;
        final problems = [...overflows, ...cut];
        expect(problems, isEmpty, reason: problems.join('\n'));
      });
    }
  }

  // Signed out: the welcome and the three steps of joining.
  fits('welcome', (tester, locale) async {
    await pumpApp(tester, Flavor.learn, locale: locale);
  });

  fits('age', signUp);

  fits('under 18', (tester, locale) async {
    await signUp(tester, locale);
    await tapKey(tester, 'age-minor');
  });

  fits('phone', (tester, locale) async {
    await signUp(tester, locale);
    await tapKey(tester, 'age-adult');
  });

  fits('code', (tester, locale) async {
    await signUp(tester, locale);
    await tapKey(tester, 'age-adult');
    await tester.enterText(find.byKey(const Key('name-field')), 'Priya');
    await tester.enterText(find.byKey(const Key('phone-field')), '9876543210');
    await tapKey(tester, 'phone-send');
  });

  // Signed in: the three tabs, a course, a lesson.
  fits('home', (tester, locale) async {
    await signedInApp(tester, locale, open: FakeOpenGateway(children: [aarav]));
  });

  fits('home, nothing bought', (tester, locale) async {
    await signedInApp(
      tester,
      locale,
      learn: FakeLearnGateway(catalogueValue: catalogue),
    );
  });

  fits('explore', (tester, locale) async {
    await signedInApp(tester, locale);
    await tapKey(tester, 'tab-explore');
  });

  fits('explore, nothing found', (tester, locale) async {
    await signedInApp(tester, locale);
    await tapKey(tester, 'tab-explore');
    await tester.enterText(find.byKey(const Key('store-search')), 'zzzz');
    await tester.pumpAndSettle();
  });

  fits('course', (tester, locale) async {
    await signedInApp(
      tester,
      locale,
      learn: FakeLearnGateway(catalogueValue: catalogue),
    );
    await tapKey(tester, 'tab-explore');
    await tapKey(tester, 'course-${motion.id}');
  });

  fits('course held', (tester, locale) async {
    await signedInApp(tester, locale);
    await tapKey(tester, 'my-course-course-motion');
  });

  fits('lesson', (tester, locale) async {
    await signedInApp(tester, locale);
    await tapKey(tester, 'my-course-course-motion');
    await tapKey(tester, 'course-start');
  });

  fits('you', (tester, locale) async {
    await signedInApp(tester, locale);
    await tapKey(tester, 'tab-you');
  });

  // Behind the You tab (S3-MOB-21).
  fits('family', (tester, locale) async {
    await signedInApp(tester, locale, open: FakeOpenGateway(children: [aarav]));
    await push(tester, '/you/family');
  });

  fits('add a child', (tester, locale) async {
    await signedInApp(tester, locale);
    await push(tester, '/you/family/add');
  });

  fits('purchases', (tester, locale) async {
    await signedInApp(
      tester,
      locale,
      open: FakeOpenGateway(purchasesValue: [openPurchase()]),
    );
    await push(tester, '/you/purchases');
  });

  fits('purchase', (tester, locale) async {
    await signedInApp(
      tester,
      locale,
      open: FakeOpenGateway(purchasesValue: [openPurchase()]),
    );
    await push(tester, '/you/purchases/purchase-1');
  });

  fits('schools', (tester, locale) async {
    await signedInApp(
      tester,
      locale,
      open: FakeOpenGateway(linksValue: [greenwood]),
    );
    await push(tester, '/you/schools');
  });

  fits('link a school', (tester, locale) async {
    await signedInApp(tester, locale, open: FakeOpenGateway(children: [aarav]));
    await push(tester, '/you/schools/link');
  });

  fits('privacy', (tester, locale) async {
    await signedInApp(tester, locale);
    await push(tester, '/you/privacy');
  });

  fits('language menu', (tester, locale) async {
    await pumpApp(tester, Flavor.learn, locale: locale);
    await tapKey(tester, 'language-menu');
  });
}
