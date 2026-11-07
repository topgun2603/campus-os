import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/learn/checkout.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart' show Checkout;
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'parent_gateway.dart';
import 'parent_models.dart';
import 'parent_providers.dart';

/// Where paying a child's fees is.
///
/// The same rules as the course store's checkout (S3-MOB-12): the phone opens
/// the aggregator's sheet for an order the server opened, for the amount the
/// server computed, and only the server - told by the aggregator's signed
/// webhook - says whether money moved. Nothing is queued: a payment is not
/// something to replay later.
sealed class PayState {
  const PayState();

  bool get busy =>
      this is PayFinding ||
      this is PayOpening ||
      this is PayPaying ||
      this is PayConfirming;
}

class PayIdle extends PayState {
  const PayIdle();
}

/// Looking for the bill to pay.
class PayFinding extends PayState {
  const PayFinding();
}

/// Asking the server to open the order.
class PayOpening extends PayState {
  const PayOpening(this.invoice);
  final Invoice invoice;
}

/// The aggregator's sheet is open.
class PayPaying extends PayState {
  const PayPaying(this.invoice);
  final Invoice invoice;
}

/// Asking the server whether the money landed.
class PayConfirming extends PayState {
  const PayConfirming(this.invoice);
  final Invoice invoice;
}

/// The server says paid.
class PayDone extends PayState {
  const PayDone(this.invoice, this.amountPaise);
  final Invoice invoice;
  final int amountPaise;
}

/// The sheet said paid and the server has not heard yet.
class PayAwaitingBank extends PayState {
  const PayAwaitingBank(this.invoice, this.paymentId, this.amountPaise);
  final Invoice invoice;
  final String paymentId;
  final int amountPaise;
}

/// No money moved: closed, or the payment failed.
class PayNotPaid extends PayState {
  const PayNotPaid({required this.failed});
  final bool failed;
}

/// Nothing to pay: every bill is settled.
class PayNothingDue extends PayState {
  const PayNothingDue();
}

/// The order could not be opened, or the bills could not be read. The
/// failure's kind says why - forbidden is today's answer for a parent.
class PayRefused extends PayState {
  const PayRefused(this.failure);
  final ParentFailure failure;
}

/// Paying one child's fees. Keyed by the child, so two children's payments
/// never share a state.
final payProvider = NotifierProvider.autoDispose
    .family<PayController, PayState, String>(PayController.new);

class PayController extends Notifier<PayState> {
  PayController(this.studentId);

  final String studentId;

  ParentGateway get _gateway => ref.read(parentGatewayProvider);

  @override
  PayState build() => const PayIdle();

  /// One tap from the home: the oldest bill still owed. [describe] says what
  /// the aggregator's sheet shows for it.
  Future<void> payOldest({
    required String Function(Invoice invoice) describe,
  }) async {
    if (state.busy) return;
    state = const PayFinding();
    final List<Invoice> invoices;
    try {
      invoices = await _gateway.invoices(studentId);
    } on ParentFailure catch (failure) {
      if (!ref.mounted) return;
      state = PayRefused(failure);
      return;
    }
    if (!ref.mounted) return;
    final owed = invoices.where((i) => i.payable).toList()
      ..sort((a, b) => a.dueOn.compareTo(b.dueOn));
    if (owed.isEmpty) {
      state = const PayNothingDue();
      return;
    }
    await pay(owed.first, description: describe(owed.first));
  }

  /// Pays [invoice] through the aggregator: [amountPaise] of it - any amount
  /// from one rupee up to what is left (S2-PAY-12) - or, when null, what the
  /// server says it owes. The server checks the amount; nothing here is
  /// trusted with it.
  Future<void> pay(
    Invoice invoice, {
    required String description,
    int? amountPaise,
  }) async {
    if (state.busy && state is! PayFinding) return;
    state = PayOpening(invoice);

    final Checkout checkout;
    try {
      checkout = await _gateway.startPayment(
        invoice.id,
        amountPaise: amountPaise,
      );
    } on ParentFailure catch (failure) {
      if (!ref.mounted) return;
      // Already paid - on another phone, or at the counter - or the rest of
      // it is already in a payment in progress. Show the bill as it is.
      if (failure.kind == ParentFailureKind.alreadyPaid ||
          failure.kind == ParentFailureKind.notPayable) {
        _invalidate();
      }
      state = PayRefused(failure);
      return;
    }
    if (!ref.mounted) return;

    state = PayPaying(invoice);
    final outcome = await ref
        .read(checkoutLauncherProvider)
        .open(checkout, description: description);
    if (!ref.mounted) return;

    await _confirm(
      invoice,
      checkout.purchaseId,
      checkout.amountPaise,
      sheet: outcome,
    );
  }

  /// Asks again, for a payment still waiting on the bank.
  Future<void> checkAgain() async {
    final current = state;
    if (current is! PayAwaitingBank) return;
    await _confirm(
      current.invoice,
      current.paymentId,
      current.amountPaise,
      sheet: CheckoutOutcome.completed,
    );
  }

  /// Back to the button, after an outcome has been read.
  void reset() {
    if (!state.busy) state = const PayIdle();
  }

  Future<void> _confirm(
    Invoice invoice,
    String paymentId,
    int amountPaise, {
    required CheckoutOutcome sheet,
  }) async {
    state = PayConfirming(invoice);
    final polling = ref.read(purchasePollingProvider);
    final attempts = sheet == CheckoutOutcome.completed ? polling.attempts : 1;

    for (var i = 0; i < attempts; i++) {
      if (i > 0) await Future<void>.delayed(polling.interval);
      if (!ref.mounted) return;
      PaymentStatus? status;
      try {
        status = await _gateway.paymentStatus(paymentId);
      } on ParentFailure {
        // Offline for a moment is not an answer. Ask again.
        status = null;
      }
      if (!ref.mounted) return;
      switch (status) {
        case PaymentStatus.succeeded:
          _invalidate();
          state = PayDone(invoice, amountPaise);
          return;
        case PaymentStatus.failed || PaymentStatus.refunded:
          ref.invalidate(childPaymentsInProgressProvider(studentId));
          state = const PayNotPaid(failed: true);
          return;
        case PaymentStatus.pending || null:
          continue;
      }
    }

    // Whatever the outcome, the list of payments in progress has changed:
    // this one joined it, or left it.
    ref.invalidate(childPaymentsInProgressProvider(studentId));
    state = sheet == CheckoutOutcome.completed
        ? PayAwaitingBank(invoice, paymentId, amountPaise)
        : PayNotPaid(failed: sheet == CheckoutOutcome.failed);
  }

  void _invalidate() {
    ref.invalidate(feesProvider);
    ref.invalidate(childInvoicesProvider(studentId));
    ref.invalidate(childReceiptsProvider(studentId));
    ref.invalidate(childPaymentsInProgressProvider(studentId));
  }
}
