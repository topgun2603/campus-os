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

/// A child's library books (S4-MOB-50): what they have out and when it is due,
/// the holds they are queued for, the fines owed, and what they returned.
/// Read-only. The API is GET /v1/library/loans and GET /v1/library/holds: a
/// guardian names the child, a pupil names nobody and is answered with their
/// own (S4-API-129, the presets' library R held to own_children / own_record).
///
/// Not in the change feed, so the last answer is kept on the phone, in the
/// read cache, and shown with its age when the server cannot be reached.

/// Whose books: [ownBooks] for the signed-in pupil, else a child's id.
const ownBooks = '';

class LibraryLoan {
  const LibraryLoan({
    required this.id,
    required this.title,
    required this.accessionNo,
    required this.issuedOn,
    required this.dueOn,
    this.returnedOn,
    this.outcome,
    required this.daysOverdue,
    required this.finePaise,
    required this.fineState,
    required this.renewals,
  });

  final String id;
  final String title;
  final String accessionNo;
  final DateTime issuedOn;
  final DateTime dueOn;
  final DateTime? returnedOn;

  /// returned or lost, once closed.
  final String? outcome;
  final int daysOverdue;
  final int finePaise;

  /// none, due, settled or waived.
  final String fineState;
  final int renewals;

  bool get out => returnedOn == null;
  bool get overdue => out && daysOverdue > 0;
  bool get owes => fineState == 'due' && finePaise > 0;
}

class LibraryHold {
  const LibraryHold({
    required this.id,
    required this.title,
    required this.state,
    this.position,
    this.accessionNo,
    this.readyUntil,
    required this.expired,
  });

  final String id;
  final String title;

  /// waiting or ready.
  final String state;

  /// Place in the queue while waiting; 1 is next.
  final int? position;
  final String? accessionNo;
  final DateTime? readyUntil;
  final bool expired;

  bool get ready => state == 'ready';
}

class LibraryBooks {
  const LibraryBooks({required this.loans, required this.holds});

  final List<LibraryLoan> loans;
  final List<LibraryHold> holds;

  /// Out now, the overdue first, then by due day.
  List<LibraryLoan> get out =>
      [
        for (final l in loans)
          if (l.out) l,
      ]..sort((a, b) {
        if (a.overdue != b.overdue) return a.overdue ? -1 : 1;
        return a.dueOn.compareTo(b.dueOn);
      });

  /// Copies set aside to collect, then the queue by place.
  List<LibraryHold> get ready => [
    for (final h in holds)
      if (h.ready) h,
  ];
  List<LibraryHold> get waiting => [
    for (final h in holds)
      if (!h.ready) h,
  ]..sort((a, b) => (a.position ?? 999).compareTo(b.position ?? 999));

  /// Fines the school is owed, closed loans and open alike.
  List<LibraryLoan> get owed => [
    for (final l in loans)
      if (l.owes) l,
  ];
  int get owedPaise => owed.fold(0, (sum, l) => sum + l.finePaise);

  /// Back on the shelf (or written off), latest first.
  List<LibraryLoan> get returned => [
    for (final l in loans)
      if (!l.out) l,
  ]..sort((a, b) => b.returnedOn!.compareTo(a.returnedOn!));

  bool get isEmpty => loans.isEmpty && holds.isEmpty;

