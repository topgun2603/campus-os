import 'dart:async';
import 'dart:io';

import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../flavor.dart';
import '../../l10n/app_localizations.dart';
import '../../sync/outbox_providers.dart';
import '../../theme/ais_tokens.dart';
import '../../ui/kit.dart';
import '../learn_files.dart';
import '../learn_outbox.dart';
import '../learn_parts.dart';
import '../learner.dart';
import '../preview.dart';
import 'attachment_picker.dart';
import 'drafts.dart';
import 'homework_models.dart';
import 'homework_providers.dart';

/// One piece of homework: what to do, by when, and - in the student app -
/// the pupil's answer, written and photographed on the phone and handed in
/// through the outbox. In the parent app the same screen, read only: what
/// was set, what the child handed in, and the mark and the note.
///
/// The answer is a draft on the phone until it is handed in (drafts.dart),
/// so a closed app or a lost signal loses nothing. Handing in queues it:
/// with no signal it shows as handed in at once, with "will send".
class HomeworkDetailScreen extends ConsumerWidget {
  const HomeworkDetailScreen({
    super.key,
    required this.flavor,
    required this.homeworkId,
  });

  final Flavor flavor;
  final String homeworkId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final learner = ref.watch(learnerProvider(flavor));
    final who = learner.value;
    if (who != null) {
      ref.listen(queuedSubmissionsProvider(who.studentId), (before, after) {
        // The hand-in reached the school: show the school's copy of it.
        if (before != null && after.length < before.length) {
          ref.invalidate(studentHomeworkProvider(who.studentId));
        }
      });
    }
    final all = who == null
        ? null
        : ref.watch(studentHomeworkProvider(who.studentId));
    final found = all?.value
        ?.where((h) => h.homework.id == homeworkId)
        .firstOrNull;

