import 'package:campus_os_mobile/src/parent/nps_card.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/theme.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../parent_fakes.dart';

/// The recommend-us card (S4-PLT-41): nothing unless asked; a score opens the
/// comment and the call box; sent as chosen; "not now" sends no score and
/// goes; a failure is said and the card stays; a gateway that cannot be
/// reached is the same as not asked.
void main() {
  Future<void> pump(WidgetTester tester, NpsGateway nps) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [npsGatewayProvider.overrideWithValue(nps)],
        child: MaterialApp(
          theme: aisTheme(Brightness.light),
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: const Scaffold(body: SingleChildScrollView(child: NpsCard())),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('not asked: nothing at all', (tester) async {
    await pump(tester, FakeNpsGateway());
    expect(find.byKey(const ValueKey('nps-card')), findsNothing);
  });

  testWidgets('cannot reach the server: nothing at all', (tester) async {
    await pump(tester, _Unreachable());
    expect(find.byKey(const ValueKey('nps-card')), findsNothing);
  });

  testWidgets('a score, a comment and consent are sent; then thanks', (tester) async {
    final nps = FakeNpsGateway(asking: true);
    await pump(tester, nps);
    expect(find.byKey(const ValueKey('nps-card')), findsOneWidget);
    expect(find.byKey(const ValueKey('nps-comment')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('nps-score-3')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('nps-comment')), 'Fees page is confusing');
    await tester.tap(find.byKey(const ValueKey('nps-may-call')));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const ValueKey('nps-send')));
    await tester.tap(find.byKey(const ValueKey('nps-send')));
    await tester.pumpAndSettle();
    expect(nps.sent.single, (score: 3, comment: 'Fees page is confusing', mayContact: true));
    expect(find.byKey(const ValueKey('nps-thanks')), findsOneWidget);
  });

  testWidgets('"not now" sends no score and the card goes', (tester) async {
    final nps = FakeNpsGateway(asking: true);
    await pump(tester, nps);
    await tester.tap(find.byKey(const ValueKey('nps-not-now')));
    await tester.pumpAndSettle();
    expect(nps.sent.single.score, isNull);
    expect(find.byKey(const ValueKey('nps-card')), findsNothing);
  });

  testWidgets('a failure is said and the card stays', (tester) async {
    await pump(tester, FakeNpsGateway(asking: true, failWith: 500));
    await tester.tap(find.byKey(const ValueKey('nps-score-9')));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const ValueKey('nps-send')));
    await tester.tap(find.byKey(const ValueKey('nps-send')));
    await tester.pumpAndSettle();
    expect(find.byType(InlineNotice), findsOneWidget);
    expect(find.byKey(const ValueKey('nps-card')), findsOneWidget);
  });

  test('a score reads red, amber or green', () {
    expect([0, 6, 7, 8, 9, 10].map(npsTone), [
      AisTone.alert,
      AisTone.alert,
      AisTone.attention,
      AisTone.attention,
      AisTone.positive,
      AisTone.positive,
    ]);
  });
}

class _Unreachable implements NpsGateway {
  @override
  Future<bool> ask() => Future.error(Exception('offline'));

  @override
  Future<void> answer({int? score, String comment = '', bool mayContact = false}) async {}
}
