import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:flutter_math_fork/flutter_math.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:markdown/markdown.dart' as md;
import 'package:url_launcher/url_launcher.dart';

import '../../api.dart';
import '../../l10n/app_localizations.dart';
import '../../sync/outbox.dart' show newIdempotencyKey;
import '../../theme/ais_tokens.dart';
import '../../theme/learn_style.dart';
import '../../ui/kit.dart';
import '../homework/attachment_picker.dart';
import '../learn_failure.dart';
import '../learn_widgets.dart';
import 'lesson_content.dart';

/// The lessons the app shows rather than plays (S4-MOB-09): a written lesson,
/// a quiz, an assignment and a file. Each says when the learner has finished
/// it through [onFinished], and the lesson page records that as it records a
/// video watched to the end.
///
/// Read through the same API as the website, so a lesson reads the same on
/// both: Markdown with maths between dollar signs, and pictures that are the
/// lesson's own (`image:<id>`), turned into short-lived links by the server.

// ----------------------------------------------------------------- markdown

/// A lesson's Markdown, with `$maths$` and `$$display maths$$` drawn, and
/// `image:<id>` pictures read from [images].
class LessonMarkdown extends ConsumerWidget {
  const LessonMarkdown({super.key, required this.body, this.images = const {}});

  final String body;
  final Map<String, String> images;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.tokens;
    final base = Uri.parse(ref.watch(apiBaseUrlProvider));
    final text = context.style(AisMobileType.body, t.colorTextPrimary);
    return MarkdownBody(
      data: body,
      softLineBreak: true,
      extensionSet: md.ExtensionSet.gitHubFlavored,
      inlineSyntaxes: [_MathSyntax()],
      builders: {'math': _MathBuilder(text)},
      styleSheet: MarkdownStyleSheet(
        p: text.copyWith(height: 1.55),
        h1: context.style(AisMobileType.headline),
        h2: context.style(AisMobileType.title),
        h3: context.style(AisMobileType.subtitle),
        listBullet: text,
        blockquote: text.copyWith(color: t.colorTextSecondary),
        blockquoteDecoration: BoxDecoration(
          border: BorderDirectional(
            start: BorderSide(color: t.colorAccentIndigo, width: 3),
          ),
        ),
        code: text.copyWith(
          fontFamily: 'monospace',
          backgroundColor: t.colorSurfacePaper,
        ),
        codeblockDecoration: BoxDecoration(
          color: t.colorSurfacePaper,
          borderRadius: BorderRadius.circular(AisMobileRadius.control),
        ),
        a: text.copyWith(
          color: t.colorAccentIndigo,
          decoration: TextDecoration.underline,
        ),
        pPadding: const EdgeInsets.only(bottom: 4),
        blockSpacing: AisSpace.base,
      ),
      onTapLink: (_, href, _) {
        final uri = href == null ? null : Uri.tryParse(href);
        if (uri != null &&
            const {'http', 'https', 'mailto'}.contains(uri.scheme)) {
          launchUrl(uri, mode: LaunchMode.externalApplication);
        }
      },
      imageBuilder: (uri, _, alt) {
        // Only the lesson's own pictures; the server drops any other.
        final own = uri.scheme == 'image' ? images[uri.path] : null;
        if (own == null) return const SizedBox.shrink();
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: AisSpace.tight),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(AisMobileRadius.control),
            child: Image.network(
              base.resolve(own).toString(),
              semanticLabel: alt,
              errorBuilder: (_, _, _) => const SizedBox.shrink(),
            ),
          ),
        );
      },
    );
  }
}

/// `$$x$$` (display) before `$x$` (inline). A lone dollar, as in "₹5 or $5",
/// is left alone: maths needs a closing dollar on the same line.
class _MathSyntax extends md.InlineSyntax {
  _MathSyntax() : super(r'\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$');

  @override
  bool onMatch(md.InlineParser parser, Match match) {
    final display = match[1] != null;
    final el = md.Element.text('math', (match[1] ?? match[2] ?? '').trim());
    if (display) el.attributes['display'] = 'true';
    parser.addNode(el);
    return true;
  }
}

class _MathBuilder extends MarkdownElementBuilder {
  _MathBuilder(this.style);
  final TextStyle style;