  /// Reads `{loans: LoanPage, holds: HoldPage}`, the API's two answers kept as
  /// one. Throws [ParentFailure] (server) for a body this build cannot read.
  static LibraryBooks fromJson(Object? json) {
    try {
      final j = json! as Map;
      List<Map> items(Object? page) => [
        for (final e in ((page! as Map)['items'] as List)) e as Map,
      ];
      int n(Object? v) => (v as num?)?.toInt() ?? 0;
      DateTime? day(Object? v) => v is String ? DateTime.tryParse(v) : null;
      return LibraryBooks(
        loans: [
          for (final l in items(j['loans']))
            LibraryLoan(
              id: l['id'] as String,
              title: l['title'] as String,
              accessionNo: l['accessionNo'] as String? ?? '',
              issuedOn: day(l['issuedOn'])!,
              dueOn: day(l['dueOn'])!,
              returnedOn: day(l['returnedOn']),
              outcome: l['outcome'] as String?,
              daysOverdue: n(l['daysOverdue']),
              finePaise: n(l['finePaise']),
              fineState: l['fineState'] as String? ?? 'none',
              renewals: n(l['renewals']),
            ),
        ],
        holds: [
          for (final h in items(j['holds']))
            LibraryHold(
              id: h['id'] as String,
              title: h['title'] as String,
              state: h['state'] as String,
              position: (h['position'] as num?)?.toInt(),
              accessionNo: h['accessionNo'] as String?,
              readyUntil: day(h['readyUntil']),
              expired: h['expired'] == true,
            ),
        ],
      );
    } on Object catch (error) {
      throw ParentFailure(ParentFailureKind.server, cause: error);
    }
  }
}

/// The calls behind the screen, behind an interface a test can fake. Throws
/// [ParentFailure] and nothing else. Returns the bodies as sent, so the phone
/// keeps exactly what the server said.
abstract interface class LibraryBooksGateway {
  Future<Object?> fetch(String who);
}

class ApiLibraryBooksGateway implements LibraryBooksGateway {
  ApiLibraryBooksGateway(api.CampusOsApi client)
    : _dio = signedInDio(client.dio);

  final Dio _dio;

  @override
  Future<Object?> fetch(String who) async {
    try {
      final child = who == ownBooks ? <String, Object>{} : {'studentId': who};
      // The latest hundred loans: everything out, and the recent history.
      final loans = _dio.get<Object?>(
        '/v1/library/loans',
        queryParameters: {...child, 'status': 'all', 'pageSize': 100},
      );
      final holds = _dio.get<Object?>(
        '/v1/library/holds',
        queryParameters: {...child, 'status': 'active', 'pageSize': 100},
      );
      // Together, so a second failure is not left unhandled behind the first.
      final [l, h] = await Future.wait([loans, holds]);
      return {'loans': l.data, 'holds': h.data};
    } on Object catch (error) {
      throw ParentFailure.of(error);
    }
  }
}

final libraryBooksGatewayProvider = Provider<LibraryBooksGateway>(
  (ref) => ApiLibraryBooksGateway(ref.watch(apiProvider)),
);

/// Where the phone keeps the last answer, in the read cache.
String libraryBooksCacheKey(String who) =>
    who == ownBooks ? 'library.books.me' : 'library.books.child.$who';

final libraryBooksProvider = AsyncNotifierProvider.autoDispose
    .family<LibraryBooksNotifier, Fetched<LibraryBooks>, String>(
      LibraryBooksNotifier.new,
      retry: (_, _) => null,
    );

/// Asks the server; keeps the answer; and when the server cannot be reached
/// (or fails), shows what was kept, with when. A refusal (403/404) is never
/// covered by an older copy: the phone may no longer show it.
class LibraryBooksNotifier extends AsyncNotifier<Fetched<LibraryBooks>> {
  LibraryBooksNotifier(this.who);

  final String who;

  @override
  Future<Fetched<LibraryBooks>> build() => _load();

  Future<Fetched<LibraryBooks>> _load() async {
    final db = ref.read(localDatabaseProvider);
    final key = libraryBooksCacheKey(who);
    try {
      final body = await ref.read(libraryBooksGatewayProvider).fetch(who);
      final books = LibraryBooks.fromJson(body);
      await db?.writeCached(key, body);
      return Fetched(books, clock.now());
    } on ParentFailure catch (failure) {
      final kept = switch (failure.kind) {
        ParentFailureKind.offline ||
        ParentFailureKind.server => await db?.readCached(key),
        _ => null,
      };
      if (kept == null) rethrow;
      return Fetched(
        LibraryBooks.fromJson(kept.json),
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
