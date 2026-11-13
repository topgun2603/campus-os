import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_interceptor.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/sync/local_first.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import '../parent/parent_providers.dart' show Fetched;

/// A person's own books, kit and holdings (S4-MOB-29): a parent's child's, or
/// a member of staff's own. Read-only. The API is GET /v1/me/kit-items and
/// GET /v1/me/children/:studentId/kit-items; neither needs an inventory
/// grant, because being the person (or their guardian) is the authority.
///
/// Not in the change feed, so the last answer is kept on the phone (the read
/// cache, as S3-MOB-27's screens keep what the API adds) and shown, with its
/// age, when the phone cannot reach the server.

/// Whose items: [mine] for the signed-in member of staff, else a child's id.
const mine = '';

class KitLine {
  const KitLine({
    required this.itemName,
    required this.unit,
    required this.returnable,
    required this.entitled,
    required this.received,
    required this.pending,
    required this.charged,
    this.pricePaise,
    this.lastCollectedBy,
    this.lastCollectorName,
    this.lastCollectorRelationship,
    this.lastHandedOn,
  });

  final String itemName;
  final String unit;
  final bool returnable;
  final int entitled;
  final int received;
  final int pending;
  final bool charged;
  final int? pricePaise;

  /// self, guardian or other.
  final String? lastCollectedBy;
  final String? lastCollectorName;
  final String? lastCollectorRelationship;
  final DateTime? lastHandedOn;
}

class KitSet {
  const KitSet({
    required this.id,
    required this.name,
    required this.academicYear,
    this.termName,
    required this.lines,
    required this.pending,
  });

  final String id;
  final String name;
  final String academicYear;
  final String? termName;
  final List<KitLine> lines;
  final int pending;
}

class HeldItem {
  const HeldItem({
    required this.id,
    required this.itemName,
    required this.returnable,
    required this.qty,
    required this.outstanding,
    required this.issuedOn,
    this.dueOn,
    required this.overdue,
    this.kitName,
  });

  final String id;
  final String itemName;
  final bool returnable;
  final int qty;

  /// Units still to bring back; 0 for a consumable.
  final int outstanding;
  final DateTime issuedOn;
  final DateTime? dueOn;
  final bool overdue;
  final String? kitName;
}

class KitCharge {
  const KitCharge({
    required this.id,
    required this.kitName,
    required this.itemName,
    required this.qty,
    required this.amountPaise,
    required this.invoiceNumber,
  });

  final String id;
  final String kitName;
  final String itemName;
  final int qty;
  final int amountPaise;
  final String invoiceNumber;
}

class KitItems {
  const KitItems({
    required this.holderName,
    required this.kits,
    required this.held,
    required this.charges,
    required this.chargedTotalPaise,
  });

  final String holderName;
  final List<KitSet> kits;
  final List<HeldItem> held;
  final List<KitCharge> charges;
  final int chargedTotalPaise;

  /// Returnables still to bring back, overdue first, then by due day.
  List<HeldItem> get toReturn =>
      [
        for (final h in held)
          if (h.returnable && h.outstanding > 0) h,
      ]..sort((a, b) {
        if (a.overdue != b.overdue) return a.overdue ? -1 : 1;
        return (a.dueOn ?? DateTime(9999)).compareTo(b.dueOn ?? DateTime(9999));
      });

  /// Things given that did not come from a kit and are not to go back: a
  /// consumable issued by hand.
  List<HeldItem> get givenOutsideKits => [
    for (final h in held)
      if (!h.returnable && h.kitName == null) h,
  ];

  bool get isEmpty => kits.isEmpty && held.isEmpty && charges.isEmpty;

