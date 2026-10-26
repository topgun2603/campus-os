import 'dart:math' as math;

import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../flavor.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ais_tokens.dart';
import '../../ui/kit.dart';
import '../learn_parts.dart';
import '../learner.dart';
import 'practice_models.dart';
import 'practice_providers.dart';

/// One practice set, one question at a time, with the answer the moment a
/// choice is tapped: right is a green tick that pops, wrong shows the right
/// one beside it, and either way the reason why. At the end, the score
/// against the pupil's own best, the questions to look at again, and - for
/// a good go - a short celebration.
class PracticeSessionScreen extends ConsumerStatefulWidget {
  const PracticeSessionScreen({super.key, required this.setId});

  final String setId;

  @override
  ConsumerState<PracticeSessionScreen> createState() =>
      _PracticeSessionScreenState();
}

class _PracticeSessionScreenState extends ConsumerState<PracticeSessionScreen> {
  int _index = 0;

  /// The option chosen for each question, in the order shown.
  final _chosen = <int, int>{};
  bool _finished = false;
  PracticeAttempt? _previousBest;
  int _round = 0;

  void _choose(PracticeQuestion q, List<int> order, int shown) {
    if (_chosen.containsKey(_index)) return;
    setState(() => _chosen[_index] = shown);
    final right = order[shown] == q.answer;
    final l = AppLocalizations.of(context);
    SemanticsService.sendAnnouncement(
      View.of(context),
      right ? l.learnPracticeRight : l.learnPracticeWrong(q.options[q.answer]),
      Directionality.of(context),
    );
  }

  Future<void> _finish(PracticeSet set, String? studentId) async {
    final log = ref.read(practiceLogProvider).value ?? const PracticeLog();
    final before = log.streak;
    _previousBest = log.bestFor(set.id);
    final correct = [
      for (var i = 0; i < set.questions.length; i++)
        if (_chosen[i] != null &&
            _orderOf(set, i)[_chosen[i]!] == set.questions[i].answer)
          i,
    ].length;
    final attempt = PracticeAttempt(
      setId: set.id,
      at: clock.now(),
      correct: correct,
      total: set.questions.length,
    );
    setState(() => _finished = true);
    await ref
        .read(practiceLogProvider.notifier)
        .record(
          attempt,
          studentId: studentId,
          checkpointItemId: set.checkpointItemId,
        );
    if (!mounted) return;
    final after = (ref.read(practiceLogProvider).value ?? log).streak;
    final best = _previousBest;
    final newBest = best == null || attempt.score > best.score;
    final l = AppLocalizations.of(context);
    // Celebrated: a strong go, a new best on a set tried before, or a streak
    // that grew today. Short and skippable; never for a poor score.
    if (attempt.score >= 0.8 ||
        (best != null && newBest && attempt.score >= 0.5)) {
      await showCelebration(
        context,
        title: attempt.correct == attempt.total
            ? l.learnPracticePerfect
            : l.learnPracticeGreat,
        message: l.learnPracticeCelebrate(
          attempt.correct,
          attempt.total,
          after,
        ),
        icon: attempt.correct == attempt.total
            ? Icons.workspace_premium_rounded
            : Icons.emoji_events_rounded,
        actionLabel: l.done,
      );
    } else if (after > before && after > 1) {
      await showCelebration(
        context,
        title: l.learnPracticeStreakGrew(after),
        icon: Icons.local_fire_department_rounded,
        actionLabel: l.done,
      );
    }
  }

  void _again() => setState(() {
    _index = 0;
    _chosen.clear();
    _finished = false;
    _round++;
  });

