import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'attendance_math.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'parent_models.dart';
import 'parent_parts.dart';
import 'parent_providers.dart';

/// The school's notices: posts in the announcement channels this parent is
/// seated in, newest first, grouped by day.
///
/// Read-only, like the channels themselves are for a parent. There is no
/// separate notices API: an announcement is a chat channel of kind
/// `announcement` (S3-API-12), so this reads those channels' feeds. Replying
/// and reacting belong to Messages (S3-MOB-16).
class NoticesScreen extends ConsumerWidget {
  const NoticesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final board = ref.watch(noticesProvider);
    final notifier = ref.read(noticesProvider.notifier);

    final List<Widget> content;
    final fetched = board.value;
    if (fetched == null) {
      content = [
        if (board.error case final ParentFailure failure)
          failurePanel(
            context,
            failure,
            forbidden: l.parentNoticesNotShared,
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
    } else if (fetched.value.notices.isEmpty) {
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh),
        StatePanel(
          state: ScreenState.empty,
          title: l.parentNoticesNone,
          message: l.parentNoticesNoneBody,
        ),
      ];
    } else {
      final notices = fetched.value.notices;
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh),
        for (var i = 0; i < notices.length; i++) ...[
          if (i == 0 || dayOnly(notices[i].at) != dayOnly(notices[i - 1].at))
            CosSectionHeader(title: dayDate(context, notices[i].at)),
          _NoticeCard(notice: notices[i]),
        ],
      ];
    }

    return Scaffold(
      appBar: CosAppBar(title: l.parentNoticesTitle),
      body: RefreshIndicator(
        onRefresh: notifier.refresh,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.only(
            top: CosSpace.loose,
            bottom: CosSpace.section,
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

class _NoticeCard extends StatelessWidget {
  const _NoticeCard({required this.notice});

  final Notice notice;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final n = notice;
    return CosCard(
      key: ValueKey('notice-${n.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              ModuleMark(
                icon: Icons.campaign_rounded,
                hue: CosHue.operations,
                size: 28,
              ),
              const SizedBox(width: CosSpace.tight),
              Expanded(child: CosOverline(n.channelName)),
            ],
          ),
          const SizedBox(height: CosSpace.base),
          if (n.withdrawn || n.body == null)
            Text(
              l.chatWithdrawn,
              style: context
                  .style(CosMobileType.body, t.colorTextMuted)
                  .copyWith(fontStyle: FontStyle.italic),
            )
          else
            SelectableText(n.body!, style: context.style(CosMobileType.body)),
          const SizedBox(height: CosSpace.tight),
          Text(
            l.parentNoticeBy(n.author, timeOfDay(context, n.at)),
            style: context.style(CosMobileType.caption, t.colorTextMuted),
          ),
        ],
      ),
    );
  }
}
