import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'register_controller.dart';
import 'teacher_data.dart';
import 'teacher_widgets.dart';
import '../home/school_drawer.dart';

/// Which register the Attendance tab shows. Outlives the tab, so Today's
/// "Take 8-B's register" can open it at that section.
class RegisterSelection {
  const RegisterSelection({this.sectionId, this.date});

  /// Null: the first of the teacher's sections.
  final String? sectionId;

  /// Null: today.
  final String? date;
}

final registerSelectionProvider =
    NotifierProvider<RegisterSelectionController, RegisterSelection>(
      RegisterSelectionController.new,
    );

class RegisterSelectionController extends Notifier<RegisterSelection> {
  @override
  RegisterSelection build() => const RegisterSelection();

  void section(String id) =>
      state = RegisterSelection(sectionId: id, date: state.date);

  void date(String? day) =>
      state = RegisterSelection(sectionId: state.sectionId, date: day);

  /// Today's register for [sectionId] - what Today's cards open.
  void open(String sectionId) =>
      state = RegisterSelection(sectionId: sectionId);
}

/// The Attendance tab: one section's register for one day, marked in under
/// half a minute.
///
/// Everybody starts present, so a teacher taps only the children who are not
/// in the room (tap again to undo), swipes right for late and left for a
/// remark, and submits once. The submit goes to the outbox (S3-MOB-04) and
/// returns at once: the register is taken whether or not there is a signal,
/// and the rows say "will send when online" until it has gone.
///
/// The roster and the marks are the phone's mirror of the change feed, so
/// the tab opens without a network onto what the server last said - a
/// register taken earlier opens as taken, a bus boarding as the bus's mark.
class AttendanceTab extends ConsumerWidget {
  const AttendanceTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final sections = ref.watch(teacherSectionsProvider);
    final list = sections.value ?? const <TeacherSection>[];
    final status = watchMirror(ref, registerFeeds, hasRows: list.isNotEmpty);
    final today = ref.watch(teacherTodayProvider);
    final selection = ref.watch(registerSelectionProvider);
    final date = selection.date ?? today;

    Widget page(List<Widget> children, {Widget? bottom, bool days = false}) =>
        CosTabPage(
          header: CosPageHeader(
            // A top bar in the app's colour (owner, 2026-11-19).
            bar: true,
            leading: const DrawerMenuButton(),

            title: l.teacherAttendanceTitle,
            subtitle: _dayWord(context, date, today),
            actions: [if (days) _DayArrows(date: date, today: today)],
          ),
          body: Column(
            children: [
              Expanded(
                child: ListView(
                  key: const Key('attendance-scroll'),
                  padding: EdgeInsets.zero,
                  children: [
                    CosContent(
                      child: Padding(
                        padding: const EdgeInsets.only(
                          bottom: CosSpace.section,
                        ),
                        child: CosStack(children: children),
                      ),
                    ),
                  ],
                ),
              ),
              ?bottom,
            ],
          ),
        );

    final gate = mirrorState(
      context,
      ref,
      status,
      loading: const RosterSkeleton(),
    );
    if (sections.isLoading && list.isEmpty) {
      return page(const [RosterSkeleton()]);
    }
    if (sections.hasError && list.isEmpty) {
      return page([
        StatePanel(
          state: ScreenState.error,
          title: l.teacherErrorTitle,
          message: l.teacherErrorBody,
          action: l.retry,
          onAction: () => ref.invalidate(teacherSectionsProvider),
        ),
      ]);
    }
    if (gate != null) return page([gate]);
    if (list.isEmpty) {
      return page([
        StatePanel(
          state: ScreenState.empty,
          title: l.teacherNoSectionsTitle,
          message: l.teacherNoSectionsBody,
        ),
      ]);
    }

    final section =
        list.where((s) => s.id == selection.sectionId).firstOrNull ??
        list.first;
    final key = (sectionId: section.id, date: date, periodId: null);
    final view = ref.watch(registerProvider(key));
    final draft = ref.watch(registerDraftProvider(key));
    final controller = ref.read(registerDraftProvider(key).notifier);

    final rows = <Widget>[
      TeacherOfflineBanner(status: status, queued: view.value?.waiting ?? 0),
      if (list.length > 1) _SectionChips(sections: list, selected: section.id),
      if (date != today)
        InlineNotice(
          message: l.teacherPastDayNotice(longDay(context, date)),
          tone: CosTone.info,
        ),
    ];