  @override
  Widget? visitElementAfterWithContext(
    BuildContext context,
    md.Element element,
    TextStyle? preferredStyle,
    TextStyle? parentStyle,
  ) {
    final display = element.attributes['display'] == 'true';
    final math = Math.tex(
      element.textContent,
      mathStyle: display ? MathStyle.display : MathStyle.text,
      textStyle: parentStyle ?? style,
      // A formula the author mistyped shows as they typed it.
      onErrorFallback: (_) => Text(element.textContent, style: style),
    );
    if (!display) return math;
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: math,
      ),
    );
  }
}

// ------------------------------------------------------------ shared parts

/// A field a learner types into: a soft filled box with a hairline edge that
/// turns the accent colour on focus, so an empty one still reads as a field.
InputDecoration lessonField(BuildContext context, String hint) {
  final t = context.tokens;
  OutlineInputBorder edge(Color c, [double w = 1]) => OutlineInputBorder(
    borderRadius: BorderRadius.circular(AisMobileRadius.control),
    borderSide: BorderSide(color: c, width: w),
  );
  return InputDecoration(
    hintText: hint,
    counterText: '',
    filled: true,
    fillColor: t.colorSurfacePaper,
    contentPadding: const EdgeInsets.all(AisSpace.base),
    border: edge(t.colorBorderHairline),
    enabledBorder: edge(t.colorBorderStrong),
    focusedBorder: edge(t.colorAccentIndigo, 1.6),
    disabledBorder: edge(t.colorBorderHairline),
  );
}

/// The rounded white sheet each of these lessons sits on.
class _Sheet extends StatelessWidget {
  const _Sheet({required this.child, super.key});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final corner =
        LearnStyle.maybeOf(context)?.shape.card ?? AisMobileRadius.card;
    final t = context.tokens;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: t.colorSurfaceCard,
        borderRadius: BorderRadius.circular(corner),
        border: Border.all(color: t.colorBorderHairline),
      ),
      child: Padding(
        padding: const EdgeInsets.all(AisSpace.loose),
        child: child,
      ),
    );
  }
}

class _SheetSkeleton extends StatelessWidget {
  const _SheetSkeleton();

  @override
  Widget build(BuildContext context) => _Sheet(
    key: const Key('state-loading'),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SkeletonText(
          style: context.style(AisMobileType.title),
          widthFactor: .6,
        ),
        const SizedBox(height: AisSpace.base),
        for (final f in const [1.0, .96, .88, .94, .7]) ...[
          SkeletonText(
            style: context.style(AisMobileType.body),
            widthFactor: f,
          ),
          const SizedBox(height: 8),
        ],
      ],
    ),
  );
}

class _Failure extends StatelessWidget {
  const _Failure({required this.error, required this.onRetry});
  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return LearnFailurePanel(
      error: error,
      errorTitle: l.lessonErrorTitle,
      offlineBody: l.lessonContentOfflineBody,
      notFoundTitle: l.lessonContentMissingTitle,
      notFoundBody: l.lessonContentMissingBody,
      onRetry: onRetry,
    );
  }
}

