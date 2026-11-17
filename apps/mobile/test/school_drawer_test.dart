import 'package:campus_os_mobile/src/home/homes.dart';
import 'package:campus_os_mobile/src/teacher/attendance_tab.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/auth/sign_in_screen.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'student_fakes.dart';
import 'support.dart';

/// The side panel of the three school apps (S4-MOB-34, owner 2026-11-15:
/// "The teacher app is missing the side panel"): opened from a menu button in
/// the header, it lists the tabs the school holds, the screens behind the
/// cards, the language, and sign-out.
void main() {
  MemoryKeyValueStore signedIn() => MemoryKeyValueStore({
    StoreKeys.session: storedSession(),
    StoreKeys.selectedChild: kavya.id,
  });

  Future<void> openDrawer(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('drawer-menu')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('school-drawer')), findsOneWidget);
  }

  testWidgets('the parent app opens it from the menu, with its screens', (
    tester,
  ) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya]),
    );
    await tester.pumpAndSettle();
    await openDrawer(tester);
    for (final id in ['home', 'bus', 'fees', 'learn', 'messages']) {
      expect(find.byKey(Key('drawer-$id')), findsOneWidget, reason: id);
    }
    // Screens that are behind a card on the home, not in the tabs.
    for (final id in ['attendance', 'results', 'notices', 'kit']) {
      expect(find.byKey(Key('drawer-$id')), findsOneWidget, reason: id);
    }
    expect(find.byKey(const Key('drawer-language')), findsOneWidget);
    expect(find.byKey(const Key('drawer-sign-out')), findsOneWidget);
  });

  testWidgets('the student app opens it from the menu', (tester) async {
    await pumpApp(tester, Flavor.student, store: signedIn());
    await tester.pumpAndSettle();
    await openDrawer(tester);
    for (final id in ['home', 'homework', 'practice', 'learn', 'class']) {
      expect(find.byKey(Key('drawer-$id')), findsOneWidget, reason: id);
    }
    for (final id in ['timetable', 'results', 'notices']) {
      expect(find.byKey(Key('drawer-$id')), findsOneWidget, reason: id);
    }
  });

  testWidgets('the teacher app opens it, with My items', (tester) async {
    await pumpApp(tester, Flavor.teacher, store: signedIn());
    await tester.pumpAndSettle();
    await openDrawer(tester);
    for (final id in ['home', 'attendance', 'homework', 'library', 'class']) {
      expect(find.byKey(Key('drawer-$id')), findsOneWidget, reason: id);
    }
    expect(find.byKey(const Key('drawer-my-items')), findsOneWidget);
  });

  testWidgets('it lists only the tabs the school holds', (tester) async {
    await pumpApp(
      tester,
      Flavor.teacher,
      store: signedIn(),
      // No chat (ADR-0035: the Class tab is chat's) and no LMS.
      access: FakeAccessGateway(
        {...teacherPreset}
          ..remove('smart_lms')
          ..remove('chat'),
      ),
    );
    await tester.pumpAndSettle();
    await openDrawer(tester);
    expect(find.byKey(const Key('drawer-class')), findsNothing);
    expect(find.byKey(const Key('nav-class')), findsNothing);
    expect(find.byKey(const Key('drawer-attendance')), findsOneWidget);

    // A Transport-only parent: Home and Bus, and no Fees, Learn or Messages.
  });

  testWidgets('a Transport-only parent has Home and Bus in it', (tester) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya]),
      access: FakeAccessGateway({'transport': 'R'}),
    );
    await tester.pumpAndSettle();
    await openDrawer(tester);
    expect(find.byKey(const Key('drawer-home')), findsOneWidget);
    expect(find.byKey(const Key('drawer-bus')), findsOneWidget);
    for (final id in ['fees', 'learn', 'messages', 'attendance', 'results']) {
      expect(find.byKey(Key('drawer-$id')), findsNothing, reason: id);
    }
  });

  testWidgets('a row switches the tab and closes the drawer', (tester) async {
    await pumpApp(tester, Flavor.teacher, store: signedIn());
    await tester.pumpAndSettle();
    expect(find.byType(AttendanceTab), findsNothing);
    await openDrawer(tester);
    await tester.tap(find.byKey(const Key('drawer-attendance')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('school-drawer')), findsNothing);
    expect(find.byType(AttendanceTab), findsOneWidget);
  });

  testWidgets('sign-out from it asks first when work is unsent', (
    tester,
  ) async {
    final store = signedIn();
    final container = await pumpApp(tester, Flavor.teacher, store: store);
    final db = container.read(localDatabaseProvider)!;
    await tester.runAsync(
      () => db
          .into(db.outboxEntries)
          .insert(
            OutboxEntriesCompanion.insert(
              kind: 'chat.send',
              entity: 'chat:c1:m1',
              idempotencyKey: 'chat.send:k1',
              payload: '{}',
              clientTs: '2026-10-27T03:00:00Z',
              createdAt: DateTime.utc(2026, 10, 27),
              updatedAt: DateTime.utc(2026, 10, 27),
              state: OutboxState.pending,
            ),
          ),
    );
    await tester.pumpAndSettle();

    await openDrawer(tester);
    await tester.tap(find.byKey(const Key('drawer-sign-out')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('sign-out-unsent')), findsOneWidget);
    await tester.tap(find.byKey(const Key('sign-out-stay')));
    await tester.pumpAndSettle();
    expect(store.values[StoreKeys.session], isNotNull);

    await tester.tap(find.byKey(const Key('drawer-sign-out')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('sign-out-anyway')));
    await tester.pumpAndSettle();
    expect(find.byType(SignInScreen), findsOneWidget);
    expect(container.read(authControllerProvider).value, isNull);
    expect(store.values[StoreKeys.session], isNull);
  });

  testWidgets('sign-out from it with nothing unsent just signs out', (
    tester,
  ) async {
    final store = signedIn();
    await pumpApp(tester, Flavor.student, store: store);
    await tester.pumpAndSettle();
    await openDrawer(tester);
    await tester.tap(find.byKey(const Key('drawer-sign-out')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('sign-out-unsent')), findsNothing);
    expect(find.byType(SignInScreen), findsOneWidget);
    expect(store.values[StoreKeys.session], isNull);
  });

  testWidgets('the language row switches to Tamil or Hindi', (tester) async {
    final store = signedIn();
    await pumpApp(tester, Flavor.teacher, store: store);
    await tester.pumpAndSettle();
    await openDrawer(tester);
    // The teacher's menu is long enough (S4-MOB-40) that the row may be below the fold.
    await tester.ensureVisible(find.byKey(const Key('drawer-language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('drawer-language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language-option-ta')));
    await tester.pumpAndSettle();
    expect(store.values[StoreKeys.locale], 'ta');
    expect(find.byType(TeacherHome), findsOneWidget);

    await openDrawer(tester);
    // The teacher's menu is long enough (S4-MOB-40) that the row may be below the fold.
    await tester.ensureVisible(find.byKey(const Key('drawer-language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('drawer-language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language-option-hi')));
    await tester.pumpAndSettle();
    expect(store.values[StoreKeys.locale], 'hi');
  });
}
