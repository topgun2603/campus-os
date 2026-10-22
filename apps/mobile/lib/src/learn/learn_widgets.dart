import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import '../widgets/state_panel.dart';
import 'learn_failure.dart';

/// A failed load as one of the design system's screen states.
///
/// Offline is drawn as offline and a refusal as no-permission, never as an
/// empty list: "no courses" and "could not ask" are different things to tell
/// a parent.
class LearnFailurePanel extends StatelessWidget {
  const LearnFailurePanel({
    super.key,
    required this.error,
    required this.errorTitle,
    required this.offlineBody,
    this.onRetry,
    this.notFoundTitle,
    this.notFoundBody,
  });

  final Object error;
  final String errorTitle;
  final String offlineBody;
  final VoidCallback? onRetry;

  /// For a 404, when the screen has something better to say than "error".
  final String? notFoundTitle;
  final String? notFoundBody;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final failure = LearnFailure.of(error);
    return switch (failure.kind) {
      LearnFailureKind.offline => StatePanel(
        state: ScreenState.offline,
        title: l.offlineTitle,
        message: offlineBody,
        action: onRetry == null ? null : l.retry,
        onAction: onRetry,
      ),
      LearnFailureKind.forbidden => StatePanel(
        state: ScreenState.noPermission,
        title: l.noPermissionTitle,
        message: l.learnNoPermissionBody,
      ),
      LearnFailureKind.notFound when notFoundTitle != null => StatePanel(
        state: ScreenState.empty,
        title: notFoundTitle!,
        message: notFoundBody,
      ),
      _ => StatePanel(
        state: ScreenState.error,
        title: errorTitle,
        message: l.errUnknown,
        action: onRetry == null ? null : l.retry,
        onAction: onRetry,
      ),
    };
  }
}

/// Grey bars in the shape of the rows they stand in for, so nothing moves
/// when the data lands (the design system's loading rule).
class SkeletonRows extends StatelessWidget {
  const SkeletonRows({super.key, this.count = 4});

  final int count;

  @override
  Widget build(BuildContext context) {
    final t = AisTokens.of(context);
    Widget bar(double width, double height) => Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: t.stateLoadingBg,
        borderRadius: BorderRadius.circular(AisRadius.chip),
      ),
    );
    return Column(
      key: const Key('state-loading'),
      children: [
        for (var i = 0; i < count; i++) ...[
          Card(
            child: Padding(
              padding: const EdgeInsets.all(AisSpace.loose),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        bar(200, 16),
                        const SizedBox(height: AisSpace.tight),
                        bar(140, 12),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: AisSpace.tight),
        ],
      ],
    );
  }
}

/// A pill in the design system's colours: "Bought", "Finished".
class LearnPill extends StatelessWidget {
  const LearnPill({super.key, required this.label, this.done = false});

  final String label;
  final bool done;

  @override
  Widget build(BuildContext context) {
    final t = AisTokens.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AisSpace.tight,
        vertical: AisSpace.tight / 2,
      ),
      decoration: BoxDecoration(
        color: done ? t.pillPaidBg : t.pillSelectedBg,
        borderRadius: BorderRadius.circular(AisRadius.pill),
      ),
      child: Text(
        label,
        style: Theme.of(context).textTheme.bodySmall?.copyWith(
          color: done ? t.pillPaidInk : t.pillSelectedInk,
          fontWeight: AisWeight.bold,
        ),
      ),
    );
  }
}

/// Paise as rupees, grouped the Indian way: ₹1,23,456.00. The same digits in
/// both languages, as on a bank statement.
String rupees(int paise) => NumberFormat.currency(
  locale: 'en_IN',
  symbol: '₹',
  decimalDigits: 2,
).format(paise / 100);

/// A GST rate in basis points as a percentage: 1800 is "18".
String percent(int basisPoints) {
  final whole = basisPoints ~/ 100;
  final rest = basisPoints % 100;
  return rest == 0
      ? '$whole'
      : '$whole.${rest.toString().padLeft(2, '0').replaceAll(RegExp(r'0$'), '')}';
}

/// Whole minutes, rounded down, from milliseconds.
int minutes(int ms) => ms ~/ 60000;
