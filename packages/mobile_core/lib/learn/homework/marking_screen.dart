import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/app_localizations.dart';
import '../../sync/local_database.dart';
import '../../sync/outbox_providers.dart';
import '../../theme/ais_tokens.dart';
import '../../ui/kit.dart';
import '../learn_outbox.dart';
import '../learn_parts.dart';
import '../preview.dart';
import 'homework_models.dart';
import 'homework_providers.dart';

/// Marking a stack of hand-ins, one pupil at a time, fast.
///
/// A swipe moves between pupils; the mark is one tap on a number; the note
/// is a tap on a phrase teachers write all day ("Show your working") and an
/// edit if needed; "Save and next" queues the mark through the outbox and
/// opens the next unmarked hand-in. Marks made with no signal are kept and
/// go when there is one. A hand-in can be sent back to be done again, with
/// the note saying why.
class MarkingScreen extends ConsumerStatefulWidget {
  const MarkingScreen({super.key, required this.homeworkId});

  final String homeworkId;

  @override
  ConsumerState<MarkingScreen> createState() => _MarkingScreenState();
}

class _MarkingScreenState extends ConsumerState<MarkingScreen> {
  PageController? _pages;
  int _index = 0;

  /// Marks given on this screen, by submission id, until the stack reloads.
  final _given = <String, ({num? marks, String? feedback, bool returned})>{};

  @override
  void dispose() {
    _pages?.dispose();
    super.dispose();
  }

