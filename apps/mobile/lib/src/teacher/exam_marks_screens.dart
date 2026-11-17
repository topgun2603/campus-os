import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import '../parent/parent_parts.dart' show StaleBanner;
import 'exam_marks.dart';
import 'teacher_widgets.dart';

/// Exam marks in the teacher app (S4-MOB-40, owner 2026-11-17: "we should
/// give the option to the teacher to enter the marks"): the papers this
/// teacher marks, and one paper's sheet to type marks into.
const markingPath = '/teacher/marks';
String markEntryPath(String paperId) => '$markingPath/$paperId';

/// A paper's state, as a pill: open, not open yet, handed in, signed off,
/// published.
StatusPill sheetPill(AppLocalizations l, SheetStatus status, bool open) {
  final (label, tone) = switch (status) {
    SheetStatus.entering when open => (l.examMarksStatusOpen, CosTone.accent),
    SheetStatus.entering => (l.examMarksStatusNotOpen, CosTone.neutral),
    SheetStatus.submitted => (l.examMarksStatusSubmitted, CosTone.info),
    SheetStatus.signedOff => (l.examMarksStatusSignedOff, CosTone.info),
    SheetStatus.published => (l.examMarksStatusPublished, CosTone.positive),
  };
  return StatusPill(label: label, tone: tone);
}

/// Why a sheet cannot be changed, or null when it can.
String? lockedReason(AppLocalizations l, SheetStatus status, bool open) =>
    switch (status) {
      SheetStatus.entering when open => null,
      SheetStatus.entering => l.examMarksLockedNotOpen,
      SheetStatus.submitted ||
      SheetStatus.signedOff => l.examMarksLockedSubmitted,
      SheetStatus.published => l.examMarksLockedPublished,
    };

/// Today's card: the papers waiting for this teacher's marks.
class ExamMarksCard extends StatelessWidget {
  const ExamMarksCard({super.key, required this.papers});

  final List<MarkingPaper> papers;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final waiting = papers.where((p) => p.waiting).toList();
    final left = waiting.fold<int>(0, (n, p) => n + (p.children - p.entered));
    return InsightCard(
      key: const Key('insight-exam-marks'),
      label: l.examMarksCardLabel,
      icon: Icons.grading_rounded,
      hue: CosHue.exams,
      sentence: waiting.isEmpty
          ? l.examMarksAllIn
          : l.examMarksWaiting(waiting.length),
      support: waiting.isEmpty ? null : l.examMarksChildrenLeft(left),
      action: l.examMarksOpen,
      onTap: () => context.push(markingPath),
    );
  }
}

/// The papers this teacher marks, grouped by exam in the API's order (open
/// first, then the latest sitting).
///
/// Five states: the skeleton while asking; empty when nothing is set; the
/// phone's copy with its age when offline (or the offline panel when nothing
/// was kept); the error panel; and no-permission (no marks access).
class MarkingListScreen extends ConsumerWidget {
  const MarkingListScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(myMarkingProvider);
    final notifier = ref.read(myMarkingProvider.notifier);

    final List<Widget> content;
    final fetched = state.value;
    if (fetched == null) {
      content = [
        if (state.error case final ParentFailure failure)
          failurePanel(
            context,
            failure,
            forbidden: l.examMarksNotShared,
            onRetry: notifier.refresh,
          )
        else if (state.hasError)
          failurePanel(
            context,
            const ParentFailure(ParentFailureKind.server),
            onRetry: notifier.refresh,
          )
        else
          const Shimmer(
            key: Key('state-loading'),
            child: CosStack(
              gap: CosSpace.loose,
              children: [SkeletonList(rows: 3), SkeletonList(rows: 2)],
            ),
          ),
      ];
    } else if (fetched.value.isEmpty) {
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        StatePanel(
          state: ScreenState.empty,
          title: l.examMarksNoneTitle,
          message: l.examMarksNoneBody,
        ),
      ];
    } else {
      final byExam = <String, List<MarkingPaper>>{};
      for (final p in fetched.value) {
        (byExam[p.examId] ??= []).add(p);
      }
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        for (final papers in byExam.values) ...[
          CosSectionHeader(title: papers.first.examName),
          CosCard(
            padding: EdgeInsets.zero,
            child: CosListGroup(
              children: [for (final p in papers) _PaperRow(paper: p)],
            ),
          ),
        ],
      ];
    }

    return Scaffold(
      appBar: CosAppBar(title: l.examMarksTitle),
      body: RefreshIndicator(
        onRefresh: notifier.refresh,
        child: ListView(
          key: const Key('marking-list'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.only(
            top: CosSpace.loose,
            bottom: CosSpace.section + MediaQuery.viewPaddingOf(context).bottom,
          ),
          children: [
            CosContent(
              child: CosStack(gap: CosSpace.base, children: content),
            ),
          ],
        ),
      ),
    );
  }
}

