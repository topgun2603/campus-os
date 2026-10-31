import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile/src/parent/parent_routes.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'mirror_support.dart';
import 'parent_fakes.dart';
import 'support.dart';
import 'sync_fakes.dart';
import 'package:ai_school_mobile_core/sync/feed.dart';

/// A parent's results read the phone's own copy of the exam-results feed
/// (S3-MOB-27): there with no signal, dated when the feed is failing, the
/// offline state only when nothing was ever saved, and an exam the server
/// dropped gone after a restart.
FeedChange paper(String exam, String subject, double marks) =>
    upsert('$exam-$subject', {
      'studentId': 'child-kavya',
      'examId': exam,
      'examName': exam,
      'academicYear': '2026-27',
      'subjectId': subject.toLowerCase(),
      'subjectName': subject,
      'marks': marks,
      'absent': false,
      'totalMarks': 100,
      'percentage': marks,
      'grade': 'B1',
      'gradePoint': 8,
      'passed': true,
      'remark': null,
      'signedOffBy': 'Mrs. Rao',
      'publishedAt': exam == 'Term 1'
          ? '2026-08-12T09:00:00.000Z'
          : '2026-10-12T09:00:00.000Z',
    }, studentId: 'child-kavya');

void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;

  FakeFeed scripted() => FakeFeed()
    ..script('exam-results', [
      done([
        paper('Term 1', 'Mathematics', 74),
        paper('Term 2', 'Mathematics', 91),
      ]),
    ]);

  Future<ProviderContainer> open(WidgetTester tester, FakeFeed feed) async {
    phoneSized(tester);
    final c = await openMirrored(
      tester,
      Flavor.parent,
      feed,
      family: FakeFamilyGateway([kavya, arjun]),
      parent: fullParent(),
    );
    await pull(tester, c);
    await push(tester, ParentPaths.results);
    return c;
  }

  testWidgets('every exam is drawn from the mirror', (tester) async {
    await open(tester, scripted());
    expect(find.text('Term 2'), findsWidgets);
    expect(find.text('Term 1'), findsWidgets);
    expect(find.byKey(const Key('offline-banner')), findsNothing);
    expect(find.byKey(const Key('stale-hint')), findsNothing);
  });

  testWidgets(
    'offline with a copy: the exams stay, with when they were saved',
    (tester) async {
      final feed = scripted();
      final c = await open(tester, feed);
      feed.script('students', [offline]);
      await pull(tester, c);

      expect(find.byKey(const Key('state-offline')), findsNothing);
      expect(find.text('Term 2'), findsWidgets);
      expect(find.byKey(const Key('offline-banner')), findsOneWidget);
    },
  );

  testWidgets('offline with nothing saved is still the offline state', (
    tester,
  ) async {
    await open(tester, FakeFeed()..script('classes', [offline]));
    expect(find.byKey(const Key('state-offline')), findsOneWidget);
  });

  testWidgets('a failing feed keeps the exams and dates them', (tester) async {
    final feed = scripted();
    final c = await open(tester, feed);
    feed.script('exam-results', [serverError]);
    await pull(tester, c);

    expect(find.byKey(const Key('state-error')), findsNothing);
    expect(find.text('Term 2'), findsWidgets);
    expect(find.byKey(const Key('stale-hint')), findsOneWidget);
    expect(find.textContaining('Last updated'), findsOneWidget);
  });

  testWidgets('a forced full resync drops the exam the server dropped', (
    tester,
  ) async {
    final feed = scripted();
    final c = await open(tester, feed);
    expect(find.text('Term 1'), findsWidgets);

    feed.script('exam-results', [
      restart([paper('Term 2', 'Mathematics', 91)]),
    ]);
    await pull(tester, c);

    expect(find.text('Term 2'), findsWidgets);
    expect(find.text('Term 1'), findsNothing);
  });
}
