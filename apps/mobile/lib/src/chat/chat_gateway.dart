import 'dart:typed_data';

import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_interceptor.dart';
import 'chat_classes.dart';
import 'chat_failure.dart';
import 'chat_models.dart';

/// The chat endpoints (`/v1/chat`, S3-API-24..29) behind an interface a test
/// can fake. Every method throws [ChatFailure] and nothing else.
///
/// Sends are not here: they go through the outbox (`sendChat`) so they
/// survive no signal. What is here is reading, the small acts (react, edit,
/// withdraw, report, preferences, receipts) and uploading a file first.
abstract interface class ChatGateway {
  Future<List<ChatChannel>> channels({bool archived = false});
  Future<ChatChannel> channel(String id);

  /// Mute `8h`, `1w`, `always` or `off`; pinned and archived are the
  /// reader's own list only.
  Future<void> preferences(
    String channelId, {
    String? mute,
    bool? pinned,
    bool? archived,
  });

  Future<ChatPage> feed(String channelId, {String? before, int limit = 50});
  Future<List<ChatMessage>> pins(String channelId);

  /// With no [since], takes the cursor and returns no messages.
  Future<ChatChanges> changes({String? since});

  Future<List<ChatHit>> search(String q, {String? channelId});
  Future<List<ChatContact>> contacts({String? q});

  /// Opens (or returns) my one-to-one line with a contact, for one child.
  Future<ChatChannel> openDirect({
    required String contactUserId,
    String? studentId,
    String? relation,
  });

  /// The sections I teach and the two groups of each (`GET /my-classes`,
  /// S4-API-111). A group not opened yet has no channel id.
  Future<List<MyClass>> myClasses();

  /// Opens (or returns) one of a section's two groups, `parents` or `pupils`.
  /// Idempotent; a teacher who does not teach the section is refused.
  Future<ChatChannel> openSectionGroup(String sectionId, String audience);

  Future<ChatAttachment> upload(
    String channelId, {
    required String path,
    required String fileName,
    required String kind,
    int? durationMs,
  });

  /// A file's bytes (`GET /attachments/{id}`).
  Future<Uint8List> attachment(String id);

  Future<void> react(String messageId, String emoji);
  Future<void> unreact(String messageId);
  Future<ChatMessage> edit(String messageId, String body);
  Future<void> withdraw(String messageId, String reason);
  Future<void> report(String messageId, String reason);
  Future<void> pin(String messageId, {required bool pinned});
  Future<void> delivered(String channelId, String messageId);
  Future<void> read(String channelId, String messageId);
}

final chatGatewayProvider = Provider<ChatGateway>(
  (ref) => ApiChatGateway(ref.watch(apiProvider)),
);

/// Plain JSON over the signed-in Dio. The README is the contract the screens
/// are written against, and the shapes are small; the generated models would
/// add forty types for the same fields.
class ApiChatGateway implements ChatGateway {
  ApiChatGateway(api.CampusOsApi client) : _dio = signedInDio(client.dio);

  final Dio _dio;

