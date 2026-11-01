import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../sync/local_database.dart';
import '../../sync/outbox_handlers.dart';
import '../../sync/outbox_providers.dart';
import '../learn_failure.dart';
import '../learner.dart';
import 'doubts_gateway.dart';
import 'doubts_models.dart';

/// The conversations this person has a seat in.
final learnChannelsProvider = FutureProvider.autoDispose<List<LearnChannel>>(
  (ref) => ref.watch(doubtsGatewayProvider).channels(),
  retry: (_, _) => null,
);

/// One thread as the server has it. Invalidate it to fetch again (pull to
/// refresh, after a moderator's action).
final serverThreadProvider = FutureProvider.autoDispose
    .family<ChannelThread, String>(
      (ref, id) => ref.watch(doubtsGatewayProvider).thread(id),
      retry: (_, _) => null,
    );

/// Chat sends still on this phone, as messages of their thread.
final queuedChatProvider = Provider.autoDispose
    .family<List<ChannelMessage>, String>((ref, channelId) {
      final me = ref.watch(learnUserIdProvider) ?? '';
      final unsent =
          ref.watch(outboxUnsentProvider(ChatSendHandler.kindName)).value ??
          const <OutboxEntry>[];
      return [
        for (final e in unsent)
          if (_payload(e) case {
            'channelId': final String c,
            'messageId': final String id,
          } when c == channelId)
            ChannelMessage(
              id: id,
              channelId: c,
              authorUserId: me,
              authorLabel: '',
              body: _payload(e)['body'] as String?,
              replyToMessageId: _payload(e)['replyToMessageId'] as String?,
              receivedAt:
                  DateTime.tryParse(e.clientTs)?.toLocal() ?? clock.now(),
              queued: true,
            ),
      ];
    });

Map<String, Object?> _payload(OutboxEntry e) {
  try {
    return (jsonDecode(e.payload) as Map).cast<String, Object?>();
  } on Object {
    return const {};
  }
}

/// One thread: the server's messages with anything queued on this phone
/// drawn after them. When a queued message is sent, the thread is fetched
/// again, so the server's copy takes its place.
final threadProvider = Provider.autoDispose
    .family<AsyncValue<ChannelThread>, String>((ref, id) {
      ref.listen(queuedChatProvider(id), (before, after) {
        if (before != null && after.length < before.length) {
          ref.invalidate(serverThreadProvider(id));
        }
      });
      final queued = ref.watch(queuedChatProvider(id));
      final server = ref.watch(serverThreadProvider(id));
      // Already on the server: not drawn twice.
      return server.whenData((t) {
        final have = {for (final m in t.messages) m.id};
        return t.withQueued([
          for (final q in queued)
            if (!have.contains(q.id)) q,
        ]);
      });
    });

/// Every doubt in the channels that hold them, newest first: the threads of
/// this person's class channels and study groups, read together.
final doubtsProvider = Provider.autoDispose<AsyncValue<List<Doubt>>>((ref) {
  final me = ref.watch(learnUserIdProvider);
  final channels = ref.watch(learnChannelsProvider);
  return switch (channels) {
    AsyncData(:final value) => _combine([
      for (final c in value)
        if (c.holdsDoubts && c.status != ChannelStatus.pendingModerator)
          ref.watch(threadProvider(c.id)),
    ], me),
    AsyncError(:final error, :final stackTrace) => AsyncError(
      error,
      stackTrace,
    ),
    _ => const AsyncLoading(),
  };
});

/// All threads loaded is data; any still loading is loading; when every one
/// failed, the first failure. A channel that would not load among several
/// that did is left out rather than blanking the rest.
AsyncValue<List<Doubt>> _combine(
  List<AsyncValue<ChannelThread>> threads,
  String? me,
) {
  if (threads.any((t) => t.isLoading && !t.hasValue)) {
    return const AsyncLoading();
  }
  final loaded = [
    for (final t in threads)
      if (t.hasValue) t.value!,
  ];
  if (loaded.isEmpty && threads.isNotEmpty) {
    final failed = threads.firstWhere((t) => t.hasError);
    return AsyncError(failed.error!, failed.stackTrace ?? StackTrace.empty);
  }
  return AsyncData(allDoubts(loaded, me: me));
}

/// Study groups waiting for a member of staff. A person who may not take
/// one on gets an empty list, not an error: the queue is simply not theirs.
final awaitingGroupsProvider = FutureProvider.autoDispose<List<LearnChannel>>((
  ref,
) async {
  try {
    return await ref.watch(doubtsGatewayProvider).awaitingModerator();
  } on LearnFailure catch (failure) {
    if (failure.kind == LearnFailureKind.forbidden) return const [];
    rethrow;
  }
}, retry: (_, _) => null);

/// Open doubts waiting for this teacher's answer, for the library tab's
/// badge and Today: the server's count (S3-API-37).
final openDoubtsProvider = FutureProvider.autoDispose<int>(
  (ref) => ref.watch(doubtsGatewayProvider).unansweredCount(),
  retry: (_, _) => null,
);
