import 'dart:convert';

import 'package:campus_os_mobile/src/chat/chat_controller.dart';
import 'package:campus_os_mobile/src/chat/chat_failure.dart';
import 'package:campus_os_mobile/src/chat/chat_media.dart';
import 'package:campus_os_mobile/src/chat/chat_models.dart';
import 'package:campus_os_mobile/src/chat/chat_socket.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'chat_fakes.dart';
import 'support.dart';

MemoryKeyValueStore signedIn() =>
    MemoryKeyValueStore({StoreKeys.session: storedSession()});

class Rig {
  Rig(this.container, this.gateway, this.socket);

  final ProviderContainer container;
  final FakeChatGateway gateway;
  final FakeChatSocket socket;
}

Future<Rig> pump(
  WidgetTester tester, {
  required FakeChatGateway gateway,
  Flavor flavor = Flavor.parent,
  FakeRecorder? recorder,
  FakeChatPicker? picker,
  FakeOpener? opener,
  FakePlayer? player,
}) async {
  final socket = FakeChatSocket();
  final container = await pumpApp(
    tester,
    flavor,
    store: signedIn(),
    chat: gateway,
    chatSocket: socket,
    recorder: recorder,
    picker: picker,
    opener: opener,
    player: player,
  );
  return Rig(container, gateway, socket);
}

Future<void> goTo(WidgetTester tester, String path) async {
  GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
  await tester.pumpAndSettle();
}

/// Opens one conversation and lets the socket say it is ready.
Future<Rig> openThread(
  WidgetTester tester, {
  required ChatChannel chat,
  required List<ChatMessage> messages,
  List<ChatMessage> pins = const [],
}) async {
  final gateway = FakeChatGateway(
    channelList: [chat],
    feeds: {chat.id: messages},
  )..pinList = pins;
  final rig = await pump(tester, gateway: gateway);
  await goTo(tester, '/messages/${chat.id}');
  rig.socket.ready([chat.id]);
  await tester.pumpAndSettle();
  return rig;
}

Future<void> openMenu(WidgetTester tester, String messageId) async {
  await tester.longPress(find.byKey(Key('msg-$messageId')));
  await tester.pumpAndSettle();
}

/// A bubble's words. The text carries a gap at its end for the time and
/// ticks (a WidgetSpan), which `find.text` does not see through.
Finder bodyText(String words) => find.byWidgetPredicate(
  (w) =>
      w is RichText &&
      w.text.toPlainText(includePlaceholders: false).trim() == words,
);

