import 'dart:async';
import 'dart:convert';

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/learn/homework/homework_gateway.dart';
import 'package:ai_school_mobile_core/learn/homework/homework_models.dart';
import 'package:ai_school_mobile_core/learn/homework/homework_providers.dart';
import 'package:ai_school_mobile_core/learn/learn_failure.dart';
import 'package:ai_school_mobile_core/learn/learn_files.dart';
import 'package:ai_school_mobile_core/learn/learn_outbox.dart';
import 'package:ai_school_mobile_core/sync/outbox_providers.dart';
import 'package:ai_school_mobile_core/sync/sync_providers.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support.dart';
import 'fakes.dart';
import 'learn_support.dart';

void main() {
  Future<void> fixed(Future<void> Function() body) =>
      withClock(Clock.fixed(at), body);

  group('the student homework tab', () {
    testWidgets('leads with the week, then the work, overdue first', (
      tester,
    ) async {
      await fixed(() async {
        await pumpLearn(tester, Flavor.student, tab: 'homework');

        expect(find.byKey(const Key('homework-week')), findsOneWidget);
        // Five not handed in: two overdue (one sent back to redo), three due.
        expect(find.text('To do · 5'), findsOneWidget);
        expect(
          find.textContaining('3 pieces due. Next is Maths, today'),
          findsOneWidget,
        );
        expect(find.text('2 are overdue'), findsOneWidget);
        final rivers = tester.getTopLeft(
          find.byKey(const Key('homework-hw-rivers')),
        );
        final heart = tester.getTopLeft(
          find.byKey(const Key('homework-hw-heart')),
        );
        expect(rivers.dy, lessThan(heart.dy));
        expect(find.text('Overdue'), findsOneWidget);
        // Sample data says so.
        expect(find.byKey(const Key('learn-preview')), findsOneWidget);
      });
    });

    testWidgets('filters to what came back marked, with the score', (
      tester,
    ) async {
      await fixed(() async {
        await pumpLearn(tester, Flavor.student, tab: 'homework');
        await tester.tap(find.byKey(const Key('segment-marked')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('homework-hw-linear')), findsOneWidget);
        expect(find.byKey(const Key('homework-hw-acids')), findsOneWidget);
        expect(find.text('9 / 10'), findsOneWidget);
        expect(find.byKey(const Key('homework-hw-quadratics')), findsNothing);
      });
    });

    testWidgets('loading is the list as a skeleton', (tester) async {
      await fixed(() async {
        final gate = Completer<void>();
        final homework = FakeHomeworkGateway()..gate = gate;
        await pumpLearn(
          tester,
          Flavor.student,
          homework: homework,
          tab: 'homework',
        );
        expect(find.byKey(const Key('state-loading')), findsOneWidget);
        gate.complete();
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('homework-week')), findsOneWidget);
      });
    });

    testWidgets('offline says so, and tries again', (tester) async {
      await fixed(() async {
        final homework = FakeHomeworkGateway()
          ..readFailure = const LearnFailure(LearnFailureKind.offline);
        await pumpLearn(
          tester,
          Flavor.student,
          homework: homework,
          tab: 'homework',
        );
        expect(find.byKey(const Key('state-offline')), findsOneWidget);
        homework.readFailure = null;
        await tester.tap(find.text('Try again'));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('homework-week')), findsOneWidget);
      });
    });

    testWidgets('a refusal is no permission, and an error is an error', (
      tester,
    ) async {
      await fixed(() async {
        final homework = FakeHomeworkGateway()
          ..readFailure = const LearnFailure(LearnFailureKind.forbidden);
        await pumpLearn(
          tester,
          Flavor.student,
          homework: homework,
          tab: 'homework',
        );
        expect(find.byKey(const Key('state-noPermission')), findsOneWidget);
      });
    });

    testWidgets('an error is an error, never an empty list', (tester) async {
      await fixed(() async {
        final homework = FakeHomeworkGateway()
          ..readFailure = const LearnFailure(LearnFailureKind.server);
        await pumpLearn(
          tester,
          Flavor.student,
          homework: homework,
          tab: 'homework',
        );
        expect(find.byKey(const Key('state-error')), findsOneWidget);
        expect(find.text('All caught up!'), findsNothing);
      });
    });

    testWidgets('a release build says homework is coming, with no backlog id', (
      tester,
    ) async {
      await fixed(() async {
        await pumpLearn(
          tester,
          Flavor.student,
          homework: const UnavailableHomeworkGateway(),
          preview: false,
          tab: 'homework',
        );
        expect(find.byKey(const Key('learn-coming')), findsOneWidget);
        expect(find.text('Homework is coming to the app'), findsOneWidget);
        expect(find.textContaining('S3-'), findsNothing);
        expect(find.byKey(const Key('learn-preview')), findsNothing);
      });
    });

    testWidgets('a login with no student record is told who can fix it', (
      tester,
    ) async {
      await fixed(() async {
        await pumpLearn(
          tester,
          Flavor.student,
          library: FakeLibraryGateway(),
          tab: 'homework',
        );
        expect(find.byKey(const Key('state-noPermission')), findsOneWidget);
        expect(find.text('No student record on this login'), findsOneWidget);
      });
    });
  });

  group('handing in', () {
    testWidgets('a draft survives leaving the screen; handing in queues it', (
      tester,
    ) async {
      await fixed(() async {
        final homework = FakeHomeworkGateway();
        final files = MemoryLearnFiles();
        final picker = FakePicker();
        await pumpLearn(
          tester,
          Flavor.student,
          homework: homework,
          files: files,
          picker: picker,
          tab: 'homework',
        );
        await tapIn(tester, find.byKey(const Key('homework-hw-quadratics')));

        await reveal(tester, find.byKey(const Key('homework-text')));
        await tester.enterText(
          find.byKey(const Key('homework-text')),
          'x = -1 or x = -5',
        );
        await tester.pump(const Duration(milliseconds: 500));
        await tapIn(tester, find.byKey(const Key('homework-camera')));
        expect(picker.asked, ['camera']);
        expect(find.text('page-1.jpg'), findsOneWidget);
        expect(
          files.files.keys.where((k) => k.startsWith('drafts/files/')),
          hasLength(1),
        );

        // Away and back: the words and the photo are still there.
        await tester.pageBack();
        await tester.pumpAndSettle();
        await tapIn(tester, find.byKey(const Key('homework-hw-quadratics')));
        expect(find.text('x = -1 or x = -5'), findsOneWidget);
        expect(find.text('page-1.jpg'), findsOneWidget);

        await tapIn(tester, find.byKey(const Key('homework-hand-in')));
        expect(homework.submitted, hasLength(1));
        expect(homework.submitted.single.text, 'x = -1 or x = -5');
        expect(homework.submitted.single.files, 1);
        expect(homework.submitted.single.key, startsWith('homework.submit:'));
        // The school's copy now: handed in, and the draft is gone.
        expect(find.byKey(const Key('homework-composer')), findsNothing);
        expect(find.byKey(const Key('homework-handed-in')), findsOneWidget);
        expect(
          files.files.keys.where(
            (k) => k.endsWith('.json') && k.startsWith('drafts/'),
          ),
          isEmpty,
        );
      });
    });

    testWidgets('with no signal it is handed in on the phone, and will send', (
      tester,
    ) async {
      await fixed(() async {
        final homework = FakeHomeworkGateway()
          ..writeFailure = const LearnFailure(LearnFailureKind.offline);
        final container = await pumpLearn(
          tester,
          Flavor.student,
          homework: homework,
          tab: 'homework',
        );
        await tapIn(tester, find.byKey(const Key('homework-hw-letter')));
        await reveal(tester, find.byKey(const Key('homework-text')));
        await tester.enterText(
          find.byKey(const Key('homework-text')),
          'Dear Editor,',
        );
        await tester.pump(const Duration(milliseconds: 500));
        await tapIn(tester, find.byKey(const Key('homework-hand-in')));

        expect(homework.submitted, isEmpty);
        expect(find.text('Handed in on this phone'), findsOneWidget);
        expect(find.text('Will send when online'), findsWidgets);
        final unsent = (await tester.runAsync(
          () => container
              .read(outboxProvider)!
              .watchUnsent(kind: HomeworkSubmitHandler.kindName)
              .first,
        ))!;
        expect(unsent, hasLength(1));
        expect(jsonDecode(unsent.single.payload)['text'], 'Dear Editor,');

        // Back on the list it reads as handed in, not as to do.
        await tester.pageBack();
        await tester.pumpAndSettle();
        expect(find.text('To do · 4'), findsOneWidget);

        // The signal returns: it goes, once, under the key it was given.
        homework.writeFailure = null;
        unawaited(container.read(syncControllerProvider.notifier).pushNow());
        await tester.pumpAndSettle();
        expect(homework.submitted, hasLength(1));
        expect(homework.submitted.single.key, unsent.single.idempotencyKey);
      });
    });

    testWidgets('a parent reads the child homework, and cannot hand it in', (
      tester,
    ) async {
      await fixed(() async {
        await pumpLearn(
          tester,
          Flavor.parent,
          family: FakeFamilyGateway([kavya]),
          tab: 'learn',
        );
        await tapIn(tester, find.byKey(const Key('homework-hw-linear')));
        expect(find.byKey(const Key('homework-result')), findsOneWidget);
        expect(
          find.text('Neat working. Check the sign in question 7.'),
          findsOneWidget,
        );
        expect(find.byKey(const Key('homework-composer')), findsNothing);
      });
    });
  });

  group('the teacher', () {
    testWidgets('sees what waits to be marked, and marks fast', (tester) async {
      await fixed(() async {
        final homework = FakeHomeworkGateway();
        await pumpLearn(
          tester,
          Flavor.teacher,
          homework: homework,
          tab: 'homework',
        );
        expect(find.byKey(const Key('marking-insight')), findsOneWidget);
        expect(find.textContaining('9 hand-ins to mark'), findsOneWidget);

        await tester.tap(find.byKey(const Key('marking-insight')));
        await tester.pumpAndSettle();
        expect(find.text('Aarav Sharma'), findsOneWidget);

        await tester.tap(find.byKey(const Key('mark-9')));
        await tester.pump();
        await tester.tap(find.text('Well done.'));
        await tester.pump();
        await tapIn(tester, find.byKey(const Key('marking-save')));
        expect(homework.marked, hasLength(1));
        expect(homework.marked.single.marks, 9);
        expect(homework.marked.single.feedback, 'Well done.');
        // The next pupil opens by itself.
        expect(find.text('Ananya Reddy'), findsOneWidget);
      });
    });

    testWidgets('sending back needs a note saying why', (tester) async {
      await fixed(() async {
        final homework = FakeHomeworkGateway();
        await pumpLearn(
          tester,
          Flavor.teacher,
          homework: homework,
          tab: 'homework',
        );
        await tester.tap(find.byKey(const Key('marking-insight')));
        await tester.pumpAndSettle();

        await tapIn(tester, find.byKey(const Key('marking-return')));
        expect(homework.marked, isEmpty);
        expect(
          find.text('Write what to fix before sending it back.'),
          findsOneWidget,
        );
        await tester.pump(const Duration(seconds: 5));
        await tester.pumpAndSettle();

        await reveal(tester, find.byKey(const Key('marking-feedback')));
        await tester.enterText(
          find.byKey(const Key('marking-feedback')),
          'Show every step.',
        );
        await tapIn(tester, find.byKey(const Key('marking-return')));
        expect(homework.marked.single.returned, isTrue);
        expect(homework.marked.single.marks, isNull);
      });
    });

    testWidgets('setting homework needs a title, a subject and a section', (
      tester,
    ) async {
      await fixed(() async {
        final homework = FakeHomeworkGateway();
        final container = await pumpLearn(
          tester,
          Flavor.teacher,
          homework: homework,
          tab: 'homework',
        );
        await seedSections(container);
        await tester.tap(find.byKey(const Key('set-homework')));
        await tester.pumpAndSettle();

        await tapIn(tester, find.byKey(const Key('set-submit')));
        expect(find.text('Needed'), findsNWidgets(2));
        expect(find.text('Pick at least one section.'), findsOneWidget);
        expect(homework.created, isEmpty);

        await reveal(tester, find.byKey(const Key('set-title')));
        await tester.enterText(
          find.byKey(const Key('set-title')),
          'Exercise 5.1',
        );
        await tester.enterText(find.byKey(const Key('set-subject')), 'Maths');
        await tester.pump();
        await tapIn(tester, find.byKey(const Key('section-section-8B')));
        await tapIn(tester, find.byKey(const Key('set-submit')));

        expect(homework.created, hasLength(1));
        expect(homework.created.single.title, 'Exercise 5.1');
        expect(homework.created.single.sectionIds, ['section-8B']);
        // Tomorrow at eight in the evening unless the teacher says otherwise.
        expect(homework.created.single.dueAt, DateTime(2026, 10, 23, 20));
        expect(find.byKey(const Key('set-${'hw-'}')), findsNothing);
      });
    });
  });

  group('for the homes', () {
    testWidgets('homeworkDueProvider says due, overdue and the average', (
      tester,
    ) async {
      await fixed(() async {
        final container = await pumpLearn(tester, Flavor.student);
        final sub = container.listen(homeworkDueProvider(asha.id), (_, _) {});
        await tester.pumpAndSettle();
        final due = sub.read().requireValue;
        expect(due.available, isTrue);
        expect(due.overdue, 2);
        expect(due.dueToday, 1);
        expect(due.dueThisWeek, 3);
        expect(due.next!.homework.id, 'hw-quadratics');
        // 9/10 and 14/20.
        expect(due.averageScore, closeTo((0.9 + 0.7) / 2, 1e-9));
        sub.close();
        await tester.pumpAndSettle();
      });
    });

    testWidgets('where homework is not served, the homes are told so', (
      tester,
    ) async {
      await fixed(() async {
        final container = await pumpLearn(
          tester,
          Flavor.teacher,
          homework: const UnavailableHomeworkGateway(),
          preview: false,
        );
        final due = container.listen(homeworkDueProvider(asha.id), (_, _) {});
        final marking = container.listen(pendingMarkingProvider, (_, _) {});
        await tester.pumpAndSettle();
        expect(due.read().requireValue.available, isFalse);
        expect(marking.read().requireValue.available, isFalse);
        due.close();
        marking.close();
        await tester.pumpAndSettle();
      });
    });

    testWidgets('pendingMarkingProvider counts hand-ins waiting', (
      tester,
    ) async {
      await fixed(() async {
        final container = await pumpLearn(tester, Flavor.teacher);
        final sub = container.listen(pendingMarkingProvider, (_, _) {});
        await tester.pumpAndSettle();
        final pending = sub.read().requireValue;
        expect(pending.count, 9);
        expect(pending.sets.first.homework.id, 'hw-quadratics');
        sub.close();
        await tester.pumpAndSettle();
      });
    });
  });

  test('a draft reads back what was written, and a bad one is no draft', () {
    const draft = SubmissionDraft(
      homeworkId: 'hw-1',
      studentId: 's-1',
      text: 'Answer',
      files: [
        HomeworkFile(name: 'a.jpg', kind: HomeworkFileKind.photo, path: 'p'),
      ],
    );
    final back = SubmissionDraft.fromJson(
      jsonDecode(jsonEncode(draft.toJson())),
    )!;
    expect(back.text, 'Answer');
    expect(back.files.single.kind, HomeworkFileKind.photo);
    expect(SubmissionDraft.fromJson({'text': 'no ids'}), isNull);
    expect(SubmissionDraft.fromJson('nonsense'), isNull);
  });

  test('due is said the way a pupil thinks of it', () {
    withClock(Clock.fixed(at), () {
      StudentHomework due(
        DateTime when, [
        SubmissionState s = SubmissionState.notStarted,
      ]) => StudentHomework(
        homework: Homework(
          id: 'h',
          title: 't',
          subjectName: 's',
          setAt: at,
          dueAt: when,
        ),
        submission: Submission(
          state: s,
          submittedAt: s == SubmissionState.notStarted ? null : at,
        ),
      );
      expect(due(DateTime(2026, 10, 21, 18)).due(), Due.overdue);
      expect(due(DateTime(2026, 10, 22, 20)).due(), Due.today);
      expect(due(DateTime(2026, 10, 23, 9)).due(), Due.tomorrow);
      expect(due(DateTime(2026, 10, 26, 9)).due(), Due.thisWeek);
      expect(due(DateTime(2026, 11, 5, 9)).due(), Due.later);
      expect(
        due(DateTime(2026, 10, 21), SubmissionState.submitted).due(),
        Due.done,
      );
      // Sent back to do again is open again.
      expect(
        due(DateTime(2026, 10, 21), SubmissionState.returned).handedIn,
        isFalse,
      );
    });
  });
}