  /// The order a question's options are shown in: shuffled, the same way
  /// every time for the same question and round - so a retry is not a
  /// memory test of positions, and a golden is stable.
  List<int> _orderOf(PracticeSet set, int i) {
    final q = set.questions[i];
    final seed = '${set.id}/${q.id}/$_round'.codeUnits.fold<int>(
      7,
      (h, c) => (h * 31 + c) & 0x7fffffff,
    );
    return List.generate(q.options.length, (k) => k)
      ..shuffle(math.Random(seed));
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final learner = ref.watch(learnerProvider(Flavor.student));
    final who = learner.value;
    final sets = who == null
        ? null
        : ref.watch(practiceSetsProvider(who.studentId));
    final set = sets?.value?.where((s) => s.id == widget.setId).firstOrNull;

    return Scaffold(
      appBar: AisAppBar(
        title: set?.title ?? l.navPractice,
        subtitle: set == null || _finished
            ? null
            : l.learnPracticeQuestionOf(_index + 1, set.questions.length),
      ),
      body: SafeArea(
        top: false,
        child: switch (sets) {
          null when learner is AsyncData => Padding(
            padding: const EdgeInsets.all(AisMobileLayout.gutter),
            child: StatePanel(
              state: ScreenState.noPermission,
              title: l.learnNoStudentTitle,
              message: l.learnNoStudentBody,
            ),
          ),
          null || AsyncLoading() => const Padding(
            padding: EdgeInsets.all(AisMobileLayout.gutter),
            child: Shimmer(
              key: Key('state-loading'),
              child: AisStack(
                children: [SkeletonInsightCard(visual: false), SkeletonList()],
              ),
            ),
          ),
          AsyncError() => Padding(
            padding: const EdgeInsets.all(AisMobileLayout.gutter),
            child: LearnAsync<void>(
              value: AsyncError(sets.error, StackTrace.empty),
              data: (_) => const SizedBox.shrink(),
              loading: const SizedBox.shrink(),
              errorTitle: l.learnPracticeErrorTitle,
              comingTitle: l.learnPracticeComingTitle,
              comingBody: l.learnPracticeComingBody,
              onRetry: () =>
                  ref.invalidate(practiceSetsProvider(who!.studentId)),
            ),
          ),
          _ when set == null => Padding(
            padding: const EdgeInsets.all(AisMobileLayout.gutter),
            child: StatePanel(
              state: ScreenState.empty,
              illustration: AisIllustrationKind.search,
              title: l.learnPracticeGoneTitle,
              message: l.learnPracticeGoneBody,
            ),
          ),
          _ when _finished => _Results(
            set: set,
            chosen: _chosen,
            orderOf: (i) => _orderOf(set, i),
            previousBest: _previousBest,
            onAgain: _again,
          ),
          _ => _question(context, set, who?.studentId),
        },
      ),
    );
  }

  Widget _question(BuildContext context, PracticeSet set, String? studentId) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final q = set.questions[_index];
    final order = _orderOf(set, _index);
    final chosen = _chosen[_index];
    final answered = chosen != null;
    final right = answered && order[chosen] == q.answer;
    final last = _index == set.questions.length - 1;
    final letters = ['A', 'B', 'C', 'D', 'E', 'F'];