    return switch (view) {
      AsyncData(:final value) when value.lines.isEmpty => page([
        ...rows,
        StatePanel(
          state: ScreenState.empty,
          title: l.teacherEmptySectionTitle(section.label),
          message: l.teacherEmptySectionBody,
        ),
      ], days: true),
      AsyncData(:final value) => page(
        [
          ...rows,
          if (draft.submitted != null)
            _Confirmation(
              section: section,
              done: draft.submitted!,
              waiting: value.waiting,
            )
          else
            _Summary(view: value, draft: draft),
          _BulkActions(
            onAllPresent: () =>
                controller.markAll(value.lines, MarkState.present),
            onAllAbsent: () =>
                controller.markAll(value.lines, MarkState.absent),
            onUndo: draft.dirty ? controller.discardChanges : null,
          ),
          _Roster(view: value, draft: draft, registerKey: key),
        ],
        bottom: _SubmitBar(view: value, draft: draft, registerKey: key),
        days: true,
      ),
      AsyncError() => page([
        ...rows,
        StatePanel(
          state: ScreenState.error,
          title: l.teacherErrorTitle,
          message: l.teacherErrorBody,
          action: l.retry,
          onAction: () => ref.invalidate(registerProvider(key)),
        ),
      ]),
      _ => page([...rows, const RosterSkeleton()], days: true),
    };
  }
}

class _SectionChips extends ConsumerWidget {
  const _SectionChips({required this.sections, required this.selected});

  final List<TeacherSection> sections;
  final String selected;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    return Semantics(
      label: l.teacherChooseSection,
      container: true,
      child: Wrap(
        spacing: CosSpace.tight,
        children: [
          for (final s in sections)
            CosChoiceChip(
              key: Key('section-${s.id}'),
              label: s.label,
              selected: s.id == selected,
              onTap: () =>
                  ref.read(registerSelectionProvider.notifier).section(s.id),
            ),
        ],
      ),
    );
  }
}

/// "Today · Thursday, 22 October".
String _dayWord(BuildContext context, String date, String today) {
  final l = AppLocalizations.of(context);
  final yesterday = dayOf(parseDay(today).subtract(const Duration(days: 1)));
  final long = longDay(context, date);
  return date == today
      ? '${l.teacherDateToday} · $long'
      : date == yesterday
      ? '${l.teacherDateYesterday} · $long'
      : long;
}

/// A day back and a day forward, beside the register's title. Never past
/// today: a register is for a day that has happened.
class _DayArrows extends ConsumerWidget {
  const _DayArrows({required this.date, required this.today});

  final String date;
  final String today;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final day = parseDay(date);
    void go(int by) {
      final next = dayOf(DateTime(day.year, day.month, day.day + by));
      ref
          .read(registerSelectionProvider.notifier)
          .date(next == today ? null : next);
    }

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        CosIconButton(
          key: const Key('day-previous'),
          icon: Icons.chevron_left_rounded,
          tooltip: l.teacherPreviousDay,
          onInk: true,
          onPressed: () => go(-1),
        ),
        CosIconButton(
          key: const Key('day-next'),
          icon: Icons.chevron_right_rounded,
          tooltip: l.teacherNextDay,
          onInk: true,
          onPressed: date.compareTo(today) < 0 ? () => go(1) : null,
        ),
      ],
    );
  }
}

/// The register at a glance: who is in, who is not, and where it stands.
class _Summary extends StatelessWidget {
  const _Summary({required this.view, required this.draft});

  final RegisterView view;
  final RegisterDraft draft;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    var present = 0, absent = 0, late = 0;
    for (final line in view.lines) {
      switch (effectiveState(line, draft.changes[line.student.id])) {
        case MarkState.present:
          present++;
        case MarkState.absent:
          absent++;
        case MarkState.late:
          late++;
      }
    }
    final marked = view.lines.where((x) => x.recorded != null).length;
    final saved = view.savedAt;
    final status = view.taken && !draft.dirty
        ? (saved == null
              ? l.teacherRegisterTaken
              : l.teacherRegisterTakenAt(clockTime(context, saved)))
        : view.started
        ? l.teacherRegisterPartial(marked, view.size)
        : l.teacherRegisterNew;

