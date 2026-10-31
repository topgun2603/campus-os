@Tags(['golden'])
library;

import 'dart:async';

import 'package:ai_school_mobile/src/chat/chat_failure.dart';
import 'package:ai_school_mobile/src/chat/chat_models.dart';
import 'package:ai_school_mobile/src/chat/chat_socket.dart';
import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../chat_fakes.dart';
import '../support.dart';
import 'golden_support.dart';

/// Messages, pinned as a phone shows it: 360 x 780, in light, dark and
/// Hindi, at nine in the morning, in the five states the list can be in and
/// the thread, its menu and the picker.
void main() {
  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

  void screen(
    String name,
    Future<void> Function(WidgetTester tester, Look look) open,
  ) {
    for (final look in Look.values) {
      testWidgets('$name · ${look.name}', (tester) async {
        tester.view
          ..physicalSize = const Size(720, 1560)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = look.brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        await withClock(
          Clock.fixed(DateTime(2026, 10, 22, 9)),
          () => open(tester, look),
        );
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/chat/$name.${look.name}.png'),
        );
        // Lets a typing indicator time out, so no timer outlives the test.
        await tester.pump(const Duration(seconds: 7));
      });
    }
  }

  Future<FakeChatSocket> tab(
    WidgetTester tester,
    FakeChatGateway gateway,
    Look look,
  ) async {
    final socket = FakeChatSocket();
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      chat: gateway,
      chatSocket: socket,
      locale: Locale(look.language),
    );
    await tester.tap(
      find.descendant(
        of: find.byType(AisNavBar),
        matching: find.byIcon(Icons.chat_bubble_outline_rounded),
      ),
    );
    await tester.pumpAndSettle();
    socket.ready();
    await tester.pumpAndSettle();
    return socket;
  }

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  FakeChatGateway busy() => FakeChatGateway(
    channelList: [
      channel('a', name: 'Ms. Bhatia', topic: 'Aarav', unread: 3),
      channel('b', name: 'Class 6B', kind: 'section', pinned: true),
      channel('c', name: 'Mr. Rao', muted: true),
    ],
    feeds: {
      'a': [
        message('a1', 'a', body: 'Homework is on the portal', minutesAgo: 2),
      ],
      'b': [message('b1', 'b', body: 'Trip on Friday', minutesAgo: 600)],
      'c': [mine('c1', 'c', body: 'Thanks sir', minutesAgo: 30)],
    },
  );

  screen('list', (tester, look) async {
    await tab(tester, busy(), look);
  });

  screen('list.empty', (tester, look) async {
    await tab(tester, FakeChatGateway(), look);
  });

  screen('list.loading', (tester, look) async {
    await tab(tester, _NeverChats(), look);
  });

  screen('list.offline', (tester, look) async {
    await tab(
      tester,
      FakeChatGateway()
        ..channelsFailure = const ChatFailure(ChatFailureKind.offline),
      look,
    );
  });

  screen('list.error', (tester, look) async {
    await tab(
      tester,
      FakeChatGateway()
        ..channelsFailure = const ChatFailure(ChatFailureKind.server),
      look,
    );
  });

  screen('list.no-permission', (tester, look) async {
    await tab(
      tester,
      FakeChatGateway()
        ..channelsFailure = const ChatFailure(ChatFailureKind.forbidden),
      look,
    );
  });

  // Built inside the fixed clock, so the times are the same every run.
  List<ChatMessage> thread() => [
    mine(
      'm4',
      'a',
      body: 'Thank you, ma\'am',
      minutesAgo: 1,
      receipt: ReceiptState.read,
    ),
    message(
      'm3',
      'a',
      body: 'Please bring the form',
      minutesAgo: 3,
      replyTo: 'm1',
      reactions: const {'heart': 2},
      myReaction: 'heart',
    ),
    message('m2', 'a', body: 'He is fine now', minutesAgo: 4),
    message('m1', 'a', body: 'Is Aarav well?', minutesAgo: 90, author: meId),
    message('m0', 'a', withdrawn: true, minutesAgo: 60 * 30),
  ];

  Future<FakeChatSocket> thread0(WidgetTester tester, Look look) async {
    final chat = channel('a', name: 'Ms. Bhatia', topic: 'Aarav');
    final socket = FakeChatSocket();
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      chat: FakeChatGateway(channelList: [chat], feeds: {'a': thread()}),
      chatSocket: socket,
      locale: Locale(look.language),
    );
    await go(tester, '/messages/a');
    socket.ready(['a']);
    await tester.pumpAndSettle();
    return socket;
  }

  screen('thread', (tester, look) async {
    await thread0(tester, look);
  });

  screen('thread.menu', (tester, look) async {
    await thread0(tester, look);
    await tester.longPress(find.byKey(const Key('msg-m3')));
    await tester.pumpAndSettle();
  });

  // A class group: names over each run, a voice note and a form with their
  // reactions, the teacher typing, and who can read it said where it begins.
  screen('thread.group', (tester, look) async {
    final chat = channel(
      'g',
      name: 'Class 6B',
      kind: 'section',
      members: const [
        ChatMember(
          userId: 'user-teacher',
          label: 'Ms. Bhatia',
          partyKind: 'staff',
          memberRole: 'moderator',
        ),
        ChatMember(
          userId: 'user-iyer',
          label: 'Mrs. Iyer',
          partyKind: 'guardian',
          memberRole: 'member',
        ),
        ChatMember(
          userId: meId,
          label: 'You',
          partyKind: 'guardian',
          memberRole: 'member',
        ),
      ],
    );
    final socket = FakeChatSocket();
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      chat: FakeChatGateway(
        channelList: [chat],
        feeds: {
          'g': [
            mine('g5', 'g', body: 'Thank you!', minutesAgo: 2),
            message(
              'g4',
              'g',
              author: 'user-iyer',
              label: 'Mrs. Iyer',
              body: 'Will the bus leave at 8?',
              minutesAgo: 6,
            ),
            message(
              'g3',
              'g',
              body: '',
              minutesAgo: 20,
              attachments: const [
                ChatAttachment(
                  id: 'doc-1',
                  kind: 'document',
                  contentType: 'application/pdf',
                  bytes: 182000,
                  fileName: 'Trip consent form.pdf',
                ),
              ],
            ),
            message(
              'g2',
              'g',
              body: '',
              minutesAgo: 21,
              reactions: const {'thumbs_up': 4},
              attachments: const [
                ChatAttachment(
                  id: 'voice-1',
                  kind: 'voice',
                  contentType: 'audio/mp4',
                  bytes: 64000,
                  fileName: 'voice.m4a',
                  durationMs: 42000,
                ),
              ],
            ),
            message('g1', 'g', body: 'Trip on Friday', minutesAgo: 22),
          ],
        },
      ),
      chatSocket: socket,
      locale: Locale(look.language),
    );
    await go(tester, '/messages/g');
    socket
      ..ready(['g'])
      ..emit(const ChatTypingEvent('g', 'user-teacher', 'Ms. Bhatia', true));
    await tester.pumpAndSettle();
  });

  // A notice board: everyone reads and reacts, nobody but the moderator
  // writes, and the composer's place says so.
  screen('thread.announcement', (tester, look) async {
    final chat = channel('n', name: 'School notices', kind: 'announcement');
    final socket = FakeChatSocket();
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      chat: FakeChatGateway(
        channelList: [chat],
        feeds: {
          'n': [
            message(
              'n1',
              'n',
              label: 'School office',
              body: 'School stays closed on Monday for Diwali. Happy holidays!',
              minutesAgo: 40,
              reactions: const {'heart': 12, 'thanks': 5},
            ),
          ],
        },
      ),
      chatSocket: socket,
      locale: Locale(look.language),
    );
    await go(tester, '/messages/n');
    socket.ready(['n']);
    await tester.pumpAndSettle();
  });

  screen('new-chat', (tester, look) async {
    await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      chat: FakeChatGateway(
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
                subjects: ['Mathematics'],
              ),
            ],
          ),
        ],
      ),
      locale: Locale(look.language),
    );
    await go(tester, '/messages/new');
  });
}

class _NeverChats extends FakeChatGateway {
  @override
  Future<List<ChatChannel>> channels({bool archived = false}) =>
      Completer<List<ChatChannel>>().future;
}
