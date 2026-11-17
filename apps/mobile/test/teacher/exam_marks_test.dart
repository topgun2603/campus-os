import 'dart:async';
import 'dart:convert';

import 'package:campus_os_mobile/src/teacher/exam_marks.dart';
import 'package:campus_os_mobile_core/auth/my_access.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/outbox.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../student_fakes.dart';
import '../support.dart';
import 'teacher_support.dart';

/// Exam marks in the teacher app (S4-MOB-40): the way in, the papers, one
/// paper's sheet - typed, refused, saved in one request, or kept on the phone
/// without a signal - and the screen's five states.
void main() {
  Map<String, Object?> paper(
    String id, {
    String exam = 'exam-t1',
    String examName = 'Term 1',
    String subject = 'Maths',
    String status = 'entering',
    bool open = true,
    int children = 4,
    int entered = 1,
    String? sitsOn = '2026-10-20',
  }) => {
    'paperId': id,
    'examId': exam,
    'examName': examName,
    'academicYear': '2026-27',
    'classId': 'class-8',
    'className': 'Grade 8',
    'subjectId': 'sub-$subject',
    'subjectName': subject,
    'totalMarks': 100,
    'sitsOn': sitsOn,
    'sheetStatus': status,
    'open': open,
    'sections': [
      {'sectionId': 'sec-a', 'name': 'A'},
      {'sectionId': 'sec-b', 'name': 'B'},
    ],
    'children': children,
    'entered': entered,
  };

  Map<String, Object?> row(
    String id,
    String name, {
    String section = 'sec-a',
    num? marks,
    bool absent = false,
    bool writable = true,
  }) => {
    'studentId': id,
    'studentName': name,
    'admissionNo': 'ADM-${id.toUpperCase()}',
    'sectionId': section,
    'marks': marks,
    'absent': absent,
    'entered': marks != null || absent,
    'remark': null,
    'enteredBy': null,
    'writable': writable,
    'grade': marks == null ? null : 'B1',
    'gradePoint': null,
    'passed': null,
  };

  Map<String, Object?> sheet({
    String status = 'entering',
    bool open = true,
    List<Map<String, Object?>>? rows,
  }) => {
    'paperId': 'p-maths',
    'totalMarks': 100,
    'status': status,
    'open': open,
    'rows':
        rows ??
        [
          row('asha', 'Asha Menon', marks: 72),
          row('bilal', 'Bilal Khan'),
          row('chitra', 'Chitra Rao'),
          row('esha', 'Esha Gupta', section: 'sec-b', marks: 55),
          row('farhan', 'Farhan Ali', section: 'sec-b', writable: false),
        ],
  };

  Future<FakeMarksGateway> open(
    WidgetTester tester, {
    FakeMarksGateway? gateway,
    FakeExamMarksHandler? handler,
    Map<String, String>? modules,
    bool sheetScreen = true,
    bool held = false,
  }) async {
    phoneSized(tester);
    final g =
        gateway ??
        FakeMarksGateway(
          list: [
            paper('p-maths', entered: 2, children: 5),
            paper('p-sci', subject: 'Science', entered: 4, children: 4),
          ],
          sheets: {'p-maths': sheet()},
        );
    await pumpTeacher(
      tester,
      overrides: [
        examMarksGatewayProvider.overrideWithValue(g),
        if (modules != null)
          accessGatewayProvider.overrideWithValue(FakeAccessGateway(modules)),
        // Queuing does not send at once: the test says when the phone is
        // back, and sends.
        if (held)
          outboxProvider.overrideWith((ref) {
            final db = ref.watch(localDatabaseProvider);
            if (db == null) return null;
            return Outbox(db, handlers: ref.watch(outboxHandlersProvider));
          }),
      ],
      extraHandlers: [handler ?? FakeExamMarksHandler()],
      seed: school,
    );
    if (!sheetScreen) return g;
    await _push(tester, '/teacher/marks/p-maths');
    return g;
  }

  Finder field(String id) => find.byKey(Key('mark-field-$id'));

  Future<void> type(WidgetTester tester, String id, String text) async {
    await tester.ensureVisible(field(id));
    await tester.enterText(field(id), text);
    await tester.pumpAndSettle();
  }

  Future<void> save(WidgetTester tester) async {
    // A toast from the last save may sit over the bar: let it go first.
    ScaffoldMessenger.of(
      tester.element(find.byKey(const Key('marks-save'))),
    ).removeCurrentSnackBar();
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('marks-save')));
    await tester.pumpAndSettle();
  }

  bool saveEnabled(WidgetTester tester) =>
      tester.widget<CosButton>(find.byKey(const Key('marks-save'))).onPressed !=
      null;

  group('the way in', () {
    testWidgets('Today says how many papers wait, and opens the list in the '
        "API's order, by exam", (tester) async {
      final g = FakeMarksGateway(
        list: [
          paper('p-maths', entered: 2, children: 5),
          paper('p-eng', subject: 'English', entered: 0, children: 5),
          paper('p-sci', subject: 'Science', status: 'submitted', open: false),
          paper(
            'p-hist',
            exam: 'exam-ut',
            examName: 'Unit test 1',
            subject: 'History',
            status: 'published',
            open: false,
            entered: 4,
          ),
        ],
      );
      await open(tester, gateway: g, sheetScreen: false);

      final card = find.byKey(const Key('insight-exam-marks'));
      await tester.scrollUntilVisible(
        card,
        200,
        scrollable: find.descendant(
          of: find.byKey(const Key('today-scroll')),
          matching: find.byType(Scrollable),
        ),
      );
      expect(card, findsOneWidget);
      expect(
        find.descendant(
          of: card,
          matching: find.text('2 papers waiting for marks'),
        ),
        findsOneWidget,
      );
      expect(find.text('8 children still without a mark'), findsOneWidget);

      await tester.tap(card);
      await tester.pumpAndSettle();
      expect(find.text('Exam marks'), findsOneWidget);
      expect(find.text('Term 1'), findsOneWidget);
      expect(find.text('Unit test 1'), findsOneWidget);
      double y(String id) =>
          tester.getTopLeft(find.byKey(ValueKey('paper-$id'))).dy;
      expect(y('p-maths'), lessThan(y('p-eng')));
      expect(y('p-eng'), lessThan(y('p-sci')));
      expect(y('p-sci'), lessThan(y('p-hist')));
      expect(find.text('Maths · Grade 8 · A, B'), findsOneWidget);
      expect(find.textContaining('2 of 5 entered'), findsOneWidget);
      expect(find.textContaining('out of 100'), findsWidgets);
      expect(find.text('Open'), findsNWidgets(2));
      expect(find.text('Handed in'), findsOneWidget);
      expect(find.text('Published'), findsOneWidget);

      // Pull to refresh asks again.
      final before = g.listCalls;
      await tester.fling(
        find.byKey(const Key('marking-list')),
        const Offset(0, 400),
        1000,
      );
      await tester.pumpAndSettle();
      expect(g.listCalls, greaterThan(before));
    });

    testWidgets('the side panel has Exam marks for a teacher who may enter '
        'them', (tester) async {
      await open(tester, sheetScreen: false, modules: teacherPreset);
      await tester.tap(find.byKey(const Key('drawer-menu')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('drawer-exam-marks')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('paper-p-maths')), findsOneWidget);
    });

    testWidgets('a school that does not give marks entry shows neither the '
        'card nor the row', (tester) async {
      await open(
        tester,
        sheetScreen: false,
        modules: {...teacherPreset}..remove('exams_grading'),
      );
      expect(find.byKey(const Key('insight-exam-marks')), findsNothing);
      await tester.tap(find.byKey(const Key('drawer-menu')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('drawer-exam-marks')), findsNothing);
    });
  });

  group('the list', () {
    testWidgets('loading mirrors the list, then empty says nothing is set', (
      tester,
    ) async {
      final g = FakeMarksGateway(list: []);
      g.hold = Completer<void>();
      await open(tester, gateway: g, sheetScreen: false);
      await _push(tester, '/teacher/marks');
      expect(find.byKey(const Key('state-loading')), findsOneWidget);
      g.hold!.complete();
      await tester.pumpAndSettle();
      expect(
        tester.widget<StatePanel>(find.byType(StatePanel)).state,
        ScreenState.empty,
      );
      expect(find.text('No papers to mark yet'), findsOneWidget);
      // An empty list leaves no card on Today either.
      expect(find.byKey(const Key('insight-exam-marks')), findsNothing);
    });

    testWidgets('no marks access: no card, and the screen says so', (
      tester,
    ) async {
      final g = FakeMarksGateway(
        listFailure: const MarksFailure(ParentFailureKind.forbidden),
      );
      await open(tester, gateway: g, sheetScreen: false);
      expect(find.byKey(const Key('insight-exam-marks')), findsNothing);
      await _push(tester, '/teacher/marks');
      expect(
        tester.widget<StatePanel>(find.byType(StatePanel)).state,
        ScreenState.noPermission,
      );
      expect(
        find.text('Your school has not given this login marks entry.'),
        findsOneWidget,
      );
    });

    testWidgets('offline with nothing kept: the offline panel, and Try again '
        'asks once more', (tester) async {
      final g = FakeMarksGateway(
        listFailure: const MarksFailure(ParentFailureKind.offline),
      );
      await open(tester, gateway: g, sheetScreen: false);
      await _push(tester, '/teacher/marks');
      expect(
        tester.widget<StatePanel>(find.byType(StatePanel)).state,
        ScreenState.offline,
      );
      g.listFailure = null;
      g.list = [paper('p-maths')];
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('paper-p-maths')), findsOneWidget);
    });

    testWidgets('a server failure: the error panel', (tester) async {
      final g = FakeMarksGateway(
        listFailure: const MarksFailure(ParentFailureKind.server),
      );
      await open(tester, gateway: g, sheetScreen: false);
      await _push(tester, '/teacher/marks');
      expect(
        tester.widget<StatePanel>(find.byType(StatePanel)).state,
        ScreenState.error,
      );
    });
  });

  group('the sheet', () {
    testWidgets('a row per child, with the section and what is saved; a '
        'row that is not theirs is read-only', (tester) async {
      await open(tester);
      expect(find.text('Asha Menon'), findsOneWidget);
      expect(find.textContaining('ADM-ASHA · A'), findsOneWidget);
      expect(field('asha'), findsOneWidget);
      expect(
        find.descendant(of: field('asha'), matching: find.text('72')),
        findsOneWidget,
      );
      await tester.scrollUntilVisible(
        find.byKey(const ValueKey('mark-row-farhan')),
        200,
        scrollable: find
            .descendant(
              of: find.byKey(const Key('mark-entry')),
              matching: find.byType(Scrollable),
            )
            .first,
      );
      expect(field('farhan'), findsNothing);
      expect(find.textContaining('Not yours to change'), findsOneWidget);
      expect(find.text('No changes yet'), findsOneWidget);
      expect(saveEnabled(tester), isFalse);
    });

    testWidgets('a mark above the total, or not a number, is refused '
        'inline and Save waits', (tester) async {
      await open(tester);
      await type(tester, 'bilal', '120');
      expect(find.text('At most 100.'), findsOneWidget);
      expect(saveEnabled(tester), isFalse);

      await type(tester, 'bilal', '4.567');
      expect(find.text('Numbers only, up to two decimals.'), findsOneWidget);
      await type(tester, 'bilal', '1.2.3');
      expect(find.text('Numbers only, up to two decimals.'), findsOneWidget);
      expect(saveEnabled(tester), isFalse);

      await type(tester, 'bilal', '64.5');
      expect(find.byKey(const Key('mark-error-bilal')), findsNothing);
      expect(saveEnabled(tester), isTrue);

      // A saved mark cleared back to blank cannot be sent.
      await type(tester, 'asha', '');
      expect(
        find.text('Enter a mark or mark the child absent.'),
        findsOneWidget,
      );
      expect(saveEnabled(tester), isFalse);
    });

    testWidgets('Save sends only the changed rows, in one request, and '
        'shows what the server kept', (tester) async {
      final g = await open(tester);
      await type(tester, 'bilal', '64.5');
      await tester.ensureVisible(find.byKey(const Key('absent-chitra')));
      await tester.tap(find.byKey(const Key('absent-chitra')));
      await tester.pumpAndSettle();
      // Typed the same mark again: not a change.
      await type(tester, 'asha', '72.0');
      expect(find.text('2 unsaved changes'), findsOneWidget);

      g.answer = sheet(
        rows: [
          row('asha', 'Asha Menon', marks: 72),
          row('bilal', 'Bilal Khan', marks: 64.5),
          row('chitra', 'Chitra Rao', absent: true),
          row('esha', 'Esha Gupta', section: 'sec-b', marks: 55),
          row('farhan', 'Farhan Ali', section: 'sec-b', writable: false),
        ],
      );
      await save(tester);

      expect(g.puts, hasLength(1));
      expect(g.puts.single.paperId, 'p-maths');
      expect(g.puts.single.entries, [
        {'studentId': 'bilal', 'marks': 64.5},
        {'studentId': 'chitra', 'absent': true},
      ]);
      expect(find.text('Saved 2 marks.'), findsOneWidget);
      expect(find.text('No changes yet'), findsOneWidget);
      expect(
        find.descendant(of: field('bilal'), matching: find.text('64.5')),
        findsOneWidget,
      );
    });

    testWidgets('"next" on the keyboard moves to the next child', (
      tester,
    ) async {
      await open(tester);
      await tester.tap(field('asha'));
      await tester.pumpAndSettle();
      await tester.testTextInput.receiveAction(TextInputAction.next);
      await tester.pumpAndSettle();
      final bilal = tester.widget<EditableText>(
        find.descendant(
          of: field('bilal'),
          matching: find.byType(EditableText),
        ),
      );
      expect(bilal.focusNode.hasFocus, isTrue);
    });

    for (final (status, kind, sentence) in [
      (
        409,
        ParentFailureKind.alreadyPaid,
        'Marks for this paper are handed in and cannot be changed.',
      ),
      (
        422,
        ParentFailureKind.notPayable,
        'Marks for Bilal Khan must be between 0 and 100.',
      ),
    ]) {
      testWidgets('a $status is shown in the API’s own words, and nothing '
          'typed is lost', (tester) async {
        final g = await open(tester);
        await type(tester, 'bilal', '64');
        g.putFailure = MarksFailure(kind, sentence: sentence);
        await save(tester);
        expect(
          find.text('The school did not take these marks: $sentence'),
          findsOneWidget,
        );
        expect(find.text('1 unsaved change'), findsOneWidget);
        expect(
          find.descendant(of: field('bilal'), matching: find.text('64')),
          findsOneWidget,
        );
      });
    }

    testWidgets('a handed-in sheet is read-only, says why, and has no Save', (
      tester,
    ) async {
      final g = FakeMarksGateway(
        list: [paper('p-maths', status: 'submitted', open: false)],
        sheets: {'p-maths': sheet(status: 'submitted', open: false)},
      );
      await open(tester, gateway: g);
      expect(find.byKey(const Key('marks-locked')), findsOneWidget);
      expect(find.textContaining('These marks are handed in'), findsOneWidget);
      expect(find.byKey(const Key('marks-save')), findsNothing);
      expect(field('asha'), findsNothing);
      expect(find.byKey(const Key('mark-read-asha')), findsOneWidget);
      expect(find.text('72/100'), findsOneWidget);
    });

    testWidgets('the section chips show one section at a time', (tester) async {
      await open(tester);
      expect(find.byKey(const Key('marks-section-all')), findsOneWidget);
      await tester.tap(find.byKey(const Key('marks-section-sec-b')));
      await tester.pumpAndSettle();
      expect(find.text('Esha Gupta'), findsOneWidget);
      expect(find.text('Asha Menon'), findsNothing);
    });

    testWidgets('no access to the sheet: the no-permission panel', (
      tester,
    ) async {
      final g = FakeMarksGateway(
        list: [paper('p-maths')],
        sheetFailure: const MarksFailure(ParentFailureKind.forbidden),
      );
      await open(tester, gateway: g);
      expect(
        tester.widget<StatePanel>(find.byType(StatePanel)).state,
        ScreenState.noPermission,
      );
      expect(find.byKey(const Key('marks-save')), findsNothing);
    });

    testWidgets('leaving with unsaved marks asks first', (tester) async {
      await open(tester);
      await type(tester, 'bilal', '64');
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('marks-leave')), findsOneWidget);
      await tester.tap(find.byKey(const Key('marks-stay')));
      await tester.pumpAndSettle();
      expect(field('bilal'), findsOneWidget);
    });
  });

  group('without a signal', () {
    testWidgets('Save keeps the marks on the phone, says so, and sends them '
        'when the phone is back', (tester) async {
      final handler = FakeExamMarksHandler()
        ..failure = const SyncFailure(SyncFailureKind.offline);
      final g = await open(tester, handler: handler, held: true);
      await type(tester, 'bilal', '64');
      g.putFailure = const MarksFailure(ParentFailureKind.offline);
      await save(tester);

      expect(
        find.text(
          'No signal. 1 mark is kept on this phone and will send when you '
          'are online.',
        ),
        findsOneWidget,
      );
      expect(find.byKey(const Key('marks-waiting')), findsOneWidget);
      expect(find.text('1 mark on this phone, not sent yet'), findsOneWidget);
      // The row shows the queued mark, marked as not sent.
      expect(
        find.descendant(of: field('bilal'), matching: find.text('64')),
        findsOneWidget,
      );
      expect(find.text('Will send when online'), findsOneWidget);
      expect(find.text('No changes yet'), findsOneWidget);

      final container = ProviderScope.containerOf(
        tester.element(find.byKey(const Key('mark-entry'))),
      );
      final db = container.read(localDatabaseProvider)!;
      var rows = await tester.runAsync(() => db.select(db.outboxEntries).get());
      expect(rows, hasLength(1));
      expect(rows!.single.kind, ExamMarksHandler.kindName);
      expect(jsonDecode(rows.single.payload), {
        'paperId': 'p-maths',
        'entries': [
          {'studentId': 'bilal', 'marks': 64},
        ],
      });

      // A second save while the first waits goes behind it, folded in -
      // never past it to the server.
      await type(tester, 'chitra', '80');
      g.putFailure = null;
      await save(tester);
      expect(g.puts, isEmpty);
      rows = await tester.runAsync(() => db.select(db.outboxEntries).get());
      expect(rows, hasLength(1));
      expect((jsonDecode(rows!.single.payload) as Map)['entries'], [
        {'studentId': 'bilal', 'marks': 64},
        {'studentId': 'chitra', 'marks': 80},
      ]);

      // Back online: the outbox sends it, and the sheet is read again.
      handler.failure = null;
      final sheetsBefore = g.sheetCalls;
      await _flush(tester, container);
      expect(handler.sent, hasLength(1));
      expect(find.byKey(const Key('marks-waiting')), findsNothing);
      expect(g.sheetCalls, greaterThan(sheetsBefore));
    });

    testWidgets('a queued save the school refused later says why, and can '
        'be thrown away', (tester) async {
      final handler = FakeExamMarksHandler()
        ..failure = const SyncFailure(SyncFailureKind.offline);
      final g = await open(tester, handler: handler, held: true);
      await type(tester, 'bilal', '64');
      g.putFailure = const MarksFailure(ParentFailureKind.offline);
      await save(tester);

      handler
        ..failure = null
        ..outcome = const OutboxOutcome.rejected(
          'rejected (409): Marks for this paper are handed in.',
        );
      final container = ProviderScope.containerOf(
        tester.element(find.byKey(const Key('mark-entry'))),
      );
      await _flush(tester, container);
      expect(
        find.text(
          'The school did not take these marks: Marks for this paper are '
          'handed in.',
        ),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('marks-failed-discard')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('marks-failed')), findsNothing);
      // The phone's mark is gone with it: the server's blank shows again.
      expect(
        find.descendant(of: field('bilal'), matching: find.text('64')),
        findsNothing,
      );
    });
  });
}