    return ListView(
      key: ValueKey('question-$_round-$_index'),
      padding: const EdgeInsets.fromLTRB(
        AisMobileLayout.gutter,
        AisSpace.tight,
        AisMobileLayout.gutter,
        AisSpace.section,
      ),
      children: [
        ProgressBar(
          value: (_index + (answered ? 1 : 0)) / set.questions.length,
          semanticLabel: l.learnPracticeQuestionOf(
            _index + 1,
            set.questions.length,
          ),
        ),
        const SizedBox(height: AisSpace.loose),
        Text(q.prompt, style: context.style(AisMobileType.headline)),
        const SizedBox(height: AisSpace.loose),
        for (var k = 0; k < order.length; k++) ...[
          _Option(
            key: Key('option-$k'),
            letter: letters[k % letters.length],
            text: q.options[order[k]],
            state: !answered
                ? _OptionState.open
                : order[k] == q.answer
                ? _OptionState.right
                : k == chosen
                ? _OptionState.wrong
                : _OptionState.faded,
            onTap: answered ? null : () => _choose(q, order, k),
          ),
          const SizedBox(height: AisSpace.tight + 2),
        ],
        if (answered) ...[
          const SizedBox(height: AisSpace.tight),
          Appear(
            child: AisCard(
              key: const Key('practice-feedback'),
              kind: AisCardKind.tinted,
              tone: right ? AisTone.positive : AisTone.attention,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      PopIn(
                        child: Icon(
                          right
                              ? Icons.check_circle_rounded
                              : Icons.lightbulb_rounded,
                          color: (right ? AisTone.positive : AisTone.attention)
                              .ink(t),
                        ),
                      ),
                      const SizedBox(width: AisSpace.tight),
                      Expanded(
                        child: Text(
                          right
                              ? l.learnPracticeRight
                              : l.learnPracticeWrong(q.options[q.answer]),
                          style: context.style(
                            AisMobileType.subtitle,
                            (right ? AisTone.positive : AisTone.attention).ink(
                              t,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (q.explanation != null) ...[
                    const SizedBox(height: 6),
                    Text(
                      q.explanation!,
                      style: context.style(AisMobileType.body),
                    ),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: AisSpace.loose),
          AisButton(
            key: const Key('practice-next'),
            label: last ? l.learnPracticeSeeScore : l.learnPracticeNext,
            icon: last ? Icons.flag_rounded : Icons.arrow_forward_rounded,
            size: AisButtonSize.large,
            expand: true,
            onPressed: last
                ? () => _finish(set, studentId)
                : () => setState(() => _index++),
          ),
        ],
      ],
    );
  }
}

enum _OptionState { open, right, wrong, faded }

/// One choice: a letter and the words, the whole card the target.
class _Option extends StatelessWidget {
  const _Option({
    super.key,
    required this.letter,
    required this.text,
    required this.state,
    required this.onTap,
  });

  final String letter;
  final String text;
  final _OptionState state;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final (bg, border, ink) = switch (state) {
      _OptionState.open => (
        t.colorSurfaceCard,
        t.colorBorderStrong,
        t.colorTextPrimary,
      ),
      _OptionState.right => (
        AisTone.positive.bg(t),
        AisTone.positive.mark(t),
        AisTone.positive.ink(t),
      ),
      _OptionState.wrong => (
        AisTone.alert.bg(t),
        AisTone.alert.mark(t),
        AisTone.alert.ink(t),
      ),
      _OptionState.faded => (
        t.colorSurfaceCard,
        t.colorBorderHairline,
        t.colorTextMuted,
      ),
    };
    return Semantics(
      button: onTap != null,
      label: switch (state) {
        _OptionState.right => '$text, ${l.learnPracticeRightAnswer}',
        _OptionState.wrong => '$text, ${l.learnPracticeYourAnswer}',
        _ => text,
      },
      excludeSemantics: true,
      child: Pressable(
        onTap: onTap,
        button: false,
        borderRadius: BorderRadius.circular(AisMobileRadius.control),
        child: AnimatedContainer(
          duration: context.reduceMotion ? Duration.zero : AisMotion.base,
          curve: AisMotion.ease,
          constraints: const BoxConstraints(minHeight: 56),
          padding: const EdgeInsets.symmetric(
            horizontal: AisSpace.base,
            vertical: AisSpace.tight + 2,
          ),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.circular(AisMobileRadius.control),
            border: Border.all(
              color: border,
              width: state == _OptionState.open ? 1 : 2,
            ),
          ),
          child: Row(
            children: [
              Container(
                width: 32,
                height: 32,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: state == _OptionState.open
                      ? t.colorSurfacePaper
                      : border,
                ),
                child: switch (state) {
                  _OptionState.right => PopIn(
                    child: Icon(
                      Icons.check_rounded,
                      size: 20,
                      color: t.colorTextOnAccent,
                    ),
                  ),
                  _OptionState.wrong => Icon(
                    Icons.close_rounded,
                    size: 20,
                    color: t.colorTextOnAccent,
                  ),
                  _ => Text(
                    letter,
                    style: context.style(AisMobileType.label, ink),
                  ),
                },
              ),
              const SizedBox(width: AisSpace.base),
              Expanded(
                child: Text(
                  text,
                  style: context.style(AisMobileType.body, ink),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The score, against the pupil's own best, and what to look at again.
class _Results extends ConsumerWidget {
  const _Results({
    required this.set,
    required this.chosen,
    required this.orderOf,
    required this.previousBest,
    required this.onAgain,
  });

  final PracticeSet set;
  final Map<int, int> chosen;
  final List<int> Function(int) orderOf;
  final PracticeAttempt? previousBest;
  final VoidCallback onAgain;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final missed = [
      for (var i = 0; i < set.questions.length; i++)
        if (chosen[i] == null ||
            orderOf(i)[chosen[i]!] != set.questions[i].answer)
          set.questions[i],
    ];
    final correct = set.questions.length - missed.length;
    final score = set.questions.isEmpty ? 0.0 : correct / set.questions.length;
    final percent = (score * 100).round();
    final best = previousBest;
    final tone = score >= 0.8
        ? AisTone.positive
        : score >= 0.5
        ? AisTone.accent
        : AisTone.attention;
    final streak = ref.watch(practiceLogProvider).value?.streak ?? 0;

    return ListView(
      key: const Key('practice-results'),
      padding: const EdgeInsets.fromLTRB(
        AisMobileLayout.gutter,
        AisSpace.tight,
        AisMobileLayout.gutter,
        AisSpace.section,
      ),
      children: [
        AisCard(
          child: Column(
            children: [
              ProgressRing(
                value: score,
                size: 132,
                stroke: 12,
                tone: tone,
                semanticLabel: l.percentValue(percent),
                center: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    AnimatedCount(
                      value: percent,
                      format: (v) => '$v%',
                      style: context
                          .style(AisMobileType.display, tone.ink(t))
                          .copyWith(fontFeatures: tabularFigures),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AisSpace.base),
              Text(
                l.learnPracticeScore(correct, set.questions.length),
                textAlign: TextAlign.center,
                style: context.style(AisMobileType.title),
              ),
              const SizedBox(height: 4),
              Text(
                best == null
                    ? l.learnPracticeFirstGo
                    : score > best.score
                    ? l.learnPracticeNewBest(best.percent)
                    : l.learnPracticeBestWas(best.percent),
                textAlign: TextAlign.center,
                style: context.style(AisMobileType.body, t.colorTextMuted),
              ),
              if (streak > 0) ...[
                const SizedBox(height: AisSpace.base),
                StreakCounter(days: streak),
              ],
            ],
          ),
        ),
        if (missed.isNotEmpty) ...[
          const SizedBox(height: AisSpace.loose),
          AisSectionHeader(title: l.learnPracticeLookAgain),
          for (final q in missed)
            Padding(
              padding: const EdgeInsets.only(bottom: AisSpace.tight),
              child: AisCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      q.prompt,
                      style: context.style(AisMobileType.subtitle),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      l.learnPracticeAnswerIs(q.options[q.answer]),
                      style: context.style(
                        AisMobileType.body,
                        AisTone.positive.ink(t),
                      ),
                    ),
                    if (q.explanation != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        q.explanation!,
                        style: context.style(
                          AisMobileType.caption,
                          t.colorTextSecondary,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
        ],
        const SizedBox(height: AisSpace.loose),
        AisButton(
          key: const Key('practice-again'),
          label: l.learnPracticeAgain,
          icon: Icons.replay_rounded,
          variant: AisButtonVariant.secondary,
          expand: true,
          onPressed: onAgain,
        ),
        const SizedBox(height: AisSpace.tight),
        AisButton(
          key: const Key('practice-done'),
          label: l.done,
          expand: true,
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ],
    );
  }
}
