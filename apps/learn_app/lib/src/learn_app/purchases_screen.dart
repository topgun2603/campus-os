import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_providers.dart';
import 'package:campus_os_mobile_core/learn/learn_widgets.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/theme/learn_style.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/learn_app/learn_kit.dart';
import 'learn_page.dart';
import 'package:campus_os_mobile_core/learn_app/learner_switch.dart';
import 'package:campus_os_mobile_core/learn_app/open_gateway.dart';
import 'package:campus_os_mobile_core/learn_app/open_models.dart';
import 'open_providers.dart';

/// Everything the family bought (S3-MOB-21): for whom, what it cost, the
/// seller's invoice, and where a refund stands.
class OpenPurchasesScreen extends ConsumerWidget {
  const OpenPurchasesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final purchases = ref.watch(openPurchasesProvider);
    return LearnPage(
      title: l.learnPurchasesTitle,
      subtitle: l.learnPurchasesBody,
      onRefresh: () => ref
          .refresh(openPurchasesProvider.future)
          .then((_) {}, onError: (_) {}),
      children: switch (purchases) {
        AsyncData(:final value) when value.isEmpty => [
          StatePanel(
            state: ScreenState.empty,
            title: l.learnPurchasesEmptyTitle,
            message: l.learnPurchasesEmptyBody,
          ),
        ],
        AsyncData(:final value) => [
          for (var i = 0; i < value.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: AisSpace.base),
              child: Appear(
                index: i,
                child: _PurchaseRow(purchase: value[i]),
              ),
            ),
        ],
        AsyncError(:final error) => [
          LearnFailurePanel(
            error: error,
            errorTitle: l.learnPurchasesErrorTitle,
            offlineBody: l.learnOfflineBody,
            onRetry: () => ref.invalidate(openPurchasesProvider),
          ),
        ],
        _ => const [LearnListSkeleton()],
      },
    );
  }
}

/// Who a purchase is for, by name: "You", or the child.
String purchaseFor(AppLocalizations l, OpenFamily? family, String? learnerId) {
  if (learnerId == null) return l.learnLearnerMe;
  return family?.child(learnerId)?.fullName ?? l.learnFormerChild;
}

/// A purchase's state as a pill: the refund's, once one was asked for.
(String, AisTone) purchasePill(AppLocalizations l, OpenPurchase p) =>
    switch ((p.refundStatus, p.status)) {
      (RefundStatus.refunded, _) ||
      (_, OpenPurchaseStatus.refunded) => (l.learnRefunded, AisTone.neutral),
      (RefundStatus.refunding, _) => (l.learnRefunding, AisTone.attention),
      (RefundStatus.open, _) => (l.learnRefundOpen, AisTone.attention),
      (RefundStatus.declined, _) => (l.learnRefundDeclined, AisTone.alert),
      (RefundStatus.failed, _) => (l.learnRefundFailed, AisTone.alert),
      (_, OpenPurchaseStatus.paid) => (l.learnPaid, AisTone.positive),
      (_, OpenPurchaseStatus.failed) => (l.learnPayFailed, AisTone.alert),
      (_, OpenPurchaseStatus.pending) => (l.learnPayPending, AisTone.attention),
    };

class _PurchaseRow extends ConsumerWidget {
  const _PurchaseRow({required this.purchase});

