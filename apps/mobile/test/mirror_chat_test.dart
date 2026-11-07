import 'package:campus_os_mobile/src/chat/chat_failure.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/sync/feed.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'chat_fakes.dart';
import 'mirror_support.dart';
import 'parent_fakes.dart';
import 'support.dart';
import 'sync_fakes.dart';

/// Chats read the phone's own copy of the chat feeds (S3-MOB-27): the list and
/// a conversation are there with no signal, dated when the feed is failing,
/// the offline state only when nothing was ever saved; a withdrawn message
/// loses its words as the feed delivers it, and a message or conversation the
/// server dropped leaves the screen after a restart.
FeedChange chat(String id, String name) => upsert(id, {
  'branchId': 'branch-1',
  'kind': 'direct',
  'sectionId': null,
  'name': name,
  'topic': null,
  'status': 'open',
  'moderatorUserId': 'user-teacher',
  'memberRole': 'member',
  'left': false,
  'archivedAt': null,
  'updatedAt': rowTime,
});

FeedChange said(
  String id,
  String channelId,
  String? body, {
  bool withdrawn = false,
  String receivedAt = rowTime,
}) => upsert(id, {
  'channelId': channelId,
  'authorUserId': 'user-teacher',
  'authorLabel': 'Ms. Bhatia',
  'body': ?body,
  'attachments': <Object>[],
  'clientTs': receivedAt,
  'receivedAt': receivedAt,
  'held': false,
  'withdrawn': withdrawn,
});

void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;

  FakeFeed scripted() => FakeFeed()
    ..script('chat-channels', [
      done([chat('a', 'Ms. Bhatia'), chat('b', 'Class 6B')]),
    ])
    ..script('chat-messages', [
      done([
        said('m1', 'a', 'Please bring the form'),
        said(
          'm2',
          'a',
          'Trip on Friday',
          receivedAt: '2026-10-20T10:00:00.000Z',
        ),
      ]),
    ]);

  /// The API is out of reach: the list and the thread cannot be fetched.
  FakeChatGateway down() =>
      FakeChatGateway()
        ..channelsFailure = const ChatFailure(ChatFailureKind.offline);

  Future<ProviderContainer> open(
    WidgetTester tester,
    FakeFeed feed, {
    FakeChatGateway? gateway,
  }) async {
    phoneSized(tester);
    final c = await openMirrored(
      tester,
      Flavor.parent,
      feed,
      family: FakeFamilyGateway([kavya, arjun]),
      parent: fullParent(),
      chat: gateway ?? down(),
    );
    await pull(tester, c);
    await tester.tap(
      find.descendant(
        of: find.byType(CosNavBar),
        matching: find.text('Messages'),
      ),
    );
    await settle(tester);
    return c;
  }

  group('the list', () {
    testWidgets('is there with the API out of reach', (tester) async {
      await open(tester, scripted());
      expect(find.byKey(const Key('state-offline')), findsNothing);
      expect(find.byKey(const Key('chat-a')), findsOneWidget);
      expect(find.byKey(const Key('chat-b')), findsOneWidget);
    });

    testWidgets(
      'offline with a copy: the chats stay, with when they were saved',
      (tester) async {
        final feed = scripted();
        final c = await open(tester, feed);
        feed.script('classes', [offline]);
        await pull(tester, c);

        expect(find.byKey(const Key('state-offline')), findsNothing);
        expect(find.byKey(const Key('chat-a')), findsOneWidget);
        expect(find.byKey(const Key('offline-banner')), findsOneWidget);
      },
    );

    testWidgets('offline with nothing saved is still the offline state', (
      tester,
    ) async {
      await open(tester, FakeFeed()..script('classes', [offline]));
      expect(find.byKey(const Key('state-offline')), findsOneWidget);
    });

    testWidgets('a failing feed keeps the chats and dates them', (
      tester,
    ) async {
      final feed = scripted();
      final c = await open(tester, feed);
      feed.script('chat-channels', [serverError]);
      await pull(tester, c);

      expect(find.byKey(const Key('state-error')), findsNothing);
      expect(find.byKey(const Key('chat-a')), findsOneWidget);
      expect(find.byKey(const Key('stale-hint')), findsOneWidget);
    });

    testWidgets('a forced full resync drops the chat the server dropped', (
      tester,
    ) async {
      final feed = scripted();
      final c = await open(tester, feed);
      expect(find.byKey(const Key('chat-b')), findsOneWidget);

      feed.script('chat-channels', [
        restart([chat('a', 'Ms. Bhatia')]),
      ]);
      await pull(tester, c);

      expect(find.byKey(const Key('chat-a')), findsOneWidget);
      expect(find.byKey(const Key('chat-b')), findsNothing);
    });
  });

  group('a conversation', () {
    Future<ProviderContainer> thread(WidgetTester tester, FakeFeed feed) async {
      final c = await open(tester, feed);
      await push(tester, '/messages/a');
      return c;
    }

    testWidgets('shows what the phone holds with the API out of reach', (
      tester,
    ) async {
      await thread(tester, scripted());
      expect(find.byKey(const Key('state-offline')), findsNothing);
      expect(find.textContaining('Please bring the form'), findsOneWidget);
      expect(find.textContaining('Trip on Friday'), findsOneWidget);
    });

    testWidgets('a withdrawn message loses its words as the feed delivers it', (
      tester,
    ) async {
      final feed = scripted();
      final c = await thread(tester, feed);
      expect(find.textContaining('Please bring the form'), findsOneWidget);

      feed.script('chat-messages', [
        done([said('m1', 'a', null, withdrawn: true)], next: 'n2'),
      ]);
      await pull(tester, c);

      expect(find.textContaining('Please bring the form'), findsNothing);
      expect(find.textContaining('This message was withdrawn'), findsOneWidget);
      expect(find.textContaining('Trip on Friday'), findsOneWidget);
    });

    testWidgets('a forced full resync drops the message the server pruned', (
      tester,
    ) async {
      final feed = scripted();
      final c = await thread(tester, feed);
      expect(find.textContaining('Trip on Friday'), findsOneWidget);

      feed.script('chat-messages', [
        restart([said('m1', 'a', 'Please bring the form')]),
      ]);
      await pull(tester, c);

      expect(find.textContaining('Please bring the form'), findsOneWidget);
      expect(find.textContaining('Trip on Friday'), findsNothing);
    });

    testWidgets('a failing feed keeps the conversation and dates it', (
      tester,
    ) async {
      final feed = scripted();
      final c = await thread(tester, feed);
      feed.script('chat-messages', [serverError]);
      await pull(tester, c);

      expect(find.textContaining('Please bring the form'), findsOneWidget);
      expect(find.byKey(const Key('stale-hint')), findsOneWidget);
    });
  });
}
