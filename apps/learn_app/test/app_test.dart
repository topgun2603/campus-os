import 'package:campus_os_learn/src/learn_app/learn_home.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

/// Signed in, so the Learn app reaches its home.
Future<void> boot(WidgetTester tester) => pumpApp(
  tester,
  Flavor.learn,
  store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
  family: FakeFamilyGateway([kavya]),
);

void main() {
  // The Learn app is its own project (S4-MOB-07, ADR-0025); these are the
  // tests app_test.dart in apps/mobile ran for its learn flavor.
  testWidgets('boots to its own home in its own brand', (tester) async {
    await boot(tester);

    expect(find.byType(LearnHome), findsOneWidget);
    final look = Flavor.learn.brand!.light;
    final tokens = AisTokens.of(tester.element(find.byType(Scaffold).first));
    expect(tokens.colorAccentIndigo, look.accent.base);
    expect(tokens.colorSurfacePaper, look.paper);
    expect(tokens.colorSurfaceCard, look.card);
    expect(tokens.colorTextPrimary, AisTokens.light.colorTextPrimary);
    final theme = Theme.of(tester.element(find.byType(Scaffold).first));
    expect(theme.scaffoldBackgroundColor, look.paper);
    expect(theme.colorScheme.brightness, Brightness.light);
  });

  testWidgets('stays in its light look when the phone is dark', (tester) async {
    // Owner, 2026-10-28: the Learn app is always light, whatever the phone's
    // dark-mode setting. The dark theme stays defined for when that changes.
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);

    await boot(tester);

    final theme = Theme.of(tester.element(find.byType(Scaffold).first));
    expect(theme.colorScheme.brightness, Brightness.light);
    expect(theme.scaffoldBackgroundColor, Flavor.learn.brand!.light.paper);
  });
}
