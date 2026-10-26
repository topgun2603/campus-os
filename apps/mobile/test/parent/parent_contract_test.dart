import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// The parent's notices and unread count read the chat routes as JSON rather
/// than through the generated client (parent_gateway.dart says why), so
/// nothing would fail to compile if the contract moved. This fails instead:
/// every path, parameter and field the phone reads, checked against
/// contracts/openapi.json.
void main() {
  final spec =
      jsonDecode(File('../../contracts/openapi.json').readAsStringSync())
          as Map<String, dynamic>;
  final paths = spec['paths'] as Map<String, dynamic>;
  final schemas =
      (spec['components'] as Map<String, dynamic>)['schemas']
          as Map<String, dynamic>;

  Map<String, dynamic> props(String schema) =>
      (schemas[schema] as Map<String, dynamic>)['properties']
          as Map<String, dynamic>;

  Map<String, dynamic> okSchema(String path) {
    final get = (paths[path] as Map<String, dynamic>)['get'] as Map;
    final ok = (get['responses'] as Map)['200'] as Map;
    return ((ok['content'] as Map)['application/json'] as Map)['schema']
        as Map<String, dynamic>;
  }

  test('the channel list: items, and the fields of each', () {
    expect(okSchema('/v1/chat/channels')[r'$ref'], endsWith('ChatChannelList'));
    expect(props('ChatChannelList'), contains('items'));
    expect(
      props('ChatChannelSummary').keys,
      containsAll([
        'id',
        'kind',
        'name',
        'status',
        'unreadCount',
        'lastMessageAt',
      ]),
    );
    final kinds =
        (props('ChatChannelSummary')['kind'] as Map<String, dynamic>)['enum']
            as List;
    expect(kinds, contains('announcement'));
    final statuses =
        (props('ChatChannelSummary')['status'] as Map<String, dynamic>)['enum']
            as List;
    expect(statuses, contains('pending_moderator'));
  });

  test('a channel feed: messages, with a limit, and the fields read', () {
    const path = '/v1/chat/channels/{id}/messages';
    expect(okSchema(path)[r'$ref'], endsWith('ChatFeed'));
    final params = [
      for (final p
          in ((paths[path] as Map)['get'] as Map)['parameters'] as List)
        (p as Map)['name'],
    ];
    expect(params, containsAll(['id', 'limit']));
    expect(props('ChatFeed'), contains('messages'));
    expect(
      props('ChatMessageRecord').keys,
      containsAll([
        'id',
        'authorLabel',
        'body',
        'receivedAt',
        'held',
        'withdrawn',
      ]),
    );
  });

  test('the routes the gateway reaches through the generated client', () {
    for (final path in [
      '/v1/finance/outstanding',
      '/v1/finance/collection',
      '/v1/exams/results',
      '/v1/payments/{id}',
    ]) {
      expect((paths[path] as Map).containsKey('get'), isTrue, reason: path);
    }
    expect((paths['/v1/payments/orders'] as Map).containsKey('post'), isTrue);
  });
}
