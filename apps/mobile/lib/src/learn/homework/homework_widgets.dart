import 'package:flutter/material.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/learn/learn_parts.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_models.dart';

/// One piece of homework in a list: the subject's mark, what it is, when it
/// is due, and where the pupil is with it - with the score and a bar once
/// it is marked.
class HomeworkCard extends StatelessWidget {
  const HomeworkCard({
    super.key,
    required this.homework,
    this.queued = false,
    this.onTap,
  });

  final StudentHomework homework;

  /// Handed in on this phone and not yet sent.
  final bool queued;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final h = homework.homework;
    final score = homework.score;
    final late = homework.due() == Due.overdue && !queued;
    return CosCard(
      key: Key('homework-${h.id}'),
      onTap: onTap,
      semanticLabel:
          '${h.subjectName}. ${h.title}. ${dueLine(context, homework)}',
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
                      h.kind == HomeworkKind.assignment
                          ? l.learnHwAssignmentOf(h.subjectName)
                          : h.subjectName,
                    ),
                    const SizedBox(height: 2),
                    Text(h.title, style: context.style(CosMobileType.subtitle)),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        Icon(
                          late
                              ? Icons.error_outline_rounded
                              : Icons.schedule_rounded,
                          size: 15,
                          color: late ? CosTone.alert.ink(t) : t.colorTextMuted,
                        ),
                        const SizedBox(width: 4),
                        Flexible(
                          child: Text(
                            dueLine(context, homework),
                            style: context
                                .style(
                                  CosMobileType.caption,
                                  late
                                      ? CosTone.alert.ink(t)
                                      : t.colorTextMuted,
                                )
                                .copyWith(
                                  fontWeight: late ? CosWeight.semibold : null,
                                ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: CosSpace.base),
          Wrap(
            spacing: CosSpace.tight,
            runSpacing: CosSpace.tight,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HomeworkStatePill(homework: homework, queued: queued),
              if (h.setByName != null)
                Text(
                  l.learnHwSetBy(h.setByName!),
                  style: context.style(CosMobileType.caption, t.colorTextMuted),
                ),
            ],
          ),
          if (score != null) ...[
            const SizedBox(height: CosSpace.base),
            ProgressBar(
              value: score,
              tone: score >= 0.5 ? CosTone.positive : CosTone.attention,
              semanticLabel: l.percentValue((score * 100).round()),
            ),
          ],
          if (queued) ...[
            const SizedBox(height: CosSpace.tight),
            const QueuedMarker(),
          ],
        ],
      ),
    );
  }
}

/// A list's skeleton: three cards' frames.
class HomeworkListSkeleton extends StatelessWidget {
  const HomeworkListSkeleton({super.key, this.cards = 3});

  final int cards;

  @override
  Widget build(BuildContext context) => CosStack(
    children: [
      for (var i = 0; i < cards; i++)
        const CosCard(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SkeletonBox(width: 44, height: 44, radius: CosRadius.inner),
              SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SkeletonText(
                      style: CosMobileType.overline,
                      widthFactor: 0.3,
                    ),
                    SizedBox(height: 6),
                    SkeletonText(style: CosMobileType.subtitle, strong: true),
                    SizedBox(height: 6),
                    SkeletonText(
                      style: CosMobileType.caption,
                      widthFactor: 0.5,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
    ],
  );
}
