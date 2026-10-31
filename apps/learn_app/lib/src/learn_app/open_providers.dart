import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:ai_school_mobile_core/store.dart';
import 'package:ai_school_mobile_core/sync/sync_providers.dart';
import 'package:ai_school_mobile_core/learn_app/open_gateway.dart';
import 'package:ai_school_mobile_core/learn_app/open_models.dart';

// The learning app's own screens read these (S3-MOB-21). Like the store's,
// each is autoDispose with no automatic retry: the screen says what went
// wrong and offers "Try again".

/// Everything the family bought, newest first.
final openPurchasesProvider = FutureProvider.autoDispose<List<OpenPurchase>>((
  ref,
) async {
  final rows = await ref.watch(openGatewayProvider).purchases();
  return rows.toList()..sort((a, b) => b.createdAt.compareTo(a.createdAt));
}, retry: (_, _) => null);

/// The refund asked for on one purchase, or null when none was.
final openRefundProvider = FutureProvider.autoDispose
    .family<RefundRequest?, String>(
      (ref, purchaseId) => ref.watch(openGatewayProvider).refund(purchaseId),
      retry: (_, _) => null,
    );

/// The schools the family is linked to: the live links first.
final openLinksProvider = FutureProvider.autoDispose<List<SchoolLink>>((
  ref,
) async {
  final rows = await ref.watch(openGatewayProvider).links();
  return rows.toList()..sort((a, b) {
    if (a.active != b.active) return a.active ? -1 : 1;
    return b.linkedAt.compareTo(a.linkedAt);
  });
}, retry: (_, _) => null);

/// The current consent text for [purpose], read fresh each time a form opens
/// - it is the version the parent sees that the consent names.
final consentTextProvider = FutureProvider.autoDispose
    .family<ConsentText, ConsentPurpose>(
      (ref, purpose) => ref.watch(openGatewayProvider).consentText(purpose),
      retry: (_, _) => null,
    );

/// The number the parent signed up or in with, if this phone kept it.
final openPhoneProvider = FutureProvider.autoDispose<String?>((ref) {
  ref.watch(localIdentityProvider);
  return ref.watch(keyValueStoreProvider).read(StoreKeys.learnPhone);
});

/// Whether the home should show the first-run "Add your child" card: set by
/// the learning app's sign-up, cleared by "Not now" or by adding a child
/// (S4-MOB-03). Invalidate after changing the key.
final learnFirstRunProvider = FutureProvider.autoDispose<bool>((ref) async {
  ref.watch(localIdentityProvider);
  final kept = await ref
      .read(keyValueStoreProvider)
      .read(StoreKeys.learnFirstRun);
  return kept != null;
});

/// Puts the first-run card away for good on this phone and session.
Future<void> dismissLearnFirstRun(WidgetRef ref) async {
  await ref.read(keyValueStoreProvider).delete(StoreKeys.learnFirstRun);
  ref.invalidate(learnFirstRunProvider);
}
