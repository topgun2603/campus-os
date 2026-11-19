import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/learn/learn_parts.dart';
import 'package:campus_os_mobile_core/learn/learner.dart';
import 'package:campus_os_mobile_core/learn/preview.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_models.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_providers.dart';
import 'homework_widgets.dart';
import '../../home/school_drawer.dart';

enum _Filter { todo, handedIn, marked }

/// The student's Homework tab: what is due, in the order it is due, and
/// what came back marked.
///
/// It leads with one sentence about the week ("2 due this week - the next is
/// Maths, today at 8 PM") and a ring of what is done, then the list under
/// three filters. A hand-in made offline shows at once as handed in, with
/// "will send" under it.
class StudentHomeworkTab extends ConsumerStatefulWidget {
  const StudentHomeworkTab({super.key});

  @override
  ConsumerState<StudentHomeworkTab> createState() => _StudentHomeworkTabState();
}

class _StudentHomeworkTabState extends ConsumerState<StudentHomeworkTab> {
  _Filter _filter = _Filter.todo;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final learner = ref.watch(learnerProvider(Flavor.student));
    final preview = ref.watch(learnPreviewProvider);

    Widget body(List<Widget> children) => CosTabPage(
      header: CosPageHeader(
        // A top bar in the app's colour (owner, 2026-11-19).
        bar: true,
        leading: const DrawerMenuButton(),

        title: l.navHomework,
        subtitle: l.learnHwTabSubtitle,
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          final id = learner.value?.studentId;
          if (id != null) ref.invalidate(studentHomeworkProvider(id));
          ref.invalidate(learnSelfProvider);
        },
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            CosContent(
              child: Padding(
                padding: const EdgeInsets.only(bottom: CosSpace.section),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: children,
                ),
              ),
            ),
          ],
        ),
      ),
    );

    // Everything read from providers is read here, in this build: the
    // closures below run in a child's build, where a ref may not listen.
    final id = learner.value?.studentId;
    if (id != null) {
      ref.listen(queuedSubmissionsProvider(id), (before, after) {
        // A hand-in left the outbox: the school has it, so ask again.
        if (before != null && after.length < before.length) {
          ref.invalidate(studentHomeworkProvider(id));
        }
      });
    }
    final all = id == null ? null : ref.watch(studentHomeworkProvider(id));
    final queued = id == null
        ? const <String, Object>{}
        : ref.watch(queuedSubmissionsProvider(id));

    return LearnAsync<LearnerRef?>(
      value: learner,
      errorTitle: l.learnHwErrorTitle,
      onRetry: () => ref.invalidate(learnSelfProvider),
      loading: const HomeworkListSkeleton(),
      data: (who) {
        if (who == null || all == null) {
          return body([
            StatePanel(
              state: ScreenState.noPermission,
              title: l.learnNoStudentTitle,
              message: l.learnNoStudentBody,
            ),
          ]);
        }
        return body([
          if (preview) PreviewBanner(message: l.learnHwPreview),
          LearnAsync<List<StudentHomework>>(
            value: all,
            errorTitle: l.learnHwErrorTitle,
            comingTitle: l.learnHwComingTitle,
            comingBody: l.learnHwComingBody,
            onRetry: () =>
                ref.invalidate(studentHomeworkProvider(who.studentId)),
            loading: const CosStack(
              children: [SkeletonInsightCard(), HomeworkListSkeleton()],
            ),
            data: (list) => _content(context, list, queued),
          ),
        ]);
      },
    );
  }

  Widget _content(
    BuildContext context,
    List<StudentHomework> all,
    Map<String, Object> queued,
  ) {
    final l = AppLocalizations.of(context);
    bool handedIn(StudentHomework h) =>
        h.handedIn || queued.containsKey(h.homework.id);
    final todo = [
      for (final h in all)
        if (!handedIn(h)) h,
    ];
    final waiting = [
      for (final h in all)
        if (handedIn(h) && h.submission.state != SubmissionState.marked) h,
    ];
    final marked = [
      for (final h in all)
        if (h.submission.state == SubmissionState.marked) h,
    ];
    final shown = switch (_filter) {
      _Filter.todo => todo,
      _Filter.handedIn => waiting,
      _Filter.marked => marked,
    };

    return CosStack(
      gap: CosSpace.base,
      children: [
        _WeekCard(all: all, todo: todo, queued: queued),
        LearnSegments(
          segments: [
            LearnSegment(
              'todo',
              l.learnHwFilterTodo(todo.length),
              Icons.edit_note_rounded,
            ),
            LearnSegment(
              'handedIn',
              l.learnHwFilterHandedIn(waiting.length),
              Icons.outbox_rounded,
            ),
            LearnSegment(
              'marked',
              l.learnHwFilterMarked(marked.length),
              Icons.grading_rounded,
            ),
          ],
          selected: _filter.name,
          onSelect: (id) => setState(() => _filter = _Filter.values.byName(id)),
        ),
        if (shown.isEmpty)
          _empty(context)
        else
          for (var i = 0; i < shown.length; i++)
            Appear(
              index: i,
              child: HomeworkCard(
                homework: shown[i],
                queued: queued.containsKey(shown[i].homework.id),
                onTap: () =>
                    context.push('/learning/homework/${shown[i].homework.id}'),
              ),
            ),
      ],
    );
  }

  Widget _empty(BuildContext context) {
    final l = AppLocalizations.of(context);
    return switch (_filter) {
      _Filter.todo => StatePanel(
        state: ScreenState.empty,
        illustration: CosIllustrationKind.success,
        title: l.learnHwAllDoneTitle,
        message: l.learnHwAllDoneBody,
      ),
      _Filter.handedIn => StatePanel(
        state: ScreenState.empty,
        title: l.learnHwNoneWaitingTitle,
        message: l.learnHwNoneWaitingBody,
      ),
      _Filter.marked => StatePanel(
        state: ScreenState.empty,
        title: l.learnHwNoneMarkedTitle,
        message: l.learnHwNoneMarkedBody,
      ),
    };
  }
}

