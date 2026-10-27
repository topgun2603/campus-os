import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../l10n/app_localizations.dart';
import '../sync/mirror_banner.dart';
import '../theme/ais_tokens.dart';
import '../ui/kit.dart';
import 'children.dart';
import 'fees_pay.dart';
import 'parent_failure.dart';
import 'parent_models.dart';
import 'parent_providers.dart';
import 'pay_amount_sheet.dart';

/// Small pieces the parent's screens share: dates and money in the reader's
/// language, the states a failed call turns into, and the pay button.

/// An amount the phone worked out itself, written the way the server writes
/// the ones it sends: "₹4,200", Indian grouping, paise only when there are
/// any.
String rupeesFromPaise(int paise) => NumberFormat.currency(
  locale: 'en_IN',
  symbol: '₹',
  decimalDigits: paise % 100 == 0 ? 0 : 2,
).format(paise / 100);

String _locale(BuildContext context) =>
    Localizations.localeOf(context).toLanguageTag();

/// "10 Nov".
String shortDate(BuildContext context, DateTime d) =>
    DateFormat.MMMd(_locale(context)).format(d);

/// "Tue, 14 Oct".
String dayDate(BuildContext context, DateTime d) =>
    DateFormat.MMMEd(_locale(context)).format(d);

/// "14 October".
String longDate(BuildContext context, DateTime d) =>
    DateFormat.MMMMd(_locale(context)).format(d);

/// "October 2026".
String monthYear(BuildContext context, DateTime d) =>
    DateFormat.yMMMM(_locale(context)).format(d);

/// "8:12 AM".
String timeOfDay(BuildContext context, DateTime d) =>
    DateFormat.jm(_locale(context)).format(d);

/// When something was saved: the time if today, else the date and time.
String savedAt(BuildContext context, DateTime d) {
  final now = clock.now();
  return d.year == now.year && d.month == now.month && d.day == now.day
      ? timeOfDay(context, d)
      : '${shortDate(context, d)}, ${timeOfDay(context, d)}';
}

/// Short day names, [count] of them from Monday.
List<String> weekdayLabels(BuildContext context, {int count = 7}) {
  final monday = DateTime(2026, 10, 19);
  final format = DateFormat.E(_locale(context));
  return [
    for (var i = 0; i < count; i++)
      format.format(monday.add(Duration(days: i))),
  ];
}

/// Whole rupees, grouped the Indian way: ₹1,23,456. For sums the phone adds
/// up from amounts the server stated; a single amount shows the server's own
/// display string.
String wholeRupees(int paise) => NumberFormat.currency(
  locale: 'en_IN',
  symbol: '₹',
  decimalDigits: paise % 100 == 0 ? 0 : 2,
).format(paise / 100);

/// "96%".
String percentText(double value) => '${value.round()}%';

/// The first name: "Kavya" from "Kavya Iyer". A sentence on a phone names
/// the child the way the family does.
String firstName(String fullName) {
  final parts = fullName.trim().split(RegExp(r'\s+'));
  return parts.isEmpty || parts.first.isEmpty ? fullName : parts.first;
}

/// What a failed call turns into on screen, by why it failed.
///
/// [compact] for a failure inside a card that has other content around it.
/// [forbidden] names what is not shared with this login; [unavailable] what
/// will appear here once the school's system offers it.
Widget failurePanel(
  BuildContext context,
  ParentFailure failure, {
  required VoidCallback onRetry,
  bool compact = false,
  String? forbidden,
  ({String title, String message})? unavailable,
}) {
  final l = AppLocalizations.of(context);
  return switch (failure.kind) {
    ParentFailureKind.offline => StatePanel(
      state: ScreenState.offline,
      title: l.offlineTitle,
      message: l.parentOfflineNothingSaved,
      action: l.retry,
      onAction: onRetry,
      compact: compact,
    ),
    ParentFailureKind.forbidden || ParentFailureKind.notFound => StatePanel(
      state: ScreenState.noPermission,
      title: l.noPermissionTitle,
      message: forbidden ?? l.noPermissionBody,
      compact: compact,
    ),
    ParentFailureKind.unavailable => StatePanel(
      state: ScreenState.empty,
      title: unavailable?.title ?? l.parentComingTitle,
      message: unavailable?.message ?? l.parentComingBody,
      compact: compact,
    ),
    _ => StatePanel(
      state: ScreenState.error,
      title: l.parentErrorTitle,
      message: '${l.errUnknown} ${l.nothingWritten}',
      traceId: failure.traceId,
      action: l.retry,
      onAction: onRetry,
      compact: compact,
    ),
  };
}

