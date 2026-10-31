import 'dart:async';

import 'package:ai_school_mobile_core/auth/auth_gateway.dart';
import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/parent/children.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

String? shownChild(WidgetTester tester) {
  final name = find.byKey(const Key('selected-child-name'));
  return name.evaluate().isEmpty ? null : tester.widget<Text>(name).data;
}

Child? selected(ProviderContainer container) =>
    container.read(selectedChildProvider).value;

MemoryKeyValueStore signedInStore([Map<String, String> more = const {}]) =>
    MemoryKeyValueStore({StoreKeys.session: storedSession(), ...more});

void main() {
  testWidgets('the parent app opens on the child they are primary guardian of', (
    tester,
  ) async {
    // Arjun is first in the list; Kavya is the one this parent is primary for.
    final container = await pumpApp(
      tester,
      Flavor.parent,
      store: signedInStore(),
      family: FakeFamilyGateway([arjun, kavya]),
    );

    expect(shownChild(tester), 'Kavya Iyer');
    expect(find.text('Grade 8 · A · Anna Nagar Campus'), findsOneWidget);
    expect(selected(container)?.id, kavya.id);
  });

  testWidgets('switching changes the selected child, and the choice is kept', (
    tester,
  ) async {
    final store = signedInStore();
    final container = await pumpApp(
      tester,
      Flavor.parent,
      store: store,
      family: FakeFamilyGateway([kavya, arjun]),
    );
    expect(shownChild(tester), 'Kavya Iyer');

    await tester.tap(find.byKey(const Key('switch-child')));
    await tester.pumpAndSettle();
    expect(find.text('Your children'), findsOneWidget);
    await tester.tap(find.byKey(Key('child-${arjun.id}')));
    await tester.pumpAndSettle();

    expect(shownChild(tester), 'Arjun Iyer');
    expect(find.text('Grade 3 · B · Mogappair Campus'), findsOneWidget);
    expect(selected(container)?.id, arjun.id);
    expect(store.values[StoreKeys.selectedChild], arjun.id);
  });

  testWidgets('the kept choice is where the app opens next launch', (
    tester,
  ) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedInStore({StoreKeys.selectedChild: arjun.id}),
      family: FakeFamilyGateway([kavya, arjun]),
    );
    expect(shownChild(tester), 'Arjun Iyer');
  });

  testWidgets('a kept choice that is no longer theirs falls back', (
    tester,
  ) async {
    // A child who left the school drops out of the list; the app must not
    // open on a blank, or on a child it cannot show.
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedInStore({StoreKeys.selectedChild: 'child-who-left'}),
      family: FakeFamilyGateway([arjun, kavya]),
    );
    expect(shownChild(tester), 'Kavya Iyer');
  });

  testWidgets('one child: shown, with nothing to switch', (tester) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedInStore(),
      family: FakeFamilyGateway([arjun]),
    );
    expect(shownChild(tester), 'Arjun Iyer');
    expect(find.byKey(const Key('switch-child')), findsNothing);
  });

  testWidgets('no children linked says so, in words', (tester) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedInStore(),
      family: FakeFamilyGateway([]),
    );
    expect(find.byKey(const Key('state-empty')), findsOneWidget);
    expect(find.text('No children linked yet'), findsOneWidget);
  });

  testWidgets('offline shows the offline state, and trying again works', (
    tester,
  ) async {
    final family = FakeFamilyGateway([kavya])
      ..failure = const AuthFailure(AuthFailureKind.offline);
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedInStore(),
      family: family,
    );

    expect(find.byKey(const Key('state-offline')), findsOneWidget);
    expect(find.text('You are offline'), findsOneWidget);

    family.failure = null;
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(shownChild(tester), 'Kavya Iyer');
    expect(family.calls, 2);
  });

  testWidgets('a server error is an error, not an empty family', (
    tester,
  ) async {
    final family = FakeFamilyGateway([kavya])
      ..failure = const AuthFailure(AuthFailureKind.server);
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedInStore(),
      family: family,
    );
    expect(find.byKey(const Key('state-error')), findsOneWidget);
    expect(find.text('No children linked yet'), findsNothing);
  });

  testWidgets('a refusal is the no-permission state', (tester) async {
    final family = FakeFamilyGateway([kavya])
      ..failure = const AuthFailure(AuthFailureKind.forbidden);
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedInStore(),
      family: family,
    );
    expect(find.byKey(const Key('state-noPermission')), findsOneWidget);
  });

  testWidgets('the loading state holds the card’s place', (tester) async {
    final family = _SlowFamily();
    final container = await pumpApp(
      tester,
      Flavor.parent,
      store: signedInStore(),
      family: family,
    );
    expect(find.byKey(const Key('state-loading')), findsOneWidget);
    family.arrive.complete([kavya]);
    await tester.pumpAndSettle();
    expect(shownChild(tester), 'Kavya Iyer');
    expect(selected(container)?.id, kavya.id);
  });

  for (final flavor in [Flavor.student, Flavor.teacher]) {
    testWidgets('the ${flavor.name} app has no child switcher', (tester) async {
      final family = FakeFamilyGateway([kavya, arjun]);
      await pumpApp(tester, flavor, store: signedInStore(), family: family);
      expect(find.byKey(const Key('selected-child')), findsNothing);
      expect(find.byKey(const Key('switch-child')), findsNothing);
      // Not merely hidden: it never asked.
      expect(family.calls, 0);
    });
  }
}

/// Children that arrive when the test says so.
class _SlowFamily extends FakeFamilyGateway {
  final arrive = Completer<List<Child>>();

  @override
  Future<List<Child>> myChildren() => arrive.future;
}