class _PaperRow extends StatelessWidget {
  const _PaperRow({required this.paper});

  final MarkingPaper paper;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = paper;
    return CosListRow(
      key: ValueKey('paper-${p.paperId}'),
      leading: ModuleMark(
        icon: Icons.grading_rounded,
        hue: CosHue.exams,
        size: 40,
      ),
      title: '${p.subjectName} · ${p.classLabel}',
      subtitle: [
        if (p.sitsOn != null) l.examMarksSitsOn(shortDay(context, p.sitsOn!)),
        l.examMarksProgress(p.entered, p.children),
        l.examMarksOutOf(markText(p.totalMarks)),
      ].join(' · '),
      trailing: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 112),
        child: sheetPill(l, p.status, p.open),
      ),
      onTap: () => context.push(markEntryPath(p.paperId)),
    );
  }
}

/// One paper's marks: a row per child, a box for the mark, Absent beside it.
///
/// Save sends the changed rows the teacher may write, in one request. With no
/// signal - or while an earlier save of this paper still waits on the phone -
/// the save goes to the outbox instead and is said to be waiting; the row
/// shows it until the school has it. A refusal is shown in the API's words.
class MarkEntryScreen extends ConsumerStatefulWidget {
  const MarkEntryScreen({super.key, required this.paperId});

  final String paperId;

  @override
  ConsumerState<MarkEntryScreen> createState() => _MarkEntryScreenState();
}

class _MarkEntryScreenState extends ConsumerState<MarkEntryScreen> {
  /// What the teacher has typed, by child; only rows they touched.
  final _edits = <String, MarkDraft>{};

  /// Bumped to start a row's box afresh (Absent clears it).
  final _gen = <String, int>{};
  final _focus = <String, FocusNode>{};
  String? _section;
  bool _busy = false;

  /// The last save's refusal or failure, in words.
  String? _notice;

  @override
  void dispose() {
    for (final f in _focus.values) {
      f.dispose();
    }
    super.dispose();
  }

  FocusNode _node(String id) => _focus[id] ??= FocusNode();

  void _edit(String id, MarkDraft draft) => setState(() {
    _edits[id] = draft;
    _notice = null;
  });

