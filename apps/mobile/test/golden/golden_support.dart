import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// The three looks every golden is taken in: light and dark in English, and
/// light in Hindi - Devanagari is taller and longer, and is where a layout
/// that only fits English breaks.
enum Look {
  light(Brightness.light, 'en'),
  dark(Brightness.dark, 'en'),
  hindi(Brightness.light, 'hi');

  const Look(this.brightness, this.language);

  final Brightness brightness;
  final String language;
}

const goldenRoot = ValueKey('golden-root');

/// [child] in the kit's theme for [flavor] and [look], [width] wide and as
/// tall as it needs, reduced motion on so every animation is at its end.
///
/// 360 wide: the phone the kit was checked on (a Realme at 1080px and 3x)
/// and most budget Androids in India. 400 hid wraps that 360 showed.
Future<void> pumpKit(
  WidgetTester tester,
  Widget child, {
  required Look look,
  Flavor flavor = Flavor.parent,
  double width = 360,
  double height = 3600,
  double textScale = 1,
  String? language,
}) async {
  tester.view
    ..physicalSize = Size(width * 1.5, height * 1.5)
    ..devicePixelRatio = 1.5;
  addTearDown(tester.view.reset);
  tester.platformDispatcher.accessibilityFeaturesTestValue =
      const FakeAccessibilityFeatures(disableAnimations: true);
  addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);

  await tester.pumpWidget(
    MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: cosTheme(look.brightness, accent: flavor.accent),
      locale: Locale(language ?? look.language),
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      home: Builder(
        builder: (context) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(textScale)),
          child: Scaffold(
            body: SingleChildScrollView(
              child: RepaintBoundary(
                key: goldenRoot,
                child: ColoredBox(
                  color: Theme.of(context).scaffoldBackgroundColor,
                  child: child,
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}
