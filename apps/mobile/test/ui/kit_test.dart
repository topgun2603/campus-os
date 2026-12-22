import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile/src/gallery/gallery_samples.dart';
import 'package:campus_os_mobile/src/gallery/gallery_sections.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/theme/theme.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// [child] in the kit's theme, on a phone-width screen.
Future<void> pumpKitWidget(
  WidgetTester tester,
  Widget child, {
  String language = 'en',
  double textScale = 1,
  bool reduceMotion = true,
  Brightness brightness = Brightness.light,
  bool settle = true,
}) async {
  tester.view
    ..physicalSize = const Size(1080, 2340)
    ..devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  if (reduceMotion) {
    tester.platformDispatcher.accessibilityFeaturesTestValue =
        const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
  }
  await tester.pumpWidget(
    MaterialApp(
      theme: cosTheme(brightness, accent: Flavor.parent.accent),
      locale: Locale(language),
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      home: Builder(
        builder: (context) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(textScale)),
          child: Scaffold(body: SingleChildScrollView(child: child)),
        ),
      ),
    ),
  );
  if (settle) await tester.pumpAndSettle();
}

Widget sectionWidget(GallerySection section, String language) => Builder(
  builder: (context) => section.builder(context, GallerySamples.of(language)),
);

void main() {
  group('accessibility', () {
    // The brief's seventh principle: large text to 200% without overflow,
    // in both languages. An overflow is an exception in a test, so building
    // every section is the check.
    for (final language in ['en', 'hi']) {
      for (final section in gallerySections) {
        testWidgets('${section.id} holds at 200% text in $language', (
          tester,
        ) async {
          await pumpKitWidget(
            tester,
            sectionWidget(section, language),
            language: language,
            textScale: 2,
          );
          // Any overflow has already failed the test, with the widget that
          // overflowed named in the report.
          expect(find.byType(GalleryFrame), findsOneWidget);
        });
      }
    }

    for (final id in ['buttons', 'pills', 'cards', 'shell', 'chat-list']) {
      testWidgets('$id: every target is 48dp and labelled', (tester) async {
        final handle = tester.ensureSemantics();
        final section = gallerySections.firstWhere((s) => s.id == id);
        await pumpKitWidget(tester, sectionWidget(section, 'en'));
        await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
        await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
        handle.dispose();
      });
    }

    testWidgets('text meets contrast on the kit\'s surfaces, light and dark', (
      tester,
    ) async {
      for (final brightness in Brightness.values) {
        final section = gallerySections.firstWhere((s) => s.id == 'insights');
        await pumpKitWidget(
          tester,
          sectionWidget(section, 'en'),
          brightness: brightness,
        );
        await expectLater(tester, meetsGuideline(textContrastGuideline));
      }
    });

    testWidgets('charts and states speak to TalkBack', (tester) async {
      final handle = tester.ensureSemantics();
      await pumpKitWidget(
        tester,
        Column(
          children: [
            const ProgressRing(value: 0.62),
            const DeltaChip(label: '14 points', direction: 1, good: true),
            const MessageTicks(status: MessageStatus.read),
            const MessageTicks(status: MessageStatus.queued),
            WeekStrip(
              days: const [DayMark.present, DayMark.absent],
              labels: const ['Mon', 'Tue'],
            ),
            CosButton(label: 'Pay ₹4,200', onPressed: () {}),
            const CosButton(label: 'Opens on 1 Dec', onPressed: null),
          ],
        ),
      );
      expect(find.bySemanticsLabel('62 percent'), findsOneWidget);
      expect(find.bySemanticsLabel('up 14 points'), findsOneWidget);
      expect(find.bySemanticsLabel('Read'), findsOneWidget);
      expect(find.bySemanticsLabel('Waiting to send'), findsOneWidget);
      expect(find.bySemanticsLabel('Mon: Present'), findsOneWidget);
      expect(find.bySemanticsLabel('Tue: Absent'), findsOneWidget);
      expect(
        tester.getSemantics(find.bySemanticsLabel('Pay ₹4,200')),
        matchesSemantics(
          label: 'Pay ₹4,200',
          isButton: true,
          hasEnabledState: true,
          isEnabled: true,
          hasTapAction: true,
        ),
      );
      expect(
        tester.getSemantics(find.bySemanticsLabel('Opens on 1 Dec')),
        matchesSemantics(
          label: 'Opens on 1 Dec',
          isButton: true,
          hasEnabledState: true,
        ),
      );
      handle.dispose();
    });

    testWidgets('the selected tab is announced as selected', (tester) async {
      final handle = tester.ensureSemantics();
      await pumpKitWidget(
        tester,
        CosNavBar(
          destinations: const [
            CosDestination(
              id: 'home',
              label: 'Home',
              icon: Icons.home_outlined,
              selectedIcon: Icons.home_rounded,
            ),
            CosDestination(
              id: 'fees',
              label: 'Fees',
              icon: Icons.wallet_outlined,
              selectedIcon: Icons.wallet_rounded,
              badge: 2,
            ),
          ],
          selected: 1,
          onSelect: (_) {},
        ),
      );
      expect(
        tester.getSemantics(find.bySemanticsLabel('Fees')),
        isSemantics(isSelected: true, isButton: true),
      );
      expect(
        tester.getSemantics(find.bySemanticsLabel('Home')),
        isSemantics(isSelected: false),
      );
      handle.dispose();
    });
  });

  group('motion', () {
    testWidgets('a ring fills to its value, over time', (tester) async {
      await pumpKitWidget(
        tester,
        const ProgressRing(value: 0.8),
        reduceMotion: false,
        settle: false,
      );
      await tester.pump(const Duration(milliseconds: 50));
      final early = tester.widget<CustomPaint>(
        find.descendant(
          of: find.byType(ProgressRing),
          matching: find.byType(CustomPaint),
        ),
      );
      await tester.pumpAndSettle();
      final late = tester.widget<CustomPaint>(
        find.descendant(
          of: find.byType(ProgressRing),
          matching: find.byType(CustomPaint),
        ),
      );
      // The painter is rebuilt as the value rises; the two differ.
      expect(early.painter, isNot(equals(late.painter)));
      expect(late.painter!.shouldRepaint(early.painter!), isTrue);
    });

    testWidgets('with reduced motion, things arrive already there', (
      tester,
    ) async {
      await pumpKitWidget(
        tester,
        const Appear(index: 3, child: Text('here')),
        settle: false,
      );
      await tester.pump();
      final opacity = tester.widget<Opacity>(
        find.ancestor(of: find.text('here'), matching: find.byType(Opacity)),
      );
      expect(opacity.opacity, 1);
    });

    testWidgets('without it, they fade in, staggered', (tester) async {
      await pumpKitWidget(
        tester,
        const Appear(index: 3, child: Text('here')),
        reduceMotion: false,
        settle: false,
      );
      await tester.pump();
      Opacity now() => tester.widget<Opacity>(
        find.ancestor(of: find.text('here'), matching: find.byType(Opacity)),
      );
      expect(now().opacity, 0);
      // Still waiting its turn after the three before it.
      await tester.pump(CosMobileMotion.stagger * 2);
      expect(now().opacity, 0);
      await tester.pumpAndSettle();
      expect(now().opacity, 1);
    });

    testWidgets('a skeleton shimmers, and holds still under reduced motion', (
      tester,
    ) async {
      await pumpKitWidget(
        tester,
        const Shimmer(child: SkeletonListRow()),
        reduceMotion: false,
        settle: false,
      );
      await tester.pump(const Duration(milliseconds: 100));
      expect(tester.binding.hasScheduledFrame, isTrue);
      expect(find.byType(ShaderMask), findsOneWidget);

      await pumpKitWidget(tester, const Shimmer(child: SkeletonListRow()));
      // pumpAndSettle returned, so nothing is animating.
      expect(find.byType(ShaderMask), findsNothing);
    });
  });

  group('pieces', () {
    test('initials and marks, in both scripts', () {
      expect(initialsOf('Kavya Iyer'), 'KI');
      expect(initialsOf('aarav'), 'A');
      expect(initialsOf('Maths · Exercise 4.3'), 'ME');
      // A consonant and its vowel sign are one letter.
      expect(initialsOf('मेरा स्कूल'), 'मे');
      expect(markOf('Physics'), 'PH');
      expect(markOf('Motion and measurement'), 'MA');
      expect(initialsOf('  '), '?');
    });

    test('a name is the same colour every time', () {
      expect(CosHueColors.of('Kavya Iyer'), CosHueColors.of('Kavya Iyer'));
      final hues = {
        for (final n in ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Ira'])
          CosHueColors.of(n),
      };
      expect(hues.length, greaterThan(1));
    });

    testWidgets('a done button is its own receipt, and cannot be pressed', (
      tester,
    ) async {
      var presses = 0;
      await pumpKitWidget(
        tester,
        CosButton(
          label: 'Submit attendance',
          doneLabel: 'Attendance submitted',
          done: true,
          onPressed: () => presses++,
        ),
      );
      expect(find.text('Attendance submitted'), findsOneWidget);
      expect(find.byIcon(Icons.check_rounded), findsOneWidget);
      await tester.tap(find.byType(CosButton));
      expect(presses, 0);
    });

    testWidgets('a busy button keeps its width and ignores presses', (
      tester,
    ) async {
      var presses = 0;
      await pumpKitWidget(
        tester,
        Center(
          child: CosButton(label: 'Send code', onPressed: () => presses++),
        ),
      );
      final idle = tester.getSize(find.byType(CosButton));
      await pumpKitWidget(
        tester,
        Center(
          child: CosButton(
            label: 'Send code',
            busy: true,
            onPressed: () => presses++,
          ),
        ),
      );
      expect(tester.getSize(find.byType(CosButton)), idle);
      expect(find.byKey(const Key('busy')), findsOneWidget);
      await tester.tap(find.byType(CosButton));
      expect(presses, 0);
    });

    testWidgets('a small button is 40dp to the eye and 48dp to the thumb', (
      tester,
    ) async {
      final handle = tester.ensureSemantics();
      var presses = 0;
      await pumpKitWidget(
        tester,
        Center(
          child: CosButton(
            label: 'Mark all present',
            size: CosButtonSize.small,
            onPressed: () => presses++,
          ),
        ),
      );
      final node = tester.getSemantics(find.byType(CosButton));
      expect(node.rect.height, greaterThanOrEqualTo(48));
      expect(tester.getSize(find.byType(Pressable)).height, 40);
      await expectLater(tester, meetsGuideline(androidTapTargetGuideline));

      // A tap in the band above the pill still presses it.
      final pill = tester.getRect(find.byType(Pressable));
      await tester.tapAt(Offset(pill.center.dx, pill.top - 3));
      expect(presses, 1);
      handle.dispose();
    });

    testWidgets('a coming card names its item only where items are shown', (
      tester,
    ) async {
      addTearDown(() => showBacklogItems = true);
      await pumpKitWidget(
        tester,
        const ComingSoon(feature: 'Bus', item: 'S4-TRA-02'),
      );
      expect(find.textContaining('S4-TRA-02'), findsOneWidget);

      // What a release build shows a school: no id nobody there can look up.
      showBacklogItems = false;
      await pumpKitWidget(
        tester,
        const ComingSoon(feature: 'Bus', item: 'S4-TRA-02'),
      );
      expect(find.textContaining('S4-TRA-02'), findsNothing);
      expect(find.textContaining('being built'), findsOneWidget);
    });

    testWidgets('the composer offers the mic until there is text to send', (
      tester,
    ) async {
      final controller = TextEditingController();
      addTearDown(controller.dispose);
      var sent = 0;
      await pumpKitWidget(
        tester,
        ChatComposer(controller: controller, onSend: () => sent++),
      );
      expect(find.byTooltip('Record a voice message'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'Thank you');
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Send'));
      expect(sent, 1);
    });

    testWidgets('a child switcher with one child draws nothing', (
      tester,
    ) async {
      await pumpKitWidget(
        tester,
        ChildSwitcherBar(
          children: const [ChildChoice(id: 'a', name: 'Kavya Iyer')],
          selectedId: 'a',
          onSelect: (_) {},
        ),
      );
      expect(find.text('Kavya'), findsNothing);
    });

    testWidgets('choosing a child chip says which', (tester) async {
      String? chosen;
      await pumpKitWidget(
        tester,
        ChildSwitcherBar(
          children: const [
            ChildChoice(id: 'a', name: 'Kavya Iyer'),
            ChildChoice(id: 'b', name: 'Arjun Iyer'),
          ],
          selectedId: 'a',
          onSelect: (id) => chosen = id,
        ),
      );
      await tester.tap(find.text('Arjun'));
      expect(chosen, 'b');
    });

    testWidgets('the status bar reads on whatever is under it', (tester) async {
      // Found on the phone: leaving the ink home for a paper tab kept the
      // home's white status icons, on white.
      await pumpKitWidget(
        tester,
        SizedBox(
          height: 700,
          child: CosTabScaffold(
            destinations: const [
              CosDestination(
                id: 'home',
                label: 'Home',
                icon: Icons.home_outlined,
                selectedIcon: Icons.home_rounded,
              ),
              CosDestination(
                id: 'fees',
                label: 'Fees',
                icon: Icons.wallet_outlined,
                selectedIcon: Icons.wallet_rounded,
              ),
            ],
            builder: (context, d) => d.id == 'home'
                ? const CosHomeHeader(brand: 'Realtime Schools', title: 'Kavya')
                : const CosPageHeader(title: 'Fees'),
          ),
        ),
      );
      // The root layer, asked what is at the top of the screen - the way
      // the binding asks before it sets the status bar.
      SystemUiOverlayStyle? top() =>
          tester.layers.first.find<SystemUiOverlayStyle>(const Offset(540, 6));
      expect(top()?.statusBarIconBrightness, Brightness.light);
      await tester.tap(find.text('Fees'));
      await tester.pumpAndSettle();
      expect(top()?.statusBarIconBrightness, Brightness.dark);
    });

    test('every accent the apps use repaints the five things it should', () {
      for (final flavor in Flavor.values) {
        final t = CosTokens.light.withAccent(flavor.accent.light);
        expect(t.colorAccentIndigo, flavor.accent.light.base);
        expect(t.colorSurfaceInk, flavor.accent.light.ink);
        expect(t.colorSemanticDanger, CosTokens.light.colorSemanticDanger);
      }
    });
  });
}
