import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/homework/attachment_picker.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_gateway.dart';
import 'package:campus_os_mobile_core/learn/learn_files.dart';
import 'package:campus_os_mobile_core/learn/learner.dart';
import 'package:campus_os_mobile_core/learn/library/pdf_pages.dart';
import 'package:campus_os_mobile_core/learn/practice/practice_gateway.dart';
import 'package:campus_os_mobile_core/learn/preview.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';

import '../learn_fakes.dart';
import '../support.dart';
import 'fakes.dart';

/// Thursday 22 October 2026, nine in the morning: the moment every learning
/// test is set at, so "due today" and "overdue" mean the same every run.
final at = DateTime(2026, 10, 22, 9);

MemoryKeyValueStore signedIn() =>
    MemoryKeyValueStore({StoreKeys.session: storedSession()});

/// One of the apps, signed in, with every learning gateway faked, opened on
/// [tab] when given.
Future<ProviderContainer> pumpLearn(
  WidgetTester tester,
  Flavor flavor, {
  HomeworkGateway? homework,
  PracticeGateway? practice,
  FakeLibraryGateway? library,
  FakeDoubtsGateway? doubts,
  FakeLearnGateway? learn,
  FakeFamilyGateway? family,
  AttachmentPicker? picker,
  PdfPages? pdf,
  MemoryLearnFiles? files,
  bool preview = true,
  String? tab,
  Locale? locale,
  bool phone = true,
  // Read the phone's own copy of the feeds (S3-MOB-27); the test brings the
  // feed gateway in [overrides].
  bool mirrors = false,
  List<Override> overrides = const [],
}) async {
  if (phone) phoneSized(tester);
  final container = await pumpApp(
    tester,
    flavor,
    store: signedIn(),
    homeworkFromLearning: true,
    library: library ?? FakeLibraryGateway(self: asha),
    doubts: doubts,
    learn: learn,
    family: family,
    learnFiles: files,
    locale: locale,
    mirrors: mirrors,
    overrides: [
      homeworkGatewayProvider.overrideWithValue(
        homework ?? FakeHomeworkGateway(),
      ),
      practiceGatewayProvider.overrideWithValue(
        practice ?? FakePracticeGateway(),
      ),
      attachmentPickerProvider.overrideWithValue(picker ?? FakePicker()),
      pdfPagesProvider.overrideWithValue(pdf ?? FakePdfPages()),
      learnPreviewProvider.overrideWithValue(preview),
      learnUserIdProvider.overrideWithValue(me),
      ...overrides,
    ],
  );
  if (tab != null) await openTab(tester, tab);
  return container;
}

Future<void> openTab(WidgetTester tester, String tab) async {
  await tester.tap(find.byKey(Key('nav-$tab')));
  await tester.pumpAndSettle();
}

/// Scrolls the screen's list until [finder] is built and on screen.
Future<void> reveal(WidgetTester tester, Finder finder) async {
  if (finder.evaluate().isEmpty) {
    await tester.scrollUntilVisible(
      finder,
      200,
      // The screen's own list: the nearest downward scrollable around a
      // card on it, not a multi-line text field's.
      scrollable: find
          .ancestor(
            of: find.byType(AisCard).last,
            matching: find.byWidgetPredicate(
              (w) => w is Scrollable && w.axisDirection == AxisDirection.down,
            ),
          )
          .first,
    );
  }
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
}

/// [reveal]s [finder], then taps it.
Future<void> tapIn(WidgetTester tester, Finder finder) async {
  await reveal(tester, finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

/// Two sections of one class on the teacher's phone, as a sync would leave
/// them.
Future<void> seedSections(ProviderContainer container) async {
  final db = container.read(localDatabaseProvider)!;
  await db
      .into(db.schoolClasses)
      .insert(
        SchoolClassesCompanion.insert(
          id: 'class-8',
          branchId: 'branch-anna',
          academicYear: '2026-27',
          name: 'Grade 8',
          ordinal: 8,
          active: true,
          updatedAt: '2026-10-01T00:00:00Z',
          syncEpoch: 0,
        ),
      );
  for (final s in ['A', 'B']) {
    await db
        .into(db.sections)
        .insert(
          SectionsCompanion.insert(
            id: 'section-8$s',
            classId: 'class-8',
            name: s,
            active: true,
            updatedAt: '2026-10-01T00:00:00Z',
            syncEpoch: 0,
          ),
        );
  }
}
