import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../flavor.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/cos_tokens.dart';
import '../../ui/kit.dart';
import '../learn_failure.dart';
import '../learn_parts.dart';
import '../learner.dart';
import 'library_models.dart';
import 'library_providers.dart';
import 'library_view.dart';

/// One library item: what it is, who made it, and the one thing to do with
/// it - watch a video, or open notes (saved to the phone first, so they
/// read with no signal later). A transcript, when there is one, can be
/// searched. A teacher sees where their upload is in review, and why one
/// was turned down.
class LibraryItemScreen extends ConsumerWidget {
  const LibraryItemScreen({
    super.key,
    required this.flavor,
    required this.itemId,
  });

  final Flavor flavor;
  final String itemId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final detail = ref.watch(libraryItemProvider(itemId));
    final item = detail.value?.item;
    return Scaffold(
      appBar: CosAppBar(
        title: item == null ? l.learnLibTitle : kindName(l, item.kind),
      ),
      body: SafeArea(
        top: false,
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            CosContent(
              child: Padding(
                padding: const EdgeInsets.only(
                  top: CosSpace.tight,
                  bottom: CosSpace.section,
                ),
                child: LearnAsync<LibraryDetail>(
                  value: detail,
                  errorTitle: l.learnLibItemErrorTitle,
                  onRetry: () => ref.invalidate(libraryItemProvider(itemId)),
                  loading: const CosStack(
                    children: [
                      SkeletonInsightCard(visual: false),
                      SkeletonListRow(),
                    ],
                  ),
                  data: (d) => _Body(flavor: flavor, detail: d),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Body extends ConsumerStatefulWidget {
  const _Body({required this.flavor, required this.detail});

  final Flavor flavor;
  final LibraryDetail detail;

  @override
  ConsumerState<_Body> createState() => _BodyState();
}

class _BodyState extends ConsumerState<_Body> {
  bool _saving = false;

  LibraryItem get _item => widget.detail.item;

  Future<void> _open({required bool saved}) async {
    if (saved) {
      unawaited(context.push('/learning/library/${_item.id}/read'));
      return;
    }
    setState(() => _saving = true);
    try {
      await ref.read(downloadsProvider.notifier).download(_item);
      if (!mounted) return;
      unawaited(context.push('/learning/library/${_item.id}/read'));
    } on Object catch (error) {
      if (!mounted) return;
      final l = AppLocalizations.of(context);
      showAisToast(context, switch (LearnFailure.of(error).kind) {
        LearnFailureKind.offline => l.learnLibSaveOffline,
        LearnFailureKind.notEntitled => l.learnLibPremium,
        _ => l.learnLibSaveFailed,
      });
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final d = widget.detail;
    final item = _item;
    final saved =
        ref.watch(downloadsProvider).value?.containsKey(item.id) ?? false;
    final who = ref.watch(learnerProvider(widget.flavor)).value;
    final tally = who == null
        ? null
        : ref
              .watch(
                localTallyProvider((studentId: who.studentId, itemId: item.id)),
              )
              .value;

    return CosStack(
      children: [
        CosCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  ModuleMark(
                    icon: kindIcon(item.kind),
                    seed: item.title,
                    size: 52,
                  ),
                  const SizedBox(width: CosSpace.base),
                  Expanded(
                    child: Text(
                      item.title,
                      style: context.style(CosMobileType.title),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: CosSpace.base),
              Wrap(
                spacing: CosSpace.tight,
                runSpacing: CosSpace.tight,
                children: [
                  StatusPill(
                    label: kindName(l, item.kind),
                    tone: CosTone.neutral,
                    icon: kindIcon(item.kind),
                  ),
                  if (item.durationSeconds != null)
                    StatusPill(
                      label: l.lessonMinutes(
                        (item.durationSeconds! / 60).ceil(),
                      ),
                      tone: CosTone.neutral,
                      icon: Icons.schedule_rounded,
                    ),
                  if (item.fromAi)
                    StatusPill(
                      label: l.learnLibAi,
                      tone: CosTone.info,
                      icon: Icons.auto_awesome_rounded,
                    ),
                  if (item.premium)
                    StatusPill(
                      label: l.learnLibPremiumPill,
                      tone: CosTone.accent,
                      icon: Icons.workspace_premium_rounded,
                    ),
                  if (saved)
                    StatusPill(
                      label: l.learnLibSavedLabel,
                      tone: CosTone.positive,
                      icon: Icons.offline_pin_rounded,
                    ),
                ],
              ),
              if (item.authorName != null) ...[
                const SizedBox(height: CosSpace.base),
                Text(
                  l.learnLibBy(item.authorName!),
                  style: context.style(CosMobileType.caption, t.colorTextMuted),
                ),
              ],
              if (item.fromAi && d.reviewedByName != null)
                Text(
                  l.learnLibApprovedBy(d.reviewedByName!),
                  style: context.style(CosMobileType.caption, t.colorTextMuted),
                ),
              if (item.description != null && item.description!.isNotEmpty) ...[
                const SizedBox(height: CosSpace.base),
                Text(
                  item.description!,
                  style: context.style(CosMobileType.body),
                ),
              ],
            ],
          ),
        ),
        if (item.reviewState == ReviewState.pending)
          InlineNotice(message: l.learnLibPendingBody, tone: CosTone.attention),
        if (item.reviewState == ReviewState.rejected)
          CosCard(
            kind: CosCardKind.tinted,
            tone: CosTone.alert,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l.learnLibRejectedTitle,
                  style: context.style(CosMobileType.subtitle),
                ),
                if (d.reviewNote != null) ...[
                  const SizedBox(height: 4),
                  Text(d.reviewNote!, style: context.style(CosMobileType.body)),
                ],
                if (d.reviewedByName != null)
                  Text(
                    l.learnHwNoteBy(d.reviewedByName!),
                    style: context.style(
                      CosMobileType.caption,
                      t.colorTextMuted,
                    ),
                  ),
              ],
            ),
          ),
        if (tally != null)
          InsightCard(
            key: const Key('library-progress'),
            label: l.learnLibProgressLabel,
            icon: Icons.timelapse_rounded,
            sentence: tally.completed
                ? l.learnLibProgressDone
                : l.learnLibProgressAt(_clock(tally.furthestMs)),
            visual: item.durationSeconds == null
                ? null
                : ProgressRing(
                    value: tally.completed
                        ? 1
                        : (tally.furthestMs / (item.durationSeconds! * 1000))
                              .clamp(0.0, 1.0),
                    size: 48,
                    tone: tally.completed ? CosTone.positive : CosTone.accent,
                    semanticLabel: tally.completed
                        ? l.learnLibProgressDone
                        : l.learnLibProgressAt(_clock(tally.furthestMs)),
                  ),
          ),
        if (!item.hasMedia)
          InlineNotice(message: l.learnLibNoMedia)
        else if (item.kind == LibraryKind.video)
          CosButton(
            key: const Key('library-watch'),
            label: tally == null || tally.completed
                ? l.learnLibWatch
                : l.learnLibResume,
            icon: Icons.play_arrow_rounded,
            size: CosButtonSize.large,
            expand: true,
            onPressed: () => context.push(
              '/learning/library/${item.id}/watch?title=${Uri.encodeComponent(item.title)}',
            ),
          )
        else ...[
          CosButton(
            key: const Key('library-open'),
            label: saved ? l.learnLibRead : l.learnLibSaveAndRead,
            icon: saved ? Icons.menu_book_rounded : Icons.download_rounded,
            size: CosButtonSize.large,
            expand: true,
            busy: _saving,
            onPressed: _saving ? null : () => _open(saved: saved),
          ),
          if (saved)
            CosButton(
              key: const Key('library-remove'),
              label: l.learnLibRemove,
              icon: Icons.delete_outline_rounded,
              variant: CosButtonVariant.text,
              expand: true,
              onPressed: () =>
                  ref.read(downloadsProvider.notifier).remove(item.id),
            )
          else
            Text(
              l.learnLibSaveHint,
              textAlign: TextAlign.center,
              style: context.style(CosMobileType.caption, t.colorTextMuted),
            ),
        ],
        if (d.cueCount > 0) _TranscriptSearch(itemId: item.id),
      ],
    );
  }

  static String _clock(int ms) {
    final s = ms ~/ 1000;
    return '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
  }
}

/// "Search inside this lesson": the transcript, searched by the server's
/// own index, each hit with its time.
class _TranscriptSearch extends ConsumerStatefulWidget {
  const _TranscriptSearch({required this.itemId});

  final String itemId;

  @override
  ConsumerState<_TranscriptSearch> createState() => _TranscriptSearchState();
}

class _TranscriptSearchState extends ConsumerState<_TranscriptSearch> {
  final _q = TextEditingController();
  Timer? _debounce;
  String _query = '';

  @override
  void dispose() {
    _debounce?.cancel();
    _q.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final hits = _query.isEmpty
        ? null
        : ref.watch(transcriptProvider((id: widget.itemId, query: _query)));
    return CosCard(
      key: const Key('transcript-search'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            l.learnLibSearchInside,
            style: context.style(CosMobileType.subtitle),
          ),
          const SizedBox(height: CosSpace.tight),
          TextField(
            controller: _q,
            onChanged: (v) {
              _debounce?.cancel();
              _debounce = Timer(const Duration(milliseconds: 350), () {
                if (mounted) setState(() => _query = v.trim());
              });
            },
            decoration: InputDecoration(
              hintText: l.learnLibSearchInsideHint,
              prefixIcon: const Icon(Icons.search_rounded),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(CosMobileRadius.control),
              ),
            ),
          ),
          if (hits != null) ...[
            const SizedBox(height: CosSpace.tight),
            LearnAsync<Transcript>(
              value: hits,
              compact: true,
              errorTitle: l.learnLibItemErrorTitle,
              loading: const SkeletonList(rows: 2),
              data: (tr) => tr.lines.isEmpty
                  ? Text(
                      l.learnLibSearchNone,
                      style: context.style(
                        CosMobileType.caption,
                        t.colorTextMuted,
                      ),
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        for (final line in tr.lines.take(20))
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 6),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  _BodyState._clock(line.startsAtMs),
                                  style: context
                                      .style(
                                        CosMobileType.caption,
                                        t.colorAccentIndigo,
                                      )
                                      .copyWith(
                                        fontWeight: CosWeight.bold,
                                        fontFeatures: tabularFigures,
                                      ),
                                ),
                                const SizedBox(width: CosSpace.tight),
                                Expanded(
                                  child: Text(
                                    line.body,
                                    style: context.style(CosMobileType.body),
                                  ),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
            ),
          ],
        ],
      ),
    );
  }
}
