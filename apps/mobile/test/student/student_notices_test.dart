import 'dart:convert';
import 'dart:typed_data';

import 'package:campus_os_mobile/src/student/student_gateway.dart';
import 'package:campus_os_mobile/src/student/student_failure.dart';
import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../student_fakes.dart';
import '../support.dart';

/// The pupil's notices on Today (owner, 2026-11-19: Today said "From school
/// is on its way"): the announcement channels the pupil is seated in, read
/// over the real client against a fake server.
class _Server implements HttpClientAdapter {
  _Server(this.handle);
  final ({int status, Object? body}) Function(RequestOptions) handle;
  final seen = <String>[];

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<Uint8List>? s, Future<void>? c) async {
    seen.add(o.path);
    final a = handle(o);
    return ResponseBody.fromString(a.body == null ? '' : jsonEncode(a.body), a.status,
        headers: {Headers.contentTypeHeader: [Headers.jsonContentType]});
  }

  @override
  void close({bool force = false}) {}
}

Future<(ApiStudentGateway, _Server)> gatewayOver(({int status, Object? body}) Function(RequestOptions) handle) async {
  final server = _Server(handle);
  final container = ProviderContainer(overrides: [
    keyValueStoreProvider.overrideWithValue(MemoryKeyValueStore({StoreKeys.session: storedSession()})),
    authGatewayProvider.overrideWithValue(FakeAuthGateway()),
    apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
    httpClientAdapterProvider.overrideWithValue(server),
  ]);
  addTearDown(container.dispose);
  await container.read(authControllerProvider.future);
  return (ApiStudentGateway(container.read(apiProvider)), server);
}

Map<String, Object?> _message(String id, String at, {String? body = 'Hello', bool held = false, bool withdrawn = false}) => {
  'id': id,
  'channelId': 'ch',
  'authorUserId': 'u',
  'authorLabel': 'Principal',
  'body': body,
  'clientTs': at,
  'receivedAt': at,
  'held': held,
  'withdrawn': withdrawn,
  'attachments': <Object>[],
};

void main() {
  test('notices are the announcement posts the pupil sits under, newest first, nothing held, withdrawn or empty', () async {
    final (gateway, server) = await gatewayOver((r) {
      switch (r.path) {
        case '/v1/chat/channels':
          return (status: 200, body: {
            'items': [
              {'id': 'class', 'kind': 'announcement', 'name': 'Std 8 · A notices', 'status': 'open', 'lastMessageAt': '2026-11-18T09:00:00Z'},
              {'id': 'school', 'kind': 'announcement', 'name': 'School notices', 'status': 'open', 'lastMessageAt': '2026-11-19T09:00:00Z'},
              {'id': 'chat', 'kind': 'class', 'name': 'Std 8 · A', 'status': 'open'},
              {'id': 'pending', 'kind': 'announcement', 'name': 'Pending', 'status': 'pending_moderator'},
            ],
          });
        case '/v1/chat/channels/class/messages':
          return (status: 200, body: {
            'messages': [
              _message('c1', '2026-11-18T09:00:00Z', body: 'Bring your atlas tomorrow.'),
              _message('c-held', '2026-11-18T23:00:00Z', held: true),
              _message('c-gone', '2026-11-17T09:00:00Z', withdrawn: true, body: null),
            ],
          });
        case '/v1/chat/channels/school/messages':
          return (status: 200, body: {
            'messages': [_message('s1', '2026-11-19T09:00:00Z', body: 'Unit Test 1 timetable is out.')],
          });
      }
      return (status: 404, body: null);
    });
    final notices = await gateway.announcements(aarav);
    expect([for (final n in notices) (n.id, n.title, n.body)], [
      ('s1', 'School notices', 'Unit Test 1 timetable is out.'),
      ('c1', 'Std 8 · A notices', 'Bring your atlas tomorrow.'),
    ]);
    expect(notices.first.from, 'Principal');
    expect(server.seen, isNot(contains('/v1/chat/channels/chat/messages')), reason: 'only announcement channels are read');
    expect(server.seen, isNot(contains('/v1/chat/channels/pending/messages')));
  });

  test('no channels is no notices, not a "coming soon"', () async {
    final (gateway, _) = await gatewayOver((r) => (status: 200, body: {'items': <Object>[]}));
    expect(await gateway.announcements(aarav), isEmpty);
  });

  test('a refusal is a refusal the screen can say', () async {
    final (gateway, _) = await gatewayOver((r) => (status: 403, body: {'message': 'no'}));
    await expectLater(
      gateway.announcements(aarav),
      throwsA(isA<StudentFailure>().having((f) => f.kind, 'kind', StudentFailureKind.forbidden)),
    );
  });
}

