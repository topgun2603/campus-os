import 'dart:convert';

import 'package:drift/drift.dart' show OrderingTerm;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../exams/exam_marks_outbox.dart';
import '../l10n/app_localizations.dart';
import '../learn/learn_outbox.dart';
import '../theme/cos_tokens.dart';
import '../ui/kit.dart';
import 'local_database.dart';
import 'outbox.dart';
import 'outbox_handlers.dart';
import 'outbox_providers.dart';
import 'sync_providers.dart';

/// Where the "needs attention" screen is, in every app.
const attentionPath = '/attention';

/// Changes that kept failing (S3-MOB-24): the screen that lets a person see
/// them and deal with each - try again, discard, or (for one the school kept
/// its own way) dismiss.
///
/// The outbox never loops on a refusal. A 4xx fails the entry at once, and a
/// 5xx fails it after eight tries; either way it waits for a person, and so
/// does whatever was queued behind it for the same thing. Until this screen,
/// the only place those showed was beside the one row or bubble they belonged
/// to, so a change nobody went back to stayed stuck, unseen. Nothing here is
/// ever silently dropped: only the person's own tap deletes an entry.
class NeedsAttentionScreen extends ConsumerWidget {
  const NeedsAttentionScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final outbox = ref.watch(outboxProvider);
    final attention = ref.watch(outboxAttentionProvider);
    final offline = ref.watch(syncControllerProvider).offline;

    final Widget body;
    if (outbox == null) {
      // Signed out, or no database for this person: nothing of theirs to act on.
      body = StatePanel(
        state: ScreenState.noPermission,
        title: l.noPermissionTitle,
        message: l.attentionNoPermissionBody,
      );
    } else if (attention.hasError && !attention.hasValue) {
      body = StatePanel(
        state: ScreenState.error,
        title: l.attentionErrorTitle,
        message: l.attentionErrorBody,
        action: l.retry,
        onAction: () => ref.invalidate(outboxAttentionProvider),
      );
    } else if (!attention.hasValue) {
      // The same frames the rows will have: a heading, then cards.
      body = const Shimmer(
        key: Key('attention-loading'),
        child: CosStack(
          gap: CosSpace.loose,
          children: [
            SkeletonText(style: CosMobileType.title, strong: true),
            SkeletonList(rows: 3),
          ],
        ),
      );
    } else if (attention.requireValue.isEmpty) {
      body = StatePanel(
        state: ScreenState.empty,
        title: l.attentionEmptyTitle,
        message: l.attentionEmptyBody,
      );
    } else {
      body = _Entries(entries: attention.requireValue, outbox: outbox);
    }

    return Scaffold(
      appBar: CosAppBar(title: l.attentionTitle),
      body: ListView(
        key: const Key('attention'),
        padding: const EdgeInsets.only(
          top: CosSpace.base,
          bottom: CosSpace.section,
        ),
        children: [
          CosContent(
            child: CosStack(
              gap: CosSpace.loose,
              children: [
                if (offline && outbox != null)
                  InlineNotice(message: l.attentionOffline, offline: true),
                body,
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Entries extends ConsumerWidget {
  const _Entries({required this.entries, required this.outbox});

  final List<OutboxEntry> entries;
  final Outbox outbox;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final ids = {for (final e in entries) ?attendanceStudentOf(e)}.toList()
      ..sort();
    final names =
        ref.watch(attentionStudentNamesProvider(ids.join(','))).value ??
        const {};
    return CosStack(
      gap: CosSpace.loose,
      children: [
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              l.attentionHeadline(entries.length),
              style: context.style(CosMobileType.title),
            ),
            const SizedBox(height: 4),
            Text(
              l.attentionHeadlineSub,
              style: context.style(CosMobileType.caption, t.colorTextMuted),
            ),
          ],
        ),
        for (final e in entries)
          AttentionRow(
            key: ValueKey('attention-${e.id}'),
            entry: e,
            studentName: names[attendanceStudentOf(e)],
            onRetry: () async {
              await outbox.retry(e.id);
              await ref.read(syncControllerProvider.notifier).pushNow();
            },
            onDiscard: () => _discard(context, e),
            onDismiss: () => outbox.dismiss(e.id),
          ),
      ],
    );
  }

  Future<void> _discard(BuildContext context, OutboxEntry e) async {
    final l = AppLocalizations.of(context);
    final go = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        key: const Key('attention-discard-confirm'),
        title: Text(l.attentionDiscardTitle),
        content: Text(l.attentionDiscardBody),
        actions: [
          TextButton(
            key: const Key('attention-keep'),
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(l.attentionKeep),
          ),
          TextButton(
            key: const Key('attention-discard-yes'),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l.outboxDiscard),
          ),
        ],
      ),
    );
    if (go == true) await outbox.discard(e.id);
  }
}