  Future<void> _save(
    MarkSheet sheet,
    DraftPlan plan,
    bool queuedAlready,
  ) async {
    final l = AppLocalizations.of(context);
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _notice = null;
    });
    final outbox = ref.read(outboxProvider);
    final n = plan.entries.length;

    Future<void> queue() async {
      await outbox!.queueExamMarks(
        paperId: widget.paperId,
        entries: plan.entries,
      );
      if (!mounted) return;
      setState(_edits.clear);
      showAisToast(context, l.examMarksQueued(n), icon: Icons.schedule_rounded);
    }

    try {
      // An earlier save still waits on this phone: this one goes behind it,
      // never ahead, so an older mark cannot land over a newer one.
      if (queuedAlready && outbox != null) {
        await queue();
        return;
      }
      final body = await ref
          .read(examMarksGatewayProvider)
          .enter(widget.paperId, plan.entries);
      final sheetNotifier = ref.read(
        markSheetProvider(widget.paperId).notifier,
      );
      if (body == null) {
        await sheetNotifier.refresh();
      } else {
        await sheetNotifier.replace(body);
      }
      ref.invalidate(myMarkingProvider);
      if (!mounted) return;
      setState(_edits.clear);
      unawaited(HapticFeedback.mediumImpact());
      showAisToast(context, l.examMarksSaved(n), icon: Icons.check_rounded);
    } on ParentFailure catch (error) {
      final failure = MarksFailure.of(error);
      if (failure.offline && outbox != null) {
        await queue();
        return;
      }
      if (!mounted) return;
      final refused = switch (failure.kind) {
        ParentFailureKind.forbidden ||
        ParentFailureKind.notFound ||
        ParentFailureKind.alreadyPaid ||
        ParentFailureKind.notPayable => true,
        _ => false,
      };
      setState(() {
        _notice = !refused
            ? l.examMarksSaveFailed
            : failure.sentence == null
            ? l.examMarksRefusedNoReason
            : l.examMarksRefused(failure.sentence!);
      });
      // Handed in or published since it was opened: show it as it stands.
      if (failure.locked) {
        unawaited(
          ref.read(markSheetProvider(widget.paperId).notifier).refresh(),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<bool> _leave(int changes) async {
    final l = AppLocalizations.of(context);
    final go = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        key: const Key('marks-leave'),
        title: Text(l.examMarksLeaveTitle),
        content: Text(l.examMarksLeaveBody(changes)),
        actions: [
          TextButton(
            key: const Key('marks-stay'),
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(l.examMarksStay),
          ),
          TextButton(
            key: const Key('marks-leave-anyway'),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l.examMarksLeave),
          ),
        ],
      ),
    );
    return go == true;
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final paperId = widget.paperId;
    final state = ref.watch(markSheetProvider(paperId));
    final notifier = ref.read(markSheetProvider(paperId).notifier);
    final queuedAsync = ref.watch(queuedExamMarksProvider(paperId));
    final queued = queuedAsync.value ?? const <OutboxEntry>[];
    final paper = ref
        .watch(myMarkingProvider)
        .value
        ?.value
        .where((p) => p.paperId == paperId)
        .firstOrNull;

    // What waited on the phone has gone: the sheet is the server's again.
    ref.listen(queuedExamMarksProvider(paperId), (prev, next) {
      final was = prev?.value?.isNotEmpty ?? false;
      final now = next.value ?? const <OutboxEntry>[];
      if (was && now.isEmpty) {
        unawaited(notifier.refresh());
        ref.invalidate(myMarkingProvider);
      }
    });

    final title = paper == null
        ? l.examMarksTitle
        : '${paper.subjectName} · ${paper.classLabel}';
    final subtitle = paper?.examName;

    final fetched = state.value;
    final List<Widget> content;
    Widget? bottom;
    var changes = 0;
    if (fetched == null) {
      content = [
        if (state.error case final ParentFailure failure)
          failurePanel(
            context,
            failure,
            forbidden: l.examMarksNotShared,
            onRetry: notifier.refresh,
          )
        else if (state.hasError)
          failurePanel(
            context,
            const ParentFailure(ParentFailureKind.server),
            onRetry: notifier.refresh,
          )
        else
          const Shimmer(
            key: Key('state-loading'),
            child: CosStack(
              gap: CosSpace.loose,
              children: [
                SkeletonInsightCard(visual: false),
                SkeletonList(rows: 5),
              ],
            ),
          ),
      ];
    } else {
      final sheet = fetched.value;
      final base = baseDrafts(sheet, queued);
      final plan = planOf(sheet, base, _edits);
      changes = plan.changes;
      final queuedIds = {
        for (final e in queued)
          for (final i in ExamMarksHandler.entriesOf(e)) i.studentId,
      };
      final failed = queued
          .where((e) => e.state == OutboxState.failed)
          .firstOrNull;
      final sectionIds = <String>{
        for (final r in sheet.rows) ?r.sectionId,
      }.toList();
      final section = sectionIds.contains(_section) ? _section : null;
      final rows = [
        for (final r in sheet.rows)
          if (section == null || r.sectionId == section) r,
      ];
      final locked = lockedReason(l, sheet.status, sheet.open);
      final editable = sheet.editable;
      final order = [
        for (final r in rows)
          if (editable &&
              r.writable &&
              !(_edits[r.studentId] ?? base[r.studentId]!).absent)
            r.studentId,
      ];

      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        _SheetHead(sheet: sheet, paper: paper),
        if (locked != null)
          InlineNotice(
            key: const Key('marks-locked'),
            message: locked,
            tone: CosTone.info,
          ),
        if (failed != null)
          _FailedNotice(entry: failed)
        else if (queued.isNotEmpty)
          InlineNotice(
            key: const Key('marks-waiting'),
            message: l.examMarksWaitingSend(queuedIds.length),
            offline: true,
          ),
        if (_notice != null)
          InlineNotice(key: const Key('marks-notice'), message: _notice!),
        if (sectionIds.length > 1)
          Wrap(
            spacing: CosSpace.tight,
            children: [
              CosChoiceChip(
                key: const Key('marks-section-all'),
                label: l.examMarksAllSections,
                selected: section == null,
                onTap: () => setState(() => _section = null),
              ),
              for (final id in sectionIds)
                CosChoiceChip(
                  key: Key('marks-section-$id'),
                  label: paper?.sectionName(id) ?? id,
                  selected: section == id,
                  onTap: () => setState(() => _section = id),
                ),
            ],
          ),
        if (rows.isEmpty)
          StatePanel(
            state: ScreenState.empty,
            title: l.examMarksNoRows,
            compact: true,
          )
        else
          CosCard(
            padding: EdgeInsets.zero,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (var i = 0; i < rows.length; i++) ...[
                  if (i > 0)
                    Divider(
                      height: 1,
                      color: context.tokens.colorBorderHairline,
                    ),
                  _MarkRowTile(
                    row: rows[i],
                    paper: paper,
                    total: sheet.totalMarks,
                    editable: editable && rows[i].writable,
                    showNotYours: editable && !rows[i].writable,
                    draft:
                        _edits[rows[i].studentId] ?? base[rows[i].studentId]!,
                    edited:
                        _edits.containsKey(rows[i].studentId) &&
                        !_edits[rows[i].studentId]!.same(
                          base[rows[i].studentId]!,
                        ),
                    queued:
                        queuedIds.contains(rows[i].studentId) &&
                        !_edits.containsKey(rows[i].studentId),
                    error: plan.invalid.contains(rows[i].studentId)
                        ? switch (typedMark(
                            _edits[rows[i].studentId]!.text,
                            sheet.totalMarks,
                          )) {
                            MarkTyped.over => l.examMarksOverMax(
                              markText(sheet.totalMarks),
                            ),
                            _ => l.examMarksNotNumber,
                          }
                        : plan.incomplete.contains(rows[i].studentId)
                        ? l.examMarksIncomplete
                        : null,
                    fieldKey: ValueKey(
                      'field-${rows[i].studentId}-${_gen[rows[i].studentId] ?? 0}-${base[rows[i].studentId]!.text}-${base[rows[i].studentId]!.absent}',
                    ),
                    focus: _node(rows[i].studentId),
                    last: order.lastOrNull == rows[i].studentId,
                    onNext: () {
                      final at = order.indexOf(rows[i].studentId);
                      if (at >= 0 && at + 1 < order.length) {
                        _node(order[at + 1]).requestFocus();
                      } else {
                        FocusScope.of(context).unfocus();
                      }
                    },
                    onChanged: (text) => _edit(
                      rows[i].studentId,
                      (_edits[rows[i].studentId] ?? base[rows[i].studentId]!)
                          .copyWith(text: text),
                    ),
                    onAbsent: () {
                      final was =
                          _edits[rows[i].studentId] ?? base[rows[i].studentId]!;
                      _gen[rows[i].studentId] =
                          (_gen[rows[i].studentId] ?? 0) + 1;
                      _edit(
                        rows[i].studentId,
                        was.absent
                            ? const MarkDraft(text: '', absent: false)
                            : const MarkDraft(text: '', absent: true),
                      );
                    },
                  ),
                ],
              ],
            ),
          ),
      ];
      if (editable) {
        bottom = _SaveBar(
          changes: plan.changes,
          busy: _busy,
          onSave: plan.canSave
              ? () => _save(sheet, plan, queued.isNotEmpty)
              : null,
        );
      }
    }

    return PopScope(
      canPop: changes == 0,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        if (await _leave(changes) && context.mounted) {
          setState(_edits.clear);
          Navigator.of(context).pop();
        }
      },
      child: Scaffold(
        appBar: CosAppBar(title: title, subtitle: subtitle),
        body: Column(
          children: [
            Expanded(
              child: RefreshIndicator(
                onRefresh: notifier.refresh,
                child: ListView(
                  key: const Key('mark-entry'),
                  physics: const AlwaysScrollableScrollPhysics(),
                  keyboardDismissBehavior:
                      ScrollViewKeyboardDismissBehavior.manual,
                  padding: EdgeInsets.only(
                    top: CosSpace.loose,
                    bottom:
                        CosSpace.section +
                        (bottom == null
                            ? MediaQuery.viewPaddingOf(context).bottom
                            : 0),
                  ),
                  children: [
                    CosContent(
                      child: CosStack(gap: CosSpace.base, children: content),
                    ),
                  ],
                ),
              ),
            ),
            ?bottom,
          ],
        ),
      ),
    );
  }
}

