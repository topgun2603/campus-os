@Tags(['golden'])
library;

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../parent_fakes.dart';
import '../student_fakes.dart';
import '../support.dart';
import 'golden_support.dart';

/// The parent app in three kinds of school (S4-MOB-13, ADR-0026): the whole
/// ERP, Transport sold alone, and the LMS with Transport. The tab bar is the
/// point; the home above it is the same family on the same Thursday.
void main() {
  const schools = {
    'erp': parentPreset,
    'transport-only': {'transport': 'R'},
    'lms-transport': {
      'transport': 'R',
      'smart_lms': 'R',
      'learning_progress': 'W',
      'course_purchases': 'W',
    },
  };

  for (final MapEntry(key: name, value: modules) in schools.entries) {
    testWidgets('parent tabs · $name', (tester) async {
      tester.view
        ..physicalSize = const Size(720, 1560)
        ..devicePixelRatio = 2;
      addTearDown(tester.view.reset);
      tester.platformDispatcher.platformBrightnessTestValue = Brightness.light;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      await withClock(Clock.fixed(DateTime(2026, 10, 22, 9)), () async {
        await pumpApp(
          tester,
          Flavor.parent,
          store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
          family: FakeFamilyGateway([kavya]),
          parent: fullParent(),
          access: FakeAccessGateway(modules),
          locale: Locale(Look.light.language),
        );
        await tester.pumpAndSettle();
      });
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('goldens/parent/tabs.$name.png'),
      );
    });
  }
}
