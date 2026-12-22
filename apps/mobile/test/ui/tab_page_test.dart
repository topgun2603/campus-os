import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/theme/theme.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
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
      theme: cosTheme(Brightness.light, accent: Flavor.parent.accent),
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
        CosTabPage(
          header: const CosPageHeader(title: 'Fees', subtitle: '2026-27'),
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
      final foot = tester.getBottomLeft(find.byType(CosPageHeader)).dy;
      expect(tester.getTopLeft(find.byType(ListView)).dy, foot);
    });

    testWidgets('a home tab: the bar stays, the greeting folds, and returns', (
      tester,
    ) async {
      await _pump(
        tester,
        CosTabPage(
          header: CosHomeHeader(
            brand: 'Realtime Schools',
            kicker: 'Parent of',
            title: 'Kavya',
            subtitle: 'Class 6 B',
            actions: [
              CosIconButton(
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
      Widget page() => CosTabPage(
        header: const CosHomeHeader(
          brand: 'Realtime Schools',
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
      expect(folded, lessThan(whole - 40));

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
        CosTabPage(
          header: const CosHomeHeader(brand: 'Realtime Schools', title: 'Kavya'),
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
        CosTabScaffold(
          destinations: const [
            CosDestination(
              id: 'home',
              label: 'Home',
              icon: Icons.home_outlined,
              selectedIcon: Icons.home_rounded,
            ),
          ],
          builder: (context, d) => CosTabPage(
            header: const CosHomeHeader(brand: 'Realtime Schools', title: 'Kavya'),
            body: _body(),
          ),
        ),
      );
      await tester.drag(find.byType(ListView), const Offset(0, -1500));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('status-bar-paper')), findsNothing);
      expect(find.byKey(const Key('home-header')), findsOneWidget);
    });

    testWidgets('a bar: the title, the menu and the actions in one pinned '
        'top bar', (tester) async {
      await _pump(
        tester,
        CosTabPage(
          header: CosPageHeader(
            bar: true,
            title: 'Class',
            leading: const Icon(Icons.menu_rounded, key: Key('menu')),
            actions: [
              CosIconButton(
                icon: Icons.search_rounded,
                tooltip: 'Search',
                onInk: true,
                onPressed: () {},
              ),
            ],
          ),
          body: _body(),
        ),
      );
      final bar = find.byKey(const Key('page-bar'));
      Finder inBar(Finder f) => find.descendant(of: bar, matching: f);
      expect(inBar(find.text('Class')), findsOneWidget);
      expect(inBar(find.byKey(const Key('menu'))), findsOneWidget);
      expect(inBar(find.byTooltip('Search')), findsOneWidget);
      // Nothing to go back to: no back arrow.
      expect(find.byIcon(Icons.arrow_back_rounded), findsNothing);
      // Under the status bar, one bar tall, and the body starts at its foot.
      expect(tester.getTopLeft(bar).dy, 0);
      expect(tester.getSize(bar).height, 24 + CosMobileLayout.appBar);
      expect(
        tester.getTopLeft(find.text('row 0')).dy,
        tester.getBottomLeft(bar).dy,
      );
      // It stays where it is when the page scrolls.
      final before = tester.getTopLeft(find.text('Class'));
      await tester.drag(find.byType(ListView), const Offset(0, -1500));
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(find.text('Class')), before);
      expect(tester.takeException(), isNull);
    });

    testWidgets('a bar on a pushed page starts with the back arrow instead', (
      tester,
    ) async {
      await _pump(tester, const SizedBox());
      final nav = tester.state<NavigatorState>(find.byType(Navigator));
      nav.push(
        MaterialPageRoute<void>(
          builder: (_) => Scaffold(
            body: CosTabPage(
              header: const CosPageHeader(
                bar: true,
                title: 'Messages',
                leading: Icon(Icons.menu_rounded, key: Key('menu')),
              ),
              body: _body(),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Messages'), findsOneWidget);
      expect(find.byIcon(Icons.arrow_back_rounded), findsOneWidget);
      expect(find.byKey(const Key('menu')), findsNothing);
      await tester.tap(find.byIcon(Icons.arrow_back_rounded));
      await tester.pumpAndSettle();
      expect(find.text('Messages'), findsNothing);
    });

    testWidgets('pull to refresh still works under the header', (tester) async {
      var refreshed = 0;
      await _pump(
        tester,
        CosTabPage(
          header: const CosPageHeader(title: 'Fees'),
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