  final OpenPurchase purchase;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final family = ref.watch(openFamilyProvider).value;
    final (pill, tone) = purchasePill(l, purchase);
    final who = purchaseFor(l, family, purchase.learnerId);
    return AisCard(
      key: Key('purchase-${purchase.id}'),
      onTap: () => context.push('/you/purchases/${purchase.id}'),
      semanticLabel: '${purchase.courseTitle}. $who. $pill',
      padding: const EdgeInsets.all(AisSpace.base),
      child: LearnFlexRow(
        reserve: 64 + AisSpace.base + 24,
        trailingGap: 0,
        leading: LearnCover(
          seed: purchase.courseTitle,
          width: 64,
          height: 64,
          radius: 18,
          iconSize: 24,
        ),
        body: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              purchase.courseTitle,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: context
                  .scripted(AisMobileType.subtitle)
                  .copyWith(
                    color: t.colorTextPrimary,
                    fontWeight: FontWeight.w800,
                  ),
            ),
            Text(
              l.learnBoughtFor(who),
              style: AisMobileType.caption.copyWith(color: t.colorTextMuted),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: AisSpace.tight,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                StatusPill(label: pill, tone: tone),
                Text(
                  rupees(purchase.totalPaise),
                  style: AisMobileType.label.copyWith(
                    color: t.colorTextPrimary,
                    fontFeatures: tabularFigures,
                  ),
                ),
              ],
            ),
          ],
        ),
        trailing: Icon(Icons.chevron_right_rounded, color: t.colorTextFaint),
      ),
    );
  }
}

/// One purchase: the tax invoice's lines and number, and the money back.
///
/// Whether the refund promise covers it now is the server's `refundable` -
/// inside the window and under the watch limit (owner answer C7) - never
/// worked out on the phone. Inside it, the request refunds at once; when it
/// does not, the page says why.
class OpenPurchaseScreen extends ConsumerWidget {
  const OpenPurchaseScreen({super.key, required this.purchaseId});

  final String purchaseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final purchases = ref.watch(openPurchasesProvider);
    final purchase = purchases.value
        ?.where((p) => p.id == purchaseId)
        .firstOrNull;
    return LearnPage(
      title: purchase?.courseTitle ?? l.learnPurchaseTitle,
      onRefresh: () async {
        ref.invalidate(openRefundProvider(purchaseId));
        await ref
            .refresh(openPurchasesProvider.future)
            .then((_) {}, onError: (_) {});
      },
      children: switch (purchases) {
        AsyncData() when purchase == null => [
          StatePanel(
            state: ScreenState.empty,
            title: l.learnPurchaseMissingTitle,
            message: l.learnPurchaseMissingBody,
            illustration: AisIllustrationKind.search,
          ),
        ],
        AsyncData() => [
          Appear(child: _Invoice(purchase: purchase!)),
          const SizedBox(height: AisSpace.loose),
          Appear(index: 1, child: _Refund(purchase: purchase)),
        ],
        AsyncError(:final error) => [
          LearnFailurePanel(
            error: error,
            errorTitle: l.learnPurchasesErrorTitle,
            offlineBody: l.learnOfflineBody,
            onRetry: () => ref.invalidate(openPurchasesProvider),
          ),
        ],
        _ => const [LearnListSkeleton(rows: 2, height: 160)],
      },
    );
  }
}

class _Invoice extends ConsumerWidget {
  const _Invoice({required this.purchase});

