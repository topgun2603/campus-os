import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import '../parent/parent_parts.dart';
import 'ai_readings.dart';

/// A child's AI reading (S4-MOB-30), read-only: the newest reading their
/// teacher checked, then the earlier ones below.
///
/// Each reading leads with what is going well and the next steps, then what
/// to work on, worded as the teacher approved it, and says plainly that it
/// was written with AI and checked by the teacher named, on the day.
///
/// Five states: the skeleton while asking; empty when no reading has been
/// checked yet (or consent to AI reading is not in force, which it says);
/// the phone's copy with its age when offline (or the offline panel when
/// nothing was kept); the error panel; and no-permission.
class AiReadingsScreen extends ConsumerWidget {
  const AiReadingsScreen({super.key, required this.studentId});

  final String studentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(aiReadingsProvider(studentId));
    final notifier = ref.read(aiReadingsProvider(studentId).notifier);

    final List<Widget> content;
    final fetched = state.value;
    if (fetched == null) {
      content = [
        if (state.error case final ParentFailure failure)
          failurePanel(
            context,
            failure,
            forbidden: l.readingNotShared,
            onRetry: notifier.refresh,
          )
        else if (state.hasError)
          failurePanel(
            context,
            const ParentFailure(ParentFailureKind.server),
            onRetry: notifier.refresh,
          )
        else
          const Shimmer(
            key: Key('state-loading'),
            child: CosStack(
              gap: CosSpace.loose,
              children: [
                SkeletonInsightCard(visual: false),
                SkeletonInsightCard(visual: false),
              ],
            ),
          ),
      ];
    } else if (fetched.value.latest == null) {
      final consentOff = !fetched.value.consentInForce;
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        StatePanel(
          key: Key(consentOff ? 'reading-consent-off' : 'reading-none'),
          state: ScreenState.empty,
          title: consentOff ? l.readingConsentOffTitle : l.readingNoneTitle,
          message: consentOff ? l.readingConsentOffBody : l.readingNoneBody,
        ),
      ];
    } else {
      final v = fetched.value;
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        _ReadingCard(reading: v.latest!, key: const Key('reading-latest')),
        if (v.earlier.isNotEmpty) ...[
          CosSectionHeader(title: l.readingEarlier),
          for (final r in v.earlier)
            _ReadingCard(reading: r, key: ValueKey('reading-${r.id}')),
        ],
      ];
    }

    return Scaffold(
      appBar: CosAppBar(title: l.readingTitle),
      body: RefreshIndicator(
        onRefresh: notifier.refresh,
        child: ListView(
          key: const Key('ai-readings'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.only(
            top: CosSpace.loose,
            bottom: CosSpace.section + MediaQuery.viewPaddingOf(context).bottom,
          ),
          children: [
            CosContent(
              child: CosStack(gap: CosSpace.base, children: content),
            ),
          ],
        ),
      ),
    );
  }
}

/// "14 Nov 2026", in the reader's language: a reading may be from last year.
String readingDate(BuildContext context, DateTime d) =>
    DateFormat.yMMMd(Localizations.localeOf(context).toLanguageTag()).format(d);

class _ReadingCard extends StatelessWidget {
  const _ReadingCard({super.key, required this.reading});

  final ApprovedReading reading;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return CosCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                Icons.auto_awesome_rounded,
                size: 18,
                color: t.colorTextMuted,
              ),
              const SizedBox(width: CosSpace.tight),
              Expanded(
                child: Text(
                  l.readingCheckedBy(
                    reading.approvedBy,
                    readingDate(context, reading.approvedAt),
                  ),
                  key: const Key('reading-label'),
                  style: context.style(CosMobileType.caption, t.colorTextMuted),
                ),
              ),
            ],
          ),
          const SizedBox(height: CosSpace.tight),
          Text(reading.summary, style: context.style(CosMobileType.body)),
          if (reading.strengths.isNotEmpty)
            _Points(
              title: l.readingStrengths,
              icon: Icons.thumb_up_alt_rounded,
              tone: CosTone.positive,
              points: reading.strengths,
            ),
          if (reading.nextSteps.isNotEmpty)
            _Points(
              title: l.readingNextSteps,
              icon: Icons.arrow_forward_rounded,
              tone: CosTone.info,
              points: [
                for (final s in reading.nextSteps) ReadingPoint(point: s),
              ],
            ),
          if (reading.concerns.isNotEmpty)
            _Points(
              title: l.readingConcerns,
              icon: Icons.flag_rounded,
              tone: CosTone.attention,
              points: reading.concerns,
            ),
        ],
      ),
    );
  }
}

class _Points extends StatelessWidget {
  const _Points({
    required this.title,
    required this.icon,
    required this.tone,
    required this.points,
  });

  final String title;
  final IconData icon;
  final CosTone tone;
  final List<ReadingPoint> points;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Padding(
      padding: const EdgeInsets.only(top: CosSpace.base),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(title, style: context.style(CosMobileType.label)),
          for (final p in points)
            Padding(
              padding: const EdgeInsets.only(top: CosSpace.tight),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Icon(icon, size: 16, color: tone.ink(t)),
                  ),
                  const SizedBox(width: CosSpace.tight),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(p.point, style: context.style(CosMobileType.body)),
                        for (final f in p.figures)
                          Text(
                            '${f.label}: ${f.value}',
                            style: context.style(
                              CosMobileType.caption,
                              t.colorTextMuted,
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
