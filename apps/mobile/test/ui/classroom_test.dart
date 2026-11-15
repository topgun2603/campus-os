import 'dart:math' as math;

import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

double _lum(Color c) {
  double f(double v) =>
      v <= 0.03928 ? v / 12.92 : math.pow((v + 0.055) / 1.055, 2.4).toDouble();
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

double contrast(Color a, Color b) {
  final x = _lum(a), y = _lum(b);
  return (math.max(x, y) + 0.05) / (math.min(x, y) + 0.05);
}

/// The class colours (S4-MOB-35) hold WCAG AA wherever text sits on them.
void main() {
  test('a section keeps its colour, and sections spread over the hues', () {
    expect(ClassHue.of('sec-9b'), ClassHue.of('sec-9b'));
    final used = {for (var i = 0; i < 60; i++) ClassHue.of('section-$i')};
    expect(used.length, ClassHue.values.length);
  });

  test('white reads on both stops of every gradient at 4.5:1', () {
    for (final h in ClassHue.values) {
      expect(
        contrast(Colors.white, h.from),
        greaterThanOrEqualTo(4.5),
        reason: '$h from',
      );
      expect(
        contrast(Colors.white, h.to),
        greaterThanOrEqualTo(4.5),
        reason: '$h to',
      );
    }
  });

  for (final dark in [false, true]) {
    testWidgets('bubble text keeps 4.5:1 on class colours (dark: $dark)', (
      tester,
    ) async {
      final tokens = dark ? CosTokens.dark : CosTokens.light;
      late BuildContext ctx;
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(
            brightness: dark ? Brightness.dark : Brightness.light,
            extensions: [tokens],
          ),
          home: Builder(
            builder: (c) {
              ctx = c;
              return const SizedBox();
            },
          ),
        ),
      );
      for (final h in ClassHue.values) {
        final own = h.ownFill(ctx);
        expect(
          contrast(tokens.colorTextPrimary, own),
          greaterThanOrEqualTo(4.5),
          reason: '$h own text',
        );
        expect(
          contrast(tokens.chatOwnMeta, own),
          greaterThanOrEqualTo(4.5),
          reason: '$h own meta',
        );
        expect(
          contrast(tokens.colorTextPrimary, tokens.chatOther),
          greaterThanOrEqualTo(4.5),
        );
        // The hue as ink - an unread ring, a count - on the page it is on.
        expect(
          contrast(h.ink(ctx), tokens.chatOther),
          greaterThanOrEqualTo(4.5),
          reason: '$h ink',
        );
        expect(
          contrast(tokens.colorTextPrimary, h.wall(ctx)),
          greaterThanOrEqualTo(4.5),
          reason: '$h wall',
        );
      }
    });
  }
}