/// A small coloured note: passed, needs work, waiting.
class _Note extends StatelessWidget {
  const _Note({
    required this.tone,
    required this.icon,
    required this.title,
    this.body,
    super.key,
  });
  final AisTone tone;
  final IconData icon;
  final String title;
  final String? body;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Container(
      padding: const EdgeInsets.all(AisSpace.base),
      decoration: BoxDecoration(
        color: tone.bg(t),
        borderRadius: BorderRadius.circular(AisMobileRadius.control),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 20, color: tone.ink(t)),
          const SizedBox(width: AisSpace.tight),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: context
                      .style(AisMobileType.label, tone.ink(t))
                      .copyWith(fontWeight: AisWeight.bold),
                ),
                if (body != null && body!.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(body!, style: context.style(AisMobileType.body)),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// --------------------------------------------------------------------- text

/// A written lesson. Finished when the learner says they have read it, at
/// the end of the text - the app's form of the website's "read to the end".
class TextLessonView extends ConsumerStatefulWidget {
  const TextLessonView({
    super.key,
    required this.lessonId,
    required this.seatId,
    required this.done,
    required this.onFinished,
  });

  final String lessonId;
  final String? seatId;
  final bool done;
  final VoidCallback onFinished;

  @override
  ConsumerState<TextLessonView> createState() => _TextLessonViewState();
}

class _TextLessonViewState extends ConsumerState<TextLessonView> {
  late Future<LessonTextBody> _text = _fetch();

  Future<LessonTextBody> _fetch() => ref
      .read(lessonContentGatewayProvider)
      .text(widget.lessonId, seatId: widget.seatId);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return FutureBuilder(
      future: _text,
      builder: (context, snap) {
        if (snap.hasError) {
          return _Failure(
            error: snap.error!,
            onRetry: () => setState(() {
              _text = _fetch();
            }),
          );
        }
        final text = snap.data;
        if (text == null) return const _SheetSkeleton();
        if (text.body.trim().isEmpty) {
          return StatePanel(
            state: ScreenState.empty,
            title: l.lessonTextEmptyTitle,
            message: l.lessonTextEmptyBody,
          );
        }
        return _Sheet(
          key: const Key('lesson-text'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Icon(
                    Icons.menu_book_rounded,
                    size: 18,
                    color: t.colorAccentIndigo,
                  ),
                  const SizedBox(width: 6),
                  Text(
                    l.lessonReadingTime(
                      (text.wordCount / 200).round().clamp(1, 999),
                    ),
                    style: context.style(
                      AisMobileType.caption,
                      t.colorTextMuted,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AisSpace.base),
              LessonMarkdown(body: text.body, images: text.images),
              const SizedBox(height: AisSpace.loose),
              AisButton(
                key: const Key('text-read'),
                label: l.lessonMarkRead,
                icon: Icons.check_rounded,
                done: widget.done,
                doneLabel: l.lessonComplete,
                expand: true,
                onPressed: widget.done ? null : widget.onFinished,
              ),
            ],
          ),
        );
      },
    );
  }
}

// --------------------------------------------------------------------- file

/// A file lesson - a PDF, slides - opened in the phone's own viewer. Opening
/// it finishes the lesson, as on the website.
class FileLessonCard extends ConsumerWidget {
  const FileLessonCard({
    super.key,
    required this.url,
    required this.contentType,
    required this.onOpened,
  });

  /// The playback grant's link, relative to the API.
  final String url;
  final String contentType;
  final VoidCallback onOpened;

  static String _label(String type) => switch (type) {
    'application/pdf' => 'PDF',
    final s when s.contains('presentation') => 'Slides',
    final s when s.contains('wordprocessing') => 'Word',
    final s when s.startsWith('image/') => 'Image',
    _ => 'File',
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return _Sheet(
      key: const Key('lesson-file'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              ModuleMark(
                icon: Icons.picture_as_pdf_rounded,
                hue: AisHue.operations,
              ),
              const SizedBox(width: AisSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l.lessonFileTitle,
                      style: context.style(AisMobileType.subtitle),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      _label(contentType),
                      style: context.style(
                        AisMobileType.caption,
                        t.colorTextMuted,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: AisSpace.base),
          Text(l.lessonFileBody, style: context.style(AisMobileType.body)),
          const SizedBox(height: AisSpace.loose),
          AisButton(
            key: const Key('file-open'),
            label: l.lessonFileOpen,
            icon: Icons.open_in_new_rounded,
            expand: true,
            onPressed: () {
              final link = Uri.parse(ref.read(apiBaseUrlProvider)).resolve(url);
              launchUrl(link, mode: LaunchMode.externalApplication);
              onOpened();
            },
          ),
        ],
      ),
    );
  }
}

// --------------------------------------------------------------------- quiz

/// A quiz: answer every question, check, see each one marked with the right
/// answer and why. Passing finishes the lesson; the server keeps the key and
/// the count of attempts.
class QuizLessonView extends ConsumerStatefulWidget {
  const QuizLessonView({
    super.key,
    required this.lessonId,
    required this.seatId,
    required this.onPassed,
  });

  final String lessonId;
  final String? seatId;
  final VoidCallback onPassed;

  @override
  ConsumerState<QuizLessonView> createState() => _QuizLessonViewState();
}

class _QuizLessonViewState extends ConsumerState<QuizLessonView> {
  LearnerQuiz? _quiz;
  Object? _error;
  final Map<String, Object> _answers = {};
  final Map<String, TextEditingController> _typed = {};
  QuizResult? _result;
  bool _sending = false;
  bool _tried = false;
  Object? _sendError;