    return Scaffold(
      appBar: AisAppBar(
        title: found?.homework.subjectName ?? l.navHomework,
        subtitle: found == null
            ? null
            : found.homework.kind == HomeworkKind.assignment
            ? l.learnHwAssignment
            : l.learnHwHomework,
      ),
      body: SafeArea(
        top: false,
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            AisContent(
              child: Padding(
                padding: const EdgeInsets.only(
                  top: AisSpace.tight,
                  bottom: AisSpace.section,
                ),
                child: switch ((learner, all)) {
                  // What is on screen stays while it is fetched again.
                  _ when found != null => _Detail(
                    flavor: flavor,
                    studentId: who!.studentId,
                    item: found,
                  ),
                  (AsyncError(:final error), _) ||
                  (_, AsyncError(:final error)?) => LearnAsync<void>(
                    value: AsyncError(error, StackTrace.empty),
                    data: (_) => const SizedBox.shrink(),
                    loading: const SizedBox.shrink(),
                    errorTitle: l.learnHwErrorTitle,
                    comingTitle: l.learnHwComingTitle,
                    comingBody: l.learnHwComingBody,
                    onRetry: () => who == null
                        ? ref.invalidate(learnSelfProvider)
                        : ref.invalidate(
                            studentHomeworkProvider(who.studentId),
                          ),
                  ),
                  (AsyncData(value: null), _) => StatePanel(
                    state: ScreenState.noPermission,
                    title: l.learnNoStudentTitle,
                    message: l.learnNoStudentBody,
                  ),
                  (_, AsyncValue(hasValue: true)?) => StatePanel(
                    state: ScreenState.empty,
                    illustration: AisIllustrationKind.search,
                    title: l.learnHwNotFoundTitle,
                    message: l.learnHwNotFoundBody,
                  ),
                  _ => const Shimmer(
                    key: Key('state-loading'),
                    child: AisStack(
                      children: [
                        SkeletonInsightCard(visual: false),
                        SkeletonInsightCard(visual: false),
                      ],
                    ),
                  ),
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Detail extends ConsumerWidget {
  const _Detail({
    required this.flavor,
    required this.studentId,
    required this.item,
  });

  final Flavor flavor;
  final String studentId;
  final StudentHomework item;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final h = item.homework;
    final s = item.submission;
    final queued = ref.watch(queuedSubmissionsProvider(studentId))[h.id];
    final offline = watchOffline(ref);
    final student = flavor == Flavor.student;
    final canAnswer =
        student &&
        queued == null &&
        (s.state == SubmissionState.notStarted ||
            s.state == SubmissionState.returned);

    return AisStack(
      children: [
        if (ref.watch(learnPreviewProvider))
          PreviewBanner(message: l.learnHwPreview),
        // Mounted only while offline: the kit's banner animates its own
        // size, and under reduced motion a zero-length resize asserts.
        if (offline)
          OfflineBanner(offline: true, savedAt: timeOf(context, clock.now())),
        AisCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SubjectMark(subject: h.subjectName, size: 48),
                  const SizedBox(width: AisSpace.base),
                  Expanded(
                    child: Text(
                      h.title,
                      style: context.style(AisMobileType.title),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AisSpace.base),
              Wrap(
                spacing: AisSpace.tight,
                runSpacing: AisSpace.tight,
                children: [
                  HomeworkStatePill(homework: item, queued: queued != null),
                  StatusPill(
                    label: dueLine(context, item),
                    tone: AisTone.neutral,
                    icon: Icons.schedule_rounded,
                  ),
                  if (h.maxMarks != null)
                    StatusPill(
                      label: l.learnHwOutOf(h.maxMarks!),
                      tone: AisTone.neutral,
                    ),
                ],
              ),
              if (h.setByName != null) ...[
                const SizedBox(height: AisSpace.base),
                Text(
                  l.learnHwSetByOn(h.setByName!, dayOf(context, h.setAt)),
                  style: context.style(AisMobileType.caption, t.colorTextMuted),
                ),
              ],
              if (h.instructions.isNotEmpty) ...[
                const SizedBox(height: AisSpace.base),
                Text(h.instructions, style: context.style(AisMobileType.body)),
              ],
              if (h.attachments.isNotEmpty) ...[
                const SizedBox(height: AisSpace.base),
                for (final f in h.attachments)
                  Padding(
                    padding: const EdgeInsets.only(top: AisSpace.tight),
                    child: FileTile(file: f),
                  ),
              ],
            ],
          ),
        ),
        if (s.state == SubmissionState.marked) _Result(item: item),
        if (s.state == SubmissionState.returned)
          AisCard(
            kind: AisCardKind.tinted,
            tone: AisTone.attention,
            child: _Note(
              title: l.learnHwReturnedTitle,
              body: s.feedback,
              by: s.markedByName,
            ),
          ),
        if (queued != null)
          _HandedIn(
            title: l.learnHwHandedInQueued,
            text: null,
            files: const [],
            queued: true,
          )
        else if (s.state == SubmissionState.submitted ||
            s.state == SubmissionState.marked)
          _HandedIn(
            title: s.submittedAt == null
                ? l.learnHwSubmitted
                : l.learnHwHandedInAt(
                    dayOf(context, s.submittedAt!),
                    timeOf(context, s.submittedAt!),
                  ),
            text: s.text,
            files: s.files,
            late: item.late,
          ),
        if (canAnswer)
          _Composer(studentId: studentId, item: item)
        else if (!student &&
            s.state == SubmissionState.notStarted &&
            queued == null)
          StatePanel(
            state: ScreenState.empty,
            compact: true,
            title: l.learnHwParentNotYet,
          ),
      ],
    );
  }
}

/// The mark, big, with the ring and the teacher's note.
class _Result extends StatelessWidget {
  const _Result({required this.item});

  final StudentHomework item;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final s = item.submission;
    final max = item.homework.maxMarks;
    final score = item.score;
    final tone = (score ?? 1) >= 0.5 ? AisTone.positive : AisTone.attention;
    return AisCard(
      key: const Key('homework-result'),
      kind: AisCardKind.tinted,
      tone: tone,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    AisOverline(l.learnHwResult, color: tone.ink(t)),
                    const SizedBox(height: 4),
                    Text(
                      max == null
                          ? l.learnHwChecked
                          : l.learnHwMarks(marksText(s.marks ?? 0), max),
                      style: context
                          .style(AisMobileType.display, tone.ink(t))
                          .copyWith(fontFeatures: tabularFigures),
                    ),
                  ],
                ),
              ),
              if (score != null)
                ProgressRing(
                  value: score,
                  size: 64,
                  tone: tone,
                  semanticLabel: l.percentValue((score * 100).round()),
                  center: Text(
                    '${(score * 100).round()}%',
                    style: context.style(AisMobileType.label, tone.ink(t)),
                  ),
                ),
            ],
          ),
          if (s.feedback != null) ...[
            const SizedBox(height: AisSpace.base),
            _Note(title: null, body: s.feedback, by: s.markedByName),
          ],
        ],
      ),
    );
  }
}

/// A teacher's note, quoted.
class _Note extends StatelessWidget {
  const _Note({required this.title, required this.body, required this.by});