/// One change that needs the person: what it was, why it is stuck, and what
/// can be done about it.
class AttentionRow extends StatelessWidget {
  const AttentionRow({
    super.key,
    required this.entry,
    required this.onRetry,
    required this.onDiscard,
    required this.onDismiss,
    this.studentName,
  });

  final OutboxEntry entry;
  final String? studentName;
  final VoidCallback onRetry;
  final VoidCallback onDiscard;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final conflict = entry.state == OutboxState.conflict;
    final why = attentionReason(l, entry);
    // Asking again where this login may not write is a refusal again.
    final canRetry = !conflict && !attentionForbidden(entry);
    final detail = attentionDetail(context, entry);
    return CosCard(
      kind: CosCardKind.tinted,
      tone: conflict ? CosTone.info : CosTone.attention,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            attentionTitle(l, entry, studentName),
            style: context.style(CosMobileType.subtitle),
          ),
          if (detail != null) ...[
            const SizedBox(height: 2),
            Text(
              detail,
              style: context.style(CosMobileType.caption, t.colorTextMuted),
            ),
          ],
          const SizedBox(height: CosSpace.tight),
          Text(why, style: context.style(CosMobileType.body)),
          const SizedBox(height: CosSpace.base),
          Wrap(
            spacing: CosSpace.tight,
            runSpacing: CosSpace.tight,
            children: [
              if (conflict)
                CosButton(
                  key: Key('attention-dismiss-${entry.id}'),
                  label: l.attentionDismiss,
                  size: CosButtonSize.small,
                  onPressed: onDismiss,
                )
              else ...[
                if (canRetry)
                  CosButton(
                    key: Key('attention-retry-${entry.id}'),
                    label: l.outboxTryAgain,
                    icon: Icons.refresh_rounded,
                    size: CosButtonSize.small,
                    onPressed: onRetry,
                  ),
                CosButton(
                  key: Key('attention-discard-${entry.id}'),
                  label: l.outboxDiscard,
                  icon: Icons.delete_outline_rounded,
                  variant: CosButtonVariant.secondary,
                  size: CosButtonSize.small,
                  onPressed: onDiscard,
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }
}

// -------------------------------------------------------------- the words

Map<String, Object?> _payloadOf(OutboxEntry e) {
  try {
    return (jsonDecode(e.payload) as Map).cast<String, Object?>();
  } on Object {
    return const {};
  }
}

/// The student an attendance entry is for, so the row can name them.
String? attendanceStudentOf(OutboxEntry e) =>
    e.kind == AttendanceMarkHandler.kindName ||
        e.kind == AttendanceRemarkClearHandler.kindName
    ? _payloadOf(e)['studentId'] as String?
    : null;

/// What the entry was, in a few words.
String attentionTitle(AppLocalizations l, OutboxEntry e, String? studentName) =>
    switch (e.kind) {
      AttendanceMarkHandler.kindName => l.attentionKindAttendance(
        studentName ?? l.attentionKindOther,
      ),
      AttendanceRemarkClearHandler.kindName => l.attentionKindRemark(
        studentName ?? l.attentionKindOther,
      ),
      ChatSendHandler.kindName => l.attentionKindChat,
      LearnProgressHandler.kindName => l.attentionKindProgress,
      HomeworkSubmitHandler.kindName => l.attentionKindHomeworkSubmit,
      HomeworkMarkHandler.kindName => l.attentionKindHomeworkMark,
      HomeworkCreateHandler.kindName => l.attentionKindHomeworkCreate,
      PracticeAttemptHandler.kindName => l.attentionKindPractice,
      CheckpointHandler.kindName => l.attentionKindCheckpoint,
      ExamMarksHandler.kindName => l.attentionKindExamMarks,
      _ => l.attentionKindOther,
    };

/// The line under the title: the day an attendance change was for, or the
/// start of a message. Never a whole payload.
String? attentionDetail(BuildContext context, OutboxEntry e) {
  final l = AppLocalizations.of(context);
  final p = _payloadOf(e);
  switch (e.kind) {
    case AttendanceMarkHandler.kindName:
      final date = _day(context, p['date'] as String?);
      if (date == null) return null;
      final state = switch (p['state']) {
        'present' => l.dayPresent,
        'absent' => l.dayAbsent,
        'late' => l.dayLate,
        _ => null,
      };
      return state == null
          ? l.attentionOnDate(date)
          : l.attentionAttendanceDetail(state, date);
    case AttendanceRemarkClearHandler.kindName:
      final date = _day(context, p['date'] as String?);
      return date == null ? null : l.attentionOnDate(date);
    case ChatSendHandler.kindName:
      final body = (p['body'] as String?)?.trim() ?? '';
      if (body.isEmpty) return null;
      return body.length <= 60 ? body : '${body.substring(0, 60)}…';
    case ExamMarksHandler.kindName:
      // The server's own sentence: "Marks for this paper are handed in".
      return ExamMarksHandler.sentenceOf(e.lastError);
  }
  return null;
}

String? _day(BuildContext context, String? iso) {
  final d = iso == null ? null : DateTime.tryParse(iso);
  if (d == null) return null;
  return DateFormat.MMMd(Localizations.localeOf(context).toString()).format(d);
}

/// Why it is stuck, from what the outbox recorded ("forbidden (403)",
/// "server (500)", "outranked").
String attentionReason(AppLocalizations l, OutboxEntry e) {
  if (e.state == OutboxState.conflict) return l.attentionWhyOutranked;
  final error = e.lastError ?? '';
  if (error.startsWith('forbidden')) return l.attentionWhyForbidden;
  if (error.startsWith('rejected') || error.startsWith('badRequest')) {
    return l.attentionWhyRejected;
  }
  if (error.startsWith('server') || error.startsWith('throttled')) {
    return l.attentionWhyServer;
  }
  return l.attentionWhyOther;
}

/// A refusal for want of permission: trying again cannot help.
bool attentionForbidden(OutboxEntry e) =>
    (e.lastError ?? '').startsWith('forbidden');

/// The names of the students the stuck attendance entries are for, by id.
/// [ids] is the sorted, comma-joined set, so the family key is stable.
final attentionStudentNamesProvider = StreamProvider.autoDispose
    .family<Map<String, String>, String>((ref, ids) {
      final db = ref.watch(localDatabaseProvider);
      if (db == null || ids.isEmpty) return Stream.value(const {});
      final wanted = ids.split(',');
      return (db.select(db.students)
            ..where((s) => s.id.isIn(wanted))
            ..orderBy([(s) => OrderingTerm(expression: s.fullName)]))
          .watch()
          .map((rows) => {for (final s in rows) s.id: s.fullName});
    });

// ------------------------------------------------------------- the banner

/// Whether anything is stuck. A home adds the banner to its list only when
/// this is true: a banner that is present and empty would still take a gap
/// in the list, and every home would shift for a phone with nothing wrong.
bool hasStuckChanges(WidgetRef ref) =>
    (ref.watch(outboxSummaryProvider).value?.needsAttention ?? 0) > 0;

/// "2 changes need you · Review": over a home's cards when something is
/// stuck, and nothing at all when nothing is.
class NeedsAttentionBanner extends ConsumerWidget {
  const NeedsAttentionBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final count = ref.watch(outboxSummaryProvider).value?.needsAttention ?? 0;
    if (count == 0) return const SizedBox.shrink();
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return CosCard(
      key: const Key('attention-banner'),
      kind: CosCardKind.tinted,
      tone: CosTone.attention,
      onTap: () => context.push(attentionPath),
      semanticLabel: '${l.attentionBanner(count)}. ${l.attentionBannerAction}',
      child: Row(
        children: [
          Icon(
            Icons.sync_problem_rounded,
            color: CosTone.attention.ink(t),
            size: 24,
          ),
          const SizedBox(width: CosSpace.base),
          Expanded(
            child: Text(
              l.attentionBanner(count),
              style: context.style(
                CosMobileType.subtitle,
                CosTone.attention.ink(t),
              ),
            ),
          ),
          Text(
            l.attentionBannerAction,
            style: context.style(CosMobileType.label, CosTone.attention.ink(t)),
          ),
          Icon(Icons.chevron_right_rounded, color: CosTone.attention.ink(t)),
        ],
      ),
    );
  }
}
