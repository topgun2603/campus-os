import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api.dart';
import '../../auth/auth_interceptor.dart';
import '../learn_failure.dart';
import 'doubts_models.dart';

/// The chat endpoints doubts and study groups read (S3-API-04), behind an
/// interface a test can fake. Every method throws [LearnFailure].
///
/// Posting - a doubt, an answer, a message in a group - is not here: it goes
/// through the outbox (`Outbox.sendChat`), like every chat message. What is
/// here and writes is the moderation a person does with a signal in hand:
/// asking for a group, taking one on, withdrawing a message. Each is one
/// request whose answer the person waits for, and none is a thing to retry
/// in the background days later.
abstract interface class DoubtsGateway {
  /// The conversations this person has a seat in.
  Future<List<LearnChannel>> channels();

  /// One conversation: its roster and its latest messages, oldest first.
  Future<ChannelThread> thread(String channelId);

  /// Study groups pupils asked for that no member of staff has taken on.
  Future<List<LearnChannel>> awaitingModerator();

  /// How many pupils' doubts this teacher still owes an answer (GET
  /// /v1/chat/doubts/unanswered, S3-API-37): the server's own count over the
  /// teacher's sections, not a guess from the latest messages. A pupil or a
  /// parent holds no staff seat and gets zero.
  Future<int> unansweredCount();

  /// A pupil asks the school for a study group.
  Future<void> requestGroup({
    required String branchId,
    required String name,
    String? topic,
  });

  /// A member of staff takes a group on, and is seated in it.
  Future<void> takeOn(String channelId, String userId);

  /// A moderator takes a message back, saying why.
  Future<void> withdraw(String messageId, String reason);
}

/// Over the signed-in Dio, reading JSON rather than the generated models:
/// those throw on an enum value this build does not know, and a chat kind or
/// party the server adds next term must not blank every pupil's doubts. The
/// fields read are checked against contracts/openapi.json by
/// test/learn/doubts_contract_test.dart.
class ApiDoubtsGateway implements DoubtsGateway {
  ApiDoubtsGateway(this.client);

  final api.CampusOsApi client;

  late final Dio _dio = signedInDio(client.dio);

  /// The feed's own limit is 200; the latest 100 hold a term's doubts in a
  /// busy class channel.
  static const feedLimit = 100;

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw LearnFailure.of(error);
    }
  }

  static Map<String, Object?> _map(Object? data) => data is Map
      ? data.cast<String, Object?>()
      : throw const LearnFailure(LearnFailureKind.server);

  @override
  Future<List<LearnChannel>> channels() => _guard(() async {
    final r = await _dio.get<Object?>('/v1/chat/channels');
    return [
      for (final c in (_map(r.data)['items'] as List? ?? []))
        channelOf(_map(c)),
    ];
  });

  @override
  Future<ChannelThread> thread(String channelId) => _guard(() async {
    final results = await Future.wait([
      _dio.get<Object?>('/v1/chat/channels/$channelId'),
      _dio.get<Object?>(
        '/v1/chat/channels/$channelId/messages',
        queryParameters: {'limit': feedLimit},
      ),
    ]);
    final detail = _map(results[0].data);
    final feed = _map(results[1].data);
    return ChannelThread(
      channel: channelOf(detail),
      members: [
        for (final m in (detail['members'] as List? ?? [])) memberOf(_map(m)),
      ],
      // The feed is newest first; a thread reads oldest first.
      messages: [
        for (final m in (feed['messages'] as List? ?? []).reversed)
          messageOf(_map(m)),
      ],
    );
  });

  @override
  Future<int> unansweredCount() => _guard(() async {
    final r = await _dio.get<Object?>(
      '/v1/chat/doubts/unanswered',
      queryParameters: {'limit': 1},
    );
    return (_map(r.data)['total'] as num?)?.toInt() ?? 0;
  });

  @override
  Future<List<LearnChannel>> awaitingModerator() => _guard(() async {
    final r = await _dio.get<Object?>('/v1/chat/channels/awaiting-moderator');
    return [
      for (final c in (_map(r.data)['items'] as List? ?? []))
        channelOf(_map(c)),
    ];
  });

  @override
  Future<void> requestGroup({
    required String branchId,
    required String name,
    String? topic,
  }) => _guard(() async {
    await _dio.post<Object?>(
      '/v1/chat/channels/requests',
      data: {
        'branchId': branchId,
        'name': name,
        if (topic != null && topic.trim().isNotEmpty) 'topic': topic.trim(),
      },
    );
  });

  @override
  Future<void> takeOn(String channelId, String userId) => _guard(() async {
    await _dio.post<Object?>(
      '/v1/chat/channels/$channelId/moderator',
      data: {'userId': userId},
    );
  });

  @override
  Future<void> withdraw(String messageId, String reason) => _guard(() async {
    await _dio.post<Object?>(
      '/v1/chat/messages/$messageId/withdraw',
      data: {'reason': reason},
    );
  });

  // ------------------------------------------------------------- reading

  static DateTime? _time(Object? v) =>
      v is String ? DateTime.tryParse(v)?.toLocal() : null;

  static LearnChannel channelOf(Map<String, Object?> j) => LearnChannel(
    id: j['id'] as String,
    kind: switch (j['kind']) {
      'direct' => ChannelKind.direct,
      'section' => ChannelKind.section,
      'group' => ChannelKind.group,
      'announcement' => ChannelKind.announcement,
      _ => ChannelKind.other,
    },
    name: j['name'] as String? ?? '',
    branchId: j['branchId'] as String? ?? '',
    topic: j['topic'] as String?,
    status: switch (j['status']) {
      'pending_moderator' => ChannelStatus.pendingModerator,
      'archived' => ChannelStatus.archived,
      _ => ChannelStatus.open,
    },
    myRole: _role(j['myRole']),
    unread: (j['unreadCount'] as num?)?.toInt() ?? 0,
    lastMessageAt: _time(j['lastMessageAt']),
    sectionId: j['sectionId'] as String?,
    moderatorUserId: j['moderatorUserId'] as String?,
  );

  static SeatRole? _role(Object? v) => switch (v) {
    'member' => SeatRole.member,
    'moderator' => SeatRole.moderator,
    'observer' => SeatRole.observer,
    _ => null,
  };

  static ChannelMember memberOf(Map<String, Object?> j) => ChannelMember(
    userId: j['userId'] as String,
    label: j['label'] as String?,
    party: switch (j['partyKind']) {
      'staff' => PartyKind.staff,
      'student' => PartyKind.student,
      'guardian' => PartyKind.guardian,
      _ => PartyKind.other,
    },
    // An unknown role reads as the least a seat can do.
    role: _role(j['memberRole']) ?? SeatRole.observer,
    onBehalfOfStudentId: j['onBehalfOfStudentId'] as String?,
    leftAt: _time(j['leftAt']),
  );

  static ChannelMessage messageOf(Map<String, Object?> j) => ChannelMessage(
    id: j['id'] as String,
    channelId: j['channelId'] as String? ?? '',
    authorUserId: j['authorUserId'] as String? ?? '',
    authorLabel: j['authorLabel'] as String? ?? '',
    body: j['body'] as String?,
    replyToMessageId: j['replyToMessageId'] as String?,
    receivedAt: _time(j['receivedAt']) ?? DateTime(2000),
    withdrawn: j['withdrawn'] as bool? ?? false,
    held: j['held'] as bool? ?? false,
  );
}

final doubtsGatewayProvider = Provider<DoubtsGateway>(
  (ref) => ApiDoubtsGateway(ref.watch(apiProvider)),
);
