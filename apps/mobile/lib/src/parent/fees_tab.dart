import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'child_switcher.dart';
import 'package:campus_os_mobile_core/parent/children.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'parent_models.dart';
import 'parent_parts.dart';
import 'parent_providers.dart';
import 'parent_routes.dart';

/// The Fees tab: what the family owes this year, then each child, each
/// opening their bills, their receipts and the pay button.
///
/// One login per family, so the tab is the family's rather than the
/// selected child's: a parent paying for two children wants both in one
/// place. The year's billed and collected are the family's because the API
/// has no per-child filter for them; what each child owes is per child.
class FeesTab extends ConsumerWidget {
  const FeesTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final fees = ref.watch(feesProvider);
    final notifier = ref.read(feesProvider.notifier);
    final children = ref.watch(childrenProvider);
    final fetched = fees.value;

    final List<Widget> content;
    if (children.hasError || children.value?.isEmpty == true) {
      content = [const ParentChildState()];
    } else if (fetched == null) {
      content = [
        if (fees.error case final ParentFailure failure)
          failurePanel(
            context,
            failure,
            forbidden: l.parentFeesNotShared,
            onRetry: notifier.refresh,
          )
        else
          const Shimmer(
            key: Key('state-loading'),
            child: AisStack(
              gap: AisSpace.loose,
              children: [SkeletonStatTile(), SkeletonList(rows: 2)],
            ),
          ),
      ];
    } else {
      final overview = fetched.value;
      final kids = children.value ?? const <Child>[];
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh),
        _FamilySummary(overview: overview),
        AisSectionHeader(title: l.parentFeesByChild),
        if (kids.isEmpty)
          const SkeletonList(rows: 2)
        else
          AisCard(
            padding: EdgeInsets.zero,
            child: AisListGroup(
              children: [
                for (final c in kids)
                  _ChildFeesRow(child: c, dues: overview.duesFor(c.id)),
              ],
            ),
          ),
        Text(
          l.parentFeesHowPaid,
          style: context.style(
            AisMobileType.caption,
            context.tokens.colorTextMuted,
          ),
        ),
      ];
    }

    return AisTabPage(
      header: AisPageHeader(
        title: l.navFees,
        subtitle: fetched == null
            ? null
            : l.parentFeesYearLabel(fetched.value.academicYear),
      ),
      body: RefreshIndicator(
        onRefresh: notifier.refresh,
        child: ListView(
          key: const Key('fees-tab'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.zero,
          children: [
            AisContent(
              child: Padding(
                padding: const EdgeInsets.only(bottom: AisSpace.section),
                child: AisStack(gap: AisSpace.loose, children: content),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The family's year on the ink: what is left to pay, and how much of the
/// year is paid.
class _FamilySummary extends StatelessWidget {
  const _FamilySummary({required this.overview});

  final FeesOverview overview;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final owed = overview.dues.fold<int>(0, (s, d) => s + d.outstanding.paise);
    final overdue = overview.mostOverdueDays;
    return AisCard(
      key: const Key('fees-summary'),
      kind: AisCardKind.ink,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          AisOverline(l.parentFeesFamilyLabel, color: t.colorTextOnInkMuted),
          const SizedBox(height: AisSpace.tight),
          Text(
            owed == 0
                ? l.parentFeesAllPaid
                : l.parentFeesToPay(wholeRupees(owed)),
            style: context.style(AisMobileType.headline, t.colorTextOnInk),
          ),
          const SizedBox(height: 4),
          Text(
            overdue > 0
                ? l.parentFeesOverdueDays(overdue)
                : owed == 0
                ? l.parentFeesNothingToPay
                : l.parentFeesNothingOverdue,
            style: context.style(AisMobileType.caption, t.colorTextOnInkSoft),
          ),
          if (!overview.billed.isZero) ...[
            const SizedBox(height: AisSpace.base),
            ProgressBar(
              value: overview.collectedPercent / 100,
              onInk: true,
              semanticLabel: l.parentFeesYear(
                overview.collected.display,
                overview.billed.display,
                overview.academicYear,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              l.parentFeesPaidShare(
                overview.collected.display,
                overview.billed.display,
                percentText(overview.collectedPercent),
              ),
              style: context.style(AisMobileType.caption, t.colorTextOnInkSoft),
            ),
          ],
        ],
      ),
    );
  }
}

class _ChildFeesRow extends StatelessWidget {
  const _ChildFeesRow({required this.child, required this.dues});

  final Child child;
  final ChildDues? dues;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final d = dues;
    return AisListRow(
      key: ValueKey('fees-child-${child.id}'),
      leading: AisAvatar(name: child.fullName, size: 40),
      title: child.fullName,
      subtitle: d == null
          ? l.parentFeesChildClear
          : [
              d.outstanding.display,
              if (d.overdue)
                l.parentFeesOverdueDays(d.overdueDays)
              else
                l.parentFeesNothingOverdue,
            ].join(' · '),
      trailing: StatusPill(
        label: d == null
            ? l.parentPaid
            : d.overdue
            ? l.parentOverdue
            : l.parentDue,
        tone: d == null
            ? AisTone.positive
            : d.overdue
            ? AisTone.alert
            : AisTone.attention,
      ),
      onTap: () => context.push(ParentPaths.childFees(child.id)),
    );
  }
}

/// One child's fees: what is owed and the pay button, the bills, and the
/// receipts.
class ChildFeesScreen extends ConsumerWidget {
  const ChildFeesScreen({super.key, required this.studentId});

  final String studentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final children = ref.watch(childrenProvider).value;
    final child = children?.where((c) => c.id == studentId).firstOrNull;
    final fees = ref.watch(feesProvider);
    final fetched = fees.value;
    // Loading, empty or unreadable: no section. Each bill's own figure still
    // stands, and the server refuses a payment beyond what is left.
    final inProgress = ref
        .watch(childPaymentsInProgressProvider(studentId))
        .value;

    Future<void> refresh() async {
      ref.invalidate(childInvoicesProvider(studentId));
      ref.invalidate(childReceiptsProvider(studentId));
      ref.invalidate(childPaymentsInProgressProvider(studentId));
      await ref.read(feesProvider.notifier).refresh();
    }

    final List<Widget> content;
    if (child == null) {
      content = [
        if (children == null)
          const Shimmer(key: Key('state-loading'), child: SkeletonStatTile())
        else
          // Not one of this family's children: a stale link, or another
          // login's. Said as not allowed, never as an error.
          StatePanel(
            state: ScreenState.noPermission,
            title: l.noPermissionTitle,
            message: l.parentFeesNotYourChild,
          ),
      ];
    } else if (fetched == null) {
      content = [
        if (fees.error case final ParentFailure failure)
          failurePanel(
            context,
            failure,
            forbidden: l.parentFeesNotShared,
            onRetry: () => ref.read(feesProvider.notifier).refresh(),
          )
        else
          const Shimmer(key: Key('state-loading'), child: SkeletonStatTile()),
      ];
    } else {
      content = [
        StaleBanner(
          fetched: fetched,
          onRetry: () => ref.read(feesProvider.notifier).refresh(),
        ),
        _OwedCard(child: child, dues: fetched.value.duesFor(child.id)),
        if (inProgress != null && inProgress.isNotEmpty)
          _InProgress(payments: inProgress),
        AisSectionHeader(title: l.parentBillsTitle),
        _Bills(child: child),
        AisSectionHeader(title: l.parentReceiptsTitle),
        _Receipts(studentId: child.id),
      ];
    }

    return Scaffold(
      appBar: AisAppBar(
        title: child == null
            ? l.navFees
            : l.parentFeesFor(firstName(child.fullName)),
        subtitle: child?.classLabel,
      ),
      body: RefreshIndicator(
        onRefresh: refresh,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.only(
            top: AisSpace.loose,
            bottom: AisSpace.section,
          ),
          children: [
            AisContent(
              child: AisStack(gap: AisSpace.loose, children: content),
            ),
          ],
        ),
      ),
    );
  }
}

class _OwedCard extends ConsumerWidget {
  const _OwedCard({required this.child, required this.dues});

  final Child child;
  final ChildDues? dues;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final d = dues;
    final oldest =
        (ref
                  .watch(childInvoicesProvider(child.id))
                  .value
                  ?.where((i) => i.payable)
                  .toList() ??
              <Invoice>[])
          ..sort((a, b) => a.dueOn.compareTo(b.dueOn));
    final oldestBill = oldest.firstOrNull;
    return AisCard(
      key: const Key('owed-card'),
      kind: d != null && d.overdue ? AisCardKind.tinted : AisCardKind.surface,
      tone: d != null && d.overdue ? AisTone.alert : AisTone.neutral,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          AisOverline(l.parentToPay),
          const SizedBox(height: AisSpace.tight),
          Text(
            d == null ? l.parentFeesChildClear : d.outstanding.display,
            style: (d == null ? AisMobileType.title : AisMobileType.metric)
                .copyWith(
                  color: t.colorTextPrimary,
                  fontFeatures: tabularFigures,
                ),
          ),
          if (d != null) ...[
            const SizedBox(height: 4),
            Text(
              [
                if (d.overdue)
                  l.parentFeesOverdueDays(d.overdueDays)
                else
                  l.parentFeesNothingOverdue,
                l.parentFeesBills(
                  // The bills still to pay, counted here: the summary's count
                  // has been seen to include paid ones.
                  ref
                          .watch(childInvoicesProvider(child.id))
                          .value
                          ?.where((i) => i.payable)
                          .length ??
                      d.invoices,
                ),
              ].join(' · '),
              style: context.style(AisMobileType.caption, t.colorTextMuted),
            ),
            const SizedBox(height: AisSpace.base),
            // The oldest bill still owed, once the bills are read, so the
            // family chooses how much of it to pay (S2-PAY-12); until then,
            // the one tap that pays it all.
            PayAction(
              child: child,
              amount: oldestBill?.owed.display ?? d.outstanding.display,
              invoice: oldestBill,
              buttonKey: 'pay-${child.id}',
            ),
          ],
        ],
      ),
    );
  }
}