  /// The queued marks on this phone, by submission id.
  static Map<String, ({num? marks, String? feedback, bool returned})> _queued(
    Map<String, OutboxEntry> entries,
  ) {
    final out = <String, ({num? marks, String? feedback, bool returned})>{};
    entries.forEach((id, e) {
      final p = (jsonDecode(e.payload) as Map).cast<String, Object?>();
      out[id] = (
        marks: p['marks'] as num?,
        feedback: p['feedback'] as String?,
        returned: p['returnForRedo'] as bool? ?? false,
      );
    });
    return out;
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final stack = ref.watch(markingStackProvider(widget.homeworkId));
    final set = ref
        .watch(teacherHomeworkProvider)
        .value
        ?.where((s) => s.homework.id == widget.homeworkId)
        .firstOrNull;
    final homework = set?.homework;
    final queued = _queued(ref.watch(queuedMarksProvider));
    final preview = ref.watch(learnPreviewProvider);

    return Scaffold(
      appBar: AisAppBar(
        title: homework?.title ?? l.learnMarkTitle,
        subtitle: switch (stack) {
          AsyncData(:final value) when value.isNotEmpty => l.learnMarkPosition(
            _index + 1,
            value.length,
          ),
          _ => homework?.sectionName,
        },
      ),
      body: SafeArea(
        top: false,
        child: LearnAsync<List<MarkingSubmission>>(
          value: stack,
          errorTitle: l.learnMarkErrorTitle,
          comingTitle: l.learnHwComingTitle,
          comingBody: l.learnHwTeacherComingBody,
          onRetry: () =>
              ref.invalidate(markingStackProvider(widget.homeworkId)),
          loading: const Padding(
            padding: EdgeInsets.all(AisMobileLayout.gutter),
            child: AisStack(
              children: [SkeletonListRow(), SkeletonInsightCard(visual: false)],
            ),
          ),
          data: (all) {
            if (all.isEmpty) {
              return Padding(
                padding: const EdgeInsets.all(AisMobileLayout.gutter),
                child: StatePanel(
                  state: ScreenState.empty,
                  title: l.learnMarkEmptyTitle,
                  message: l.learnMarkEmptyBody,
                ),
              );
            }
            final marks = {...queued, ..._given};
            bool isMarked(MarkingSubmission s) =>
                s.marked || marks.containsKey(s.id);
            if (_pages == null) {
              final first = all.indexWhere((s) => !isMarked(s));
              _index = first < 0 ? 0 : first;
              _pages = PageController(initialPage: _index);
            }
            final done = all.where(isMarked).length;
            return Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AisMobileLayout.gutter,
                    AisSpace.tight,
                    AisMobileLayout.gutter,
                    AisSpace.tight,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (preview)
                        PreviewBanner(message: l.learnHwTeacherPreview),
                      ProgressBar(
                        value: done / all.length,
                        tone: done == all.length
                            ? AisTone.positive
                            : AisTone.accent,
                        semanticLabel: l.learnMarkRing(done, all.length),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        l.learnMarkRing(done, all.length),
                        style: context.style(
                          AisMobileType.caption,
                          context.tokens.colorTextMuted,
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: PageView.builder(
                    key: const Key('marking-pages'),
                    controller: _pages,
                    itemCount: all.length + 1,
                    onPageChanged: (i) => setState(() => _index = i),
                    itemBuilder: (context, i) => i == all.length
                        ? _AllDone(done: done, total: all.length)
                        : _Page(
                            key: ValueKey(all[i].id),
                            submission: all[i],
                            homework: homework,
                            given: marks[all[i].id],
                            queued: queued.containsKey(all[i].id),
                            onSave: (marks, feedback, returned) =>
                                _save(all, i, marks, feedback, returned),
                          ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  Future<void> _save(
    List<MarkingSubmission> all,
    int i,
    num? marks,
    String? feedback,
    bool returned,
  ) async {
    final s = all[i];
    final outbox = ref.read(outboxProvider);
    if (outbox == null) return;
    await outbox.markHomework(
      submissionId: s.id,
      homeworkId: s.homeworkId,
      marks: returned ? null : marks,
      feedback: feedback,
      returnForRedo: returned,
    );
    if (!mounted) return;
    setState(
      () =>
          _given[s.id] = (marks: marks, feedback: feedback, returned: returned),
    );
    // The next hand-in nobody has marked, after this one, then from the top;
    // the "all done" page when there is none.
    final marked = {..._queued(ref.read(queuedMarksProvider)), ..._given};
    int? next;
    for (var k = 1; k <= all.length; k++) {
      final j = (i + k) % all.length;
      if (!all[j].marked && !marked.containsKey(all[j].id)) {
        next = j;
        break;
      }
    }
    await _pages?.animateToPage(
      next ?? all.length,
      duration: context.reduceMotion
          ? const Duration(milliseconds: 1)
          : AisMotion.slow,
      curve: AisMotion.ease,
    );
  }
}

/// One pupil's hand-in and the controls to mark it.
class _Page extends StatefulWidget {
  const _Page({
    super.key,
    required this.submission,
    required this.homework,
    required this.given,
    required this.queued,
    required this.onSave,
  });

  final MarkingSubmission submission;
  final Homework? homework;
  final ({num? marks, String? feedback, bool returned})? given;
  final bool queued;
  final Future<void> Function(num? marks, String? feedback, bool returned)
  onSave;

  @override
  State<_Page> createState() => _PageState();
}

class _PageState extends State<_Page> {
  late num? _marks = widget.given?.marks ?? widget.submission.marks;
  late final _feedback = TextEditingController(
    text: widget.given?.feedback ?? widget.submission.feedback ?? '',
  );
  bool _busy = false;

  @override
  void dispose() {
    _feedback.dispose();
    super.dispose();
  }

  int? get _max => widget.homework?.maxMarks;

  void _phrase(String phrase) {
    final now = _feedback.text.trim();
    _feedback.text = now.isEmpty ? phrase : '$now $phrase';
    setState(() {});
  }

  Future<void> _save({bool returned = false}) async {
    final l = AppLocalizations.of(context);
    final note = _feedback.text.trim();
    if (returned && note.isEmpty) {
      showAisToast(context, l.learnMarkSayWhy);
      return;
    }
    setState(() => _busy = true);
    await widget.onSave(_marks, note.isEmpty ? null : note, returned);
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final s = widget.submission;
    final max = _max;
    final phrases = [
      l.learnMarkPhraseWell,
      l.learnMarkPhraseWorking,
      l.learnMarkPhraseNeat,
      l.learnMarkPhraseCheck,
      l.learnMarkPhraseSeeMe,
    ];
    final marked = widget.given != null || s.marked;

    return ListView(
      padding: const EdgeInsets.fromLTRB(
        AisMobileLayout.gutter,
        AisSpace.tight,
        AisMobileLayout.gutter,
        AisSpace.section,
      ),
      children: [
        AisCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  AisAvatar(name: s.studentName),
                  const SizedBox(width: AisSpace.base),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          s.studentName,
                          style: context.style(AisMobileType.subtitle),
                        ),
                        Text(
                          l.learnHwHandedInAt(
                            dayOf(context, s.submittedAt),
                            timeOf(context, s.submittedAt),
                          ),
                          style: context.style(
                            AisMobileType.caption,
                            t.colorTextMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (s.late)
                    StatusPill(label: l.learnMarkLate, tone: AisTone.attention),
                ],
              ),
              if (s.text.isNotEmpty) ...[
                const SizedBox(height: AisSpace.base),
                Text(s.text, style: context.style(AisMobileType.body)),
              ],
              for (final f in s.files)
                Padding(
                  padding: const EdgeInsets.only(top: AisSpace.tight),
                  child: FileTile(file: f),
                ),
            ],
          ),
        ),
        const SizedBox(height: AisSpace.base),
        AisCard(
          key: const Key('marking-controls'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      max == null ? l.learnMarkCheckedOnly : l.learnMarkGive,
                      style: context.style(AisMobileType.title),
                    ),
                  ),
                  if (max != null)
                    Text(
                      _marks == null
                          ? '– / $max'
                          : l.learnHwMarks(marksText(_marks!), max),
                      key: const Key('marking-value'),
                      style: context
                          .style(AisMobileType.metric)
                          .copyWith(fontFeatures: tabularFigures),
                    ),
                ],
              ),
              if (max != null) ...[
                const SizedBox(height: AisSpace.tight),
                _MarksPicker(
                  max: max,
                  value: _marks,
                  onChanged: (v) => setState(() => _marks = v),
                ),
              ],
              const SizedBox(height: AisSpace.base),
              Wrap(
                spacing: AisSpace.tight,
                runSpacing: 0,
                children: [
                  for (final p in phrases)
                    AisChoiceChip(
                      label: p,
                      icon: Icons.add_rounded,
                      selected: false,
                      onTap: () => _phrase(p),
                    ),
                ],
              ),
              const SizedBox(height: AisSpace.tight),
              TextField(
                key: const Key('marking-feedback'),
                controller: _feedback,
                minLines: 2,
                maxLines: 6,
                textCapitalization: TextCapitalization.sentences,
                decoration: InputDecoration(
                  hintText: l.learnMarkFeedbackHint,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(
                      AisMobileRadius.control,
                    ),
                  ),
                ),
              ),
              if (widget.queued) ...[
                const SizedBox(height: AisSpace.tight),
                const QueuedMarker(),
              ],
              const SizedBox(height: AisSpace.base),
              AisButton(
                key: const Key('marking-save'),
                label: marked ? l.learnMarkUpdate : l.learnMarkSaveNext,
                icon: Icons.check_rounded,
                expand: true,
                size: AisButtonSize.large,
                busy: _busy,
                onPressed: _busy || (max != null && _marks == null)
                    ? null
                    : () => _save(),
              ),
              const SizedBox(height: AisSpace.tight),
              AisButton(
                key: const Key('marking-return'),
                label: l.learnMarkSendBack,
                icon: Icons.replay_rounded,
                variant: AisButtonVariant.text,
                expand: true,
                onPressed: _busy ? null : () => _save(returned: true),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Every whole mark from the top down, one tap each; above ten, the top of
/// the range and a stepper.
class _MarksPicker extends StatelessWidget {
  const _MarksPicker({
    required this.max,
    required this.value,
    required this.onChanged,
  });

  final int max;
  final num? value;
  final ValueChanged<num> onChanged;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    if (max <= 10) {
      return Wrap(
        spacing: 6,
        runSpacing: 0,
        children: [
          for (var m = max; m >= 0; m--)
            AisChoiceChip(
              key: Key('mark-$m'),
              label: '$m',
              selected: value == m,
              onTap: () => onChanged(m),
            ),
        ],
      );
    }
    final now = value ?? max;
    return Row(
      children: [
        AisIconButton(
          key: const Key('mark-down'),
          icon: Icons.remove_rounded,
          tooltip: l.learnMarkLess,
          filled: true,
          onPressed: now <= 0 ? null : () => onChanged(now - 1),
        ),
        const SizedBox(width: AisSpace.tight),
        Expanded(
          child: Wrap(
            spacing: 6,
            alignment: WrapAlignment.center,
            children: [
              for (final m in {max, (max * 0.75).round(), (max / 2).round()})
                AisChoiceChip(
                  key: Key('mark-$m'),
                  label: '$m',
                  selected: value == m,
                  onTap: () => onChanged(m),
                ),
            ],
          ),
        ),
        const SizedBox(width: AisSpace.tight),
        AisIconButton(
          key: const Key('mark-up'),
          icon: Icons.add_rounded,
          tooltip: l.learnMarkMore,
          filled: true,
          onPressed: now >= max ? null : () => onChanged(now + 1),
        ),
      ],
    );
  }
}

/// The page after the last hand-in.
class _AllDone extends StatelessWidget {
  const _AllDone({required this.done, required this.total});

  final int done;
  final int total;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final all = done == total;
    return ListView(
      padding: const EdgeInsets.all(AisMobileLayout.gutter),
      children: [
        StatePanel(
          key: const Key('marking-done'),
          state: ScreenState.empty,
          illustration: all
              ? AisIllustrationKind.success
              : AisIllustrationKind.empty,
          title: all ? l.learnMarkAllDoneTitle : l.learnMarkSomeLeftTitle,
          message: l.learnMarkRing(done, total),
          action: l.learnMarkBack,
          onAction: () => Navigator.of(context).maybePop(),
        ),
      ],
    );
  }
}