/// The paper's line above the rows: out of what, how many are in, its state.
class _SheetHead extends StatelessWidget {
  const _SheetHead({required this.sheet, required this.paper});

  final MarkSheet sheet;
  final MarkingPaper? paper;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final entered = sheet.rows.where((r) => r.entered || r.absent).length;
    final sits = paper?.sitsOn;
    return Row(
      children: [
        Expanded(
          child: Text(
            [
              l.examMarksOutOf(markText(sheet.totalMarks)),
              l.examMarksProgress(entered, sheet.rows.length),
              if (sits != null) l.examMarksSitsOn(shortDay(context, sits)),
            ].join(' · '),
            style: context.style(CosMobileType.caption, t.colorTextMuted),
          ),
        ),
        const SizedBox(width: CosSpace.tight),
        sheetPill(l, sheet.status, sheet.open),
      ],
    );
  }
}

/// A save the school refused after it left the phone: the API's sentence,
/// and the two ways out - try again, or throw it away.
class _FailedNotice extends ConsumerWidget {
  const _FailedNotice({required this.entry});

  final OutboxEntry entry;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final why = ExamMarksHandler.sentenceOf(entry.lastError);
    final outbox = ref.watch(outboxProvider);
    return CosStack(
      gap: CosSpace.tight,
      children: [
        InlineNotice(
          key: const Key('marks-failed'),
          message: why == null
              ? l.examMarksRefusedNoReason
              : l.examMarksRefused(why),
        ),
        Wrap(
          spacing: CosSpace.tight,
          children: [
            CosButton(
              key: const Key('marks-failed-retry'),
              label: l.retry,
              size: CosButtonSize.small,
              variant: CosButtonVariant.secondary,
              icon: Icons.refresh_rounded,
              onPressed: outbox == null
                  ? null
                  : () async {
                      await outbox.retry(entry.id);
                      unawaited(outbox.flush());
                    },
            ),
            CosButton(
              key: const Key('marks-failed-discard'),
              label: l.examMarksDiscard,
              size: CosButtonSize.small,
              variant: CosButtonVariant.secondary,
              icon: Icons.delete_outline_rounded,
              onPressed: outbox == null ? null : () => outbox.discard(entry.id),
            ),
          ],
        ),
      ],
    );
  }
}