/// The offline strip over content that was fetched earlier and could not be
/// refreshed: what is shown, and when it was saved.
class StaleBanner extends StatelessWidget {
  const StaleBanner({
    super.key,
    required this.fetched,
    this.onRetry,
    this.hint = false,
  });

  final Fetched<Object?> fetched;
  final VoidCallback? onRetry;

  /// Also say "could not refresh, last updated ..." when the network is
  /// there but the last refresh failed (the screens that read the phone's own
  /// copy, S3-MOB-27, where what is shown may be older than the server's).
  final bool hint;

  @override
  Widget build(BuildContext context) {
    if (hint && fetched.failure != null && !fetched.offline) {
      return MirrorBanner(
        feed: FeedCondition(failed: true, savedAt: fetched.at),
        onRetry: onRetry,
      );
    }
    return ParentOfflineBanner(
      offline: fetched.offline,
      savedAt: savedAt(context, fetched.at),
      onRetry: onRetry,
    );
  }
}

/// The kit's [OfflineBanner], put in and taken out rather than toggled when
/// the phone asks for less motion.
///
/// Toggled with "Remove animations" on, the kit's banner animates its size
/// over zero time, and Flutter's AnimatedSize asserts that it re-dirtied
/// itself during layout (found by this item's tests; reported for the kit).
/// Inserted already offline, it lays out once and nothing moves - which is
/// what reduced motion asks for anyway.
class ParentOfflineBanner extends StatelessWidget {
  const ParentOfflineBanner({
    super.key,
    required this.offline,
    required this.savedAt,
    this.onRetry,
  });

  final bool offline;
  final String savedAt;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    if (context.reduceMotion && !offline) return const SizedBox.shrink();
    return OfflineBanner(offline: offline, savedAt: savedAt, onRetry: onRetry);
  }
}

/// The selected child, or nothing: every parent screen follows the
/// switcher, and draws nothing of its own until there is a child to show.
Child? selectedChildOf(WidgetRef ref) => ref.watch(selectedChildProvider).value;

/// The pay button and what happened when it was pressed, for one child.
///
/// [invoice] pays that bill; null pays the oldest one still owed (the home's
/// one tap). [amount] is what the button says - the server's figure.
class PayAction extends ConsumerWidget {
  const PayAction({
    super.key,
    required this.child,
    required this.amount,
    this.invoice,
    this.primary = true,
    this.buttonKey,
  });

  final Child child;
  final String amount;
  final Invoice? invoice;
  final bool primary;

  /// The button's key, where the same bill has two buttons on one screen.
  final String? buttonKey;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(payProvider(child.id));
    final controller = ref.read(payProvider(child.id).notifier);
    String describe(Invoice? bill) => l.parentPayDescription(
      bill?.title ?? l.parentFeesLabel,
      child.fullName,
    );

    // An outcome that belongs to another bill than this button's.
    final mine = switch (state) {
      PayOpening(:final invoice) ||
      PayPaying(:final invoice) ||
      PayConfirming(:final invoice) ||
      PayDone(:final invoice) ||
      PayAwaitingBank(
        :final invoice,
      ) => this.invoice == null || invoice.id == this.invoice!.id,
      _ => true,
    };
    final shown = mine ? state : const PayIdle();

    /*
     * One bill: the family chooses how much (S2-PAY-12). What is left is
     * what it owes less the payments still in progress on it - the figure
     * the server holds back - so the sheet offers no more than the server
     * would accept. With all of it in progress, there is nothing to start.
     */
    final bill = invoice;
    final held = bill == null
        ? 0
        : (ref.watch(childPaymentsInProgressProvider(child.id)).value ??
                  const <PaymentInProgress>[])
              .where((p) => p.invoiceId == bill.id)
              .fold<int>(0, (sum, p) => sum + p.amount.paise);
    final leftPaise = bill == null ? 0 : bill.owed.paise - held;

    if (bill != null && leftPaise <= 0 && held > 0 && !shown.busy) {
      return InlineNotice(
        key: ValueKey('pay-held-${bill.id}'),
        message: l.parentPayAllInProgress,
        tone: AisTone.info,
      );
    }