  final String? title;
  final String? body;
  final String? by;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (title != null) ...[
          Text(title!, style: context.style(AisMobileType.subtitle)),
          const SizedBox(height: 6),
        ],
        if (body != null)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                Icons.format_quote_rounded,
                size: 20,
                color: t.colorTextMuted,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(body!, style: context.style(AisMobileType.body)),
              ),
            ],
          ),
        if (by != null) ...[
          const SizedBox(height: 6),
          Text(
            l.learnHwNoteBy(by!),
            style: context.style(AisMobileType.caption, t.colorTextMuted),
          ),
        ],
      ],
    );
  }
}

/// What was handed in.
class _HandedIn extends StatelessWidget {
  const _HandedIn({
    required this.title,
    required this.text,
    required this.files,
    this.queued = false,
    this.late = false,
  });

  final String title;
  final String? text;
  final List<HomeworkFile> files;
  final bool queued;
  final bool late;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AisCard(
      key: const Key('homework-handed-in'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              PopIn(
                child: Icon(
                  queued ? Icons.schedule_rounded : Icons.check_circle_rounded,
                  color: queued
                      ? context.tokens.stateOfflineInk
                      : AisTone.positive.mark(context.tokens),
                ),
              ),
              const SizedBox(width: AisSpace.tight),
              Expanded(
                child: Text(
                  title,
                  style: context.style(AisMobileType.subtitle),
                ),
              ),
            ],
          ),
          if (late) ...[
            const SizedBox(height: 6),
            StatusPill(label: l.learnHwSubmittedLate, tone: AisTone.attention),
          ],
          if (text != null && text!.trim().isNotEmpty) ...[
            const SizedBox(height: AisSpace.tight),
            Text(text!, style: context.style(AisMobileType.body)),
          ],
          for (final f in files)
            Padding(
              padding: const EdgeInsets.only(top: AisSpace.tight),
              child: FileTile(file: f),
            ),
          if (queued) ...[
            const SizedBox(height: AisSpace.tight),
            const QueuedMarker(),
          ],
        ],
      ),
    );
  }
}

/// The pupil's answer: words, photos and files, saved on the phone as they
/// go, and one button that hands it in.
class _Composer extends ConsumerStatefulWidget {
  const _Composer({required this.studentId, required this.item});

  final String studentId;
  final StudentHomework item;

  @override
  ConsumerState<_Composer> createState() => _ComposerState();
}

class _ComposerState extends ConsumerState<_Composer> {
  final _text = TextEditingController();
  Timer? _debounce;
  bool _seeded = false;
  bool _busy = false;
  bool _picking = false;

  late final LearnFiles _files = ref.read(learnFilesProvider);
  SubmissionDraft? _last;

  DraftKey get _key =>
      (studentId: widget.studentId, homeworkId: widget.item.homework.id);

  @override
  void initState() {
    super.initState();
    _files;
  }

  @override
  void dispose() {
    // Whatever was typed in the last moment is kept too - straight to the
    // file, since the draft's provider goes with this screen.
    final last = _last;
    if ((_debounce?.isActive ?? false) && last != null) {
      _debounce!.cancel();
      DraftController.persist(
        _files,
        SubmissionDraft(
          homeworkId: last.homeworkId,
          studentId: last.studentId,
          text: _text.text,
          files: last.files,
          savedAt: clock.now(),
        ),
      );
    }
    _text.dispose();
    super.dispose();
  }