  /// One key per attempt, so a retried send is the same attempt.
  String _key = newIdempotencyKey();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in _typed.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final quiz = await ref
          .read(lessonContentGatewayProvider)
          .quiz(widget.lessonId, seatId: widget.seatId);
      if (!mounted) return;
      setState(() => _quiz = quiz);
      if (quiz.bestPassed) widget.onPassed();
    } on Object catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  bool _answered(QuizQuestion q) => switch (_answers[q.id]) {
    final List<String> ids => ids.isNotEmpty,
    final String s => s.trim().isNotEmpty,
    null => false,
    _ => true,
  };

  Future<void> _submit(LearnerQuiz quiz) async {
    setState(() => _tried = true);
    if (!quiz.questions.every(_answered)) return;
    setState(() {
      _sending = true;
      _sendError = null;
    });
    try {
      final result = await ref
          .read(lessonContentGatewayProvider)
          .submitQuiz(
            widget.lessonId,
            {
              for (final e in _answers.entries)
                e.key: e.value is String ? (e.value as String).trim() : e.value,
            },
            _key,
            seatId: widget.seatId,
          );
      if (!mounted) return;
      setState(() {
        _result = result;
        _sending = false;
      });
      if (result.passed) widget.onPassed();
    } on Object catch (e) {
      if (mounted) {
        setState(() {
          _sending = false;
          _sendError = e;
        });
      }
    }
  }

  void _again() => setState(() {
    _result = null;
    _tried = false;
    _answers.clear();
    for (final c in _typed.values) {
      c.clear();
    }
    _key = newIdempotencyKey();
    _quiz = _quiz == null
        ? null
        : LearnerQuiz(
            passMarkPct: _quiz!.passMarkPct,
            attemptsUsed: _quiz!.attemptsUsed + 1,
            attemptsLeft: _result?.attemptsLeft,
            bestPct: _quiz!.bestPct,
            bestPassed: _quiz!.bestPassed,
            questions: _quiz!.questions,
          );
  });

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    if (_error != null) return _Failure(error: _error!, onRetry: _load);
    final quiz = _quiz;
    if (quiz == null) return const _SheetSkeleton();
    if (quiz.questions.isEmpty) {
      return StatePanel(
        state: ScreenState.empty,
        title: l.quizEmptyTitle,
        message: l.quizEmptyBody,
      );
    }
    final result = _result;
    final revealed = {
      for (final r in result?.revealed ?? const <RevealedAnswer>[]) r.id: r,
    };
    final outOfAttempts = result == null && quiz.attemptsLeft == 0;

    return Column(
      key: const Key('lesson-quiz'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            StatusPill(
              label: l.quizPassMark(quiz.passMarkPct),
              tone: AisTone.info,
            ),
            if (quiz.attemptsLeft != null)
              StatusPill(
                label: l.quizAttemptsLeft(
                  result?.attemptsLeft ?? quiz.attemptsLeft!,
                ),
                tone: AisTone.neutral,
              ),
            if (quiz.bestPct != null)
              StatusPill(
                label: l.quizBest(quiz.bestPct!),
                tone: quiz.bestPassed ? AisTone.positive : AisTone.neutral,
              ),
          ],
        ),
        const SizedBox(height: AisSpace.base),
        if (result != null) ...[
          _Note(
            key: const Key('quiz-result'),
            tone: result.passed ? AisTone.positive : AisTone.attention,
            icon: result.passed
                ? Icons.emoji_events_rounded
                : Icons.replay_rounded,
            title: l.quizScore(result.scorePct, result.earned, result.total),
            body: result.passed
                ? l.quizPassed
                : l.quizNotPassed(quiz.passMarkPct),
          ),
          const SizedBox(height: AisSpace.base),
        ],
        if (outOfAttempts) ...[
          _Note(
            tone: AisTone.attention,
            icon: Icons.block_rounded,
            title: l.quizNoAttempts,
          ),
          const SizedBox(height: AisSpace.base),
        ],
        for (final (i, q) in quiz.questions.indexed) ...[
          _QuestionCard(
            key: Key('quiz-q-${q.id}'),
            index: i,
            count: quiz.questions.length,
            question: q,
            answer: _answers[q.id],
            typed: _typed.putIfAbsent(q.id, TextEditingController.new),
            missing: _tried && result == null && !_answered(q),
            revealed: revealed[q.id],
            locked: result != null || outOfAttempts || _sending,
            onAnswer: (a) => setState(() {
              if (a == null) {
                _answers.remove(q.id);
              } else {
                _answers[q.id] = a;
              }
            }),
          ),
          const SizedBox(height: AisSpace.base),
        ],
        if (_sendError != null) ...[
          LearnFailurePanel(
            error: _sendError!,
            errorTitle: l.quizSendFailed,
            offlineBody: l.quizOfflineBody,
            compact: true,
          ),
          const SizedBox(height: AisSpace.base),
        ],
        if (_tried && result == null && !quiz.questions.every(_answered)) ...[
          Text(
            l.quizAnswerAll,
            style: context.style(AisMobileType.label, AisTone.alert.ink(t)),
          ),
          const SizedBox(height: AisSpace.tight),
        ],
        if (result == null && !outOfAttempts)
          AisButton(
            key: const Key('quiz-submit'),
            label: l.quizSubmit,
            icon: Icons.fact_check_rounded,
            busy: _sending,
            expand: true,
            onPressed: _sending ? null : () => _submit(quiz),
          )
        else if (result != null && !result.passed && result.attemptsLeft != 0)
          AisButton(
            key: const Key('quiz-again'),
            label: l.quizTryAgain,
            icon: Icons.replay_rounded,
            variant: AisButtonVariant.secondary,
            expand: true,
            onPressed: _again,
          ),
      ],
    );
  }
}