/// The week in one sentence and a ring: how much is due, what is next, and
/// how much of this week's work is already handed in.
class _WeekCard extends StatelessWidget {
  const _WeekCard({
    required this.all,
    required this.todo,
    required this.queued,
  });

  final List<StudentHomework> all;
  final List<StudentHomework> todo;
  final Map<String, Object> queued;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final overdue = todo.where((h) => h.due() == Due.overdue).toList();
    final upcoming = todo.where((h) => h.due() != Due.overdue).toList();
    final next = upcoming.firstOrNull;
    // This week's work: due within seven days either side of today.
    final week = all
        .where((h) => daysFromToday(h.homework.dueAt).abs() <= 7)
        .toList();
    final weekDone = week
        .where((h) => h.handedIn || queued.containsKey(h.homework.id))
        .length;
    final share = week.isEmpty ? 1.0 : weekDone / week.length;

    final sentence = todo.isEmpty
        ? l.learnHwWeekClear
        : next == null
        ? l.learnHwWeekOnlyLate(overdue.length)
        : l.learnHwWeekNext(
            upcoming.length,
            next.homework.subjectName,
            whenShort(context, next.homework.dueAt),
          );
    return InsightCard(
      key: const Key('homework-week'),
      label: l.learnHwWeekLabel,
      icon: Icons.event_note_rounded,
      hue: CosHue.academics,
      sentence: sentence,
      support: overdue.isEmpty
          ? l.learnHwWeekDone(weekDone, week.length)
          : l.learnHwWeekLate(overdue.length),
      tone: overdue.isEmpty ? null : CosTone.attention,
      visual: ProgressRing(
        value: share,
        size: 64,
        tone: overdue.isEmpty ? CosTone.positive : CosTone.attention,
        semanticLabel: l.learnHwWeekDone(weekDone, week.length),
        center: Text(
          '$weekDone/${week.length}',
          style: context
              .style(CosMobileType.label)
              .copyWith(fontFeatures: tabularFigures),
        ),
      ),
    );
  }
}