    Widget count(String key, int n, String label, CosTone tone) => Expanded(
      child: Column(
        key: Key(key),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '$n',
            style: CosMobileType.metric.copyWith(
              color: n == 0 ? t.colorTextMuted : tone.mark(t),
              fontFeatures: tabularFigures,
            ),
          ),
          Text(
            label,
            style: context.style(CosMobileType.caption, t.colorTextMuted),
          ),
        ],
      ),
    );

    return CosCard(
      child: Semantics(
        container: true,
        label: l.teacherSummarySemantics(present, absent, late, view.size),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ExcludeSemantics(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  count(
                    'count-present',
                    present,
                    l.dayPresent,
                    CosTone.positive,
                  ),
                  count('count-absent', absent, l.dayAbsent, CosTone.alert),
                  count('count-late', late, l.dayLate, CosTone.attention),
                  Text(
                    l.teacherOfTotal(view.size),
                    style: context.style(
                      CosMobileType.caption,
                      t.colorTextMuted,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: CosSpace.base),
            SegmentBar(
              semanticLabel: l.teacherSummarySemantics(
                present,
                absent,
                late,
                view.size,
              ),
              segments: [
                (value: present.toDouble(), tone: CosTone.positive),
                (value: late.toDouble(), tone: CosTone.attention),
                (value: absent.toDouble(), tone: CosTone.alert),
              ],
            ),
            const SizedBox(height: CosSpace.base),
            Text(
              status,
              key: const Key('register-status'),
              style: context.style(CosMobileType.caption, t.colorTextMuted),
            ),
            if (view.waiting > 0) ...[
              const SizedBox(height: 4),
              QueuedMarker(label: l.teacherMarksWaiting(view.waiting)),
            ],
          ],
        ),
      ),
    );
  }
}

/// What the submit did, in place of the summary until the next change: the
/// register is taken, and whether it has reached the school yet.
class _Confirmation extends StatelessWidget {
  const _Confirmation({
    required this.section,
    required this.done,
    required this.waiting,
  });

  final TeacherSection section;
  final SubmittedRegister done;
  final int waiting;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final ink = CosTone.positive.ink(t);
    return Semantics(
      liveRegion: true,
      container: true,
      child: CosCard(
        key: const Key('register-confirmation'),
        kind: CosCardKind.tinted,
        tone: CosTone.positive,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            PopIn(
              child: Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: t.colorSemanticSuccess,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.check_rounded,
                  color: t.colorTextOnAccent,
                  size: 24,
                ),
              ),
            ),
            const SizedBox(width: CosSpace.base),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    l.teacherConfirmTitle(section.label),
                    style: context.style(CosMobileType.subtitle, ink),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    l.teacherConfirmBody(done.present, done.absent, done.late),
                    style: context.style(CosMobileType.caption, ink),
                  ),
                  const SizedBox(height: CosSpace.tight),
                  Swap(
                    child: waiting > 0
                        ? QueuedMarker(
                            key: const ValueKey('waiting'),
                            label: l.teacherMarksWaiting(waiting),
                          )
                        : Row(
                            key: const ValueKey('sent'),
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                Icons.cloud_done_rounded,
                                size: 16,
                                color: ink,
                              ),
                              const SizedBox(width: 4),
                              Flexible(
                                child: Text(
                                  l.teacherConfirmSent,
                                  style: context
                                      .style(CosMobileType.caption, ink)
                                      .copyWith(fontWeight: CosWeight.semibold),
                                ),
                              ),
                            ],
                          ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _BulkActions extends StatelessWidget {
  const _BulkActions({
    required this.onAllPresent,
    required this.onAllAbsent,
    required this.onUndo,
  });

  final VoidCallback onAllPresent;
  final VoidCallback onAllAbsent;
  final VoidCallback? onUndo;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Wrap(
      spacing: CosSpace.tight,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        CosButton(
          key: const Key('all-present'),
          label: l.teacherAllPresent,
          icon: Icons.done_all_rounded,
          variant: CosButtonVariant.secondary,
          onPressed: onAllPresent,
        ),
        CosButton(
          key: const Key('all-absent'),
          label: l.teacherAllAbsent,
          variant: CosButtonVariant.secondary,
          onPressed: onAllAbsent,
        ),
        if (onUndo != null)
          CosIconButton(
            key: const Key('undo-changes'),
            icon: Icons.undo_rounded,
            tooltip: l.teacherUndoChanges,
            onPressed: onUndo,
          ),
      ],
    );
  }
}