  void _typed(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () {
      ref.read(draftProvider(_key).notifier).setText(value);
    });
  }

  Future<void> _pick(Future<PickedAttachment?> Function() pick) async {
    if (_picking) return;
    setState(() => _picking = true);
    try {
      final picked = await pick();
      if (picked != null) {
        await ref.read(draftProvider(_key).notifier).attach(picked);
      }
    } on Object {
      if (mounted) {
        showAisToast(context, AppLocalizations.of(context).learnHwAttachFailed);
      }
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  Future<void> _handIn(SubmissionDraft draft) async {
    final outbox = ref.read(outboxProvider);
    if (outbox == null) return;
    setState(() => _busy = true);
    _debounce?.cancel();
    await outbox.submitHomework(
      studentId: widget.studentId,
      homeworkId: widget.item.homework.id,
      text: _text.text.trim(),
      files: draft.files,
    );
    await ref.read(draftProvider(_key).notifier).clear();
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final draft = ref.watch(draftProvider(_key));
    final picker = ref.read(attachmentPickerProvider);
    final accepts = widget.item.homework.accepts;
    final value = draft.value;
    _last = value;
    if (value != null && !_seeded) {
      _seeded = true;
      _text.text = value.text;
    }
    final files = value?.files ?? const <HomeworkFile>[];
    final hasSomething = _text.text.trim().isNotEmpty || files.isNotEmpty;
    final late = widget.item.due() == Due.overdue;

    return AisCard(
      key: const Key('homework-composer'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l.learnHwYourAnswer, style: context.style(AisMobileType.title)),
          const SizedBox(height: AisSpace.tight),
          if (accepts.contains(SubmissionFormat.text))
            TextField(
              key: const Key('homework-text'),
              controller: _text,
              onChanged: (v) {
                _typed(v);
                setState(() {});
              },
              minLines: 4,
              maxLines: 12,
              textCapitalization: TextCapitalization.sentences,
              decoration: InputDecoration(
                hintText: l.learnHwAnswerHint,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(AisMobileRadius.control),
                ),
              ),
            ),
          for (final f in files)
            Padding(
              padding: const EdgeInsets.only(top: AisSpace.tight),
              child: _Attached(
                file: f,
                onRemove: () =>
                    ref.read(draftProvider(_key).notifier).detach(f),
              ),
            ),
          const SizedBox(height: AisSpace.base),
          Wrap(
            spacing: AisSpace.tight,
            runSpacing: AisSpace.tight,
            children: [
              if (accepts.contains(SubmissionFormat.photo)) ...[
                AisButton(
                  key: const Key('homework-camera'),
                  label: l.learnHwTakePhoto,
                  icon: Icons.photo_camera_rounded,
                  variant: AisButtonVariant.secondary,
                  size: AisButtonSize.small,
                  onPressed: _picking
                      ? null
                      : () => _pick(() => picker.photo(camera: true)),
                ),
                AisButton(
                  key: const Key('homework-gallery'),
                  label: l.learnHwFromGallery,
                  icon: Icons.photo_library_rounded,
                  variant: AisButtonVariant.secondary,
                  size: AisButtonSize.small,
                  onPressed: _picking
                      ? null
                      : () => _pick(() => picker.photo(camera: false)),
                ),
              ],
              if (accepts.contains(SubmissionFormat.file))
                AisButton(
                  key: const Key('homework-file'),
                  label: l.learnHwAttachFile,
                  icon: Icons.attach_file_rounded,
                  variant: AisButtonVariant.secondary,
                  size: AisButtonSize.small,
                  onPressed: _picking ? null : () => _pick(picker.document),
                ),
            ],
          ),
          const SizedBox(height: AisSpace.base),
          Row(
            children: [
              Icon(Icons.save_rounded, size: 15, color: t.colorTextMuted),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  value?.savedAt == null
                      ? l.learnHwDraftHint
                      : l.learnHwDraftSaved(timeOf(context, value!.savedAt!)),
                  key: const Key('homework-draft-line'),
                  style: context.style(AisMobileType.caption, t.colorTextMuted),
                ),
              ),
            ],
          ),
          if (late) ...[
            const SizedBox(height: AisSpace.tight),
            InlineNotice(message: l.learnHwLateNotice, tone: AisTone.attention),
          ],
          const SizedBox(height: AisSpace.base),
          AisButton(
            key: const Key('homework-hand-in'),
            label: l.learnHwHandIn,
            icon: Icons.send_rounded,
            expand: true,
            size: AisButtonSize.large,
            busy: _busy,
            onPressed: !hasSomething || value == null || _busy
                ? null
                : () => _handIn(value),
          ),
        ],
      ),
    );
  }
}

/// An attached file in the composer: a photo shows itself, anything else
/// its name.
class _Attached extends StatelessWidget {
  const _Attached({required this.file, required this.onRemove});

  final HomeworkFile file;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final path = file.path;
    final photo =
        file.kind == HomeworkFileKind.photo &&
        path != null &&
        File(path).isAbsolute &&
        File(path).existsSync();
    if (!photo) {
      return FileTile(
        file: file,
        onRemove: onRemove,
        removeLabel: l.learnHwRemove,
      );
    }
    return Stack(
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(AisRadius.inner),
          child: AspectRatio(
            aspectRatio: 4 / 3,
            child: Image.file(
              File(path),
              fit: BoxFit.cover,
              semanticLabel: file.name,
              cacheWidth: 900,
            ),
          ),
        ),
        PositionedDirectional(
          top: 4,
          end: 4,
          child: AisIconButton(
            icon: Icons.close_rounded,
            tooltip: l.learnHwRemove,
            filled: true,
            onPressed: onRemove,
          ),
        ),
      ],
    );
  }
}