  final OpenPurchase purchase;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final family = ref.watch(openFamilyProvider).value;
    final (pill, tone) = purchasePill(l, purchase);
    TextStyle quiet() => AisMobileType.body.copyWith(
      color: t.colorTextSecondary,
      fontFeatures: tabularFigures,
    );
    // A Wrap, not a Row of two halves: at large text the value goes under
    // its label whole, where a Row split "₹499.00" across two lines.
    Widget line(String label, String value, {Key? key}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: SizedBox(
        width: double.infinity,
        child: Wrap(
          key: key,
          alignment: WrapAlignment.spaceBetween,
          spacing: AisSpace.tight,
          children: [
            Text(label, style: quiet()),
            Text(value, textAlign: TextAlign.end, style: quiet()),
          ],
        ),
      ),
    );
    return AisCard(
      key: const Key('purchase-invoice'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          LearnFlexRow(
            reserve: 44 + AisSpace.base,
            leading: const LearnIconDisc(
              icon: Icons.receipt_long_rounded,
              size: 44,
              warm: true,
            ),
            body: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l.courseTotal,
                  style: AisMobileType.caption.copyWith(
                    color: t.colorTextMuted,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                LearnAmount(
                  rupees(purchase.totalPaise),
                  style: AisMobileType.display.copyWith(
                    color: t.colorTextPrimary,
                    fontWeight: FontWeight.w800,
                    fontFeatures: tabularFigures,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: AisSpace.tight),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: StatusPill(label: pill, tone: tone),
          ),
          const SizedBox(height: AisSpace.base),
          Container(
            padding: const EdgeInsets.all(AisSpace.base),
            decoration: BoxDecoration(
              color: look.mint.withValues(alpha: 0.6),
              borderRadius: BorderRadius.circular(18),
            ),
            child: Column(
              children: [
                line(l.coursePrice, rupees(purchase.pricePaise)),
                line(l.learnGstLine, rupees(purchase.taxPaise)),
              ],
            ),
          ),
          const SizedBox(height: AisSpace.base),
          line(
            l.learnBoughtForLabel,
            purchaseFor(l, family, purchase.learnerId),
          ),
          line(l.learnSeller, purchase.sellerName),
          if (purchase.paidAt != null)
            line(l.learnPaidOn, learnDate(context, purchase.paidAt!)),
          if (purchase.invoiceNumber != null)
            line(
              l.learnInvoiceNumber,
              purchase.invoiceNumber!,
              key: const Key('invoice-number'),
            ),
          if (purchase.creditNoteNumber != null)
            line(l.learnCreditNote, purchase.creditNoteNumber!),
        ],
      ),
    );
  }
}

class _Refund extends ConsumerStatefulWidget {
  const _Refund({required this.purchase});

  final OpenPurchase purchase;

  @override
  ConsumerState<_Refund> createState() => _RefundState();
}

class _RefundState extends ConsumerState<_Refund> {
  final _reason = TextEditingController();
  bool _busy = false;
  String? _message;
  bool _offline = false;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _ask() async {
    final l = AppLocalizations.of(context);
    final p = widget.purchase;
    final sure = await confirmLearn(
      context,
      title: l.learnRefundConfirmTitle,
      body: l.learnRefundConfirmBody(rupees(p.totalPaise), p.courseTitle),
      confirm: l.learnRefundAsk,
    );
    if (!sure || !mounted) return;
    setState(() {
      _busy = true;
      _message = null;
      _offline = false;
    });
    try {
      await ref
          .read(openGatewayProvider)
          .askRefund(p.id, reason: _reason.text.trim());
    } on LearnFailure catch (failure) {
      if (!mounted) return;
      // Asked already (on another phone, or a reply that was lost): the
      // purchase catching up shows where it stands.
      if (failure.kind == LearnFailureKind.alreadyHeld) {
        _refreshAll();
        setState(() => _busy = false);
        return;
      }
      setState(() {
        _busy = false;
        _offline = failure.kind == LearnFailureKind.offline;
        _message = switch (failure.kind) {
          LearnFailureKind.offline => l.learnNotSentOffline,
          LearnFailureKind.notForSale => l.learnRefundNotPaid,
          LearnFailureKind.notFound => l.learnPurchaseMissingBody,
          LearnFailureKind.unavailable => l.learnRefundUnavailable,
          _ => l.errUnknown,
        };
      });
      return;
    }
    if (!mounted) return;
    _refreshAll();
    setState(() => _busy = false);
  }

