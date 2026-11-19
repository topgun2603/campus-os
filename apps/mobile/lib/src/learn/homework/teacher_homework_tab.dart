import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/learn/learn_parts.dart';
import 'package:campus_os_mobile_core/learn/preview.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_models.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_providers.dart';
import 'homework_widgets.dart';
import '../../home/school_drawer.dart';

/// The teacher's Homework tab: what waits to be marked, first and loud, then
/// everything set, each with how the class is getting on - and one button to
/// set more.
class TeacherHomeworkTab extends ConsumerWidget {
  const TeacherHomeworkTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final sets = ref.watch(teacherHomeworkProvider);
    final queuedNew = ref.watch(queuedNewHomeworkProvider);
    ref.listen(queuedNewHomeworkProvider, (before, after) {
      if (before != null && after.length < before.length) {
        ref.invalidate(teacherHomeworkProvider);
      }
    });
    ref.listen(queuedMarksProvider, (before, after) {
      if (before != null && after.length < before.length) {
        ref.invalidate(teacherHomeworkProvider);
      }
    });

    return CosTabPage(
      header: CosPageHeader(
        // A top bar in the app's colour (owner, 2026-11-19).
        bar: true,
        leading: const DrawerMenuButton(),

        title: l.navHomework,
        subtitle: l.learnHwTeacherSubtitle,
      ),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(teacherHomeworkProvider),
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            CosContent(
              child: Padding(
                padding: const EdgeInsets.only(bottom: CosSpace.section),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (ref.watch(learnPreviewProvider))
                      PreviewBanner(message: l.learnHwTeacherPreview),
                    LearnAsync<List<HomeworkSet>>(
                      value: sets,
                      errorTitle: l.learnHwErrorTitle,
                      comingTitle: l.learnHwComingTitle,
                      comingBody: l.learnHwTeacherComingBody,
                      onRetry: () => ref.invalidate(teacherHomeworkProvider),
                      loading: const CosStack(
                        children: [
                          SkeletonInsightCard(),
                          HomeworkListSkeleton(cards: 2),
                        ],
                      ),
                      data: (all) => _content(context, all, queuedNew),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _content(
    BuildContext context,
    List<HomeworkSet> all,
    List<NewHomework> queuedNew,
  ) {
    final l = AppLocalizations.of(context);
    final toMark = [
      for (final s in all)
        if (s.toMark > 0) s,
    ]..sort((a, b) => b.toMark.compareTo(a.toMark));
    final waiting = toMark.fold(0, (n, s) => n + s.toMark);
    final rest = [
      for (final s in all)
        if (s.toMark == 0) s,
    ];
    final top = toMark.firstOrNull;

    void setNew() => context.push('/learning/homework/new');

    return CosStack(
      children: [
        InsightCard(
          key: const Key('marking-insight'),
          label: l.learnMarkLabel,
          icon: Icons.grading_rounded,
          hue: CosHue.exams,
          sentence: top == null
              ? l.learnMarkNone
              : l.learnMarkWaiting(waiting, top.homework.title),
          support: top == null
              ? l.learnMarkNoneSupport
              : l.learnMarkAcross(toMark.length),
          visual: _MarkedRing(sets: all, waiting: waiting),
          action: top == null ? null : l.learnMarkStart,
          onTap: top == null
              ? null
              : () =>
                    context.push('/learning/homework/${top.homework.id}/mark'),
        ),
        CosButton(
          key: const Key('set-homework'),
          label: l.learnHwSetNew,
          icon: Icons.add_rounded,
          expand: true,
          onPressed: setNew,
        ),
        for (final q in queuedNew)
          CosCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    SubjectMark(subject: q.subjectName),
                    const SizedBox(width: CosSpace.base),
                    Expanded(
                      child: Text(
                        q.title,
                        style: context.style(CosMobileType.subtitle),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: CosSpace.tight),
                const QueuedMarker(),
              ],
            ),
          ),
        if (toMark.isNotEmpty) ...[
          CosSectionHeader(title: l.learnMarkSection),
          for (var i = 0; i < toMark.length; i++)
            Appear(
              index: i,
              child: SetCard(set: toMark[i]),
            ),
        ],
        if (rest.isNotEmpty) ...[
          CosSectionHeader(title: l.learnHwAllSet),
          for (var i = 0; i < rest.length; i++)
            Appear(
              index: i,
              child: SetCard(set: rest[i]),
            ),
        ],
        if (all.isEmpty && queuedNew.isEmpty)
          StatePanel(
            state: ScreenState.empty,
            title: l.learnHwTeacherEmptyTitle,
            message: l.learnHwTeacherEmptyBody,
            action: l.learnHwSetNew,
            onAction: setNew,
          ),
      ],
    );
  }
}

/// How much of what was handed in is marked, with what waits in the middle.
class _MarkedRing extends StatelessWidget {
  const _MarkedRing({required this.sets, required this.waiting});

  final List<HomeworkSet> sets;
  final int waiting;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final handedIn = sets.fold(0, (n, s) => n + s.submittedCount);
    final marked = sets.fold(0, (n, s) => n + s.markedCount);
    return ProgressRing(
      value: handedIn == 0 ? 1 : marked / handedIn,
      size: 64,
      tone: waiting == 0 ? CosTone.positive : CosTone.accent,
      semanticLabel: l.learnMarkRing(marked, handedIn),
      center: Text(
        '$waiting',
        style: context
            .style(CosMobileType.title)
            .copyWith(fontFeatures: tabularFigures),
      ),
    );
  }
}

/// One piece of homework a teacher set: who handed in, who is marked, who is
/// missing - a bar of three and the words for each.
class SetCard extends StatelessWidget {
  const SetCard({super.key, required this.set});

  final HomeworkSet set;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final h = set.homework;
    final total = set.rosterCount == 0 ? 1 : set.rosterCount;
    void open() => context.push('/learning/homework/${h.id}/mark');
    return CosCard(
      key: Key('set-${h.id}'),
      onTap: set.submittedCount == 0 ? null : open,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SubjectMark(subject: h.subjectName),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    CosOverline(
                      [
                        if (h.sectionName != null) h.sectionName!,
                        h.subjectName,
                      ].join(' · '),
                    ),
                    const SizedBox(height: 2),
                    Text(h.title, style: context.style(CosMobileType.subtitle)),
                    const SizedBox(height: 2),
                    Text(
                      l.learnDueOn(dayOf(context, h.dueAt)),
                      style: context.style(
                        CosMobileType.caption,
                        t.colorTextMuted,
                      ),
                    ),
                  ],
                ),
              ),
              if (set.toMark > 0) CountBadge(count: set.toMark),
            ],
          ),
          const SizedBox(height: CosSpace.base),
          SegmentBar(
            segments: [
              (value: set.markedCount / total, tone: CosTone.positive),
              (value: set.toMark / total, tone: CosTone.accent),
              (value: set.missing / total, tone: CosTone.neutral),
            ],
            semanticLabel: l.learnSetCounts(
              set.markedCount,
              set.toMark,
              set.missing,
            ),
          ),
          const SizedBox(height: CosSpace.tight),
          Text(
            l.learnSetCounts(set.markedCount, set.toMark, set.missing),
            style: context.style(CosMobileType.caption, t.colorTextSecondary),
          ),
          if (set.toMark > 0) ...[
            const SizedBox(height: CosSpace.base),
            CosButton(
              label: l.learnMarkCount(set.toMark),
              icon: Icons.grading_rounded,
              variant: CosButtonVariant.tonal,
              size: CosButtonSize.small,
              onPressed: open,
            ),
          ],
        ],
      ),
    );
  }
}
