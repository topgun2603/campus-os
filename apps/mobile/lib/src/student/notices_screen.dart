import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'student_models.dart';
import 'student_providers.dart';
import 'student_widgets.dart';
import 'today_tab.dart';

/// Every notice from the school to the pupil, pinned first, each in full.
class NoticesScreen extends ConsumerWidget {
  const NoticesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final notices = ref.watch(announcementsProvider);
    return Scaffold(
      appBar: AisAppBar(title: l.studentNoticesTitle),
      body: ListView(
        key: const Key('notices-screen'),
        padding: const EdgeInsets.only(
          top: AisSpace.base,
          bottom: AisSpace.section,
        ),
        children: [
          AisContent(
            child: notices.when(
              data: (all) => all.isEmpty
                  ? StatePanel(
                      state: ScreenState.empty,
                      title: l.studentNoticesEmptyTitle,
                      message: l.studentNoticesEmptyBody,
                    )
                  : AisStack(
                      children: [
                        for (final a in pinnedFirst(all)) _Notice(notice: a),
                      ],
                    ),
              error: (error, _) => StudentFailurePanel(
                error: error,
                feature: l.studentNoticesTitle,
                errorTitle: l.studentNoticesError,
                onRetry: () => ref.invalidate(announcementsProvider),
              ),
              loading: () => const Shimmer(
                key: Key('state-loading'),
                child: AisStack(
                  children: [
                    SkeletonInsightCard(visual: false),
                    SkeletonInsightCard(visual: false),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.notice});

  final Announcement notice;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final a = notice;
    return AisCard(
      key: Key('notice-card-${a.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Wraps rather than squeezes: at large text in Hindi the pin's
          // pill and the byline do not share a line.
          Wrap(
            spacing: AisSpace.tight,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (a.pinned)
                StatusPill(
                  label: l.studentPinned,
                  tone: AisTone.info,
                  icon: Icons.push_pin_rounded,
                ),
              Text(
                l.studentNoticeFrom(
                  a.from,
                  postedWords(l, context, a.postedAt),
                ),
                style: context.style(AisMobileType.caption, t.colorTextMuted),
              ),
            ],
          ),
          const SizedBox(height: AisSpace.tight),
          Text(a.title, style: context.style(AisMobileType.title)),
          const SizedBox(height: 4),
          Text(
            a.body,
            style: context.style(AisMobileType.body, t.colorTextSecondary),
          ),
        ],
      ),
    );
  }
}
