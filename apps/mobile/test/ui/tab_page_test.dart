import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/theme.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// A tab's body: [rows] tall rows, pulled to refresh, like every tab's.
Widget _body({int rows = 40, ValueKey<String>? key}) => RefreshIndicator(
  onRefresh: () async {},
  child: ListView(
    key: key ?? const ValueKey('body'),
    padding: EdgeInsets.zero,
    children: [
      for (var i = 0; i < rows; i++)
        SizedBox(height: 100, child: Text('row $i')),
    ],
  ),
);

Future<void> _pump(
  WidgetTester tester,
  Widget child, {
  bool reduceMotion = true,
}) async {
  tester.view
    ..physicalSize = const Size(1080, 2340)
    ..devicePixelRatio = 3
    ..padding = const FakeViewPadding(top: 72);
  addTearDown(tester.view.reset);
  if (reduceMotion) {
    tester.platformDispatcher.accessibilityFeaturesTestValue =
        const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
  }
  await tester.pumpWidget(
    MaterialApp(
      theme: aisTheme(Brightness.light, accent: Flavor.parent.accent),
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      home: Scaffold(body: child),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  group('a tab page keeps its header', () {
    testWidgets('a page tab: the title is where it was after scrolling', (
      tester,
    ) async {
      await _pump(
        tester,
        AisTabPage(
          header: const AisPageHeader(title: 'Fees', subtitle: '2026-27'),
          body: _body(),
        ),
      );
      final before = tester.getTopLeft(find.text('Fees'));
      expect(find.text('row 0'), findsOneWidget);

      await tester.drag(find.byType(ListView), const Offset(0, -1500));
      await tester.pumpAndSettle();

      expect(find.text('row 0'), findsNothing, reason: 'the body scrolled');
      expect(find.text('Fees'), findsOneWidget);
      expect(tester.getTopLeft(find.text('Fees')), before);
      expect(find.text('2026-27'), findsOneWidget);
      // The rows pass under it, never over it.
      final foot = tester.getBottomLeft(find.byType(AisPageHeader)).dy;
      expect(tester.getTopLeft(find.byType(ListView)).dy, foot);
    });

    testWidgets('a home tab: the bar stays, the greeting folds, and returns', (
      tester,
    ) async {
      await _pump(
        tester,
        AisTabPage(
          header: AisHomeHeader(
            brand: 'Campus OS',
            kicker: 'Parent of',
            title: 'Kavya',
            subtitle: 'Class 6 B',
            actions: [
              AisIconButton(
                icon: Icons.notifications_none_rounded,
                tooltip: 'Alerts',
                onInk: true,
                onPressed: () {},
              ),
            ],
            bottom: const SizedBox(height: 40, child: Text('switcher')),
          ),
          body: _body(),
        ),
      );
      final whole = tester.getSize(find.byKey(const Key('home-header'))).height;
      final bar = tester.getTopLeft(find.byKey(const Key('home-header')));
      expect(find.text('Kavya'), findsOneWidget);
      expect(find.text('switcher'), findsOneWidget);

      await tester.drag(find.byType(ListView), const Offset(0, -1500));
      await tester.pumpAndSettle();

      // Still there, at the top, with the actions - a bar, not the tall card.
      expect(tester.getTopLeft(find.byKey(const Key('home-header'))), bar);
      final folded = tester
          .getSize(find.byKey(const Key('home-header')))
          .height;
      expect(folded, lessThan(whole - 60));
      expect(find.byKey(const Key('home-header-compact')), findsOneWidget);
      expect(find.text('Kavya'), findsOneWidget);
      expect(find.byTooltip('Alerts'), findsOneWidget);
      expect(find.text('switcher'), findsNothing);

      // Back at the top the whole header is back.
      await tester.drag(find.byType(ListView), const Offset(0, 3000));
      await tester.pumpAndSettle();
      expect(
        tester.getSize(find.byKey(const Key('home-header'))).height,
        whole,
      );
      expect(find.text('switcher'), findsOneWidget);
    });

    testWidgets('the fold is animated, and instant under reduced motion', (
      tester,
    ) async {
      Widget page() => AisTabPage(
        header: const AisHomeHeader(
          brand: 'Campus OS',
          title: 'Kavya',
          subtitle: 'Class 6 B',
        ),
        body: _body(),
      );
      double height() =>
          tester.getSize(find.byKey(const Key('home-header'))).height;

      await _pump(tester, page(), reduceMotion: false);
      final whole = height();
      await tester.drag(find.byType(ListView), const Offset(0, -1500));
      await tester.pump(); // the fold begins
      await tester.pump(const Duration(milliseconds: 40));
      expect(height(), lessThan(whole));
      expect(height(), greaterThan(whole - 130), reason: 'mid-way, not done');
      await tester.pumpAndSettle();
      final folded = height();
      expect(folded, lessThan(whole - 60));

      await _pump(tester, page());
      await tester.drag(find.byType(ListView), const Offset(0, -1500));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 1));
      expect(height(), folded, reason: 'reduced motion: no tween');
    });

    testWidgets('a body too short to scroll leaves the header whole', (
      tester,
    ) async {
      await _pump(
        tester,
        AisTabPage(
          header: const AisHomeHeader(brand: 'Campus OS', title: 'Kavya'),
          body: RefreshIndicator(
            onRefresh: () async {},
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: EdgeInsets.zero,
              children: const [SizedBox(height: 100, child: Text('short'))],
            ),
          ),
        ),
      );
      await tester.drag(find.byType(ListView), const Offset(0, -300));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('home-header-compact')), findsNothing);
      expect(find.text('Kavya'), findsOneWidget);
    });

    testWidgets('the tab shell draws no paper strip over a pinned header', (
      tester,
    ) async {
      await _pump(
        tester,
        AisTabScaffold(
          destinations: const [
            AisDestination(
              id: 'home',
              label: 'Home',
              icon: Icons.home_outlined,
              selectedIcon: Icons.home_rounded,
            ),
          ],
          builder: (context, d) => AisTabPage(
            header: const AisHomeHeader(brand: 'Campus OS', title: 'Kavya'),
            body: _body(),
          ),
        ),
      );
      await tester.drag(find.byType(ListView), const Offset(0, -1500));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('status-bar-paper')), findsNothing);
      expect(find.byKey(const Key('home-header')), findsOneWidget);
    });

    testWidgets('pull to refresh still works under the header', (tester) async {
      var refreshed = 0;
      await _pump(
        tester,
        AisTabPage(
          header: const AisPageHeader(title: 'Fees'),
          body: RefreshIndicator(
            onRefresh: () async => refreshed++,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: EdgeInsets.zero,
              children: const [SizedBox(height: 100, child: Text('row'))],
            ),
          ),
        ),
      );
      await tester.fling(find.byType(ListView), const Offset(0, 400), 1000);
      await tester.pumpAndSettle();
      expect(refreshed, 1);
      expect(find.text('Fees'), findsOneWidget);
    });
  });
}
