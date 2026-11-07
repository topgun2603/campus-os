import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../l10n/app_localizations.dart';
import '../ui/kit.dart';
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
    this.compact = false,
  });

  final Object error;
  final String errorTitle;
  final String offlineBody;
  final VoidCallback? onRetry;

  /// For a 404, when the screen has something better to say than "error".
  final String? notFoundTitle;
  final String? notFoundBody;

  /// A strip inside a card rather than a whole screen's panel.
  final bool compact;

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
        compact: compact,
      ),
      LearnFailureKind.forbidden => StatePanel(
        state: ScreenState.noPermission,
        title: l.noPermissionTitle,
        message: l.learnNoPermissionBody,
        compact: compact,
      ),
      LearnFailureKind.notFound when notFoundTitle != null => StatePanel(
        state: ScreenState.empty,
        title: notFoundTitle!,
        message: notFoundBody,
        illustration: CosIllustrationKind.search,
        compact: compact,
      ),
      _ => StatePanel(
        state: ScreenState.error,
        title: errorTitle,
        message: l.errUnknown,
        action: onRetry == null ? null : l.retry,
        onAction: onRetry,
        compact: compact,
      ),
    };
  }
}

/// A pill for a course's state: "Bought", "Finished".
class LearnPill extends StatelessWidget {
  const LearnPill({super.key, required this.label, this.done = false});

  final String label;
  final bool done;

  @override
  Widget build(BuildContext context) => StatusPill(
    label: label,
    tone: done ? CosTone.positive : CosTone.accent,
    icon: done ? Icons.check_rounded : null,
  );
}

/// The Hero tag a course's mark flies under, from the store to the course.
String courseMarkTag(String courseId) => 'course-mark-$courseId';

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
