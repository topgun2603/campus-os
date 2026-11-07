@Tags(['golden'])
library;

import 'package:campus_os_mobile/src/parent/nps_card.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../parent_fakes.dart';
import 'golden_support.dart';

/// The parent's recommend-us card (S4-PLT-41), as the home shows it: asked,
/// and with a score chosen (the comment and the call box open). Light, dark
/// and Hindi.
void main() {
  for (final look in Look.values) {
    for (final scored in [false, true]) {
      final name = scored ? 'scored' : 'asked';
      testWidgets('nps $name · ${look.name}', (tester) async {
        await pumpKit(
          tester,
          ProviderScope(
            overrides: [
              npsGatewayProvider.overrideWithValue(
                FakeNpsGateway(asking: true),
              ),
            ],
            child: const Padding(
              padding: EdgeInsets.all(16),
              child: NpsCard(),
            ),
          ),
          look: look,
          height: 700,
        );
        if (scored) {
          await tester.tap(find.byKey(const ValueKey('nps-score-9')));
          await tester.pumpAndSettle();
        }
        await expectLater(
          find.byKey(goldenRoot),
          matchesGoldenFile('goldens/nps/$name.${look.name}.png'),
        );
      });
    }
  }
}