/// Payments the family started that the bank has not confirmed or refused
/// yet (S2-PAY-12, owner answer D33). Shown only when there are any: a
/// family with nothing in progress needs no section telling them so. Never a
/// failed attempt - the server does not list them, because no money moved.
class _InProgress extends StatelessWidget {
  const _InProgress({required this.payments});

  final List<PaymentInProgress> payments;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return AisStack(
      key: const Key('in-progress'),
      gap: AisSpace.tight,
      children: [
        AisSectionHeader(title: l.parentInProgressTitle),
        AisCard(
          padding: EdgeInsets.zero,
          child: AisListGroup(
            children: [
              for (final p in payments)
                AisListRow(
                  key: ValueKey('in-progress-${p.id}'),
                  leading: ModuleMark(
                    icon: Icons.hourglass_top_rounded,
                    hue: AisHue.finance,
                  ),
                  title: p.amount.display,
                  subtitle: [
                    p.invoiceTitle,
                    l.parentInProgressStarted(savedAt(context, p.startedAt)),
                  ].join(' · '),
                  trailing: StatusPill(
                    label: l.parentPending,
                    tone: AisTone.attention,
                  ),
                ),
            ],
          ),
        ),
        Text(
          l.parentInProgressNote,
          style: context.style(AisMobileType.caption, t.colorTextMuted),
        ),
      ],
    );
  }
}