class _MarkRowTile extends StatelessWidget {
  const _MarkRowTile({
    required this.row,
    required this.paper,
    required this.total,
    required this.editable,
    required this.showNotYours,
    required this.draft,
    required this.edited,
    required this.queued,
    required this.error,
    required this.fieldKey,
    required this.focus,
    required this.last,
    required this.onNext,
    required this.onChanged,
    required this.onAbsent,
  });

  final SheetRow row;
  final MarkingPaper? paper;
  final num total;
  final bool editable;
  final bool showNotYours;
  final MarkDraft draft;
  final bool edited;
  final bool queued;
  final String? error;
  final Key fieldKey;
  final FocusNode focus;
  final bool last;
  final VoidCallback onNext;
  final ValueChanged<String> onChanged;
  final VoidCallback onAbsent;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final section = paper?.sectionName(row.sectionId);
    final sub = [
      l.examMarksAdmission(row.admissionNo),
      ?section,
      if (!editable && row.grade != null) row.grade!,
      if (showNotYours) l.examMarksRowNotYours,
    ].join(' · ');

    final Widget mark;
    if (editable) {
      mark = SizedBox(
        key: Key('mark-field-${row.studentId}'),
        width: 96,
        child: TextFormField(
          key: fieldKey,
          initialValue: draft.absent ? '' : draft.text,
          focusNode: focus,
          enabled: !draft.absent,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          inputFormatters: [
            FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
            LengthLimitingTextInputFormatter(7),
          ],
          textInputAction: last ? TextInputAction.done : TextInputAction.next,
          textAlign: TextAlign.end,
          style: context
              .style(CosMobileType.subtitle)
              .copyWith(fontFeatures: tabularFigures),
          decoration: InputDecoration(
            isDense: true,
            hintText: draft.absent ? '—' : null,
            suffixText: '/${markText(total)}',
            errorText: null,
          ),
          onChanged: onChanged,
          onFieldSubmitted: (_) => onNext(),
        ),
      );
    } else {
      mark = Text(
        draft.absent
            ? l.examMarksAbsent
            : draft.text.isEmpty
            ? '—'
            : '${draft.text}/${markText(total)}',
        key: Key('mark-read-${row.studentId}'),
        style: context
            .style(
              CosMobileType.subtitle,
              draft.absent ? t.colorTextMuted : null,
            )
            .copyWith(fontFeatures: tabularFigures),
      );
    }