    Future<void> chooseAndPay(Invoice bill) async {
      final paise = await showPayAmountSheet(
        context,
        invoice: bill,
        childName: child.fullName,
        leftPaise: leftPaise,
        inProgressPaise: held,
      );
      if (paise == null) return;
      await controller.pay(
        bill,
        description: describe(bill),
        amountPaise: paise,
      );
    }

    final button = AisButton(
      key: ValueKey(buttonKey ?? 'pay-${invoice?.id ?? child.id}'),
      label: l.parentPayAmount(held > 0 ? rupeesFromPaise(leftPaise) : amount),
      icon: Icons.lock_rounded,
      variant: primary ? AisButtonVariant.primary : AisButtonVariant.secondary,
      size: primary ? AisButtonSize.medium : AisButtonSize.small,
      expand: primary,
      busy: shown.busy,
      done: shown is PayDone,
      doneLabel: l.parentPaid,
      onPressed: shown.busy
          ? null
          : () => bill == null
                ? controller.payOldest(describe: describe)
                : chooseAndPay(bill),
    );

    final outcome = _outcome(context, l, shown, controller);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (shown is! PayRefused ||
            shown.failure.kind != ParentFailureKind.forbidden)
          button,
        if (outcome != null) ...[
          const SizedBox(height: AisSpace.tight),
          Swap(child: outcome),
        ],
      ],
    );
  }

  Widget? _outcome(
    BuildContext context,
    AppLocalizations l,
    PayState state,
    PayController controller,
  ) {
    final t = context.tokens;
    return switch (state) {
      PayPaying() || PayConfirming() => Text(
        state is PayPaying ? l.parentPayInSheet : l.parentPayConfirming,
        key: const ValueKey('pay-progress'),
        style: context.style(AisMobileType.caption, t.colorTextMuted),
      ),
      PayDone(:final amountPaise) => InlineNotice(
        key: const ValueKey('pay-done'),
        message: l.parentPayDone(wholeRupees(amountPaise)),
        tone: AisTone.positive,
      ),
      PayAwaitingBank() => Column(
        key: const ValueKey('pay-awaiting'),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          InlineNotice(message: l.parentPayAwaiting, tone: AisTone.info),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: AisButton(
              label: l.parentPayCheckAgain,
              variant: AisButtonVariant.text,
              size: AisButtonSize.small,
              onPressed: controller.checkAgain,
            ),
          ),
        ],
      ),
      PayNotPaid(:final failed) => InlineNotice(
        key: const ValueKey('pay-not-paid'),
        message: failed ? l.parentPayFailed : l.parentPayClosed,
        tone: failed ? null : AisTone.neutral,
      ),
      PayNothingDue() => InlineNotice(
        key: const ValueKey('pay-nothing'),
        message: l.parentPayNothingDue,
        tone: AisTone.positive,
      ),
      PayRefused(:final failure) => switch (failure.kind) {
        // Today's answer for every parent: said kindly, with what to do.
        ParentFailureKind.forbidden => StatePanel(
          key: const ValueKey('pay-forbidden'),
          state: ScreenState.noPermission,
          title: l.parentPayNotAllowedTitle,
          message: l.parentPayNotAllowedBody,
          compact: true,
        ),
        ParentFailureKind.unavailable => StatePanel(
          key: const ValueKey('pay-unavailable'),
          state: ScreenState.empty,
          title: l.parentPayUnavailableTitle,
          message: l.parentPayUnavailableBody,
          compact: true,
        ),
        ParentFailureKind.offline => InlineNotice(
          key: const ValueKey('pay-offline'),
          message: l.parentPayOffline,
          offline: true,
        ),
        ParentFailureKind.alreadyPaid => InlineNotice(
          key: const ValueKey('pay-already'),
          message: l.parentPayAlreadyPaid,
          tone: AisTone.positive,
        ),
        ParentFailureKind.notPayable => InlineNotice(
          key: const ValueKey('pay-not-payable'),
          message: l.parentPayNotPayable,
        ),
        _ => InlineNotice(
          key: const ValueKey('pay-error'),
          message: '${l.errUnknown} ${l.parentPayNothingCharged}',
        ),
      },
      _ => null,
    };
  }
}
