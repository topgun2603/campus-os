import 'package:ai_school_mobile/src/api.dart';
import 'package:ai_school_mobile/src/auth/auth_controller.dart';
import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/home/homes.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:ai_school_mobile/src/theme/ais_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

/// Signed in, so each app reaches its own home.
Future<void> boot(WidgetTester tester, Flavor flavor) => pumpApp(
  tester,
  flavor,
  store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
  family: FakeFamilyGateway([kavya]),
);

AisTokens tokensOf(WidgetTester tester) =>
    AisTokens.of(tester.element(find.byType(Scaffold)));

void main() {
  const homes = {
    Flavor.parent: ParentHome,
    Flavor.student: StudentHome,
    Flavor.teacher: TeacherHome,
  };

  for (final flavor in Flavor.values) {
    group('${flavor.name} app', () {
      testWidgets('boots to its own home with the light token theme', (
        tester,
      ) async {
        await boot(tester, flavor);

        expect(find.byType(homes[flavor]!), findsOneWidget);
        // Only its own: a parent build must not carry another app's home.
        for (final other in homes.entries.where((e) => e.key != flavor)) {
          expect(find.byType(other.value), findsNothing);
        }
        expect(find.text(flavor.title), findsWidgets);

        final tokens = tokensOf(tester);
        expect(tokens, same(AisTokens.light));

        final theme = Theme.of(tester.element(find.byType(Scaffold)));
        expect(
          theme.scaffoldBackgroundColor,
          AisTokens.light.colorSurfacePaper,
        );
        expect(theme.colorScheme.primary, AisTokens.light.colorAccentIndigo);
        expect(theme.colorScheme.brightness, Brightness.light);
      });

      testWidgets('follows the phone into the dark token theme', (
        tester,
      ) async {
        tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);

        await boot(tester, flavor);

        expect(tokensOf(tester), same(AisTokens.dark));
        final theme = Theme.of(tester.element(find.byType(Scaffold)));
        expect(theme.scaffoldBackgroundColor, AisTokens.dark.colorSurfacePaper);
        expect(theme.colorScheme.brightness, Brightness.dark);
      });
    });
  }

  test('a build without a known flavor refuses to guess one', () {
    expect(() => Flavor.fromName(null), throwsStateError);
    expect(() => Flavor.fromName('principal'), throwsStateError);
    expect(Flavor.fromName('teacher'), Flavor.teacher);
  });

  test('the generated API client takes the configured base URL', () {
    final container = ProviderContainer(
      overrides: [
        apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
        keyValueStoreProvider.overrideWithValue(MemoryKeyValueStore()),
        authGatewayProvider.overrideWithValue(FakeAuthGateway()),
      ],
    );
    addTearDown(container.dispose);

    final api = container.read(apiProvider);
    expect(api.dio.options.baseUrl, 'https://api.example.test');
  });
}
