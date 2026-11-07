import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../l10n/app_localizations.dart';
import '../../sync/local_first.dart';
import '../../sync/mirror_banner.dart';
import '../../theme/cos_tokens.dart';
import '../../ui/kit.dart';
import '../learn_failure.dart';
import '../learn_models.dart';
import '../learn_parts.dart';
import 'library_models.dart';
import 'library_providers.dart';

/// The class library inside a tab: search, a row of kinds, the school's
/// subjects, and the items - with what is saved on this phone first, and
/// still readable with no signal.
///
/// A pupil and a parent see approved items only (the API's rule); a teacher
/// sees their own pending and turned-down uploads too, marked so.
class LibraryView extends ConsumerStatefulWidget {
  const LibraryView({super.key});

  @override
  ConsumerState<LibraryView> createState() => _LibraryViewState();
}

class _LibraryViewState extends ConsumerState<LibraryView> {
  final _search = TextEditingController();
  Timer? _debounce;
  LibraryRequest _request = const LibraryRequest();
  String? _subject;

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _typed(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      if (!mounted) return;
      setState(
        () => _request = LibraryRequest(text: value, kind: _request.kind),
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final page = ref.watch(libraryProvider(_request));
    final subjects = ref.watch(librarySubjectsProvider).value ?? const [];
    final saved = ref.watch(downloadsProvider).value ?? const {};

    final kinds = [
      (null, l.learnLibAll, Icons.apps_rounded),
      (LibraryKind.video, l.learnLibVideos, Icons.play_circle_rounded),
      (LibraryKind.notes, l.learnLibNotes, Icons.description_rounded),
      (LibraryKind.questionBank, l.learnLibQuestions, Icons.quiz_rounded),
    ];
    final subject = subjects.where((s) => s.name == _subject).firstOrNull;
    final offline =
        page.hasError &&
        LearnFailure.of(page.error!).kind == LearnFailureKind.offline;

    return CosStack(
      gap: CosSpace.base,
      children: [
        TextField(
          key: const Key('library-search'),
          controller: _search,
          onChanged: _typed,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(
            hintText: l.learnLibSearchHint,
            prefixIcon: const Icon(Icons.search_rounded),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(CosMobileRadius.control),
            ),
          ),
        ),
        Wrap(
          spacing: CosSpace.tight,
          children: [
            for (final (kind, label, icon) in kinds)
              CosChoiceChip(
                key: Key('library-kind-${kind?.name ?? 'all'}'),
                label: label,
                icon: icon,
                selected: _request.kind == kind,
                onTap: () => setState(
                  () => _request = LibraryRequest(
                    text: _request.text,
                    kind: kind,
                  ),
                ),
              ),
          ],
        ),
        if (subjects.isNotEmpty)
          SizedBox(
            height: CosMobileLayout.touchTarget,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                for (final s in subjects)
                  Padding(
                    padding: const EdgeInsetsDirectional.only(
                      end: CosSpace.tight,
                    ),
                    child: CosChoiceChip(
                      label: s.name,
                      selected: _subject == s.name,
                      onTap: () => setState(
                        () => _subject = _subject == s.name ? null : s.name,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        if (page.hasValue && ref.watch(libraryFeedProvider).stale)
          MirrorBanner(
            feed: ref.watch(libraryFeedProvider),
            onRetry: () => retryFeed(ref, libraryProvider(_request)),
          ),
        if (saved.isNotEmpty)
          _Saved(saved: saved.values.toList(), offline: offline),
        LearnAsync<LibraryPage>(
          value: page,
          errorTitle: l.learnLibErrorTitle,
          offlineBody: saved.isEmpty
              ? l.learnLibOfflineBody
              : l.learnLibOfflineSaved,
          onRetry: () => retryFeed(ref, libraryProvider(_request)),
          loading: const SkeletonList(rows: 5),
          data: (p) => _items(context, p, subject, subjects, saved),
        ),
      ],
    );
  }

  Widget _items(
    BuildContext context,
    LibraryPage page,
    NamedFilter? subject,
    List<NamedFilter> subjects,
    Map<String, DownloadedItem> saved,
  ) {
    final l = AppLocalizations.of(context);
    final shown = [
      for (final i in page.items)
        if (subject == null || subject.matches(i.subjectId)) i,
    ];
    if (shown.isEmpty) {
      final filtered =
          _request.text.trim().isNotEmpty ||
          _request.kind != null ||
          subject != null;
      return StatePanel(
        state: ScreenState.empty,
        illustration: filtered ? CosIllustrationKind.search : null,
        title: filtered ? l.learnLibNoMatchTitle : l.learnLibEmptyTitle,
        message: filtered ? l.learnLibNoMatchBody : l.learnLibEmptyBody,
        action: filtered ? l.learnClearFilters : null,
        onAction: filtered
            ? () {
                _search.clear();
                setState(() {
                  _request = const LibraryRequest();
                  _subject = null;
                });
              }
            : null,
      );
    }
    String? subjectName(String? id) =>
        subjects.where((s) => s.matches(id)).firstOrNull?.name;
    return CosListGroup(
      children: [
        for (final item in shown)
          LibraryRow(
            item: item,
            subjectName: subjectName(item.subjectId),
            saved: saved.containsKey(item.id),
          ),
      ],
    );
  }
}

/// What is saved on this phone: readable now, signal or not.
class _Saved extends StatelessWidget {
  const _Saved({required this.saved, required this.offline});

  final List<DownloadedItem> saved;
  final bool offline;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return CosStack(
      gap: CosSpace.tight,
      children: [
        CosSectionHeader(title: l.learnLibSaved(saved.length)),
        CosListGroup(
          children: [
            for (final d in saved)
              CosListRow(
                key: Key('saved-${d.id}'),
                leading: const ModuleMark(
                  icon: Icons.offline_pin_rounded,
                  tone: CosTone.positive,
                ),
                title: d.title,
                subtitle: l.learnLibSavedMeta(sizeOf(d.sizeBytes)),
                onTap: () => context.push('/learning/library/${d.id}/read'),
              ),
          ],
        ),
      ],
    );
  }
}

/// One library item in a list.
class LibraryRow extends StatelessWidget {
  const LibraryRow({
    super.key,
    required this.item,
    this.subjectName,
    this.saved = false,
  });

  final LibraryItem item;
  final String? subjectName;
  final bool saved;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    // Review state leads the line rather than sitting in a pill at the end:
    // a pill there does not fit beside a long title at 200% text.
    final meta = [
      if (item.reviewState == ReviewState.pending) l.learnLibPending,
      if (item.reviewState == ReviewState.rejected) l.learnLibRejected,
      kindName(l, item.kind),
      if (item.durationSeconds != null)
        l.lessonMinutes((item.durationSeconds! / 60).ceil()),
      ?subjectName,
      ?item.authorName,
      if (item.fromAi) l.learnLibAi,
    ].join(' · ');
    final t = context.tokens;
    return CosListRow(
      key: Key('library-${item.id}'),
      leading: switch (item.reviewState) {
        ReviewState.pending => const ModuleMark(
          icon: Icons.hourglass_top_rounded,
          tone: CosTone.attention,
        ),
        ReviewState.rejected => const ModuleMark(
          icon: Icons.block_rounded,
          tone: CosTone.alert,
        ),
        ReviewState.approved => ModuleMark(
          icon: kindIcon(item.kind),
          seed: subjectName ?? item.title,
        ),
      },
      title: item.title,
      subtitle: meta,
      trailing: saved
          ? Icon(
              Icons.offline_pin_rounded,
              color: CosTone.positive.mark(t),
              semanticLabel: l.learnLibSavedLabel,
            )
          : item.fromAi
          ? Icon(
              Icons.auto_awesome_rounded,
              color: t.colorTextMuted,
              semanticLabel: l.learnLibAi,
            )
          : null,
      onTap: () => context.push('/learning/library/${item.id}'),
    );
  }
}

String kindName(AppLocalizations l, LibraryKind kind) => switch (kind) {
  LibraryKind.video => l.learnLibKindVideo,
  LibraryKind.notes => l.learnLibKindNotes,
  LibraryKind.questionBank => l.learnLibKindQuestions,
  LibraryKind.pack => l.learnLibKindPack,
  LibraryKind.checkpoint => l.learnLibKindCheckpoint,
};

IconData kindIcon(LibraryKind kind) => switch (kind) {
  LibraryKind.video => Icons.play_circle_rounded,
  LibraryKind.notes => Icons.description_rounded,
  LibraryKind.questionBank => Icons.quiz_rounded,
  LibraryKind.pack => Icons.folder_zip_rounded,
  LibraryKind.checkpoint => Icons.flag_rounded,
};
