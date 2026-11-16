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

/// The class colours (S4-MOB-35) hold WCAG AA wherever text sits on them,
/// and differ where they must (S4-MOB-37): a teacher's sections from one
/// another, and a class's Pupils group from its Parents group.
void main() {
  test('ten hues, every one its own colour', () {
    expect(ClassHue.values.length, 10);
    expect({for (final h in ClassHue.values) h.from}.length, 10);
    expect({for (final h in ClassHue.values) h.to}.length, 10);
  });

  test('a class\'s two groups differ: each hue has one partner', () {
    for (final h in ClassHue.values) {
      expect(h.companion, isNot(h), reason: '$h');
      expect(h.companion.companion, h, reason: '$h');
    }
  });

  test('three sections get three different hues, whatever their ids', () {
    for (var i = 0; i < 200; i++) {
      final ids = ['section-$i', 'sec-${i * 7}', 'class-${i * 13}-b'];
      final hues = ClassHue.assign(ids);
      expect(hues.keys.toSet(), ids.toSet());
      expect(hues.values.toSet().length, 3, reason: '$ids');
      // Nor is one class's Pupils colour another's Parents colour.
      final shades = [
        for (final h in hues.values) ...[h, h.companion],
      ];
      expect(shades.toSet().length, 6, reason: '$ids');
    }
  });

  test('sections keep their hashed hue unless it is taken', () {
    final one = ClassHue.assign(['sec-9b']);
    expect(one['sec-9b'], ClassHue.of('sec-9b'));
    // The order the ids arrive in changes nothing.
    final ids = [for (var i = 0; i < 10; i++) 'section-$i'];
    final forward = ClassHue.assign(ids);
    expect(ClassHue.assign(ids.reversed), forward);
    // Ten sections, ten hues.
    expect(forward.values.toSet().length, 10);
    // Past the palette there is only the hash, and nothing throws.
    final many = ClassHue.assign([for (var i = 0; i < 25; i++) 's$i']);
    expect(many.length, 25);
  });

  test('the doodle follows the class\'s first subject', () {
    const expected = {
      'Science': ClassDoodle.flask,
      'Physics': ClassDoodle.flask,
      'EVS': ClassDoodle.flask,
      'Maths': ClassDoodle.calculator,
      'Mathematics': ClassDoodle.calculator,
      'English': ClassDoodle.book,
      'Hindi': ClassDoodle.book,
      'Tamil': ClassDoodle.book,
      'Social Science': ClassDoodle.globe,
      'History': ClassDoodle.globe,
      'Art': ClassDoodle.palette,
      'Art & Craft': ClassDoodle.palette,
      'Music': ClassDoodle.note,
      'PE': ClassDoodle.football,
      'Physical Education': ClassDoodle.football,
      'Computer Science': ClassDoodle.laptop,
      'ICT': ClassDoodle.laptop,
      'Moral Values': ClassDoodle.cap,
      // "art" inside another word is not Art.
      'Smart Skills': ClassDoodle.cap,
      '': ClassDoodle.cap,
    };
    expected.forEach((subject, doodle) {
      expect(ClassDoodle.forSubject(subject), doodle, reason: subject);
    });
    expect(ClassDoodle.forSubject(null), ClassDoodle.cap);
  });

  test('chalk reads on the chalkboard, and its badge on chalk', () {
    for (final board in [Chalkboard.board, Chalkboard.boardDeep]) {
      expect(contrast(Chalkboard.chalk, board), greaterThanOrEqualTo(7));
      // The subtitle, at nine tenths.
      expect(
        contrast(
          Color.alphaBlend(Chalkboard.chalk.withValues(alpha: 0.9), board),
          board,
        ),
        greaterThanOrEqualTo(4.5),
      );
    }
    expect(
      contrast(Chalkboard.boardDeep, Chalkboard.chalk),
      greaterThanOrEqualTo(4.5),
    );
  });

  testWidgets('a card draws its doodle under the text, and darker', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: ThemeData(extensions: const [CosTokens.light]),
        home: const Scaffold(
          body: ClassHeroCard(
            hue: ClassHue.teal,
            title: '8-A',
            doodle: ClassDoodle.flask,
          ),
        ),
      ),
    );
    final doodle = tester.widget<Icon>(find.byIcon(Icons.science_rounded));
    // Black, faint: it can only deepen the gradient under white text.
    expect(doodle.color!.r + doodle.color!.g + doodle.color!.b, 0);
    expect(doodle.color!.a, lessThan(0.2));
    expect(find.text('8-A'), findsOneWidget);
  });

  testWidgets('the paper plane flies, and not under reduced motion', (
    tester,
  ) async {
    Future<void> pump({required bool reduce}) => tester.pumpWidget(
      MaterialApp(
        theme: ThemeData(extensions: const [CosTokens.light]),
        home: MediaQuery(
          data: MediaQueryData(disableAnimations: reduce),
          child: Scaffold(
            body: Center(
              child: Builder(
                builder: (context) => TextButton(
                  onPressed: () =>
                      flyPaperPlane(context, color: ClassHue.teal.from),
                  child: const Text('open'),
                ),
              ),
            ),
          ),
        ),
      ),
    );
    await pump(reduce: false);
    await tester.tap(find.text('open'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.byKey(const Key('paper-plane')), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('paper-plane')), findsNothing);

    await pump(reduce: true);
    await tester.tap(find.text('open'));
    await tester.pump();
    expect(find.byKey(const Key('paper-plane')), findsNothing);
  });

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