void main() {
  group('the list', () {
    Future<Rig> tab(WidgetTester tester, FakeChatGateway gateway) async {
      final rig = await pump(tester, gateway: gateway);
      await tester.tap(
        find.descendant(
          of: find.byType(CosNavBar),
          matching: find.text('Messages'),
        ),
      );
      await tester.pumpAndSettle();
      rig.socket.ready();
      await tester.pumpAndSettle();
      return rig;
    }

    testWidgets('pinned first, then newest; unread and previews show', (
      tester,
    ) async {
      final gateway = FakeChatGateway(
        channelList: [
          channel('a', name: 'Ms. Bhatia', unread: 3),
          channel('b', name: 'Class 6B', kind: 'section', pinned: true),
          channel('c', name: 'Mr. Rao'),
        ],
        feeds: {
          'a': [
            message(
              'a1',
              'a',
              body: 'Homework is on the portal',
              minutesAgo: 2,
            ),
          ],
          'b': [message('b1', 'b', body: 'Trip on Friday', minutesAgo: 600)],
          'c': [mine('c1', 'c', body: 'Thanks sir', minutesAgo: 30)],
        },
      );
      await tab(tester, gateway);
      final order = [
        for (final k in ['chat-b', 'chat-a', 'chat-c'])
          tester.getTopLeft(find.byKey(Key(k))).dy,
      ];
      expect(order, orderedEquals([...order]..sort()));
      expect(find.text('Homework is on the portal'), findsOneWidget);
      expect(find.textContaining('You: Thanks sir'), findsOneWidget);
      expect(find.text('Ms. Bhatia: Trip on Friday'), findsOneWidget);
    });

    testWidgets('empty teaches what will appear', (tester) async {
      await tab(tester, FakeChatGateway());
      expect(find.byKey(const ValueKey('state-empty')), findsOneWidget);
      expect(find.text('No chats yet'), findsOneWidget);
      expect(
        find.textContaining('Quiet as a classroom during a surprise test.'),
        findsOneWidget,
      );
      // The parent's tab: Messages and its actions in the top bar, with the
      // side panel's button and no back arrow (S4-MOB-37).
      final bar = find.byKey(const Key('page-bar'));
      Finder inBar(Finder f) => find.descendant(of: bar, matching: f);
      expect(inBar(find.text('Messages')), findsOneWidget);
      for (final k in [
        'messages-search',
        'messages-archived',
        'messages-new',
      ]) {
        expect(inBar(find.byKey(Key(k))), findsOneWidget, reason: k);
      }
      expect(inBar(find.byKey(const Key('drawer-menu'))), findsOneWidget);
      expect(find.byIcon(Icons.arrow_back_rounded), findsNothing);
    });

    testWidgets('offline with nothing saved says so and can retry', (
      tester,
    ) async {
      final gateway = FakeChatGateway()
        ..channelsFailure = const ChatFailure(ChatFailureKind.offline);
      await tab(tester, gateway);
      expect(find.byKey(const ValueKey('state-offline')), findsOneWidget);
      gateway.channelsFailure = null;
      gateway.channelList = [channel('a')];
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('chat-a')), findsOneWidget);
    });

    testWidgets('a server error and no permission have their own states', (
      tester,
    ) async {
      await tab(
        tester,
        FakeChatGateway()
          ..channelsFailure = const ChatFailure(ChatFailureKind.server),
      );
      expect(find.byKey(const ValueKey('state-error')), findsOneWidget);
    });

    testWidgets('no permission is not an error', (tester) async {
      await tab(
        tester,
        FakeChatGateway()
          ..channelsFailure = const ChatFailure(ChatFailureKind.forbidden),
      );
      expect(find.byKey(const ValueKey('state-noPermission')), findsOneWidget);
    });

    testWidgets('long-press pins, mutes and archives my own list', (
      tester,
    ) async {
      final gateway = FakeChatGateway(
        channelList: [channel('a', name: 'Ms. Bhatia')],
        feeds: {
          'a': [message('a1', 'a')],
        },
      );
      await tab(tester, gateway);
      await tester.longPress(find.byKey(const Key('chat-a')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Pin chat'));
      await tester.pumpAndSettle();
      expect(gateway.calls, contains('preferences:a:null:true:null'));

      await tester.longPress(find.byKey(const Key('chat-a')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Mute for 8 hours'));
      await tester.pumpAndSettle();
      expect(gateway.calls, contains('preferences:a:8h:null:null'));
    });

    testWidgets('a message that arrives live updates the row and the badge', (
      tester,
    ) async {
      final gateway = FakeChatGateway(
        channelList: [channel('a', name: 'Ms. Bhatia')],
        feeds: {
          'a': [message('a1', 'a', body: 'Earlier', minutesAgo: 60)],
        },
      );
      final rig = await tab(tester, gateway);
      rig.socket.emit(
        ChatMessageEvent(message('a2', 'a', body: 'Fresh news', minutesAgo: 0)),
      );
      await tester.pumpAndSettle();
      expect(find.text('Fresh news'), findsOneWidget);
      expect(
        rig.container.read(chatControllerProvider).channels['a']!.unreadCount,
        1,
      );
      expect(
        gateway.calls,
        contains('delivered:a:a2'),
        reason: 'stored, so delivered is acknowledged',
      );
    });
  });

  group('a thread', () {
    testWidgets('bubbles, reply quote, reaction, withdrawn, day separator', (
      tester,
    ) async {
      final c = channel('a', name: 'Ms. Bhatia', topic: 'Aarav');
      await openThread(
        tester,
        chat: c,
        messages: [
          mine(
            'm3',
            'a',
            body: 'Thank you',
            minutesAgo: 1,
            receipt: ReceiptState.read,
          ),
          message(
            'm2',
            'a',
            body: 'Please bring the form',
            minutesAgo: 3,
            replyTo: 'm1',
            reactions: const {'heart': 2},
            myReaction: 'heart',
          ),
          message('m1', 'a', body: 'Is Aarav well?', minutesAgo: 90),
          message('m0', 'a', withdrawn: true, minutesAgo: 60 * 24 + 1),
        ],
      );
      expect(bodyText('Please bring the form'), findsOneWidget);
      expect(
        find.text('Is Aarav well?'),
        findsWidgets,
      ); // the bubble and the quote
      expect(find.textContaining('This message was withdrawn'), findsOneWidget);
      expect(find.textContaining(' 2'), findsWidgets);
      expect(find.text('Yesterday'), findsWidgets);
      expect(find.byIcon(Icons.done_all_rounded), findsOneWidget);
      expect(find.byIcon(Icons.check_rounded), findsNothing);
    });

    testWidgets('opening a thread reads it', (tester) async {
      final rig = await openThread(
        tester,
        chat: channel('a', unread: 2),
        messages: [message('m1', 'a')],
      );
      expect(rig.gateway.calls, contains('read:a:m1'));
    });

    testWidgets('sending writes to the outbox with a reply and a key', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a', body: 'Is Aarav well?')],
      );
      await openMenu(tester, 'm1');
      await tester.tap(find.text('Reply'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'He is fine');
      await tester.pump();
      await tester.tap(find.byTooltip('Send'));
      // The outbox keeps retrying against nothing here: never settles.
      await tester.pump(const Duration(milliseconds: 500));
      final outbox = rig.container.read(outboxProvider)!;
      final entries = (await tester.runAsync(
        () => outbox.watchUnsent(kind: 'chat.send').first,
      ))!;
      expect(entries, hasLength(1));
      final p = jsonDecode(entries.single.payload) as Map<String, dynamic>;
      expect(p['channelId'], 'a');
      expect(p['body'], 'He is fine');
      expect(p['replyToMessageId'], 'm1');
      expect(entries.single.idempotencyKey, 'chat:${p['messageId']}');
      // The unsent message shows, with its clock, until it lands.
      expect(bodyText('He is fine'), findsOneWidget);
      expect(
        find.byWidgetPredicate(
          (w) => w.key.toString().contains('unsent-${p['messageId']}'),
        ),
        findsOneWidget,
      );
    });

    testWidgets('typing is relayed no more than every two seconds', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a')],
      );
      await tester.enterText(find.byType(TextField), 'H');
      await tester.enterText(find.byType(TextField), 'He');
      await tester.enterText(find.byType(TextField), 'Hel');
      expect(rig.socket.typed.where((t) => t == 'a:start'), hasLength(1));
      await tester.enterText(find.byType(TextField), '');
      expect(rig.socket.typed.last, 'a:stop');
    });

    testWidgets("the other person's typing shows in the header", (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a', name: 'Ms. Bhatia'),
        messages: [message('m1', 'a')],
      );
      rig.socket.emit(
        const ChatTypingEvent('a', 'user-teacher', 'Ms. Bhatia', true),
      );
      await tester.pumpAndSettle();
      expect(find.text('typing…'), findsOneWidget);
      rig.socket.emit(
        const ChatTypingEvent('a', 'user-teacher', 'Ms. Bhatia', false),
      );
      await tester.pumpAndSettle();
      expect(find.text('typing…'), findsNothing);
    });

    testWidgets('ticks move when a receipt arrives', (tester) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [mine('m1', 'a')],
      );
      expect(find.byIcon(Icons.check_rounded), findsOneWidget);
      rig.socket.emit(const ChatReceiptEvent('a', {'m1': ReceiptState.read}));
      await tester.pumpAndSettle();
      expect(find.byIcon(Icons.done_all_rounded), findsOneWidget);
      expect(find.byIcon(Icons.check_rounded), findsNothing);
    });

    testWidgets('a stale message.updated is ignored, a newer one applies', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a', body: 'Hi', version: '10')],
      );
      rig.socket.emit(
        const ChatUpdatedEvent('a', 'm1', {
          'version': '9',
          'body': 'Old text',
          'edited': true,
          'reactions': [],
        }),
      );
      await tester.pumpAndSettle();
      expect(bodyText('Hi'), findsOneWidget);
      rig.socket.emit(
        const ChatUpdatedEvent('a', 'm1', {
          'version': '11',
          'body': 'Hi there',
          'edited': true,
          'reactions': [
            {'emoji': 'heart', 'count': 1},
          ],
        }),
      );
      await tester.pumpAndSettle();
      expect(bodyText('Hi there'), findsOneWidget);
      expect(find.text('edited'), findsOneWidget);
    });

    testWidgets('reconnect catches up from the cursor it holds', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a')],
      );
      rig.socket.emit(const ChatLinkLost());
      rig.socket.ready(['a']);
      await tester.pumpAndSettle();
      expect(rig.gateway.changesSince.first, isNull, reason: 'first sign-in');
      expect(rig.gateway.changesSince.whereType<String>(), isNotEmpty);
    });

    testWidgets('reacting sends the reaction and shows it at once', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a', body: 'Well done')],
      );
      await openMenu(tester, 'm1');
      await tester.tap(find.byKey(const Key('react-heart')));
      await tester.pumpAndSettle();
      expect(rig.gateway.calls, contains('react:m1:heart'));
      expect(find.text('❤️'), findsOneWidget);
    });

    testWidgets('a refused reaction is put back and says why', (tester) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a', body: 'Well done')],
      );
      rig.gateway.actFailure = const ChatFailure(ChatFailureKind.forbidden);
      await openMenu(tester, 'm1');
      await tester.tap(find.byKey(const Key('react-heart')));
      await tester.pumpAndSettle();
      expect(find.text('❤️'), findsNothing);
      expect(find.text("You can't do that here."), findsOneWidget);
    });

    testWidgets('edit is offered for fifteen minutes and not after', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [
          mine('fresh', 'a', body: 'Typo hree', minutesAgo: 5),
          mine('old', 'a', body: 'Old words', minutesAgo: 20),
        ],
      );
      await openMenu(tester, 'old');
      expect(find.text('Edit'), findsNothing);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      await openMenu(tester, 'fresh');
      await tester.tap(find.text('Edit'));
      await tester.pumpAndSettle();
      expect(find.text('Editing message'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'Typo here');
      await tester.pump();
      await tester.tap(find.byTooltip('Send'));
      await tester.pumpAndSettle();
      expect(rig.gateway.calls, contains('edit:fresh:Typo here'));
      expect(bodyText('Typo here'), findsOneWidget);
    });

    testWidgets('a correction past the window says so kindly', (tester) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [mine('fresh', 'a', body: 'Typo hree', minutesAgo: 14)],
      );
      rig.gateway.actFailure = const ChatFailure(ChatFailureKind.conflict);
      await openMenu(tester, 'fresh');
      await tester.tap(find.text('Edit'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'Typo here');
      await tester.pump();
      await tester.tap(find.byTooltip('Send'));
      await tester.pumpAndSettle();
      expect(find.textContaining('only edit for 15 minutes'), findsOneWidget);
    });

    testWidgets('only a moderator is offered pin', (tester) async {
      await openThread(
        tester,
        chat: channel('a', myRole: 'member'),
        messages: [message('m1', 'a')],
      );
      await openMenu(tester, 'm1');
      expect(find.text('Pin message'), findsNothing);
    });

    testWidgets('a moderator pins; the pinned bar shows', (tester) async {
      final pinned = message('m1', 'a', body: 'Exam on Monday', pinned: true);
      final rig = await openThread(
        tester,
        chat: channel('a', kind: 'group', myRole: 'moderator'),
        messages: [message('m2', 'a', body: 'Noted')],
        pins: [pinned],
      );
      expect(find.byKey(const Key('pinned-bar')), findsOneWidget);
      await openMenu(tester, 'm2');
      await tester.tap(find.text('Pin message'));
      await tester.pumpAndSettle();
      expect(rig.gateway.calls, contains('pin:m2:true'));
    });

    testWidgets('report sends the reason; own messages cannot be reported', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [
          message('m1', 'a', body: 'Something rude'),
          mine('m2', 'a'),
        ],
      );
      await openMenu(tester, 'm2');
      expect(find.text('Report'), findsNothing);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      await openMenu(tester, 'm1');
      await tester.tap(find.text('Report'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('reason-field')),
        'Rude words',
      );
      await tester.pump();
      await tester.tap(find.text('Send report'));
      await tester.pumpAndSettle();
      expect(rig.gateway.calls, contains('report:m1:Rude words'));
      expect(find.text('Reported. Thank you.'), findsOneWidget);
    });

    testWidgets('withdraw shows the tombstone', (tester) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [mine('m1', 'a', body: 'Oops wrong chat', minutesAgo: 40)],
      );
      await openMenu(tester, 'm1');
      await tester.tap(find.text('Withdraw'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('reason-field')),
        'Wrong chat',
      );
      await tester.pump();
      await tester.tap(find.widgetWithText(CosButton, 'Withdraw'));
      await tester.pumpAndSettle();
      expect(rig.gateway.calls, contains('withdraw:m1:Wrong chat'));
      expect(find.textContaining('This message was withdrawn'), findsOneWidget);
    });

    testWidgets('a withdrawn message offers no reply, react or report', (
      tester,
    ) async {
      await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a', withdrawn: true)],
      );
      await openMenu(tester, 'm1');
      expect(find.text('Reply'), findsNothing);
      expect(find.text('Report'), findsNothing);
      expect(find.byKey(const Key('react-heart')), findsNothing);
    });

    testWidgets('quiet hours: a held message says when it will arrive', (
      tester,
    ) async {
      await openThread(
        tester,
        chat: channel('a'),
        messages: [
          ChatMessage(
            id: 'h1',
            channelId: 'a',
            authorUserId: meId,
            authorLabel: 'You',
            receivedAt: DateTime.now(),
            body: 'Late note',
            held: true,
            receipt: ReceiptState.sent,
          ),
        ],
      );
      expect(find.text('Will be delivered at 7 AM'), findsOneWidget);
    });
  });

  group('never offer what the server refuses', () {
    testWidgets('an observer reads: no composer, no reactions, no reply', (
      tester,
    ) async {
      await openThread(
        tester,
        chat: channel('a', myRole: 'observer'),
        messages: [message('m1', 'a')],
      );
      expect(find.byType(TextField), findsNothing);
      expect(
        find.textContaining('read this chat but not write'),
        findsOneWidget,
      );
      await openMenu(tester, 'm1');
      expect(find.byKey(const Key('react-heart')), findsNothing);
      expect(find.text('Reply'), findsNothing);
    });

    testWidgets('an ended seat reads what came before and writes nothing', (
      tester,
    ) async {
      await openThread(
        tester,
        chat: channel('a', myRole: null),
        messages: [message('m1', 'a')],
      );
      expect(find.byType(TextField), findsNothing);
      expect(
        find.textContaining('place in this chat has ended'),
        findsOneWidget,
      );
      await openMenu(tester, 'm1');
      expect(find.text('Report'), findsNothing);
    });

    testWidgets('an announcement channel is read-only for a member', (
      tester,
    ) async {
      await openThread(
        tester,
        chat: channel('a', kind: 'announcement', myRole: 'member'),
        messages: [message('m1', 'a', body: 'Holiday tomorrow')],
      );
      expect(find.byType(TextField), findsNothing);
      expect(find.text('Announcements only'), findsOneWidget);
      // They can still react.
      await openMenu(tester, 'm1');
      expect(find.byKey(const Key('react-heart')), findsOneWidget);
    });

    testWidgets('a chat waiting for a teacher carries nothing', (tester) async {
      await openThread(
        tester,
        chat: channel('a', status: 'pending_moderator', kind: 'group'),
        messages: const [],
      );
      expect(find.byType(TextField), findsNothing);
      expect(find.textContaining('Waiting for a teacher'), findsOneWidget);
    });

    testWidgets('a seat that ends while open puts the composer away', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a')],
      );
      expect(find.byType(TextField), findsOneWidget);
      rig.socket.emit(const ChatSeatEvent('a', false));
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsNothing);
    });
  });

  group('thread states', () {
    testWidgets('empty thread says hello', (tester) async {
      await openThread(tester, chat: channel('a'), messages: const []);
      expect(find.text('Say hello'), findsOneWidget);
    });

    testWidgets('not mine: no permission, not an error', (tester) async {
      final gateway = FakeChatGateway();
      final rig = await pump(tester, gateway: gateway);
      await goTo(tester, '/messages/nope');
      rig.socket.ready();
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('state-noPermission')), findsOneWidget);
    });
  });

  group('files and voice', () {
    testWidgets('a voice note uploads first, then rides the outbox', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a')],
      );
      await tester.tap(find.byTooltip('Record a voice message'));
      // The clock ticks while recording, so it never settles.
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.byKey(const Key('recording-bar')), findsOneWidget);
      await tester.tap(find.byTooltip('Send voice message'));
      await tester.pump(const Duration(milliseconds: 500));
      expect(rig.gateway.calls, contains('upload:voice:4200'));
      final entries = (await tester.runAsync(
        () => rig.container
            .read(outboxProvider)!
            .watchUnsent(kind: 'chat.send')
            .first,
      ))!;
      final p = jsonDecode(entries.single.payload) as Map<String, dynamic>;
      expect(p['attachmentIds'], ['upload-1']);
    });

    testWidgets('cancelling a recording sends nothing', (tester) async {
      final recorder = FakeRecorder();
      final gateway = FakeChatGateway(
        channelList: [channel('a')],
        feeds: {
          'a': [message('m1', 'a')],
        },
      );
      final rig = await pump(tester, gateway: gateway, recorder: recorder);
      await goTo(tester, '/messages/a');
      rig.socket.ready(['a']);
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Record a voice message'));
      // The clock ticks while recording, so it never settles.
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(find.byTooltip('Cancel recording'));
      await tester.pumpAndSettle();
      expect(recorder.cancelled, isTrue);
      expect(gateway.calls.where((c) => c.startsWith('upload')), isEmpty);
    });

    testWidgets('a denied microphone is explained', (tester) async {
      final recorder = FakeRecorder()..allowed = false;
      final gateway = FakeChatGateway(
        channelList: [channel('a')],
        feeds: {
          'a': [message('m1', 'a')],
        },
      );
      final rig = await pump(tester, gateway: gateway, recorder: recorder);
      await goTo(tester, '/messages/a');
      rig.socket.ready(['a']);
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Record a voice message'));
      // The clock ticks while recording, so it never settles.
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.textContaining('Allow the microphone'), findsOneWidget);
      expect(find.byKey(const Key('recording-bar')), findsNothing);
    });

    testWidgets('a file needs a connection to upload; nothing is queued', (
      tester,
    ) async {
      final gateway = FakeChatGateway(
        channelList: [channel('a')],
        feeds: {
          'a': [message('m1', 'a')],
        },
      )..uploadFailure = const ChatFailure(ChatFailureKind.offline);
      final picker = FakeChatPicker()
        ..next = const PickedFile(
          path: '/tmp/p.jpg',
          name: 'p.jpg',
          kind: 'image',
        );
      final rig = await pump(tester, gateway: gateway, picker: picker);
      await goTo(tester, '/messages/a');
      rig.socket.ready(['a']);
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Attach'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Photo from gallery'));
      await tester.pumpAndSettle();
      expect(find.textContaining('need a connection'), findsOneWidget);
      final entries = (await tester.runAsync(
        () => rig.container
            .read(outboxProvider)!
            .watchUnsent(kind: 'chat.send')
            .first,
      ))!;
      expect(entries, isEmpty);
    });

    testWidgets('voice, photo and document bubbles render for received files', (
      tester,
    ) async {
      await openThread(
        tester,
        chat: channel('a'),
        messages: [
          message(
            'v1',
            'a',
            body: '',
            attachments: const [
              ChatAttachment(
                id: 'att-voice',
                kind: 'voice',
                contentType: 'audio/mp4',
                bytes: 900,
                fileName: 'v.m4a',
                durationMs: 42000,
              ),
            ],
          ),
          message(
            'd1',
            'a',
            body: '',
            minutesAgo: 6,
            attachments: const [
              ChatAttachment(
                id: 'att-doc',
                kind: 'document',
                contentType: 'application/pdf',
                bytes: 1200000,
                fileName: 'Worksheet.pdf',
              ),
            ],
          ),
        ],
      );
      expect(find.text('0:42'), findsOneWidget);
      expect(find.text('Worksheet.pdf'), findsOneWidget);
    });
  });

  group('new chat', () {
    ChatContact contact({List<ContactReason>? reasons}) => ChatContact(
      userId: 'u-asha',
      label: 'Ms. Bhatia',
      partyKind: 'staff',
      reasons:
          reasons ??
          const [
            ContactReason(
              relation: 'class_teacher',
              studentId: 's1',
              studentLabel: 'Aarav',
              subjects: ['Mathematics'],
            ),
          ],
    );

    testWidgets('offers exactly what the server returned, with why', (
      tester,
    ) async {
      final gateway = FakeChatGateway(contactList: [contact()]);
      await pump(tester, gateway: gateway);
      await goTo(tester, '/messages/new');
      expect(find.text('Ms. Bhatia'), findsOneWidget);
      expect(find.text("Aarav's class teacher · Mathematics"), findsOneWidget);
    });

    testWidgets('one tap opens the line for that child', (tester) async {
      final gateway = FakeChatGateway(contactList: [contact()]);
      final rig = await pump(tester, gateway: gateway);
      await goTo(tester, '/messages/new');
      await tester.tap(find.byKey(const Key('contact-u-asha')));
      await tester.pumpAndSettle();
      rig.socket.ready();
      await tester.pumpAndSettle();
      expect(gateway.calls, contains('direct:u-asha:s1'));
      expect(find.text('Opened'), findsWidgets);
    });

    testWidgets('a teacher of two children asks which one', (tester) async {
      final gateway = FakeChatGateway(
        contactList: [
          contact(
            reasons: const [
              ContactReason(
                relation: 'teacher',
                studentId: 's1',
                studentLabel: 'Aarav',
              ),
              ContactReason(
                relation: 'teacher',
                studentId: 's2',
                studentLabel: 'Diya',
              ),
            ],
          ),
        ],
      );
      await pump(tester, gateway: gateway);
      await goTo(tester, '/messages/new');
      await tester.tap(find.byKey(const Key('contact-u-asha')));
      await tester.pumpAndSettle();
      expect(find.text('About which child?'), findsOneWidget);
      await tester.tap(find.text('Diya').last);
      await tester.pumpAndSettle();
      expect(gateway.calls, contains('direct:u-asha:s2'));
    });

    testWidgets('nobody offered is explained, not blamed', (tester) async {
      await pump(tester, gateway: FakeChatGateway());
      await goTo(tester, '/messages/new');
      expect(find.text('No one to message yet'), findsOneWidget);
    });

    testWidgets('offline and no permission have states', (tester) async {
      final gateway = FakeChatGateway()
        ..channelsFailure = const ChatFailure(ChatFailureKind.offline);
      await pump(tester, gateway: gateway);
      await goTo(tester, '/messages/new');
      expect(find.byKey(const ValueKey('state-offline')), findsOneWidget);
    });
  });

  group('search', () {
    testWidgets('asks the server for two letters or more and lists hits', (
      tester,
    ) async {
      final gateway = FakeChatGateway()
        ..hits = [
          ChatHit(
            message: message('m1', 'a', body: 'Fee receipt attached'),
            channelName: 'Ms. Bhatia',
          ),
        ];
      await pump(tester, gateway: gateway);
      await goTo(tester, '/messages/search');
      expect(find.text('Type at least 2 letters'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('message-search')), 'fe');
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pumpAndSettle();
      expect(gateway.calls, contains('search:fe'));
      expect(find.textContaining('Fee receipt attached'), findsOneWidget);
    });
  });

  group('the student and teacher apps', () {
    for (final flavor in [Flavor.student, Flavor.teacher]) {
      testWidgets('${flavor.name} opens Messages', (tester) async {
        final gateway = FakeChatGateway(
          channelList: [channel('a', name: 'Maths doubts', kind: 'group')],
          feeds: {
            'a': [message('m1', 'a', body: 'Hi all')],
          },
        );
        final rig = await pump(tester, gateway: gateway, flavor: flavor);
        await goTo(tester, '/messages');
        await tester.pumpAndSettle();
        rig.socket.ready();
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('chat-a')), findsOneWidget);
      });
    }
  });

  group('reconnect, the picker and the way in', () {
    testWidgets('a refused cursor starts over and reloads the list', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a')],
      );
      final before = rig.gateway.changesSince.length;
      rig.gateway
        ..refuseCursorOnce = true
        ..channelList = [channel('a'), channel('b', name: 'New line')];
      rig.socket.emit(const ChatLinkLost());
      rig.socket.ready(['a', 'b']);
      await tester.pumpAndSettle();
      final since = rig.gateway.changesSince.sublist(before);
      // The held cursor, refused; then a fresh one without `since`.
      expect(since.first, isNotNull);
      expect(since.last, isNull);
      // Nothing between the two is lost: the list is loaded whole again.
      final chat = rig.container.read(chatControllerProvider);
      expect(chat.channels.keys, containsAll(['a', 'b']));
    });

    testWidgets('a start with no signal loads the list once the socket is up', (
      tester,
    ) async {
      final gateway = FakeChatGateway(channelList: [channel('a')])
        ..channelsFailure = const ChatFailure(ChatFailureKind.offline);
      final rig = await pump(tester, gateway: gateway);
      await tester.tap(find.byKey(const Key('nav-messages')));
      await tester.pumpAndSettle();
      expect(find.text("You're offline"), findsOneWidget);
      gateway.channelsFailure = null;
      rig.socket.ready(['a']);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('chat-a')), findsOneWidget);
    });

    testWidgets('coming back to the foreground reconnects a dropped link', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a')],
      );
      rig.socket.emit(const ChatLinkLost());
      await tester.pumpAndSettle();
      final connects = rig.socket.tokens.length;
      tester.binding
        ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
        ..handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(rig.socket.tokens.length, connects + 1);
    });

    testWidgets('chat refused for the account stops reconnecting', (
      tester,
    ) async {
      final rig = await openThread(
        tester,
        chat: channel('a'),
        messages: [message('m1', 'a')],
      );
      rig.socket.emit(const ChatRefused());
      await tester.pumpAndSettle();
      final connects = rig.socket.tokens.length;
      tester.binding
        ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
        ..handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(rig.socket.tokens.length, connects);
    });

    testWidgets('the picker opens exactly the reason that was tapped', (
      tester,
    ) async {
      final gateway = FakeChatGateway(
        contactList: [
          const ChatContact(
            userId: 'u-asha',
            label: 'Ms. Bhatia',
            partyKind: 'staff',
            reasons: [
              ContactReason(
                relation: 'class_teacher',
                studentId: 's1',
                studentLabel: 'Aarav',
              ),
            ],
          ),
        ],
      );
      await pump(tester, gateway: gateway);
      await goTo(tester, '/messages/new');
      await tester.tap(find.byKey(const Key('contact-u-asha')));
      await tester.pumpAndSettle();
      expect(gateway.relations, ['class_teacher']);
    });

    testWidgets('a moderated thread says so where it begins; typing shows '
        'as a bubble; a withdrawal gives its reason', (tester) async {
      final rig = await openThread(
        tester,
        chat: channel('a', name: 'Class 6B', kind: 'group'),
        messages: [
          message('m1', 'a', body: 'Trip on Friday'),
          ChatMessage(
            id: 'm0',
            channelId: 'a',
            authorUserId: 'user-teacher',
            authorLabel: 'Ms. Bhatia',
            receivedAt: DateTime.now().subtract(const Duration(hours: 1)),
            withdrawn: true,
            withdrawnReason: 'Wrong class',
          ),
        ],
      );
      expect(find.byKey(const Key('moderated-banner')), findsOneWidget);
      expect(find.textContaining('Reason: Wrong class'), findsOneWidget);
      rig.socket.emit(
        const ChatTypingEvent('a', 'user-teacher', 'Ms. Bhatia', true),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('typing-bubble')), findsOneWidget);
      // The dots go by themselves ~6 s after the last start.
      await tester.pump(const Duration(seconds: 7));
      expect(find.byKey(const Key('typing-bubble')), findsNothing);
    });

    testWidgets('a reply and reactions stay on a file', (tester) async {
      await openThread(
        tester,
        chat: channel('a'),
        messages: [
          message(
            'm2',
            'a',
            body: '',
            replyTo: 'm1',
            reactions: const {'heart': 3},
            attachments: const [
              ChatAttachment(
                id: 'f1',
                kind: 'document',
                contentType: 'application/pdf',
                bytes: 10,
                fileName: 'form.pdf',
              ),
            ],
          ),
          message('m1', 'a', body: 'Send the form?', minutesAgo: 30),
        ],
      );
      final file = tester.widget<DocumentBubble>(find.byType(DocumentBubble));
      expect(file.reply, isNotNull);
      expect(file.reactions.single.count, 3);
    });

    for (final flavor in [Flavor.student, Flavor.teacher]) {
      testWidgets('${flavor.name}: Class leads to Messages, with the unread '
          'count on the tab and the row', (tester) async {
        final gateway = FakeChatGateway(
          channelList: [channel('a', name: 'Maths doubts', unread: 2)],
          feeds: {
            'a': [message('m1', 'a', body: 'See page 12')],
          },
        );
        final rig = await pump(tester, gateway: gateway, flavor: flavor);
        rig.socket.ready(['a']);
        await tester.pumpAndSettle();
        final nav = find.byKey(const Key('nav-class'));
        expect(
          find.descendant(of: nav, matching: find.text('2')),
          findsOneWidget,
        );
        await tester.tap(nav);
        await tester.pumpAndSettle();
        final entry = find.byKey(const Key('messages-entry'));
        expect(entry, findsOneWidget);
        expect(
          find.descendant(
            of: entry,
            matching: find.text('Maths doubts: See page 12'),
          ),
          findsOneWidget,
        );
        await tester.tap(entry);
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('chat-a')), findsOneWidget);
      });
    }
  });

  group('models', () {
    test('edit window is fifteen minutes from receipt', () {
      final fresh = mine('x', 'a', minutesAgo: 14);
      final old = mine('y', 'a', minutesAgo: 16);
      expect(fresh.canEdit(meId), isTrue);
      expect(old.canEdit(meId), isFalse);
      expect(message('z', 'a', minutesAgo: 1).canEdit(meId), isFalse);
    });

    test('version compares as a big integer, not a string', () {
      final m = message('x', 'a', version: '9');
      final newer = m.applyUpdate({
        'version': '10',
        'body': 'new',
        'reactions': [],
      });
      expect(newer.body, 'new');
      final older = newer.applyUpdate({
        'version': '9',
        'body': 'old',
        'reactions': [],
      });
      expect(older.body, 'new');
    });

    test('a withdrawn message has no body key', () {
      final m = ChatMessage.fromJson({
        'id': 'a',
        'channelId': 'c',
        'authorUserId': 'u',
        'authorLabel': 'X',
        'receivedAt': '2026-10-22T09:00:00.000Z',
        'withdrawn': true,
        'withdrawnReason': 'Mistake',
        'attachments': [],
      });
      expect(m.body, isNull);
      expect(m.withdrawn, isTrue);
    });

    test('capabilities follow the seat, as the server does', () {
      expect(channel('a').canWrite, isTrue);
      expect(channel('a', myRole: 'observer').canWrite, isFalse);
      expect(channel('a', myRole: null).canWrite, isFalse);
      expect(channel('a', status: 'archived').canWrite, isFalse);
      expect(channel('a', kind: 'announcement').canWrite, isFalse);
      expect(
        channel('a', kind: 'announcement', myRole: 'moderator').canWrite,
        isTrue,
      );
      expect(channel('a', kind: 'announcement').canReact, isTrue);
      expect(channel('a', myRole: 'observer').canReact, isFalse);
      expect(channel('a').canPin, isFalse);
      expect(channel('a', myRole: 'moderator').canPin, isTrue);
    });

    test('failures map status codes as README section 10 says', () {
      ChatFailureKind kind(int status) => ChatFailure.of(
        DioException(
          requestOptions: RequestOptions(),
          type: DioExceptionType.badResponse,
          response: Response(
            requestOptions: RequestOptions(),
            statusCode: status,
          ),
        ),
      ).kind;
      expect(kind(403), ChatFailureKind.forbidden);
      expect(kind(404), ChatFailureKind.notFound);
      expect(kind(409), ChatFailureKind.conflict);
      expect(kind(413), ChatFailureKind.tooLarge);
      expect(kind(415), ChatFailureKind.unsupported);
      expect(kind(500), ChatFailureKind.server);
    });
  });
}