class _Roster extends ConsumerWidget {
  const _Roster({
    required this.view,
    required this.draft,
    required this.registerKey,
  });

  final RegisterView view;
  final RegisterDraft draft;
  final RegisterKey registerKey;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final controller = ref.read(registerDraftProvider(registerKey).notifier);
    final outbox = ref.read(outboxProvider);
    return CosListGroup(
      children: [
        for (final line in view.lines)
          RegisterTile(
            key: Key('student-${line.student.id}'),
            line: line,
            draft: draft.changes[line.student.id],
            onToggle: () {
              HapticFeedback.selectionClick();
              controller.toggle(line);
            },
            onLate: () {
              HapticFeedback.selectionClick();
              controller.mark(line.student.id, MarkState.late);
            },
            onMark: (s) => controller.mark(line.student.id, s),
            onRemark: () => _remark(context, controller, line),
            onRetry: line.queued == null
                ? null
                : () async {
                    await outbox?.retry(line.queued!.entryId);
                    unawaited(
                      ref.read(syncControllerProvider.notifier).pushNow(),
                    );
                  },
            onDiscard: line.queued == null
                ? null
                : () => outbox?.discard(line.queued!.entryId),
            onDismissConflict: line.queued == null
                ? null
                : () => outbox?.dismiss(line.queued!.entryId),
          ),
      ],
    );
  }

  Future<void> _remark(
    BuildContext context,
    RegisterDraftController controller,
    RegisterLine line,
  ) async {
    final draftMark = draft.changes[line.student.id];
    final result = await showRemarkSheet(
      context,
      name: line.student.fullName,
      date: registerKey.date,
      state: effectiveState(line, draftMark),
      note: effectiveNote(line, draftMark),
      saved: line.recordedNote,
    );
    if (result == null) return;
    if (result.clear) {
      controller.clearRemark(line.student.id, result.state);
    } else {
      controller.remark(line.student.id, result.state, result.note);
    }
  }
}

/// One child in the register.
///
/// Tap: present and absent. Swipe right: late. Swipe left or long-press: a
/// remark. TalkBack gets the same as named actions. The row says where its
/// mark is: changed and not submitted, waiting to send, not sent, or kept
/// differently by the school.
class RegisterTile extends StatelessWidget {
  const RegisterTile({
    super.key,
    required this.line,
    required this.draft,
    required this.onToggle,
    required this.onLate,
    required this.onMark,
    required this.onRemark,
    this.onRetry,
    this.onDiscard,
    this.onDismissConflict,
  });

  final RegisterLine line;
  final DraftMark? draft;
  final VoidCallback onToggle;
  final VoidCallback onLate;
  final ValueChanged<MarkState> onMark;
  final VoidCallback onRemark;
  final VoidCallback? onRetry;
  final VoidCallback? onDiscard;
  final VoidCallback? onDismissConflict;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final state = effectiveState(line, draft);
    final note = effectiveNote(line, draft);
    final changed =
        draft != null &&
        ((draft!.state != null && draft!.state != line.recorded) ||
            (draft!.note != null && draft!.note != line.recordedNote));
    final queued = line.queued;
    final student = line.student;

    final meta = <Widget>[
      if (note != null)
        Text(
          '“$note”',
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: context
              .style(CosMobileType.caption, t.colorTextSecondary)
              .copyWith(fontStyle: FontStyle.italic),
        ),
      if (changed)
        Text(
          l.teacherRowChanged,
          style: context
              .style(CosMobileType.caption, t.colorAccentIndigo)
              .copyWith(fontWeight: CosWeight.semibold),
        )
      else if (line.byMachine)
        Text(
          line.server!.source == 'bus'
              ? l.teacherMarkedByBus
              : l.teacherMarkedByGate,
          style: context.style(CosMobileType.caption, t.colorTextMuted),
        ),
    ];

