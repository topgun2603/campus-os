import 'dart:convert';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_files.dart';
import 'package:campus_os_mobile_core/learn/learn_outbox.dart';
import 'package:campus_os_mobile_core/learn/practice/practice_gateway.dart';
import 'package:campus_os_mobile_core/learn/practice/practice_models.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';
import 'learn_support.dart';

void main() {
  Future<void> fixed(Future<void> Function() body) =>
      withClock(Clock.fixed(at), body);

  group('the practice log', () {
    PracticeAttempt on(DateTime day, {int correct = 3, int total = 4}) =>
        PracticeAttempt(setId: 's', at: day, correct: correct, total: total);

    test('a streak is days in a row, ending today or yesterday', () {
      withClock(Clock.fixed(at), () {
        expect(const PracticeLog().streak, 0);
        final log = PracticeLog([
          on(DateTime(2026, 10, 19, 18)),
          on(DateTime(2026, 10, 20, 18)),
          on(DateTime(2026, 10, 21, 18)),
        ]);
        // Not lost before today's practice is done.
        expect(log.streak, 3);
        expect(log.practisedToday, isFalse);
        final today = log.add(on(DateTime(2026, 10, 22, 8)));
        expect(today.streak, 4);
        expect(today.practisedToday, isTrue);
        // A day missed starts it again.
        expect(PracticeLog([on(DateTime(2026, 10, 20))]).streak, 0);
      });
    });

    test('the week, the right answers against last week, the best', () {
      withClock(Clock.fixed(at), () {
        final log = PracticeLog([
          on(DateTime(2026, 10, 12), correct: 5),
          on(DateTime(2026, 10, 19), correct: 2),
          on(DateTime(2026, 10, 21), correct: 4),
        ]);
        // Thursday: Monday the 19th and Wednesday the 21st.
        expect(log.thisWeek, [true, false, true, false, false, false, false]);
        expect(log.rightAnswers, (thisWeek: 6, lastWeek: 5));
        expect(log.bestFor('s')!.correct, 5);
        final back = PracticeLog.fromJson(jsonDecode(jsonEncode(log.toJson())));
        expect(back.attempts, hasLength(3));
        expect(PracticeLog.fromJson('nonsense').attempts, isEmpty);
      });
    });
  });

  group('the practice tab', () {
    testWidgets('leads with the streak, then what is suggested and why', (
      tester,
    ) async {
      await fixed(() async {
        await pumpLearn(tester, Flavor.student, tab: 'practice');
        expect(find.byKey(const Key('practice-streak')), findsOneWidget);
        expect(find.text('Practise today to start a streak.'), findsOneWidget);
        expect(find.text('Suggested for you'), findsOneWidget);
        expect(
          find.text('Fractions tripped you up in last week’s class test.'),
          findsOneWidget,
        );
        expect(find.byKey(const Key('practice-ps-quadratics')), findsOneWidget);
      });
    });

    testWidgets('a release build says practice is coming', (tester) async {
      await fixed(() async {
        await pumpLearn(
          tester,
          Flavor.student,
          practice: const UnavailablePracticeGateway(),
          preview: false,
          tab: 'practice',
        );
        expect(find.byKey(const Key('learn-coming')), findsOneWidget);
        expect(find.textContaining('S3-'), findsNothing);
      });
    });

    testWidgets('offline is offline, not an empty list', (tester) async {
      await fixed(() async {
        await pumpLearn(
          tester,
          Flavor.student,
          practice: FakePracticeGateway()
            ..failure = const LearnFailure(LearnFailureKind.offline),
          tab: 'practice',
        );
        expect(find.byKey(const Key('state-offline')), findsOneWidget);
      });
    });
  });

  group('a practice set', () {
    testWidgets('answers at once, right or wrong, and says why', (
      tester,
    ) async {
      await fixed(() async {
        final files = MemoryLearnFiles();
        await pumpLearn(
          tester,
          Flavor.student,
          practice: FakePracticeGateway([checkpointSet]),
          files: files,
          tab: 'practice',
        );
        await tapIn(tester, find.byKey(const Key('practice-ps-checkpoint')));
        expect(find.text('Question 1 of 2'), findsOneWidget);

        // The right answer, wherever the shuffle put it.
        await tester.tap(find.text('time'));
        await tester.pumpAndSettle();
        expect(find.text('Right!'), findsOneWidget);
        expect(find.text('Speed = distance ÷ time.'), findsOneWidget);
        await tapIn(tester, find.byKey(const Key('practice-next')));

        await tester.tap(find.text('2 m/s'));
        await tester.pumpAndSettle();
        expect(find.text('Not quite. The answer is 5 m/s.'), findsOneWidget);
        await tapIn(tester, find.byKey(const Key('practice-next')));

        // 50%: no celebration, the score and what to look at again.
        expect(find.byKey(const Key('practice-results')), findsOneWidget);
        expect(find.text('1 of 2 right'), findsOneWidget);
        expect(find.text('Worth another look'), findsOneWidget);
        expect(find.text('Your first go at this set.'), findsOneWidget);

        final log = PracticeLog.fromJson(
          jsonDecode(await files.readText('practice.json') ?? '{}'),
        );
        expect(log.attempts.single.correct, 1);
        expect(log.streak, 1);
      });
    });

    testWidgets('served without answers: the server marks the go and the '
        'answers come back with it', (tester) async {
      await fixed(() async {
        final gateway = FakePracticeGateway([unmarkedSet])
          ..reveal = const PracticeResult(
            correct: 1,
            total: 2,
            revealed: unmarkedRevealed,
          );
        await pumpLearn(
          tester,
          Flavor.student,
          practice: gateway,
          tab: 'practice',
        );
        await tapIn(tester, find.byKey(const Key('practice-ps-unmarked')));
        await tester.tap(find.text('time'));
        await tester.pumpAndSettle();
        // Nothing to say about right or wrong yet.
        expect(find.byKey(const Key('practice-kept')), findsOneWidget);
        expect(find.text('Right!'), findsNothing);
        await tapIn(tester, find.byKey(const Key('practice-next')));
        await tester.tap(find.text('2 m/s'));
        await tester.pumpAndSettle();
        await tapIn(tester, find.byKey(const Key('practice-next')));

        expect(find.byKey(const Key('practice-results')), findsOneWidget);
        expect(find.text('1 of 2 right'), findsOneWidget);
        // What the server revealed with the attempt, for the one missed.
        expect(find.text('Dividing 100 by 20 gives 5.'), findsOneWidget);
        final sent = gateway.attempts.single;
        expect(sent.setId, 'ps-unmarked');
        expect(sent.choices.keys, ['u1', 'u2']);
        expect(sent.key, startsWith('practice-'));
      });
    });

    testWidgets('with no signal the go is saved on the phone, with the same '
        'key, and says so', (tester) async {
      await fixed(() async {
        final gateway = FakePracticeGateway([unmarkedSet])
          ..attemptFailure = const LearnFailure(LearnFailureKind.offline);
        final container = await pumpLearn(
          tester,
          Flavor.student,
          practice: gateway,
          tab: 'practice',
        );
        await tapIn(tester, find.byKey(const Key('practice-ps-unmarked')));
        await tester.tap(find.text('time'));
        await tester.pumpAndSettle();
        await tapIn(tester, find.byKey(const Key('practice-next')));
        await tester.tap(find.text('2 m/s'));
        await tester.pumpAndSettle();
        await tapIn(tester, find.byKey(const Key('practice-next')));

        expect(find.byKey(const Key('practice-queued')), findsOneWidget);
        expect(find.byKey(const Key('practice-results')), findsNothing);
        final entries = (await tester.runAsync(
          () => container
              .read(outboxProvider)!
              .watchUnsent(kind: PracticeAttemptHandler.kindName)
              .first,
        ))!;
        final all = entries.isNotEmpty
            ? entries
            : (await tester.runAsync(
                () => container.read(outboxProvider)!.watchAttention().first,
              ))!;
        // The outbox may already have retried it: every try carries the one key.
        expect({for (final a in gateway.attempts) a.key}.length, 1);
        expect(all.single.idempotencyKey, gateway.attempts.first.key);
      });
    });

    testWidgets(
      'a checkpoint score goes to the progress record via the outbox',
      (tester) async {
        await fixed(() async {
          final container = await pumpLearn(
            tester,
            Flavor.student,
            practice: FakePracticeGateway([checkpointSet]),
            tab: 'practice',
          );
          await tapIn(tester, find.byKey(const Key('practice-ps-checkpoint')));
          await tester.tap(find.text('time'));
          await tester.pumpAndSettle();
          await tapIn(tester, find.byKey(const Key('practice-next')));
          await tester.tap(find.text('5 m/s'));
          await tester.pumpAndSettle();
          await tapIn(tester, find.byKey(const Key('practice-next')));

          // A perfect score: the celebration, skippable with a tap.
          expect(find.text('Perfect score!'), findsOneWidget);
          await tester.tap(find.text('Done').last);
          await tester.pumpAndSettle();

          final entries = (await tester.runAsync(
            () => container
                .read(outboxProvider)!
                .watchUnsent(kind: CheckpointHandler.kindName)
                .first,
          ))!;
          // The test API answers 400 to everything, so it waits as failed or
          // pending - either way it was queued with the score.
          final all = entries.isNotEmpty
              ? entries
              : (await tester.runAsync(
                  () => container.read(outboxProvider)!.watchAttention().first,
                ))!;
          final OutboxEntry entry = all.single;
          final p = jsonDecode(entry.payload) as Map;
          expect(p['studentId'], asha.id);
          expect(p['contentItemId'], 'item-checkpoint');
          expect(p['scorePercent'], 100);
          expect(entry.entity, 'checkpoint:${asha.id}:item-checkpoint');
        });
      },
    );
  });
}
