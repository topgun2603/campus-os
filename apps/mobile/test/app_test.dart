import 'package:ai_school_mobile/src/api.dart';
import 'package:ai_school_mobile/src/auth/auth_controller.dart';
import 'package:ai_school_mobile/src/flavor.dart';
import 'package:ai_school_mobile/src/home/homes.dart';
import 'package:ai_school_mobile/src/learn_app/learn_home.dart';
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
    AisTokens.of(tester.element(find.byType(Scaffold).first));

/// [actual] is [base] with [accent] over it: the five accent colours moved,
/// and the rest of the theme did not. [brand] is the learning app, whose
/// look also moves the paper and the card under every card.
void expectAccented(
  AisTokens actual,
  AisTokens base,
  AisAccentShades accent, {
  AisBrandShades? brand,
}) {
  expect(actual.colorAccentIndigo, accent.base);
  expect(actual.colorAccentIndigoDeep, accent.deep);
  expect(actual.pillSelectedBg, accent.selectedBg);
  expect(actual.pillSelectedInk, accent.selectedInk);
  expect(actual.colorSurfaceInk, accent.ink);
  expect(actual.colorSurfacePaper, brand?.paper ?? base.colorSurfacePaper);
  expect(actual.colorSurfaceCard, brand?.card ?? base.colorSurfaceCard);
  expect(actual.colorTextPrimary, base.colorTextPrimary);
  expect(actual.stateErrorInk, base.stateErrorInk);
}

void main() {
  const homes = {
    Flavor.parent: ParentHome,
    Flavor.student: StudentHome,
    Flavor.teacher: TeacherHome,
    Flavor.learn: LearnHome,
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
        // A school app's header carries its name; the learning app's carries
        // the learner's own greeting, and its name is still a placeholder.
        if (flavor.brand == null) expect(find.text(flavor.title), findsWidgets);

        // The design system's light theme, with this flavour's accent laid
        // over it and nothing else changed.
        final look = flavor.brand?.light;
        final accent = look?.accent ?? flavor.accent.light;
        expectAccented(tokensOf(tester), AisTokens.light, accent, brand: look);

        final theme = Theme.of(tester.element(find.byType(Scaffold)));
        expect(
          theme.scaffoldBackgroundColor,
          look?.paper ?? AisTokens.light.colorSurfacePaper,
        );
        expect(theme.colorScheme.primary, accent.base);
        expect(theme.colorScheme.secondary, accent.ink);
        expect(theme.colorScheme.brightness, Brightness.light);
      });

      testWidgets('follows the phone into the dark token theme', (
        tester,
      ) async {
        tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);

        await boot(tester, flavor);

        final look = flavor.brand?.dark;
        final accent = look?.accent ?? flavor.accent.dark;
        expectAccented(tokensOf(tester), AisTokens.dark, accent, brand: look);
        final theme = Theme.of(tester.element(find.byType(Scaffold)));
        expect(
          theme.scaffoldBackgroundColor,
          look?.paper ?? AisTokens.dark.colorSurfacePaper,
        );
        expect(theme.colorScheme.primary, accent.base);
        expect(theme.colorScheme.brightness, Brightness.dark);
      });
    });
  }

  test('the three school apps wear three different accents', () {
    // One product, three flavours: the accent and the navigation are the
    // only things that differ (apps/mobile/docs/design.md). The learning app
    // is not one of them: it wears a brand of its own.
    final accents = Flavor.values
        .where((f) => f.brand == null)
        .map((f) => f.accent.key)
        .toSet();
    expect(accents, hasLength(3));
  });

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