class _QuestionCard extends StatelessWidget {
  const _QuestionCard({
    super.key,
    required this.index,
    required this.count,
    required this.question,
    required this.answer,
    required this.typed,
    required this.missing,
    required this.revealed,
    required this.locked,
    required this.onAnswer,
  });

  final int index;
  final int count;
  final QuizQuestion question;
  final Object? answer;
  final TextEditingController typed;
  final bool missing;
  final RevealedAnswer? revealed;
  final bool locked;
  final ValueChanged<Object?> onAnswer;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final q = question;
    final r = revealed;
    final picked = switch (answer) {
      final List<String> ids => ids.toSet(),
      final String id when q.kind == QuizQuestionKind.single => {id},
      _ => <String>{},
    };

    Widget option({
      required String key,
      required Widget label,
      required bool chosen,
      required bool? right,
      required VoidCallback onTap,
      required bool box,
    }) {
      final tone = right == true
          ? AisTone.positive
          : (right == false && chosen ? AisTone.alert : null);
      final edge =
          tone?.ink(t) ??
          (chosen ? t.colorAccentIndigo : t.colorBorderHairline);
      return Padding(
        padding: const EdgeInsets.only(top: AisSpace.tight),
        child: Material(
          color:
              tone?.bg(t) ??
              (chosen
                  ? t.colorAccentIndigo.withValues(alpha: .06)
                  : t.colorSurfaceCard),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AisMobileRadius.control),
            side: BorderSide(
              color: edge,
              width: chosen || tone != null ? 1.6 : 1,
            ),
          ),
          child: InkWell(
            key: Key(key),
            borderRadius: BorderRadius.circular(AisMobileRadius.control),
            onTap: locked ? null : onTap,
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AisSpace.base,
                vertical: 12,
              ),
              child: Row(
                children: [
                  Icon(
                    box
                        ? (chosen
                              ? Icons.check_box_rounded
                              : Icons.check_box_outline_blank_rounded)
                        : (chosen
                              ? Icons.radio_button_checked_rounded
                              : Icons.radio_button_unchecked_rounded),
                    size: 22,
                    color: chosen ? edge : t.colorTextMuted,
                  ),
                  const SizedBox(width: AisSpace.tight),
                  Expanded(child: label),
                  if (right == true)
                    Icon(
                      Icons.check_circle_rounded,
                      size: 20,
                      color: AisTone.positive.ink(t),
                    )
                  else if (right == false && chosen)
                    Icon(
                      Icons.cancel_rounded,
                      size: 20,
                      color: AisTone.alert.ink(t),
                    ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    final body = context.style(AisMobileType.body);
    final options = switch (q.kind) {
      QuizQuestionKind.single || QuizQuestionKind.multiple => [
        for (final o in q.options)
          option(
            key: 'opt-${o.id}',
            label: LessonMarkdown(body: o.text),
            chosen: picked.contains(o.id),
            right: r?.correctOptions.contains(o.id),
            box: q.kind == QuizQuestionKind.multiple,
            onTap: () {
              if (q.kind == QuizQuestionKind.single) return onAnswer(o.id);
              final next = {...picked};
              next.contains(o.id) ? next.remove(o.id) : next.add(o.id);
              onAnswer(next.isEmpty ? null : next.toList());
            },
          ),
      ],
      QuizQuestionKind.trueFalse => [
        for (final v in const [true, false])
          option(
            key: 'opt-$v',
            label: Text(v ? l.quizTrue : l.quizFalse, style: body),
            chosen: answer == v,
            right: r?.correctAnswer == null ? null : r!.correctAnswer == v,
            box: false,
            onTap: () => onAnswer(v),
          ),
      ],
      QuizQuestionKind.short => [
        const SizedBox(height: AisSpace.tight),
        TextField(
          key: const Key('short-answer'),
          controller: typed,
          enabled: !locked,
          maxLength: 200,
          decoration: lessonField(context, l.quizShortHint),
          onChanged: (v) => onAnswer(v.trim().isEmpty ? null : v),
        ),
        if (r != null && r.acceptedAnswers.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(
            l.quizAccepted(r.acceptedAnswers.join(' · ')),
            style: context.style(
              AisMobileType.label,
              (r.right ? AisTone.positive : AisTone.alert).ink(t),
            ),
          ),
        ],
      ],
    };

    return _Sheet(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  l.quizQuestionOf(index + 1, count),
                  style: context
                      .style(AisMobileType.caption, t.colorAccentIndigo)
                      .copyWith(fontWeight: AisWeight.bold),
                ),
              ),
              if (r != null)
                StatusPill(
                  label: r.right ? l.quizRight : l.quizWrong,
                  tone: r.right ? AisTone.positive : AisTone.alert,
                  icon: r.right ? Icons.check_rounded : Icons.close_rounded,
                )
              else
                Text(
                  l.quizPoints(q.points),
                  style: context.style(AisMobileType.caption, t.colorTextMuted),
                ),
            ],
          ),
          const SizedBox(height: AisSpace.tight),
          LessonMarkdown(body: q.prompt),
          if (q.kind == QuizQuestionKind.multiple)
            Text(
              l.quizPickAll,
              style: context.style(AisMobileType.caption, t.colorTextMuted),
            ),
          ...options,
          if (missing) ...[
            const SizedBox(height: 6),
            Text(
              l.quizNeedsAnswer,
              style: context.style(AisMobileType.label, AisTone.alert.ink(t)),
            ),
          ],
          if (r?.explanation case final why? when why.trim().isNotEmpty) ...[
            const SizedBox(height: AisSpace.base),
            Container(
              padding: const EdgeInsets.all(AisSpace.base),
              decoration: BoxDecoration(
                color: t.colorSurfacePaper,
                borderRadius: BorderRadius.circular(AisMobileRadius.control),
              ),
              child: LessonMarkdown(body: why),
            ),
          ],
        ],
      ),
    );
  }
}

