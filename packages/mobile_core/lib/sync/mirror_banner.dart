import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../l10n/app_localizations.dart';
import '../theme/cos_tokens.dart';
import '../ui/kit.dart';
import 'local_first.dart';

/// "8:12 AM" if today, else "24 Oct, 8:12 AM": when the phone's copy was last
/// brought up to date.
String lastUpdated(BuildContext context, DateTime at) {
  final locale = Localizations.localeOf(context).toLanguageTag();
  final now = clock.now();
  final time = DateFormat.jm(locale).format(at);
  final today =
      at.year == now.year && at.month == now.month && at.day == now.day;
  return today ? time : '${DateFormat.MMMd(locale).format(at)}, $time';
}

/// The line over a screen drawn from the phone's own copy (S3-MOB-27).
///
/// Nothing while the copy is as fresh as the server's. Offline: the kit's
/// offline banner, "showing what was saved at ...". Online but the refresh is
/// failing: "Could not refresh. Last updated ...", so what is on screen is
/// never mistaken for current. Both only once there is a time to show - with
/// nothing saved the screen is in its offline or error state instead.
class MirrorBanner extends StatelessWidget {
  const MirrorBanner({super.key, required this.feed, this.onRetry});

  final FeedCondition feed;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final at = feed.savedAt;
    if (at == null || !feed.stale) return const SizedBox.shrink();
    final time = lastUpdated(context, at);
    if (feed.offline) {
      return OfflineBanner(offline: true, savedAt: time, onRetry: onRetry);
    }
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Container(
      key: const ValueKey('stale-hint'),
      margin: const EdgeInsets.only(bottom: CosSpace.base),
      padding: const EdgeInsetsDirectional.only(
        start: CosSpace.base + 2,
        top: 6,
        bottom: 6,
        end: 4,
      ),
      decoration: BoxDecoration(
        color: t.stateOfflineBg,
        borderRadius: BorderRadius.circular(CosRadius.inner),
      ),
      child: Row(
        children: [
          Icon(Icons.history_rounded, size: 20, color: t.stateOfflineInk),
          const SizedBox(width: CosSpace.tight + 2),
          Expanded(
            child: Text(
              l.mirrorStale(time),
              style: context
                  .style(CosMobileType.caption, t.stateOfflineInk)
                  .copyWith(fontWeight: CosWeight.semibold),
            ),
          ),
          if (onRetry != null)
            CosIconButton(
              icon: Icons.refresh_rounded,
              tooltip: l.retry,
              onPressed: onRetry,
              color: t.stateOfflineInk,
            ),
        ],
      ),
    );
  }
}
