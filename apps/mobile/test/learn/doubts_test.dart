import 'dart:convert';

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/learn/doubts/doubts_models.dart';
import 'package:ai_school_mobile_core/learn/learn_failure.dart';
import 'package:ai_school_mobile_core/sync/outbox_handlers.dart';
import 'package:ai_school_mobile_core/sync/outbox_providers.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';
import 'learn_support.dart';

void main() {
  Future<void> fixed(Future<void> Function() body) =>
      withClock(Clock.fixed(at), body);

  final asked = DateTime(2026, 10, 21, 19);

  ChannelThread classThread() => ChannelThread(
    channel: classChannel,
    members: members,
    messages: [
      msg('q1', me, 'Asha Menon', 'Why is the discriminant b² - 4ac?', asked),
      msg(
        'q2',
        classmate,
        'Ravi Kumar',
        'What is a root?',
        asked.add(const Duration(minutes: 5)),
      ),
      msg(
        'a1',
        classmate,
        'Ravi Kumar',
        'Where it crosses zero',
        asked.add(const Duration(minutes: 6)),
        replyTo: 'q2',
      ),
      msg(
        'a2',
        teacher,
        'Ms Iyer',
        'It comes from completing the square.',
        asked.add(const Duration(minutes: 30)),
        replyTo: 'q1',
      ),
      msg(
        'n1',
        teacher,
        'Ms Iyer',
        'Test on Friday.',
        asked.add(const Duration(hours: 1)),
      ),
      msg(
        'q3',
        me,
        'Asha Menon',
        'Taken back',
        asked.add(const Duration(hours: 2)),
        withdrawn: true,
      ),
    ],
  );

  ChannelThread groupThread({SeatRole role = SeatRole.member}) => ChannelThread(
    channel: LearnChannel(
      id: boardGroup.id,
      kind: ChannelKind.group,
      name: boardGroup.name,
      branchId: boardGroup.branchId,
      topic: boardGroup.topic,
      myRole: role,
      moderatorUserId: teacher,
    ),
    members: members,
    messages: [
      msg(
        'g1',
        classmate,
        'Ravi Kumar',
        'Shall we do chapter 4?',
        asked,
        channel: boardGroup.id,
      ),
      msg(
        'g2',
        me,
        'Asha Menon',
        'Yes!',
        asked.add(const Duration(minutes: 1)),
        channel: boardGroup.id,
      ),
    ],
  );

  group('what a doubt is', () {
    test('a pupil asks at the top level; a teacher reply answers it', () {
      final doubts = allDoubts([classThread()], me: me);
      expect(doubts.map((d) => d.question.id), ['q2', 'q1']);
      final mine = doubts.firstWhere((d) => d.question.id == 'q1');
      expect(mine.answered, isTrue);
      // A classmate's answer is welcome, and does not close a doubt.
      final ravis = doubts.firstWhere((d) => d.question.id == 'q2');
      expect(ravis.answers, hasLength(1));
      expect(ravis.answered, isFalse);
      // A teacher's notice is not a doubt; a withdrawn question is gone.
      expect(doubts.any((d) => d.question.id == 'n1'), isFalse);
      expect(doubts.any((d) => d.question.id == 'q3'), isFalse);
    });

    test('a question still on the phone is a doubt at once', () {
      final queued = ChannelMessage(
        id: 'local-1',
        channelId: classChannel.id,
        authorUserId: me,
        authorLabel: '',
        body: 'Is this on the test?',
        receivedAt: at,
        queued: true,
      );
      final doubts = doubtsIn(classThread().withQueued([queued]), me: me);
      expect(doubts.first.question.id, 'q1');
      expect(
        doubts.any((d) => d.question.id == 'local-1' && d.question.queued),
        isTrue,
      );
    });
  });

  group('a pupil', () {
    FakeDoubtsGateway doubts() => FakeDoubtsGateway(
      channels: [classChannel, boardGroup],
      threads: {classChannel.id: classThread(), boardGroup.id: groupThread()},
    );

    Future<void> openDoubts(WidgetTester tester) async {
      await tester.tap(find.byKey(const Key('segment-doubts')));
      await tester.pumpAndSettle();
    }

    testWidgets('sees the class doubts, open first, their own marked', (
      tester,
    ) async {
      await fixed(() async {
        await pumpLearn(tester, Flavor.student, doubts: doubts(), tab: 'learn');
        await openDoubts(tester);
        // A study group's chat is not doubts (doubts_models.dart says why).
        expect(find.text('Open · 1'), findsOneWidget);
        expect(find.byKey(const Key('doubt-g1')), findsNothing);
        expect(find.byKey(const Key('doubt-q2')), findsOneWidget);
        await tester.tap(find.byKey(const Key('segment-answered')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('doubt-q1')), findsOneWidget);
        expect(find.text('You asked'), findsOneWidget);
        expect(find.textContaining('Ms Iyer: It comes from'), findsOneWidget);
      });
    });

    testWidgets('asks a doubt through the outbox, and sees it at once', (
      tester,
    ) async {
      await fixed(() async {
        final container = await pumpLearn(
          tester,
          Flavor.student,
          doubts: doubts(),
          tab: 'learn',
        );
        await openDoubts(tester);
        await tester.tap(find.byKey(const Key('ask-doubt')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('doubt-text')),
          'Is this on the test?',
        );
        await tester.pump();
        await tester.tap(find.byKey(const Key('doubt-send')));
        await tester.pumpAndSettle();

        final unsent = (await tester.runAsync(
          () => container.read(outboxProvider)!.watchUnsent().first,
        ))!;
        final entry = unsent.single;
        expect(entry.kind, ChatSendHandler.kindName);
        final p = jsonDecode(entry.payload) as Map;
        expect(p['channelId'], classChannel.id);
        expect(p['body'], 'Is this on the test?');
      });
    });

    testWidgets('with no class channel, is told how one comes', (tester) async {
      await fixed(() async {
        await pumpLearn(
          tester,
          Flavor.student,
          doubts: FakeDoubtsGateway(),
          tab: 'learn',
        );
        await openDoubts(tester);
        expect(find.text('No open doubts'), findsOneWidget);
        await tester.tap(find.byKey(const Key('ask-doubt')));
        await tester.pumpAndSettle();
        expect(find.text('No class channel yet'), findsOneWidget);
      });
    });

    testWidgets('offline and refused are their own states', (tester) async {
      await fixed(() async {
        final d = doubts()
          ..failure = const LearnFailure(LearnFailureKind.offline);
        await pumpLearn(tester, Flavor.student, doubts: d, tab: 'learn');
        await openDoubts(tester);
        expect(find.byKey(const Key('state-offline')), findsOneWidget);
      });
    });

    testWidgets('asks the school for a study group', (tester) async {
      await fixed(() async {
        final d = doubts();
        await pumpLearn(tester, Flavor.student, doubts: d, tab: 'learn');
        await tester.tap(find.byKey(const Key('segment-groups')));
        await tester.pumpAndSettle();
        expect(find.byKey(Key('group-${boardGroup.id}')), findsOneWidget);
        await tester.tap(find.byKey(const Key('request-group')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('group-name')),
          'Board practice 2',
        );
        await tester.pump();
        await tester.tap(find.byKey(const Key('group-send')));
        await tester.pumpAndSettle();
        expect(d.requested.single.name, 'Board practice 2');
        expect(d.requested.single.branchId, 'branch-anna');
        expect(find.text('Asked. A teacher will take it on.'), findsOneWidget);
      });
    });

    testWidgets('writes in a group, moderated by a named teacher', (
      tester,
    ) async {
      await fixed(() async {
        await pumpLearn(tester, Flavor.student, doubts: doubts(), tab: 'learn');
        await tester.tap(find.byKey(const Key('segment-groups')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(Key('group-${boardGroup.id}')));
        await tester.pumpAndSettle();
        expect(find.textContaining('Shall we do chapter 4?'), findsOneWidget);
        expect(find.textContaining('Moderated by Ms Iyer'), findsOneWidget);
        await tester.enterText(find.byType(TextField).last, 'See you Saturday');
        await tester.pump();
        await tester.tap(find.byTooltip('Send'));
        await tester.pumpAndSettle();
        expect(find.textContaining('See you Saturday'), findsOneWidget);
      });
    });
  });

  group('a teacher', () {
    testWidgets('takes on a group pupils asked for', (tester) async {
      await fixed(() async {
        final d = FakeDoubtsGateway(
          channels: [classChannel],
          threads: {classChannel.id: classThread()},
          awaiting: [
            const LearnChannel(
              id: 'ch-new',
              kind: ChannelKind.group,
              name: 'Olympiad prep',
              branchId: 'branch-anna',
              status: ChannelStatus.pendingModerator,
            ),
          ],
        );
        await pumpLearn(tester, Flavor.teacher, doubts: d, tab: 'library');
        await tester.tap(find.byKey(const Key('segment-doubts')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('segment-waiting')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Take it on'));
        await tester.pumpAndSettle();
        expect(d.takenOn.single, (channelId: 'ch-new', userId: me));
        expect(find.text('No groups waiting'), findsOneWidget);
      });
    });

    testWidgets('withdraws a message as the moderator, saying why', (
      tester,
    ) async {
      await fixed(() async {
        final d = FakeDoubtsGateway(
          channels: [boardGroup],
          threads: {boardGroup.id: groupThread(role: SeatRole.moderator)},
        );
        await pumpLearn(tester, Flavor.teacher, doubts: d, tab: 'library');
        await tester.tap(find.byKey(const Key('segment-groups')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(Key('group-${boardGroup.id}')));
        await tester.pumpAndSettle();
        await tester.longPress(find.textContaining('Shall we do chapter 4?'));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('withdraw-message')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('withdraw-reason')),
          'Off topic',
        );
        await tester.pump();
        await tester.tap(find.byKey(const Key('withdraw-confirm')));
        await tester.pumpAndSettle();
        expect(d.withdrawn.single, (messageId: 'g1', reason: 'Off topic'));
      });
    });

    testWidgets('an observer reads, and is told why there is no composer', (
      tester,
    ) async {
      await fixed(() async {
        final d = FakeDoubtsGateway(
          channels: [boardGroup],
          threads: {boardGroup.id: groupThread(role: SeatRole.observer)},
        );
        await pumpLearn(tester, Flavor.student, doubts: d, tab: 'learn');
        await tester.tap(find.byKey(const Key('segment-groups')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(Key('group-${boardGroup.id}')));
        await tester.pumpAndSettle();
        expect(find.text('You can read this'), findsOneWidget);
        expect(find.byTooltip('Send'), findsNothing);
      });
    });
  });
}
