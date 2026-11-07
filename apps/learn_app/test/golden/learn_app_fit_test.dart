import 'package:campus_os_mobile_core/auth/auth_gateway.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart';
import 'package:campus_os_learn/src/learn_app/learn_home.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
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
  // Android's gesture handle, in dp.
  const gestureInset = 24.0;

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
    await tapKey(tester, 'onboarding-skip-0');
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

  /// The bottom navigation (S4-MOB-02), wherever it is on screen: every tab
  /// a thumb's width and height, inside the screen, its name whole and drawn
  /// inside its own tab, above the gesture handle, and the bar never more
  /// than a third of the screen however large the text.
  void checkNav(WidgetTester tester, String where, Set<String> found) {
    final bar = find.byKey(const Key('learn-nav'));
    if (bar.evaluate().isEmpty) return;
    final screen = tester.view.physicalSize / tester.view.devicePixelRatio;
    final barRect = tester.getRect(bar);
    if (barRect.height > screen.height / 3) {
      found.add('$where: the bar is ${barRect.height.round()} dp tall');
    }
    for (final id in learnTabs) {
      final tab = find.byKey(Key('tab-$id'));
      final rect = tester.getRect(tab);
      if (rect.width < CosMobileLayout.touchTarget ||
          rect.height < CosMobileLayout.touchTarget) {
        found.add('$where: tab $id is ${rect.size} - under a thumb');
      }
      if (rect.left < 0 || rect.right > screen.width) {
        found.add('$where: tab $id runs off the screen');
      }
      // The name, not the icon (a glyph, so a paragraph too).
      final name = find.descendant(
        of: find.descendant(of: tab, matching: find.byType(Text)),
        matching: find.byType(RichText),
      );
      final label = tester.getRect(name);
      if (label.left < rect.left - 0.5 || label.right > rect.right + 0.5) {
        found.add('$where: the name of tab $id spills out of it');
      }
      if (label.bottom > screen.height - gestureInset) {
        found.add('$where: the name of tab $id is under the gesture handle');
      }
      final paragraph = tester.renderObject<RenderParagraph>(name);
      if (paragraph.didExceedMaxLines) {
        found.add('$where: the name of tab $id is cut');
      }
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
          ..devicePixelRatio = 3
          // A phone with gesture navigation: the docked bar must keep its
          // tabs above the system's handle.
          ..padding = const FakeViewPadding(bottom: gestureInset * 3);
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
              checkNav(tester, where, cut);
            }
          }
        });

        FlutterError.onError = report;
        final problems = [...overflows, ...cut];
        expect(problems, isEmpty, reason: problems.join('\n'));
      });
    }
  }

  // Signed out: the welcome and the two steps of joining. No age question,
  // no child's step (S4-MOB-03).
  fits('welcome', (tester, locale) async {
    await pumpApp(tester, Flavor.learn, locale: locale);
  });

  fits('sign-up form', signUp);

  fits('sign-up form, 18+ confirmed', (tester, locale) async {
    await signUp(tester, locale);
    await tapKey(tester, 'adult-confirm');
  });

  fits('code', (tester, locale) async {
    await signUp(tester, locale);
    await tester.enterText(find.byKey(const Key('name-field')), 'Priya');
    await tester.enterText(find.byKey(const Key('phone-field')), '9876543210');
    await tapKey(tester, 'adult-confirm');
    await tapKey(tester, 'phone-send');
  });

  // The API's refusal, in its words: the longest notice the form shows.
  fits('code, refused as not 18+', (tester, locale) async {
    final auth = FakeAuthGateway()..verifyFailure = const AdultOnlyRefusal();
    await pumpApp(tester, Flavor.learn, locale: locale, auth: auth);
    await tapKey(tester, 'onboarding-skip-0');
    await tapKey(tester, 'welcome-start');
    await tester.enterText(find.byKey(const Key('name-field')), 'Priya');
    await tester.enterText(find.byKey(const Key('phone-field')), '9876543210');
    await tapKey(tester, 'adult-confirm');
    await tapKey(tester, 'phone-send');
    await tester.enterText(find.byKey(const Key('code-field')), '123456');
    await tapKey(tester, 'code-verify');
    expect(find.byKey(const Key('sign-in-error')), findsOneWidget);
  });
  // Signed in: the three tabs, a course, a lesson.
  fits('home', (tester, locale) async {
    await signedInApp(tester, locale, open: FakeOpenGateway(children: [aarav]));
  });

  // Just signed up: the first-run card pointing to "Add your child".
  fits('home, first run', (tester, locale) async {
    await pumpApp(
      tester,
      Flavor.learn,
      locale: locale,
      store: MemoryKeyValueStore({
        ...signedIn,
        StoreKeys.learnFirstRun: 'add-child',
      }),
      learn: FakeLearnGateway(catalogueValue: catalogue),
      open: FakeOpenGateway(),
    );
    expect(find.byKey(const Key('first-run-add-child')), findsOneWidget);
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