  static const _base = '/v1/chat';

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw ChatFailure.of(error);
    }
  }

  Map<String, dynamic> _map(Response<dynamic> r) =>
      (r.data as Map).cast<String, dynamic>();

  List<ChatMessage> _messages(Object? list) => [
    for (final m in (list as List?) ?? const [])
      ChatMessage.fromJson((m as Map).cast<String, dynamic>()),
  ];

  @override
  Future<List<ChatChannel>> channels({bool archived = false}) =>
      _guard(() async {
        final r = await _dio.get<dynamic>(
          '$_base/channels',
          queryParameters: {'archived': ?(archived ? true : null)},
        );
        return [
          for (final c in _map(r)['items'] as List)
            ChatChannel.fromJson((c as Map).cast<String, dynamic>()),
        ];
      });

  @override
  Future<ChatChannel> channel(String id) => _guard(
    () async => ChatChannel.fromJson(
      _map(await _dio.get<dynamic>('$_base/channels/$id')),
    ),
  );

  @override
  Future<void> preferences(
    String channelId, {
    String? mute,
    bool? pinned,
    bool? archived,
  }) => _guard(
    () => _dio.patch<dynamic>(
      '$_base/channels/$channelId/preferences',
      data: {'mute': ?mute, 'pinned': ?pinned, 'archived': ?archived},
    ),
  );

  @override
  Future<ChatPage> feed(String channelId, {String? before, int limit = 50}) =>
      _guard(() async {
        final r = _map(
          await _dio.get<dynamic>(
            '$_base/channels/$channelId/messages',
            queryParameters: {'limit': limit, 'before': ?before},
          ),
        );
        return ChatPage(
          _messages(r['messages']),
          nextBefore: r['nextBefore'] as String?,
        );
      });

  @override
  Future<List<ChatMessage>> pins(String channelId) => _guard(
    () async => _messages(
      _map(
        await _dio.get<dynamic>('$_base/channels/$channelId/pins'),
      )['messages'],
    ),
  );

  @override
  Future<ChatChanges> changes({String? since}) => _guard(() async {
    final r = _map(
      await _dio.get<dynamic>(
        '$_base/changes',
        queryParameters: {'since': ?since},
      ),
    );
    return ChatChanges(
      messages: _messages(r['messages']),
      cursor: r['cursor'] as String,
      more: r['more'] == true,
    );
  });

  @override
  Future<List<ChatHit>> search(String q, {String? channelId}) =>
      _guard(() async {
        final r = _map(
          await _dio.get<dynamic>(
            '$_base/search',
            queryParameters: {'q': q, 'channelId': ?channelId},
          ),
        );
        return [
          for (final h in r['items'] as List)
            ChatHit(
              message: ChatMessage.fromJson(
                ((h as Map)['message'] as Map).cast<String, dynamic>(),
              ),
              channelName: (h['channelName'] as String?) ?? '',
            ),
        ];
      });

  @override
  Future<List<ChatContact>> contacts({String? q}) => _guard(() async {
    final r = _map(
      await _dio.get<dynamic>(
        '$_base/contacts',
        queryParameters: {'q': ?((q?.isEmpty ?? true) ? null : q)},
      ),
    );
    return [
      for (final c in r['items'] as List)
        ChatContact.fromJson((c as Map).cast<String, dynamic>()),
    ];
  });

  @override
  Future<ChatChannel> openDirect({
    required String contactUserId,
    String? studentId,
    String? relation,
  }) => _guard(() async {
    final r = _map(
      await _dio.post<dynamic>(
        '$_base/direct',
        data: {
          'contactUserId': contactUserId,
          'studentId': ?studentId,
          'relation': ?relation,
        },
      ),
    );
    return ChatChannel.fromJson((r['channel'] as Map).cast<String, dynamic>());
  });

  @override
  Future<List<MyClass>> myClasses() => _guard(() async {
    final r = _map(await _dio.get<dynamic>('$_base/my-classes'));
    return [
      for (final c in (r['classes'] as List?) ?? const [])
        MyClass.fromJson((c as Map).cast<String, dynamic>()),
    ];
  });

  @override
  Future<ChatChannel> openSectionGroup(String sectionId, String audience) =>
      _guard(() async {
        final r = _map(
          await _dio.post<dynamic>(
            '$_base/sections/$sectionId/groups',
            data: {'audience': audience},
          ),
        );
        return ChatChannel.fromJson(
          (r['channel'] as Map).cast<String, dynamic>(),
        );
      });

  @override
  Future<ChatAttachment> upload(
    String channelId, {
    required String path,
    required String fileName,
    required String kind,
    int? durationMs,
  }) => _guard(() async {
    final r = await _dio.post<dynamic>(
      '$_base/channels/$channelId/attachments',
      data: FormData.fromMap({
        'kind': kind,
        'durationMs': ?durationMs?.toString(),
        'file': await MultipartFile.fromFile(path, filename: fileName),
      }),
      // A photo on a weak signal is slower than a JSON call.
      options: Options(sendTimeout: const Duration(minutes: 2)),
    );
    return ChatAttachment.fromJson(_map(r));
  });

  @override
  Future<Uint8List> attachment(String id) => _guard(() async {
    final r = await _dio.get<List<int>>(
      '$_base/attachments/$id',
      options: Options(responseType: ResponseType.bytes),
    );
    return Uint8List.fromList(r.data ?? const []);
  });

  @override
  Future<void> react(String messageId, String emoji) => _guard(
    () => _dio.put<dynamic>(
      '$_base/messages/$messageId/reaction',
      data: {'emoji': emoji},
    ),
  );

  @override
  Future<void> unreact(String messageId) =>
      _guard(() => _dio.delete<dynamic>('$_base/messages/$messageId/reaction'));

  @override
  Future<ChatMessage> edit(String messageId, String body) => _guard(
    () async => ChatMessage.fromJson(
      _map(
        await _dio.patch<dynamic>(
          '$_base/messages/$messageId',
          data: {'body': body},
        ),
      ),
    ),
  );

  @override
  Future<void> withdraw(String messageId, String reason) => _guard(
    () => _dio.post<dynamic>(
      '$_base/messages/$messageId/withdraw',
      data: {'reason': reason},
    ),
  );

  @override
  Future<void> report(String messageId, String reason) => _guard(
    () => _dio.post<dynamic>(
      '$_base/messages/$messageId/report',
      data: {'reason': reason},
    ),
  );

  @override
  Future<void> pin(String messageId, {required bool pinned}) => _guard(
    () => pinned
        ? _dio.put<dynamic>('$_base/messages/$messageId/pin')
        : _dio.delete<dynamic>('$_base/messages/$messageId/pin'),
  );

  @override
  Future<void> delivered(String channelId, String messageId) => _guard(
    () => _dio.post<dynamic>(
      '$_base/channels/$channelId/delivered',
      data: {'messageId': messageId},
    ),
  );

  @override
  Future<void> read(String channelId, String messageId) => _guard(
    () => _dio.post<dynamic>(
      '$_base/channels/$channelId/read',
      data: {'messageId': messageId},
    ),
  );
}
