import 'dart:async';
import 'dart:convert';

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/learn/learn_failure.dart';
import 'package:ai_school_mobile_core/learn/learn_files.dart';
import 'package:ai_school_mobile_core/learn/library/library_models.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';
import 'learn_support.dart';

void main() {
  Future<void> fixed(Future<void> Function() body) =>
      withClock(Clock.fixed(at), body);

  FakeLibraryGateway library() => FakeLibraryGateway(
    self: asha,
    items: [heartVideo, quadraticNotes, aiNotes],
    subjectsValue: scienceSubjects,
  );

  group('the library in the student Learn tab', () {
    testWidgets('lists what the school approved, with what each is', (
      tester,
    ) async {
      await fixed(() async {
        await pumpLearn(
          tester,
          Flavor.student,
          library: library(),
          tab: 'learn',
        );
        expect(find.byKey(Key('library-${heartVideo.id}')), findsOneWidget);
        expect(find.text('Video · 9 min · Science · Mr Rao'), findsOneWidget);
        expect(find.textContaining('AI notes'), findsOneWidget);
      });
    });

    testWidgets('searches on the server and filters by subject on the phone', (
      tester,
    ) async {
      await fixed(() async {
        final lib = library();
        await pumpLearn(tester, Flavor.student, library: lib, tab: 'learn');
        await tester.enterText(
          find.byKey(const Key('library-search')),
          'square',
        );
        await tester.pump(const Duration(milliseconds: 400));
        await tester.pumpAndSettle();
        expect(lib.requests.last.text, 'square');
        expect(find.byKey(Key('library-${quadraticNotes.id}')), findsOneWidget);
        expect(find.byKey(Key('library-${heartVideo.id}')), findsNothing);

        await tester.enterText(find.byKey(const Key('library-search')), '');
        await tester.pump(const Duration(milliseconds: 400));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Science'));
        await tester.pumpAndSettle();
        expect(find.byKey(Key('library-${heartVideo.id}')), findsOneWidget);
        expect(find.byKey(Key('library-${quadraticNotes.id}')), findsNothing);

        await tester.tap(find.byKey(const Key('library-kind-video')));
        await tester.pumpAndSettle();
        expect(lib.requests.last.kind, LibraryKind.video);
      });
    });

    testWidgets('nothing matching offers to clear; an empty library says so', (
      tester,
    ) async {
      await fixed(() async {
        await pumpLearn(
          tester,
          Flavor.student,
          library: FakeLibraryGateway(self: asha),
          tab: 'learn',
        );
        expect(find.text('The library is empty'), findsOneWidget);
        await tester.enterText(find.byKey(const Key('library-search')), 'zzz');
        await tester.pump(const Duration(milliseconds: 400));
        await tester.pumpAndSettle();
        expect(find.text('Nothing matches'), findsOneWidget);
        await tester.tap(find.text('Clear search and filters'));
        await tester.pumpAndSettle();
        expect(find.text('The library is empty'), findsOneWidget);
      });
    });

    testWidgets('loading, offline, refused and failed are each their state', (
      tester,
    ) async {
      await fixed(() async {
        final lib = library()..libraryGate = Completer<void>();
        await pumpLearn(tester, Flavor.student, library: lib, tab: 'learn');
        expect(find.byKey(const Key('state-loading')), findsOneWidget);
        lib.libraryGate!.complete();
        await tester.pumpAndSettle();

        for (final (kind, key) in [
          (LearnFailureKind.offline, 'state-offline'),
          (LearnFailureKind.forbidden, 'state-noPermission'),
          (LearnFailureKind.server, 'state-error'),
        ]) {
          lib.libraryFailure = LearnFailure(kind);
          await tester.enterText(
            find.byKey(const Key('library-search')),
            kind.name,
          );
          await tester.pump(const Duration(milliseconds: 400));
          await tester.pumpAndSettle();
          expect(find.byKey(Key(key)), findsOneWidget, reason: kind.name);
        }
      });
    });
  });

  group('reading offline', () {
    testWidgets('notes are saved, read with no signal, and removed', (
      tester,
    ) async {
      await fixed(() async {
        final lib = library();
        final files = MemoryLearnFiles();
        final pdf = FakePdfPages(pages: 3);
        await pumpLearn(
          tester,
          Flavor.student,
          library: lib,
          files: files,
          pdf: pdf,
          tab: 'learn',
        );
        await tapIn(tester, find.byKey(Key('library-${quadraticNotes.id}')));
        expect(
          find.text('Four worked examples and a page of practice.'),
          findsOneWidget,
        );

        await tapIn(tester, find.byKey(const Key('library-open')));
        expect(lib.mediaCalls, 1);
        expect(
          files.files.containsKey('downloads/${quadraticNotes.id}.pdf'),
          isTrue,
        );
        final index = jsonDecode(
          await files.readText('downloads.json') ?? '[]',
        );
        expect((index as List).single['title'], quadraticNotes.title);
        // The reader: pages drawn on the phone.
        expect(find.byKey(const Key('reader-pages')), findsOneWidget);
        expect(pdf.rendered, contains(0));

        // No signal now: the library cannot load, the saved notes still open.
        await tester.pageBack();
        await tester.pumpAndSettle();
        await tester.pageBack();
        await tester.pumpAndSettle();
        lib.libraryFailure = const LearnFailure(LearnFailureKind.offline);
        await tester.enterText(find.byKey(const Key('library-search')), 'x');
        await tester.pump(const Duration(milliseconds: 400));
        await tester.pumpAndSettle();
        expect(find.text('Saved on this phone · 1'), findsOneWidget);
        expect(
          find.text(
            'You are offline. What is saved on this phone is above, ready to read.',
          ),
          findsOneWidget,
        );
        await tester.tap(find.byKey(Key('saved-${quadraticNotes.id}')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('reader-pages')), findsOneWidget);
        expect(lib.mediaCalls, 1);

        // Removed from the item's screen.
        await tester.pageBack();
        await tester.pumpAndSettle();
        lib.libraryFailure = null;
        await tester.enterText(find.byKey(const Key('library-search')), '');
        await tester.pump(const Duration(milliseconds: 400));
        await tester.pumpAndSettle();
        await tapIn(tester, find.byKey(Key('library-${quadraticNotes.id}')));
        await tapIn(tester, find.byKey(const Key('library-remove')));
        expect(
          files.files.containsKey('downloads/${quadraticNotes.id}.pdf'),
          isFalse,
        );
      });
    });

    testWidgets('saving with no signal says a connection is needed once', (
      tester,
    ) async {
      await fixed(() async {
        final lib = library()
          ..mediaFailure = const LearnFailure(LearnFailureKind.offline);
        await pumpLearn(tester, Flavor.student, library: lib, tab: 'learn');
        await tapIn(tester, find.byKey(Key('library-${quadraticNotes.id}')));
        await tapIn(tester, find.byKey(const Key('library-open')));
        expect(
          find.text('No connection. Saving needs one, just once.'),
          findsOneWidget,
        );
        expect(find.byKey(const Key('reader-pages')), findsNothing);
      });
    });
  });

  testWidgets('a teacher sees their own upload waiting for review', (
    tester,
  ) async {
    await fixed(() async {
      await pumpLearn(
        tester,
        Flavor.teacher,
        library: FakeLibraryGateway(items: [pendingUpload, heartVideo]),
        tab: 'library',
      );
      expect(find.textContaining('Awaiting review'), findsOneWidget);
      await tapIn(tester, find.byKey(Key('library-${pendingUpload.id}')));
      expect(
        find.text(
          'Waiting for the school to review it. Pupils and parents cannot see it yet.',
        ),
        findsOneWidget,
      );
    });
  });

  testWidgets('a transcript is searched from the item', (tester) async {
    await fixed(() async {
      final lib = library()
        ..transcriptValue = const [
          TranscriptLine(
            startsAtMs: 62000,
            body: 'The left ventricle pumps hardest.',
          ),
          TranscriptLine(
            startsAtMs: 120000,
            body: 'Valves stop blood flowing back.',
          ),
        ];
      await pumpLearn(tester, Flavor.student, library: lib, tab: 'learn');
      await tapIn(tester, find.byKey(Key('library-${heartVideo.id}')));
      await tester.ensureVisible(find.byKey(const Key('transcript-search')));
      await tester.enterText(
        find.descendant(
          of: find.byKey(const Key('transcript-search')),
          matching: find.byType(TextField),
        ),
        'valves',
      );
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pumpAndSettle();
      expect(find.text('Valves stop blood flowing back.'), findsOneWidget);
      expect(find.text('2:00'), findsOneWidget);
      expect(find.text('The left ventricle pumps hardest.'), findsNothing);
    });
  });
}