// --------------------------------------------------------------- assignment

/// An assignment: the brief, what was handed in before and what the teacher
/// said, and - until it is passed - a place to hand in words, photos of a
/// notebook, or a PDF. The teacher's "passed" finishes the lesson.
class AssignmentLessonView extends ConsumerStatefulWidget {
  const AssignmentLessonView({
    super.key,
    required this.lessonId,
    required this.seatId,
    required this.onPassed,
  });

  final String lessonId;
  final String? seatId;
  final VoidCallback onPassed;

  @override
  ConsumerState<AssignmentLessonView> createState() =>
      _AssignmentLessonViewState();
}

class _AssignmentLessonViewState extends ConsumerState<AssignmentLessonView> {
  LearnerAssignment? _a;
  Object? _error;
  final _words = TextEditingController();
  final List<PickedFile> _files = [];
  bool _sending = false;
  bool _tried = false;
  String? _problem;
  Object? _sendError;
  String _key = newIdempotencyKey();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _words.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final a = await ref
          .read(lessonContentGatewayProvider)
          .assignment(widget.lessonId, seatId: widget.seatId);
      if (!mounted) return;
      setState(() => _a = a);
      if (a.state == SubmissionState.passed) widget.onPassed();
    } on Object catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _pick({required bool photo}) async {
    final l = AppLocalizations.of(context);
    final picker = ref.read(attachmentPickerProvider);
    final PickedAttachment? got;
    try {
      got = photo ? await picker.photo(camera: false) : await picker.document();
    } on Object {
      return;
    }
    if (got == null || !mounted) return;
    final ext = got.name.split('.').last.toLowerCase();
    final type = handedInTypes[ext];
    setState(() {
      if (type == null) {
        _problem = l.assignmentFileType;
      } else if (got!.bytes.length > maxHandedInBytes) {
        _problem = l.assignmentFileTooBig;
      } else if (_files.length >= maxHandedInFiles) {
        _problem = l.assignmentTooManyFiles(maxHandedInFiles);
      } else {
        _problem = null;
        _files.add(
          PickedFile(name: got.name, bytes: got.bytes, contentType: type),
        );
        _key = newIdempotencyKey();
      }
    });
  }

  Future<void> _handIn(LearnerAssignment a) async {
    setState(() => _tried = true);
    final words = a.acceptsText ? _words.text.trim() : '';
    if (words.isEmpty && _files.isEmpty) return;
    setState(() {
      _sending = true;
      _sendError = null;
    });
    try {
      final next = await ref
          .read(lessonContentGatewayProvider)
          .handIn(
            widget.lessonId,
            body: words.isEmpty ? null : words,
            files: List.of(_files),
            idempotencyKey: _key,
            seatId: widget.seatId,
          );
      if (!mounted) return;
      setState(() {
        _a = next;
        _sending = false;
        _tried = false;
        _files.clear();
        _words.clear();
        _key = newIdempotencyKey();
      });
    } on Object catch (e) {
      if (!mounted) return;
      setState(() {
        _sending = false;
        _sendError = e;
      });
      // Passed meanwhile: show what the teacher said.
      if (LearnFailure.of(e).kind == LearnFailureKind.alreadyHeld) _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    if (_error != null) return _Failure(error: _error!, onRetry: _load);
    final a = _a;
    if (a == null) return const _SheetSkeleton();
    final latest = a.rounds.isEmpty ? null : a.rounds.first;
    final open = a.state != SubmissionState.passed;
    final nothing = _tried && _words.text.trim().isEmpty && _files.isEmpty;

    return Column(
      key: const Key('lesson-assignment'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Sheet(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Icon(
                    Icons.assignment_rounded,
                    size: 18,
                    color: t.colorAccentIndigo,
                  ),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      l.assignmentBrief,
                      style: context
                          .style(AisMobileType.caption, t.colorAccentIndigo)
                          .copyWith(fontWeight: AisWeight.bold),
                    ),
                  ),
                  if (a.suggestedDays != null)
                    StatusPill(
                      label: l.assignmentSuggestedDays(a.suggestedDays!),
                      tone: AisTone.neutral,
                      icon: Icons.schedule_rounded,
                    ),
                ],
              ),
              const SizedBox(height: AisSpace.tight),
              LessonMarkdown(body: a.brief, images: a.images),
            ],
          ),
        ),
        const SizedBox(height: AisSpace.base),
        if (latest != null) ...[
          _Note(
            key: const Key('assignment-state'),
            tone: switch (latest.state) {
              SubmissionState.passed => AisTone.positive,
              SubmissionState.needsWork => AisTone.attention,
              _ => AisTone.info,
            },
            icon: switch (latest.state) {
              SubmissionState.passed => Icons.emoji_events_rounded,
              SubmissionState.needsWork => Icons.edit_note_rounded,
              _ => Icons.hourglass_top_rounded,
            },
            title: switch (latest.state) {
              SubmissionState.passed =>
                latest.scorePct == null
                    ? l.assignmentPassed
                    : l.assignmentPassedScore(latest.scorePct!),
              SubmissionState.needsWork => l.assignmentNeedsWork,
              _ => l.assignmentWaiting,
            },
            body: latest.feedback,
          ),
          const SizedBox(height: AisSpace.base),
          for (final r in a.rounds) ...[
            _RoundCard(round: r),
            const SizedBox(height: AisSpace.tight),
          ],
          const SizedBox(height: AisSpace.tight),
        ],
        if (open)
          _Sheet(
            key: const Key('assignment-form'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  latest == null
                      ? l.assignmentYourWork
                      : l.assignmentHandInAgainTitle,
                  style: context.style(AisMobileType.subtitle),
                ),
                if (latest?.state == SubmissionState.submitted) ...[
                  const SizedBox(height: 4),
                  Text(
                    l.assignmentReplaces,
                    style: context.style(
                      AisMobileType.caption,
                      t.colorTextMuted,
                    ),
                  ),
                ],
                const SizedBox(height: AisSpace.base),
                if (a.acceptsText)
                  TextField(
                    key: const Key('assignment-words'),
                    controller: _words,
                    enabled: !_sending,
                    minLines: 4,
                    maxLines: 10,
                    maxLength: 10000,
                    onChanged: (_) => setState(() {}),
                    decoration: lessonField(context, l.assignmentWordsHint),
                  ),
                if (a.acceptsFiles) ...[
                  const SizedBox(height: AisSpace.tight),
                  for (final (i, f) in _files.indexed)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: Row(
                        children: [
                          Icon(
                            f.contentType.startsWith('image/')
                                ? Icons.image_rounded
                                : Icons.description_rounded,
                            size: 20,
                            color: t.colorTextMuted,
                          ),
                          const SizedBox(width: AisSpace.tight),
                          Expanded(
                            child: Text(
                              f.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: context.style(AisMobileType.body),
                            ),
                          ),
                          IconButton(
                            tooltip: l.assignmentRemoveFile,
                            icon: const Icon(Icons.close_rounded),
                            onPressed: _sending
                                ? null
                                : () => setState(() => _files.removeAt(i)),
                          ),
                        ],
                      ),
                    ),
                  Wrap(
                    spacing: AisSpace.tight,
                    runSpacing: AisSpace.tight,
                    children: [
                      AisButton(
                        key: const Key('assignment-photo'),
                        label: l.assignmentAddPhoto,
                        icon: Icons.add_photo_alternate_rounded,
                        variant: AisButtonVariant.tonal,
                        size: AisButtonSize.small,
                        onPressed: _sending ? null : () => _pick(photo: true),
                      ),
                      AisButton(
                        key: const Key('assignment-file'),
                        label: l.assignmentAddFile,
                        icon: Icons.attach_file_rounded,
                        variant: AisButtonVariant.tonal,
                        size: AisButtonSize.small,
                        onPressed: _sending ? null : () => _pick(photo: false),
                      ),
                    ],
                  ),
                ],
                if (_problem != null || nothing) ...[
                  const SizedBox(height: AisSpace.tight),
                  Text(
                    _problem ?? l.assignmentNothing,
                    style: context.style(
                      AisMobileType.label,
                      AisTone.alert.ink(t),
                    ),
                  ),
                ],
                if (_sendError != null) ...[
                  const SizedBox(height: AisSpace.base),
                  LearnFailurePanel(
                    error: _sendError!,
                    errorTitle: l.assignmentSendFailed,
                    offlineBody: l.assignmentOfflineBody,
                    compact: true,
                  ),
                ],
                const SizedBox(height: AisSpace.base),
                AisButton(
                  key: const Key('assignment-hand-in'),
                  label: l.assignmentHandIn,
                  icon: Icons.send_rounded,
                  busy: _sending,
                  expand: true,
                  onPressed: _sending ? null : () => _handIn(a),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class _RoundCard extends ConsumerWidget {
  const _RoundCard({required this.round});
  final AssignmentRound round;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final base = Uri.parse(ref.watch(apiBaseUrlProvider));
    return AisCard(
      kind: AisCardKind.outline,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            l.assignmentRound(round.round),
            style: context
                .style(AisMobileType.caption, t.colorTextMuted)
                .copyWith(fontWeight: AisWeight.bold),
          ),
          if (round.body case final words? when words.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(words, style: context.style(AisMobileType.body)),
          ],
          for (final f in round.files)
            TextButton.icon(
              style: TextButton.styleFrom(padding: EdgeInsets.zero),
              onPressed: () => launchUrl(
                base.resolve(f.url),
                mode: LaunchMode.externalApplication,
              ),
              icon: const Icon(Icons.attach_file_rounded, size: 18),
              label: Text(f.name, overflow: TextOverflow.ellipsis),
            ),
        ],
      ),
    );
  }
}