    return Semantics(
      container: true,
      label: l.examMarksFieldLabel(row.studentName),
      child: Padding(
        key: ValueKey('mark-row-${row.studentId}'),
        padding: const EdgeInsets.symmetric(
          horizontal: CosMobileLayout.cardPadding,
          vertical: CosSpace.tight + 2,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        row.studentName,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: context
                            .style(CosMobileType.body)
                            .copyWith(fontWeight: CosWeight.semibold),
                      ),
                      Text(
                        sub,
                        style: context.style(
                          CosMobileType.caption,
                          t.colorTextMuted,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: CosSpace.tight),
                mark,
              ],
            ),
            if (editable || queued || edited)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Wrap(
                  spacing: CosSpace.tight,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (editable)
                      Semantics(
                        label: l.examMarksAbsentLabel(row.studentName),
                        child: CosChoiceChip(
                          key: Key('absent-${row.studentId}'),
                          label: l.examMarksAbsent,
                          selected: draft.absent,
                          onTap: onAbsent,
                        ),
                      ),
                    if (edited)
                      StatusPill(
                        key: Key('unsaved-${row.studentId}'),
                        label: l.examMarksUnsavedShort,
                        tone: CosTone.attention,
                      ),
                    if (queued) const QueuedMarker(),
                  ],
                ),
              ),
            if (error != null)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  error!,
                  key: Key('mark-error-${row.studentId}'),
                  style: context.style(CosMobileType.caption, t.stateErrorInk),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// The foot of the sheet: how many changes are not saved, and Save.
class _SaveBar extends StatelessWidget {
  const _SaveBar({
    required this.changes,
    required this.busy,
    required this.onSave,
  });

  final int changes;
  final bool busy;
  final VoidCallback? onSave;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: t.colorSurfaceCard,
        border: Border(top: BorderSide(color: t.colorBorderHairline)),
      ),
      child: SafeArea(
        top: false,
        child: CosContent(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: CosSpace.base),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    l.examMarksUnsaved(changes),
                    key: const Key('marks-unsaved'),
                    style: context.style(
                      CosMobileType.label,
                      changes == 0 ? t.colorTextMuted : null,
                    ),
                  ),
                ),
                const SizedBox(width: CosSpace.base),
                CosButton(
                  key: const Key('marks-save'),
                  label: l.examMarksSave,
                  icon: Icons.save_rounded,
                  busy: busy,
                  onPressed: onSave,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The router's entries for marks, in the teacher's table.
final List<RouteBase> examMarksRoutes = [
  GoRoute(
    path: markingPath,
    builder: (context, state) => const MarkingListScreen(),
  ),
  GoRoute(
    path: '$markingPath/:paperId',
    builder: (context, state) =>
        MarkEntryScreen(paperId: state.pathParameters['paperId']!),
  ),
];