  /// The purchase, its refund, and the courses it opens - a refund stops the
  /// course playing.
  void _refreshAll() {
    final p = widget.purchase;
    ref.invalidate(openPurchasesProvider);
    ref.invalidate(openRefundProvider(p.id));
    ref.invalidate(entitlementsProvider);
    ref.invalidate(courseProvider(p.courseId));
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final p = widget.purchase;
    final title = LearnSectionTitle(title: l.learnRefundTitle);

    if (p.refundStatus != null) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          title,
          const SizedBox(height: AisSpace.tight),
          _RefundStatusCard(purchase: p),
        ],
      );
    }

    if (!p.canAskRefund) {
      final why = switch (p.refundRefusal) {
        RefundRefusal.windowClosed => l.learnRefundWindowClosed,
        RefundRefusal.watchedTooMuch => l.learnRefundWatchedTooMuch,
        RefundRefusal.notPaid => l.learnRefundNotPaid,
        null when p.status == OpenPurchaseStatus.refunded => l.learnRefunded,
        null => l.learnRefundNotPaid,
      };
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          title,
          const SizedBox(height: AisSpace.tight),
          InlineNotice(
            key: const Key('refund-refused'),
            message: why,
            tone: AisTone.neutral,
          ),
        ],
      );
    }

    final watched = (p.watchedBp / 100).round();
    final reasonOk = _reason.text.trim().length >= 3;
    return AisCard(
      key: const Key('refund-form'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const LearnIconDisc(icon: Icons.undo_rounded, size: 40),
              const SizedBox(width: AisSpace.base),
              Expanded(
                child: Text(
                  l.learnRefundTitle,
                  style: context
                      .scripted(AisMobileType.subtitle)
                      .copyWith(
                        color: t.colorTextPrimary,
                        fontWeight: FontWeight.w800,
                      ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AisSpace.base),
          Text(
            p.refundableUntil == null
                ? l.learnRefundOpenNow(watched)
                : l.learnRefundUntil(
                    learnDate(context, p.refundableUntil!),
                    watched,
                  ),
            style: AisMobileType.body.copyWith(color: t.colorTextSecondary),
          ),
          const SizedBox(height: AisSpace.base),
          TextField(
            key: const Key('refund-reason'),
            controller: _reason,
            maxLength: 1000,
            minLines: 2,
            maxLines: 5,
            decoration: InputDecoration(
              labelText: l.learnRefundReason,
              helperText: l.learnRefundReasonHelp,
            ),
            onChanged: (_) => setState(() {}),
          ),
          if (_message != null) ...[
            const SizedBox(height: AisSpace.tight),
            InlineNotice(
              key: const Key('refund-failed'),
              message: _message!,
              offline: _offline,
            ),
          ],
          const SizedBox(height: AisSpace.base),
          AisButton(
            key: const Key('refund-ask'),
            label: l.learnRefundAsk,
            icon: Icons.undo_rounded,
            variant: AisButtonVariant.tonal,
            expand: true,
            busy: _busy,
            onPressed: reasonOk ? _ask : null,
          ),
        ],
      ),
    );
  }
}

/// Where an asked-for refund stands, with Campus OS's note once decided.
class _RefundStatusCard extends ConsumerWidget {
  const _RefundStatusCard({required this.purchase});

  final OpenPurchase purchase;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final refund = ref.watch(openRefundProvider(purchase.id)).value;
    final status = refund?.status ?? purchase.refundStatus!;
    final (pill, tone) = purchasePill(l, purchase);
    final body = switch (status) {
      RefundStatus.refunding => l.learnRefundingBody,
      RefundStatus.open => l.learnRefundOpenBody,
      RefundStatus.refunded => l.learnRefundedBody,
      RefundStatus.declined => l.learnRefundDeclinedBody,
      RefundStatus.failed => l.learnRefundFailedBody,
    };
    return AisCard(
      key: const Key('refund-status'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: StatusPill(label: pill, tone: tone),
          ),
          const SizedBox(height: AisSpace.base),
          Text(
            body,
            style: AisMobileType.body.copyWith(color: t.colorTextSecondary),
          ),
          if (refund?.decisionNote case final note?) ...[
            const SizedBox(height: AisSpace.tight),
            Text(
              note,
              style: AisMobileType.body.copyWith(
                color: t.colorTextPrimary,
                fontStyle: FontStyle.italic,
              ),
            ),
          ],
          if (refund?.creditNoteNumber case final note?) ...[
            const SizedBox(height: AisSpace.tight),
            Text(
              '${l.learnCreditNote}: $note',
              style: AisMobileType.caption.copyWith(color: t.colorTextMuted),
            ),
          ],
        ],
      ),
    );
  }
}