    final row = ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 64),
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: CosMobileLayout.cardPadding,
          vertical: 10,
        ),
        child: Row(
          children: [
            CosAvatar(name: student.fullName),
            const SizedBox(width: CosSpace.base),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    student.fullName,
                    style: context.style(CosMobileType.subtitle),
                  ),
                  Text(
                    student.admissionNo,
                    style: context.style(
                      CosMobileType.caption,
                      t.colorTextMuted,
                    ),
                  ),
                  ...meta,
                ],
              ),
            ),
            const SizedBox(width: CosSpace.tight),
            // Waiting to send: a clock beside the mark. The words are said
            // once, over the register, rather than on every row.
            if (queued != null && queued.waiting)
              Padding(
                key: const Key('row-waiting'),
                padding: const EdgeInsetsDirectional.only(end: 6),
                child: Icon(
                  Icons.schedule_rounded,
                  size: 18,
                  color: t.stateOfflineInk,
                ),
              ),
            // Gives up width before the name does: at large text the word
            // ellipsises, and the icon still says which.
            ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 120),
              child: Swap(
                child: MarkPill(key: ValueKey(state), state: state),
              ),
            ),
          ],
        ),
      ),
    );

    final word = markWord(l, state);
    final tappable = Semantics(
      button: true,
      label: [
        student.fullName,
        word,
        ?note,
        if (changed) l.teacherRowChanged,
        if (queued != null && queued.waiting) l.willSendOnline,
      ].join(', '),
      hint: state == MarkState.present
          ? l.teacherHintMarkAbsent
          : l.teacherHintMarkPresent,
      onTap: onToggle,
      onLongPress: onRemark,
      customSemanticsActions: {
        for (final s in MarkState.values)
          if (s != state)
            CustomSemanticsAction(label: _actionWord(l, s)): () => onMark(s),
        CustomSemanticsAction(label: l.teacherActionRemark): onRemark,
      },
      excludeSemantics: true,
      child: Pressable(onTap: onToggle, onLongPress: onRemark, child: row),
    );

    final swipe = Dismissible(
      key: ValueKey('swipe-${student.id}'),
      direction: DismissDirection.horizontal,
      dismissThresholds: const {
        DismissDirection.startToEnd: 0.3,
        DismissDirection.endToStart: 0.3,
      },
      confirmDismiss: (direction) async {
        if (direction == DismissDirection.startToEnd) {
          onLate();
        } else {
          onRemark();
        }
        return false;
      },
      background: _SwipeHint(
        tone: CosTone.attention,
        icon: Icons.schedule_rounded,
        label: l.dayLate,
        alignment: AlignmentDirectional.centerStart,
      ),
      secondaryBackground: _SwipeHint(
        tone: CosTone.info,
        icon: Icons.edit_note_rounded,
        label: l.teacherSwipeRemark,
        alignment: AlignmentDirectional.centerEnd,
      ),
      child: tappable,
    );

    if (queued == null || queued.waiting) return swipe;
    final failed = queued.status == OutboxState.failed;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        swipe,
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(
            CosMobileLayout.cardPadding + 52,
            0,
            CosMobileLayout.cardPadding,
            CosSpace.tight,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              InlineNotice(
                key: Key(failed ? 'row-failed' : 'row-conflict'),
                message: failed ? l.teacherRowNotSent : l.outboxConflict,
              ),
              Wrap(
                spacing: CosSpace.tight,
                children: [
                  if (failed) ...[
                    CosButton(
                      label: l.outboxTryAgain,
                      variant: CosButtonVariant.text,
                      onPressed: onRetry,
                    ),
                    CosButton(
                      label: l.outboxDiscard,
                      variant: CosButtonVariant.text,
                      onPressed: onDiscard,
                    ),
                  ] else
                    CosButton(
                      label: l.teacherConflictOk,
                      variant: CosButtonVariant.text,
                      onPressed: onDismissConflict,
                    ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }

  static String _actionWord(AppLocalizations l, MarkState s) => switch (s) {
    MarkState.present => l.teacherActionPresent,
    MarkState.absent => l.teacherActionAbsent,
    MarkState.late => l.teacherActionLate,
  };
}

class _SwipeHint extends StatelessWidget {
  const _SwipeHint({
    required this.tone,
    required this.icon,
    required this.label,
    required this.alignment,
  });

  final CosTone tone;
  final IconData icon;
  final String label;
  final AlignmentGeometry alignment;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Container(
      color: tone.bg(t),
      alignment: alignment,
      padding: const EdgeInsets.symmetric(horizontal: CosMobileLayout.gutter),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, color: tone.ink(t), size: 20),
          const SizedBox(width: CosSpace.tight),
          Text(label, style: context.style(CosMobileType.label, tone.ink(t))),
        ],
      ),
    );
  }
}

/// The foot of the register: one primary action, which turns into its own
/// receipt once there is nothing left to send.
class _SubmitBar extends ConsumerStatefulWidget {
  const _SubmitBar({
    required this.view,
    required this.draft,
    required this.registerKey,
  });

