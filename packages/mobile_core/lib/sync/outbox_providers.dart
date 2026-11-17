import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../exams/exam_marks_outbox.dart';
import '../learn/learn_gateway.dart';
import '../learn/learn_outbox.dart';
import '../transport/crew.dart';
import 'background_sync.dart';
import 'local_database.dart';
import 'outbox.dart';
import 'outbox_handlers.dart';
import 'sync_providers.dart';

// The outbox's providers. See apps/mobile/docs/sync.md, "The outbox".

/// Who sends each kind. A test replaces it to fake an endpoint.
final outboxHandlersProvider = Provider<List<OutboxHandler>>(
  (ref) => [
    AttendanceMarkHandler(() => ref.read(apiProvider)),
    AttendanceRemarkClearHandler(() => ref.read(apiProvider)),
    ChatSendHandler(() => ref.read(apiProvider)),
    LearnProgressHandler(() => ref.read(learnGatewayProvider)),
    ...learnOutboxHandlers(ref),
    // Bus crew mode (S4-MOB-14): Start, positions, End, boardings.
    ...crewOutboxHandlers(() => ref.read(apiProvider)),
    // A teacher's exam marks saved without a signal (S4-MOB-40).
    ExamMarksHandler(() => ref.read(apiProvider)),
  ],
);

/// The signed-in person's outbox, or null when nobody is.
///
///     await ref.read(outboxProvider)!.markAttendance(...);
///     await ref.read(outboxProvider)!.sendChat(...);
///
/// Queuing returns at once and asks for a send; the outbox goes when it can.
final outboxProvider = Provider<Outbox?>((ref) {
  final db = ref.watch(localDatabaseProvider);
  if (db == null) return null;
  return Outbox(
    db,
    handlers: ref.watch(outboxHandlersProvider),
    onEnqueued: () {
      ref.read(syncControllerProvider.notifier).pushNow();
      // And if the app is closed before that send gets through, the OS sends
      // it when the phone is next online (S3-MOB-19).
      unawaited(ref.read(backgroundSyncProvider).schedule().catchError((_) {}));
    },
  );
});

/// Counts for a badge or a banner: queued, failed, in conflict.
final outboxSummaryProvider = StreamProvider<OutboxSummary>((ref) {
  final outbox = ref.watch(outboxProvider);
  if (outbox == null) return Stream.value(const OutboxSummary());
  return outbox.watchSummary();
});

/// One thing's marker: queued ("will send when online", the clock on a chat
/// bubble), sending, failed, conflict - or none. The key is the handler's
/// `entityOf(...)`.
final outboxEntityProvider = StreamProvider.autoDispose
    .family<OutboxEntityStatus, String>((ref, entity) {
      final outbox = ref.watch(outboxProvider);
      if (outbox == null) return Stream.value(OutboxEntityStatus.none);
      return outbox.watchEntity(entity);
    });

/// Everything not yet accepted, of one kind (or all): what a screen draws
/// over the server's rows.
final outboxUnsentProvider = StreamProvider.autoDispose
    .family<List<OutboxEntry>, String?>((ref, kind) {
      final outbox = ref.watch(outboxProvider);
      if (outbox == null) return Stream.value(const []);
      return outbox.watchUnsent(kind: kind);
    });

/// Failed and conflicting entries, for the screen that lets the person retry,
/// discard, or acknowledge them.
final outboxAttentionProvider = StreamProvider.autoDispose<List<OutboxEntry>>((
  ref,
) {
  final outbox = ref.watch(outboxProvider);
  if (outbox == null) return Stream.value(const []);
  return outbox.watchAttention();
});