  /// Reads the API's answer, or the copy of it kept on the phone. Throws
  /// [ParentFailure] (server) for a body this build cannot read.
  static KitItems fromJson(Object? json) {
    try {
      final j = json! as Map;
      List<Map> list(Object? v) => [
        for (final e in (v as List? ?? const [])) e as Map,
      ];
      int n(Object? v) => (v as num?)?.toInt() ?? 0;
      DateTime? day(Object? v) => v is String ? DateTime.tryParse(v) : null;
      return KitItems(
        holderName: (j['holder'] as Map?)?['name'] as String? ?? '',
        kits: [
          for (final k in list(j['kits']))
            KitSet(
              id: k['kitId'] as String,
              name: k['name'] as String,
              academicYear: k['academicYear'] as String? ?? '',
              termName: k['termName'] as String?,
              pending: n(k['pendingQty']),
              lines: [
                for (final l in list(k['lines']))
                  KitLine(
                    itemName: l['itemName'] as String,
                    unit: l['unit'] as String? ?? '',
                    returnable: l['itemKind'] == 'returnable',
                    entitled: n(l['entitledQty']),
                    received: n(l['receivedQty']),
                    pending: n(l['pendingQty']),
                    charged: l['charged'] == true,
                    pricePaise: (l['pricePaise'] as num?)?.toInt(),
                    lastCollectedBy: l['lastCollectedBy'] as String?,
                    lastCollectorName: l['lastCollectorName'] as String?,
                    lastCollectorRelationship:
                        l['lastCollectorRelationship'] as String?,
                    lastHandedOn: day(l['lastHandedOn']),
                  ),
              ],
            ),
        ],
        held: [
          for (final h in list(j['held']))
            HeldItem(
              id: h['issueId'] as String,
              itemName: h['itemName'] as String,
              returnable: h['kind'] == 'returnable',
              qty: n(h['qty']),
              outstanding: n(h['outstandingQty']),
              issuedOn: day(h['issuedOn']) ?? DateTime(1970),
              dueOn: day(h['dueOn']),
              overdue: h['overdue'] == true,
              kitName: h['kitName'] as String?,
            ),
        ],
        charges: [
          for (final c in list(j['charges']))
            KitCharge(
              id: c['handoutId'] as String,
              kitName: c['kitName'] as String? ?? '',
              itemName: c['itemName'] as String,
              qty: n(c['qty']),
              amountPaise: n(c['amountPaise']),
              invoiceNumber: c['invoiceNumber'] as String? ?? '',
            ),
        ],
        chargedTotalPaise: n(j['chargedTotalPaise']),
      );
    } on Object catch (error) {
      throw ParentFailure(ParentFailureKind.server, cause: error);
    }
  }
}

/// The call behind the screen, behind an interface a test can fake. Throws
/// [ParentFailure] and nothing else. Returns the body as sent, so the phone
/// keeps exactly what the server said.
abstract interface class KitItemsGateway {
  Future<Object?> fetch(String who);
}

class ApiKitItemsGateway implements KitItemsGateway {
  ApiKitItemsGateway(api.CampusOsApi client) : _dio = signedInDio(client.dio);

  final Dio _dio;

  @override
  Future<Object?> fetch(String who) async {
    try {
      final path = who == mine
          ? '/v1/me/kit-items'
          : '/v1/me/children/$who/kit-items';
      final response = await _dio.get<Object?>(path);
      return response.data;
    } on Object catch (error) {
      throw ParentFailure.of(error);
    }
  }
}

final kitItemsGatewayProvider = Provider<KitItemsGateway>(
  (ref) => ApiKitItemsGateway(ref.watch(apiProvider)),
);

/// Where the phone keeps the last answer, in the read cache.
String kitItemsCacheKey(String who) =>
    who == mine ? 'kit.items.me' : 'kit.items.child.$who';

final kitItemsProvider = AsyncNotifierProvider.autoDispose
    .family<KitItemsNotifier, Fetched<KitItems>, String>(
      KitItemsNotifier.new,
      retry: (_, _) => null,
    );

/// Asks the server; keeps the answer on the phone; and when the server cannot
/// be reached (or fails), shows what was kept, with when it was saved. A
/// refusal (403/404) is never covered by an older copy: the phone may no
/// longer show it.
class KitItemsNotifier extends AsyncNotifier<Fetched<KitItems>> {
  KitItemsNotifier(this.who);

  final String who;

  @override
  Future<Fetched<KitItems>> build() => _load();

  Future<Fetched<KitItems>> _load() async {
    final db = ref.read(localDatabaseProvider);
    final key = kitItemsCacheKey(who);
    try {
      final body = await ref.read(kitItemsGatewayProvider).fetch(who);
      final items = KitItems.fromJson(body);
      await db?.writeCached(key, body);
      return Fetched(items, clock.now());
    } on ParentFailure catch (failure) {
      final kept = switch (failure.kind) {
        ParentFailureKind.offline ||
        ParentFailureKind.server => await db?.readCached(key),
        _ => null,
      };
      if (kept == null) rethrow;
      return Fetched(
        KitItems.fromJson(kept.json),
        kept.savedAt,
        failure: failure,
      );
    }
  }

  /// Pull-to-refresh and "Try again". What is shown stays if it fails.
  Future<void> refresh() async {
    final old = state.value;
    try {
      final fresh = await _load();
      if (!ref.mounted) return;
      state = AsyncData(fresh);
    } on ParentFailure catch (failure, stack) {
      if (!ref.mounted) return;
      state = old == null
          ? AsyncError(failure, stack)
          : AsyncData(Fetched(old.value, old.at, failure: failure));
    }
  }
}