  final RegisterView view;
  final RegisterDraft draft;
  final RegisterKey registerKey;

  @override
  ConsumerState<_SubmitBar> createState() => _SubmitBarState();
}

class _SubmitBarState extends ConsumerState<_SubmitBar> {
  bool _busy = false;

  Future<void> _submit() async {
    setState(() => _busy = true);
    try {
      await ref
          .read(registerDraftProvider(widget.registerKey).notifier)
          .submit(widget.view);
      unawaited(HapticFeedback.mediumImpact());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final toSend = RegisterDraftController.toSend(
      widget.view,
      widget.draft.changes,
    ).length;
    final nothing = toSend == 0;
    final label = widget.view.taken
        ? l.teacherSaveChanges(toSend)
        : l.teacherSubmitRegister(widget.view.size);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: t.colorSurfaceCard,
        border: Border(top: BorderSide(color: t.colorBorderHairline)),
      ),
      child: CosContent(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: CosSpace.base),
          child: CosButton(
            key: const Key('submit-register'),
            label: label,
            doneLabel: l.teacherRegisterTaken,
            done: nothing,
            busy: _busy,
            expand: true,
            icon: Icons.send_rounded,
            onPressed: nothing ? null : _submit,
          ),
        ),
      ),
    );
  }
}

/// What the remark sheet hands back.
typedef RemarkResult = ({MarkState state, String note, bool clear});

/// One child's mark and the remark beside it: "Left at noon, dentist".
Future<RemarkResult?> showRemarkSheet(
  BuildContext context, {
  required String name,
  required String date,
  required MarkState state,
  required String? note,
  required String? saved,
}) {
  final l = AppLocalizations.of(context);
  return showAisSheet<RemarkResult>(
    context,
    title: name,
    subtitle: l.teacherRemarkFor(longDay(context, date)),
    scrollable: true,
    builder: (context) => _RemarkSheet(state: state, note: note, saved: saved),
  );
}

class _RemarkSheet extends StatefulWidget {
  const _RemarkSheet({
    required this.state,
    required this.note,
    required this.saved,
  });

  final MarkState state;
  final String? note;
  final String? saved;

  @override
  State<_RemarkSheet> createState() => _RemarkSheetState();
}

class _RemarkSheetState extends State<_RemarkSheet> {
  late MarkState _state = widget.state;
  late final _text = TextEditingController(text: widget.note ?? '');

  /// The API's limit and the database's (attendance_mark.note).
  static const maxLength = 280;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: CosSpace.tight,
            children: [
              for (final s in MarkState.values)
                CosChoiceChip(
                  key: Key('remark-state-${s.name}'),
                  label: markWord(l, s),
                  selected: s == _state,
                  onTap: () => setState(() => _state = s),
                ),
            ],
          ),
          const SizedBox(height: CosSpace.base),
          TextField(
            key: const Key('remark-text'),
            controller: _text,
            maxLength: maxLength,
            minLines: 2,
            maxLines: 4,
            textCapitalization: TextCapitalization.sentences,
            decoration: InputDecoration(
              labelText: l.teacherRemarkLabel,
              hintText: l.teacherRemarkHint,
            ),
          ),
          Text(
            l.teacherRemarkHelp,
            style: context.style(CosMobileType.caption, t.colorTextMuted),
          ),
          if (widget.saved != null) ...[
            const SizedBox(height: CosSpace.tight),
            Text(
              l.teacherRemarkKept,
              style: context.style(CosMobileType.caption, t.colorTextMuted),
            ),
            const SizedBox(height: CosSpace.tight),
            CosButton(
              key: const Key('remark-clear'),
              label: l.teacherRemarkRemove,
              variant: CosButtonVariant.secondary,
              icon: Icons.delete_outline_rounded,
              expand: true,
              onPressed: () => Navigator.of(
                context,
              ).pop<RemarkResult>((state: _state, note: '', clear: true)),
            ),
          ],
          const SizedBox(height: CosSpace.loose),
          CosButton(
            key: const Key('remark-done'),
            label: l.done,
            expand: true,
            onPressed: () => Navigator.of(context).pop<RemarkResult>((
              state: _state,
              note: _text.text.trim(),
              clear: false,
            )),
          ),
        ],
      ),
    );
  }
}