/// Sends what the outbox holds, as the sync would when the phone is back.
Future<void> _flush(WidgetTester tester, ProviderContainer container) async {
  var done = false;
  unawaited(
    container.read(outboxProvider)!.flush().whenComplete(() => done = true),
  );
  for (var i = 0; i < 50 && !done; i++) {
    await tester.pump(const Duration(milliseconds: 20));
  }
  await tester.pumpAndSettle();
}

Future<void> _push(WidgetTester tester, String path) async {
  unawaited(
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path),
  );
  await tester.pumpAndSettle();
}

/// The marks endpoints, faked.
class FakeMarksGateway implements ExamMarksGateway {
  FakeMarksGateway({
    this.list = const [],
    this.sheets = const {},
    this.listFailure,
    this.sheetFailure,
  });

  List<Map<String, Object?>> list;
  Map<String, Map<String, Object?>> sheets;
  MarksFailure? listFailure;
  MarksFailure? sheetFailure;
  MarksFailure? putFailure;

  /// What a PUT answers; the sheet as it was when null.
  Map<String, Object?>? answer;
  Completer<void>? hold;
  int listCalls = 0;
  int sheetCalls = 0;
  final puts = <({String paperId, List<Map<String, Object?>> entries})>[];

  @override
  Future<Object?> myMarking() async {
    listCalls++;
    if (hold != null) await hold!.future;
    if (listFailure != null) throw listFailure!;
    return jsonDecode(jsonEncode(list));
  }

  @override
  Future<Object?> sheet(String paperId) async {
    sheetCalls++;
    if (sheetFailure != null) throw sheetFailure!;
    final s = sheets[paperId];
    if (s == null) throw const MarksFailure(ParentFailureKind.notFound);
    return jsonDecode(jsonEncode(s));
  }

  @override
  Future<Object?> enter(String paperId, List<ExamMarkInput> entries) async {
    if (putFailure != null) throw putFailure!;
    puts.add((
      paperId: paperId,
      entries: [for (final e in entries) e.toJson()],
    ));
    final body = answer ?? sheets[paperId];
    if (answer != null) sheets = {...sheets, paperId: answer!};
    return jsonDecode(jsonEncode(body));
  }
}

/// The outbox's marks endpoint, faked.
class FakeExamMarksHandler extends ExamMarksHandler {
  FakeExamMarksHandler() : super(_noClient);

  static Never _noClient() => throw StateError('no API in teacher tests');

  SyncFailure? failure;
  OutboxOutcome outcome = OutboxOutcome.accepted;
  final sent = <OutboxEntry>[];

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    if (failure != null) throw failure!;
    sent.addAll(batch);
    return [for (final _ in batch) outcome];
  }
}
