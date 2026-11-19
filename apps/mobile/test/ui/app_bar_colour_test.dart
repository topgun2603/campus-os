import 'package:campus_os_mobile_core/theme/theme.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// The top bar wears the app's primary colour, filling the bar (owner,
/// 2026-11-19: "always make top bar color match with primary color"). It
/// once carried the gradient in a box laid out 0px tall, so pushed screens
/// showed the dark ink under it.
void main() {
  testWidgets('a pushed screen\'s bar is filled with the app\'s gradient', (tester) async {
    const purple = [Color(0xFF8B3DF0), Color(0xFF4A12A0)];
    await tester.pumpWidget(
      MaterialApp(
        theme: cosTheme(Brightness.light),
        builder: (c, child) => CosBrand(glyph: Icons.check, gradient: purple, child: child!),
        home: const Scaffold(appBar: CosAppBar(title: 'Exam timetable'), body: SizedBox()),
      ),
    );
    final brand = find.byKey(const Key('app-bar-brand'));
    expect(brand, findsOne);
    final bar = tester.getSize(find.byType(AppBar));
    final fill = tester.getSize(brand);
    expect(fill.width, bar.width);
    expect(fill.height, bar.height, reason: 'the colour covers the whole bar, not a 0px strip');
    final decoration = tester.widget<DecoratedBox>(brand).decoration as BoxDecoration;
    expect((decoration.gradient! as LinearGradient).colors, purple);
  });
}
