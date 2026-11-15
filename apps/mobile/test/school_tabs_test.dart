import 'dart:convert';

import 'package:campus_os_mobile/src/home/home_parts.dart';
import 'package:campus_os_mobile/src/home/school_tabs.dart';
import 'package:campus_os_mobile/src/parent/parent_home.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations_en.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile/src/student/student_failure.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'parent_fakes.dart';
import 'student_fakes.dart';
import 'support.dart';

/// The school apps build their tabs from what the school holds (S4-MOB-13,
/// ADR-0026). A Transport-only parent sees Home and Bus; an LMS + Transport
/// parent sees Learn and Messages beside them; an ERP school's parent sees
/// all five. The last answer is kept for when the server cannot be reached,
/// and with nothing kept every tab shows, as each reads and refuses for
/// itself.
void main() {
  final l = AppLocalizationsEn();
  List<String> ids(Flavor flavor, Set<String>? held) => [
    for (final d in visibleTabs(flavor, destinationsFor(flavor, l), held)) d.id,
  ];

  group('the rule', () {
    test('a tab shows for any one of its modules; Home always', () {
      expect(ids(Flavor.parent, {'transport'}), ['home', 'bus']);
      expect(ids(Flavor.parent, {'transport', 'smart_lms'}), [
        'home',
        'bus',
        'learn',
      ]);
      // Chat is the School ERP's own cell (ADR-0035): Messages follows it,
      // with or without the LMS.
      expect(ids(Flavor.parent, {'transport', 'chat'}), [
        'home',
        'bus',
        'messages',
      ]);
      expect(ids(Flavor.parent, {'fee_payments'}), ['home', 'fees']);
      expect(ids(Flavor.parent, {'course_purchases'}), ['home', 'learn']);
      expect(ids(Flavor.parent, const {}), ['home']);
      expect(ids(Flavor.parent, parentPreset.keys.toSet()), [
        'home',
        'bus',
        'fees',
        'learn',
        'messages',
      ]);
    });

    test('not known is every tab, never none', () {
      expect(ids(Flavor.parent, null), [
        'home',
        'bus',
        'fees',
        'learn',
        'messages',
      ]);
      expect(ids(Flavor.teacher, null).length, 5);
    });

    test('teachers and pupils follow the same cells', () {
      expect(ids(Flavor.teacher, {'attendance'}), ['home', 'attendance']);
      expect(ids(Flavor.teacher, teacherPreset.keys.toSet()), [
        'home',
        'attendance',
        'homework',
        'library',
        'class',
      ]);
      expect(ids(Flavor.student, {'transport'}), ['home']);
      expect(ids(Flavor.student, {'chat'}), ['home', 'class']);
      expect(ids(Flavor.teacher, {'chat'}), ['home', 'class']);
      // The library and the LMS do not open the Class tab any more: it is
      // messages and the roster, nothing of the LMS.
      expect(ids(Flavor.teacher, {'smart_lms'}), ['home', 'homework']);
      expect(ids(Flavor.student, pupilPreset.keys.toSet()), [
        'home',
        'homework',
        'practice',
        'learn',
        'class',
      ]);
    });

    test('what a home keeps is the person’s, so sign-out removes it', () {
      expect(StoreKeys.personal, contains(StoreKeys.schoolTabs));
    });
  });

  group('the home', () {
    MemoryKeyValueStore signedIn([Map<String, String> more = const {}]) =>
        MemoryKeyValueStore({StoreKeys.session: storedSession(), ...more});

    List<String> shownTabs(WidgetTester tester) => [
      for (final id in [
        'home',
        'bus',
        'fees',
        'learn',
        'messages',
        'homework',
        'practice',
        'class',
        'attendance',
        'library',
      ])
        if (tester.any(find.byKey(Key('nav-$id')))) id,
    ];

    Future<MemoryKeyValueStore> parentAt(
      WidgetTester tester,
      FakeAccessGateway access, {
      MemoryKeyValueStore? store,
    }) async {
      final kept = store ?? signedIn();
      await pumpApp(
        tester,
        Flavor.parent,
        store: kept,
        family: FakeFamilyGateway([kavya]),
        parent: fullParent(),
        access: access,
      );
      await tester.pumpAndSettle();
      return kept;
    }

    testWidgets('a Transport-only parent sees Home and Bus, and nothing else', (
      tester,
    ) async {
      final store = await parentAt(
        tester,
        FakeAccessGateway({'transport': 'R'}),
      );
      expect(shownTabs(tester), ['home', 'bus']);
      await tester.tap(find.byKey(const Key('nav-bus')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('nav-fees')), findsNothing);
      // Kept for next time, as the server said it.
      expect(jsonDecode(store.values[StoreKeys.schoolTabs]!), ['transport']);

      // The home asks for nothing the school did not buy either.
      await tester.tap(find.byKey(const Key('nav-home')));
      await tester.pumpAndSettle();
      expect(find.byType(AttendanceInsight), findsNothing);
      expect(find.byType(FeesInsight), findsNothing);
      expect(find.byType(ResultsInsight), findsNothing);
      expect(find.byKey(const Key('open-attendance')), findsNothing);
      expect(find.byKey(const Key('open-results')), findsNothing);
      expect(find.byKey(const Key('open-notices')), findsOneWidget);
    });

    testWidgets('an LMS + Transport parent sees Learn too, and no Messages', (
      tester,
    ) async {
      await parentAt(
        tester,
        FakeAccessGateway({
          'transport': 'R',
          'smart_lms': 'R',
          'learning_progress': 'W',
          'course_purchases': 'W',
        }),
      );
      // Chat is the School ERP's (ADR-0035), and this school has no ERP.
      expect(shownTabs(tester), ['home', 'bus', 'learn']);
    });

    testWidgets(
      'an ERP + Transport parent, without the LMS, has Messages (ADR-0035)',
      (tester) async {
        await parentAt(
          tester,
          FakeAccessGateway(
            {...parentPreset}
              ..remove('smart_lms')
              ..remove('learning_progress')
              ..remove('course_purchases'),
          ),
        );
        expect(shownTabs(tester), ['home', 'bus', 'fees', 'messages']);
      },
    );

    testWidgets('an ERP school’s parent sees all five', (tester) async {
      await parentAt(tester, FakeAccessGateway(parentPreset));
      expect(shownTabs(tester), ['home', 'bus', 'fees', 'learn', 'messages']);
      expect(find.byType(AttendanceInsight), findsOneWidget);
      expect(find.byType(FeesInsight), findsOneWidget);
      expect(find.byType(ResultsInsight), findsOneWidget);
    });

    testWidgets('offline, the tabs are the ones kept from last time', (
      tester,
    ) async {
      final access = FakeAccessGateway()
        ..failure = const StudentFailure(StudentFailureKind.offline);
      await parentAt(
        tester,
        access,
        store: signedIn({
          StoreKeys.schoolTabs: jsonEncode(['transport']),
        }),
      );
      expect(shownTabs(tester), ['home', 'bus']);
    });

    testWidgets('while the server is asked, the kept tabs show at once', (
      tester,
    ) async {
      final access = FakeAccessGateway()..hold = true;
      await parentAt(
        tester,
        access,
        store: signedIn({
          StoreKeys.schoolTabs: jsonEncode(['chat', 'smart_lms', 'transport']),
        }),
      );
      expect(shownTabs(tester), ['home', 'bus', 'learn', 'messages']);
    });

    testWidgets('never known and the check failed: every tab, not none', (
      tester,
    ) async {
      final access = FakeAccessGateway()
        ..failure = const StudentFailure(StudentFailureKind.offline);
      await parentAt(tester, access);
      expect(shownTabs(tester), ['home', 'bus', 'fees', 'learn', 'messages']);
    });

    testWidgets('a school that stops selling Fees loses the tab next launch', (
      tester,
    ) async {
      await parentAt(
        tester,
        FakeAccessGateway({'transport': 'R'}),
        store: signedIn({
          StoreKeys.schoolTabs: jsonEncode(parentPreset.keys.toList()),
        }),
      );
      expect(shownTabs(tester), ['home', 'bus']);
    });

    testWidgets(
      'a teacher at a school without the library has no Library tab',
      (tester) async {
        await pumpApp(
          tester,
          Flavor.teacher,
          store: signedIn(),
          access: FakeAccessGateway({...teacherPreset}..remove('library')),
        );
        await tester.pumpAndSettle();
        // shownTabs lists in its own order, not the bar's.
        expect(shownTabs(tester), ['home', 'homework', 'class', 'attendance']);
      },
    );

    testWidgets(
      'a teacher at an ERP school without the LMS keeps the Class tab, for chat',
      (tester) async {
        await pumpApp(
          tester,
          Flavor.teacher,
          store: signedIn(),
          access: FakeAccessGateway(
            {...teacherPreset}
              ..remove('smart_lms')
              ..remove('learning_progress')
              ..remove('course_purchases'),
          ),
        );
        await tester.pumpAndSettle();
        expect(shownTabs(tester), ['home', 'class', 'attendance', 'library']);
      },
    );
  });
}
