import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';

import 'learn_failure.dart';
import 'learn_gateway.dart';
import 'learn_models.dart';
import 'learn_providers.dart';

/// How the aggregator's sheet closed. A hint, never a verdict: only the
/// server, told by the aggregator's signed webhook, says whether money moved.
enum CheckoutOutcome {
  /// The sheet reported a payment.
  completed,

  /// The sheet reported a failure.
  failed,

  /// Closed without paying, or handed off to something we do not follow.
  dismissed,
}

/// Opens the aggregator's checkout for an order the API already opened.
abstract interface class CheckoutLauncher {
  Future<CheckoutOutcome> open(
    Checkout checkout, {
    required String description,
  });
}

/// Razorpay's own sheet, which offers UPI first in India.
///
/// Everything it is given came from the server: the order, the amount and the
/// publishable key. The phone never states a price and never holds a secret.
class RazorpayCheckoutLauncher implements CheckoutLauncher {
  @override
  Future<CheckoutOutcome> open(
    Checkout checkout, {
    required String description,
  }) async {
    final razorpay = Razorpay();
    final done = Completer<CheckoutOutcome>();
    void finish(CheckoutOutcome outcome) {
      if (!done.isCompleted) done.complete(outcome);
    }

    razorpay
      ..on(Razorpay.EVENT_PAYMENT_SUCCESS, (_) {
        finish(CheckoutOutcome.completed);
      })
      ..on(Razorpay.EVENT_PAYMENT_ERROR, (PaymentFailureResponse r) {
        finish(
          r.code == Razorpay.PAYMENT_CANCELLED
              ? CheckoutOutcome.dismissed
              : CheckoutOutcome.failed,
        );
      })
      // A wallet app the sheet hands off to. We do not complete payments
      // ourselves; the server will hear from the aggregator either way.
      ..on(Razorpay.EVENT_EXTERNAL_WALLET, (_) {
        finish(CheckoutOutcome.dismissed);
      });
    try {
      razorpay.open({
        'key': checkout.keyId,
        'order_id': checkout.orderId,
        'amount': checkout.amountPaise,
        'currency': checkout.currency,
        'name': 'Realtime Schools',
        'description': description,
        if (checkout.upiFirst) 'config': upiIntentConfig,
      });
      return await done.future;
    } finally {
      razorpay.clear();
    }
  }
}

/// The checkout's display configuration that leads with the UPI apps
/// installed on the phone (S2-PAY-12): the intent flow hands the payment to
/// GPay, PhonePe, Paytm or any other UPI app, and the family approves it there
/// with their UPI PIN. The aggregator's other methods stay below it, so a
/// phone with no UPI app can still pay. Nothing here names an amount or a
/// key: those are the server's order's.
const upiIntentConfig = <String, Object>{
  'display': {
    'blocks': {
      'upi_apps': {
        'name': 'UPI',
        'instruments': [
          {
            'method': 'upi',
            'flows': ['intent'],
          },
        ],
      },
    },
    'sequence': ['block.upi_apps'],
    'preferences': {'show_default_blocks': true},
  },
};

final checkoutLauncherProvider = Provider<CheckoutLauncher>(
  (ref) => RazorpayCheckoutLauncher(),
);

/// How long to wait for the webhook after the sheet says it was paid.
/// Overridden in tests.
final purchasePollingProvider = Provider<({Duration interval, int attempts})>(
  (ref) => (interval: const Duration(seconds: 3), attempts: 10),
);

/// Where a purchase is.
sealed class BuyState {
  const BuyState();

  bool get busy =>
      this is BuyOpening || this is BuyPaying || this is BuyConfirming;
}

class BuyIdle extends BuyState {
  const BuyIdle();
}

/// Asking the API to open the order.
class BuyOpening extends BuyState {
  const BuyOpening();
}

/// The aggregator's sheet is open.
class BuyPaying extends BuyState {
  const BuyPaying();
}

/// Asking the API whether the money has landed.
class BuyConfirming extends BuyState {
  const BuyConfirming();
}

/// The server says paid: the seat is held.
class BuyPaid extends BuyState {
  const BuyPaid(this.purchase);
  final Purchase purchase;
}

