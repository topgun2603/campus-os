import 'dart:convert';
import 'dart:io';

import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_gateway.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_models.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_files.dart';
import 'package:campus_os_mobile_core/learn/library/library_gateway.dart';
import 'package:campus_os_mobile_core/learn/library/library_models.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support.dart';

typedef Answer = ({int status, Object? body});

/// The real generated client, the real token interceptor and the real
/// gateway, over a fake server: what is tested is the wire.
Future<(api.CampusOsApi, FakeHttp)> clientOver(
  Answer Function(RequestOptions request) handle,
) async {
  final http = FakeHttp(handle);
  final container = ProviderContainer(
    overrides: [
      keyValueStoreProvider.overrideWithValue(
        MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      ),
      authGatewayProvider.overrideWithValue(FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      httpClientAdapterProvider.overrideWithValue(http),
    ],
  );
  addTearDown(container.dispose);
  await container.read(authControllerProvider.future);
  return (container.read(apiProvider), http);
}

const uuid1 = '00000000-0000-0000-0000-000000000001';
const uuid2 = '00000000-0000-0000-0000-000000000002';

Map<String, Object?> contentJson(String id, {String state = 'approved'}) => {
  'id': id,
  'kind': 'notes',
  'title': 'Completing the square',
  'description': 'Worked examples',
  'branchId': null,
  'classId': null,
  'subjectId': uuid2,
  'origin': 'ai',
  'authorName': null,
  'language': 'en',
  'visibility': 'school',
  'schoolReviewState': state,
  'networkReviewState': 'not_submitted',
  'durationSeconds': null,
  'hasMedia': true,
  'createdAt': '2026-10-18T06:15:00.000Z',
};

void main() {
  group('the library over the wire', () {
    test('a page: the query sent, the items read', () async {
      final (client, http) = await clientOver(
        (r) => (
          status: 200,
          body: {
            'items': [contentJson(uuid1)],
            'page': 1,
            'pageSize': 100,
            'total': 1,
          },
        ),
      );
      final page = await ApiLibraryGateway(
        client,
      ).library(text: ' square ', kind: LibraryKind.notes);
      final sent = http.seen.single;
      expect(sent.path, '/v1/learning/content');
      expect(sent.queryParameters['q'], 'square');
      expect(sent.queryParameters['kind'], 'notes');
      expect(page.items.single.fromAi, isTrue);
      expect(page.items.single.readable, isTrue);
      expect(page.items.single.reviewState, ReviewState.approved);
    });

    test('a login that is not a pupil is nobody, not a failure', () async {
      final (client, _) = await clientOver(
        (r) => (status: 404, body: {'message': 'not a pupil'}),
      );
      expect(await ApiLibraryGateway(client).me(), isNull);
    });

    test('a refusal is forbidden; no answer is offline', () async {
      final (client, _) = await clientOver((r) => (status: 403, body: null));
      await expectLater(
        ApiLibraryGateway(client).library(),
        throwsA(
          isA<LearnFailure>().having(
            (f) => f.kind,
            'kind',
            LearnFailureKind.forbidden,
          ),
        ),
      );
    });

    test('lessons for one child, in order, with what was recorded', () async {
      final (client, http) = await clientOver(
        (r) => (
          status: 200,
          body: {
            'courseId': uuid1,
            'studentId': uuid2,
            'lessons': [
              {
                'id': 'e2',
                'contentItemId': 'i2',
                'position': 2,
                'title': 'Two',
                'kind': 'checkpoint',
                'isRequired': true,
                'lockedUntilPreviousComplete': true,
                'open': false,
                'progress': null,
              },
              {
                'id': 'e1',
                'contentItemId': 'i1',
                'position': 1,
                'title': 'One',
                'kind': 'video',
                'durationSeconds': 600,
                'isRequired': true,
                'lockedUntilPreviousComplete': false,
                'open': true,
                'progress': {
                  'studentId': uuid2,
                  'contentItemId': 'i1',
                  'furthestPositionMs': 300000,
                  'watchedMs': 280000,
                  'firstOpenedAt': '2026-10-20T10:00:00.000Z',
                  'completedAt': null,
                  'scorePercent': null,
                  'attempts': 0,
                },
              },
            ],
          },
        ),
      );
      final steps = await ApiLibraryGateway(client).lessons(uuid1, uuid2);
      expect(
        http.seen.single.path,
        '/v1/learning/courses/$uuid1/progress/$uuid2',
      );
      expect(steps.map((s) => s.title), ['One', 'Two']);
      expect(steps.first.share, 0.5);
      expect(steps.last.open, isFalse);
    });
  });

  group('doubts over the wire', () {
    test('channels, roster and the feed read leniently', () async {
      final (client, http) = await clientOver((r) {
        if (r.path == '/v1/chat/channels') {
          return (
            status: 200,
            body: {
              'items': [
                {
                  'id': 'c1',
                  'kind': 'group',
                  'branchId': 'b1',
                  'name': 'Board practice',
                  'status': 'open',
                  'myRole': 'member',
                  'unreadCount': 2,
                  'lastMessageAt': '2026-10-21T13:00:00.000Z',
                },
                // A kind this build does not know is kept, not fatal.
                {
                  'id': 'c2',
                  'kind': 'broadcast',
                  'branchId': 'b1',
                  'name': 'New',
                  'status': 'open',
                  'unreadCount': 0,
                },
              ],
            },
          );
        }
        if (r.path.endsWith('/messages')) {
          return (
            status: 200,
            body: {
              'channelId': 'c1',
              'messages': [
                {
                  'id': 'm2',
                  'channelId': 'c1',
                  'authorUserId': 'u2',
                  'authorLabel': 'Ms Iyer',
                  'body': 'Yes',
                  'replyToMessageId': 'm1',
                  'attachments': [],
                  'clientTs': '2026-10-21T13:00:00.000Z',
                  'receivedAt': '2026-10-21T13:00:01.000Z',
                  'held': false,
                  'withdrawn': false,
                },
                {
                  'id': 'm1',
                  'channelId': 'c1',
                  'authorUserId': 'u1',
                  'authorLabel': 'Asha',
                  'body': 'Is it on the test?',
                  'attachments': [],
                  'clientTs': '2026-10-21T12:00:00.000Z',
                  'receivedAt': '2026-10-21T12:00:01.000Z',
                  'held': false,
                  'withdrawn': false,
                },
              ],
              'withheldFields': [],
              'nextBefore': null,
            },
          );
        }
        return (
          status: 200,
          body: {
            'id': 'c1',
            'kind': 'group',
            'branchId': 'b1',
            'name': 'Board practice',
            'status': 'open',
            'moderatorUserId': 'u2',
            'unreadCount': 0,
            'members': [
              {
                'userId': 'u1',
                'label': 'Asha',
                'partyKind': 'student',
                'memberRole': 'member',
                'joinedAt': '2026-10-01T00:00:00.000Z',
              },
              {
                'userId': 'u2',
                'label': 'Ms Iyer',
                'partyKind': 'staff',
                'memberRole': 'moderator',
                'joinedAt': '2026-10-01T00:00:00.000Z',
              },
            ],
          },
        );
      });
      final gateway = ApiDoubtsGateway(client);
      final channels = await gateway.channels();
      expect(channels.first.unread, 2);
      // A study group is talk, not a doubts queue (doubts_models.dart).
      expect(channels.first.holdsDoubts, isFalse);
      expect(channels.last.kind, ChannelKind.other);

      final thread = await gateway.thread('c1');
      expect(thread.messages.map((m) => m.id), ['m1', 'm2']);
      expect(thread.moderatorName, 'Ms Iyer');
      expect(http.seen.any((r) => r.queryParameters['limit'] == 100), isTrue);
      final d = doubtsIn(thread).single;
      expect(d.answered, isTrue);
    });

    test('moderation sends what the API asks for', () async {
      final (client, http) = await clientOver((r) => (status: 200, body: {}));
      final gateway = ApiDoubtsGateway(client);
      await gateway.takeOn('c1', 'u2');
      await gateway.withdraw('m1', 'Off topic');
      await gateway.requestGroup(branchId: 'b1', name: 'Olympiad', topic: ' ');
      expect(http.seen[0].path, '/v1/chat/channels/c1/moderator');
      expect(http.seen[0].data, {'userId': 'u2'});
      expect(http.seen[1].path, '/v1/chat/messages/m1/withdraw');
      expect(http.seen[1].data, {'reason': 'Off topic'});
      expect(http.seen[2].path, '/v1/chat/channels/requests');
      expect(http.seen[2].data, {'branchId': 'b1', 'name': 'Olympiad'});
    });
  });

  group('the contract', () {
    final spec =
        jsonDecode(File('../../contracts/openapi.json').readAsStringSync())
            as Map<String, dynamic>;
    final paths = spec['paths'] as Map<String, dynamic>;
    final schemas =
        (spec['components'] as Map<String, dynamic>)['schemas']
            as Map<String, dynamic>;
    Set<String> props(String name) {
      final s = schemas[name] as Map<String, dynamic>;
      final own = {...?(s['properties'] as Map<String, dynamic>?)?.keys};
      for (final part in (s['allOf'] as List?) ?? const []) {
        final ref = (part as Map)[r'$ref'] as String?;
        if (ref != null) own.addAll(props(ref.split('/').last));
        own.addAll({...?((part['properties'] as Map?)?.keys.cast<String>())});
      }
      return own;
    }

    test('every chat route the doubts gateway calls exists', () {
      for (final (path, method) in [
        ('/v1/chat/channels', 'get'),
        ('/v1/chat/channels/{id}', 'get'),
        ('/v1/chat/channels/{id}/messages', 'get'),
        ('/v1/chat/channels/awaiting-moderator', 'get'),
        ('/v1/chat/channels/requests', 'post'),
        ('/v1/chat/channels/{id}/moderator', 'post'),
        ('/v1/chat/messages/{id}/withdraw', 'post'),
      ]) {
        expect(
          (paths[path] as Map?)?[method],
          isNotNull,
          reason: '$method $path',
        );
      }
    });

    test('every field the doubts gateway reads is in the contract', () {
      expect(
        props('ChatChannelSummary'),
        containsAll([
          'id', 'kind', 'name', 'branchId', 'topic', 'status', 'myRole', //
          'unreadCount', 'lastMessageAt', 'sectionId', 'moderatorUserId',
        ]),
      );
      expect(props('ChatChannelDetail'), contains('members'));
      expect(
        props('ChatMemberSummary'),
        containsAll([
          'userId',
          'label',
          'partyKind',
          'memberRole',
          'onBehalfOfStudentId',
          'leftAt',
        ]),
      );
      expect(
        props('ChatMessageRecord'),
        containsAll([
          'id', 'channelId', 'authorUserId', 'authorLabel', 'body', //
          'replyToMessageId', 'receivedAt', 'withdrawn', 'held',
        ]),
      );
      expect(props('ChatFeed'), contains('messages'));
      expect(props('ChatChannelList'), contains('items'));
      expect(
        props('RequestChatChannel'),
        containsAll(['branchId', 'name', 'topic']),
      );
      expect(props('NameChatModerator'), contains('userId'));
      expect(props('WithdrawChatMessage'), contains('reason'));
    });
  });

  group('the learning folder on the phone', () {
    late Directory root;
    setUp(() async => root = await Directory.systemTemp.createTemp('learn-'));
    tearDown(() async {
      if (await root.exists()) await root.delete(recursive: true);
    });

    test('one person at a time, and none after sign-out', () async {
      final first = DeviceLearnFiles('t1_alice', root: () async => root);
      await first.writeText('drafts/a.json', '{"x":1}');
      final path = await first.writeBytes('downloads/n.pdf', [1, 2, 3]);
      expect(File(path).existsSync(), isTrue);
      expect(await first.readText('drafts/a.json'), '{"x":1}');

      // Somebody else signs in on the phone: Alice's folder goes.
      final second = DeviceLearnFiles('t1_bob', root: () async => root);
      expect(await second.readText('drafts/a.json'), isNull);
      expect(Directory('${root.path}/learn/t1_alice').existsSync(), isFalse);

      await second.writeText('practice.json', '{}');
      await DeviceLearnFiles(null, root: () async => root).deleteAll();
      expect(Directory('${root.path}/learn').existsSync(), isFalse);
    });

    test('a name cannot reach outside the folder', () async {
      final files = DeviceLearnFiles('t1_alice', root: () async => root);
      expect(
        () => files.writeText('../../escape.json', '{}'),
        throwsArgumentError,
      );
    });
  });
}