class _Bills extends ConsumerWidget {
  const _Bills({required this.child});

  final Child child;

  /// The bills to pay first, oldest at the top - the overdue one is the one
  /// to pay - then the rest, newest first. The server's order put next
  /// month's bill above the late one (seen on the phone, S3-MOB-18).
  static List<Invoice> _payFirst(List<Invoice> bills) => [
    ...bills.where((i) => i.payable).toList()
      ..sort((a, b) => a.dueOn.compareTo(b.dueOn)),
    ...bills.where((i) => !i.payable).toList()
      ..sort((a, b) => b.dueOn.compareTo(a.dueOn)),
  ];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final invoices = ref.watch(childInvoicesProvider(child.id));
    final today = clock.now();
    return switch (invoices) {
      AsyncData(:final value) when value.isEmpty => StatePanel(
        state: ScreenState.empty,
        title: l.parentBillsNone,
        message: l.parentBillsNoneBody,
        compact: true,
      ),
      AsyncData(:final value) => AisCard(
        key: const Key('bills'),
        padding: EdgeInsets.zero,
        child: AisListGroup(
          inset: AisMobileLayout.cardPadding,
          children: [
            for (final i in _payFirst(value))
              Padding(
                key: ValueKey('bill-${i.id}'),
                padding: const EdgeInsets.only(bottom: AisSpace.tight),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    AisListRow(
                      title: i.title,
                      subtitle: [
                        i.number,
                        if (i.status == InvoiceStatus.paid)
                          l.parentBillPaidOf(i.net.display)
                        else if (i.payable)
                          l.parentBillOwed(
                            i.owed.display,
                            shortDate(context, i.dueOn),
                          )
                        else
                          i.net.display,
                      ].join(' · '),
                      trailing: StatusPill(
                        label: switch (i.status) {
                          InvoiceStatus.paid => l.parentPaid,
                          InvoiceStatus.voided => l.parentVoided,
                          InvoiceStatus.partPaid => l.parentPartPaid,
                          InvoiceStatus.due =>
                            i.overdueOn(today) ? l.parentOverdue : l.parentDue,
                        },
                        tone: switch (i.status) {
                          InvoiceStatus.paid => AisTone.positive,
                          InvoiceStatus.voided => AisTone.neutral,
                          _ =>
                            i.overdueOn(today)
                                ? AisTone.alert
                                : AisTone.attention,
                        },
                      ),
                    ),
                    if (i.payable)
                      Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: AisMobileLayout.cardPadding,
                        ),
                        child: Align(
                          alignment: AlignmentDirectional.centerStart,
                          child: PayAction(
                            child: child,
                            amount: i.owed.display,
                            invoice: i,
                            primary: false,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
          ],
        ),
      ),
      AsyncError(:final error) => failurePanel(
        context,
        ParentFailure.of(error),
        compact: true,
        forbidden: l.parentFeesNotShared,
        unavailable: (
          title: l.parentBillsComingTitle,
          message: l.parentBillsComingBody,
        ),
        onRetry: () => ref.invalidate(childInvoicesProvider(child.id)),
      ),
      _ => const Shimmer(child: SkeletonList(rows: 2)),
    };
  }
}

class _Receipts extends ConsumerWidget {
  const _Receipts({required this.studentId});