/// The sheet said paid and the server has not heard yet. The seat arrives
/// when the webhook does; nothing on the phone pretends otherwise.
class BuyAwaitingBank extends BuyState {
  const BuyAwaitingBank(this.purchaseId);
  final String purchaseId;
}

/// No money moved: closed, or the payment failed.
class BuyNotPaid extends BuyState {
  const BuyNotPaid({required this.failed});
  final bool failed;
}

/// The order could not be opened.
class BuyRefused extends BuyState {
  const BuyRefused(this.failure);
  final LearnFailure failure;
}

/// One course's purchase, for whoever the store is buying for.
final buyProvider = NotifierProvider.autoDispose
    .family<BuyController, BuyState, String>(BuyController.new);

class BuyController extends Notifier<BuyState> {
  BuyController(this.courseId);

  final String courseId;

  LearnGateway get _gateway => ref.read(learnGatewayProvider);

  @override
  BuyState build() => const BuyIdle();

  /// Opens an order for [studentId]'s seat (null: the signed-in person's),
  /// takes them through the aggregator, and asks the server how it ended.
  ///
  /// Offline is refused before anything opens, and nothing is queued: a
  /// payment is not something to replay later. A second tap while one is in
  /// flight does nothing here, and the API hands a double tap that does get
  /// through the same order.
  Future<void> buy({String? studentId, required String description}) async {
    if (state.busy) return;
    state = const BuyOpening();

    final Checkout checkout;
    try {
      checkout = await _gateway.buy(courseId: courseId, studentId: studentId);
    } on LearnFailure catch (failure) {
      if (!ref.mounted) return;
      // Already held: somebody bought it on another phone. Show it as held.
      if (failure.kind == LearnFailureKind.alreadyHeld) {
        ref.invalidate(entitlementsProvider);
      }
      state = BuyRefused(failure);
      return;
    }
    if (!ref.mounted) return;

    state = const BuyPaying();
    final outcome = await ref
        .read(checkoutLauncherProvider)
        .open(checkout, description: description);
    if (!ref.mounted) return;

    await _confirm(checkout.purchaseId, sheet: outcome);
  }

  /// Asks again, for a purchase still waiting on the bank.
  Future<void> checkAgain() async {
    final current = state;
    if (current is! BuyAwaitingBank) return;
    await _confirm(current.purchaseId, sheet: CheckoutOutcome.completed);
  }

  /// The server's answer. After a sheet that said paid, it is asked a few
  /// times, because the webhook can trail the sheet by seconds. After one
  /// that did not, it is asked once - UPI apps sometimes pay and then close
  /// the sheet as if cancelled.
  Future<void> _confirm(
    String purchaseId, {
    required CheckoutOutcome sheet,
  }) async {
    state = const BuyConfirming();
    final polling = ref.read(purchasePollingProvider);
    final attempts = sheet == CheckoutOutcome.completed ? polling.attempts : 1;

    for (var i = 0; i < attempts; i++) {
      if (i > 0) await Future<void>.delayed(polling.interval);
      if (!ref.mounted) return;
      Purchase? purchase;
      try {
        purchase = await _gateway.purchase(purchaseId);
      } on LearnFailure {
        // Offline for a moment is not an answer. Ask again.
        purchase = null;
      }
      if (!ref.mounted) return;
      switch (purchase?.status) {
        case PurchaseStatus.paid:
          ref.invalidate(entitlementsProvider);
          ref.invalidate(courseProgressProvider(courseId));
          // The open catalogue gives a buyer's lessons only: read them now.
          ref.invalidate(courseProvider(courseId));
          state = BuyPaid(purchase!);
          return;
        case PurchaseStatus.failed || PurchaseStatus.refunded:
          state = const BuyNotPaid(failed: true);
          return;
        case PurchaseStatus.pending || null:
          continue;
      }
    }

    state = sheet == CheckoutOutcome.completed
        ? BuyAwaitingBank(purchaseId)
        : BuyNotPaid(failed: sheet == CheckoutOutcome.failed);
  }
}