  final String studentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final receipts = ref.watch(childReceiptsProvider(studentId));
    return switch (receipts) {
      AsyncData(:final value) when value.isEmpty => StatePanel(
        state: ScreenState.empty,
        title: l.parentReceiptsNone,
        message: l.parentReceiptsNoneBody,
        compact: true,
      ),
      AsyncData(:final value) => AisCard(
        key: const Key('receipts'),
        padding: EdgeInsets.zero,
        child: AisListGroup(
          children: [
            for (final r in value)
              AisListRow(
                key: ValueKey('receipt-${r.id}'),
                leading: ModuleMark(
                  icon: Icons.receipt_long_rounded,
                  hue: AisHue.finance,
                ),
                title: r.amount.display,
                subtitle: [
                  ?r.invoiceTitle,
                  _method(l, r.method),
                  if (r.paidAt != null) shortDate(context, r.paidAt!),
                  if (r.reference != null) l.parentReceiptRef(r.reference!),
                ].join(' · '),
                trailing: StatusPill(
                  label: switch (r.status) {
                    PaymentStatus.succeeded => l.parentPaid,
                    PaymentStatus.pending => l.parentPending,
                    PaymentStatus.failed => l.parentFailed,
                    PaymentStatus.refunded => l.parentRefunded,
                  },
                  tone: switch (r.status) {
                    PaymentStatus.succeeded => AisTone.positive,
                    PaymentStatus.pending => AisTone.attention,
                    PaymentStatus.failed => AisTone.alert,
                    PaymentStatus.refunded => AisTone.neutral,
                  },
                ),
              ),
          ],
        ),
      ),
      AsyncError(:final error) => failurePanel(
        context,
        ParentFailure.of(error),
        compact: true,
        forbidden: l.parentFeesNotShared,
        unavailable: (
          title: l.parentReceiptsComingTitle,
          message: l.parentReceiptsComingBody,
        ),
        onRetry: () => ref.invalidate(childReceiptsProvider(studentId)),
      ),
      _ => const Shimmer(child: SkeletonList(rows: 2)),
    };
  }

  static String _method(AppLocalizations l, String method) => switch (method) {
    'upi' => l.parentMethodUpi,
    'card' => l.parentMethodCard,
    'netbanking' => l.parentMethodNetbanking,
    'cash' => l.parentMethodCash,
    _ => method,
  };
}
