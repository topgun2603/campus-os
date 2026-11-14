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

/// A child's AI readings, as their teacher checked them (S4-MOB-30).
/// Read-only. The API is GET /v1/me/children/:studentId/ai-readings: the
/// guardian link is the authority, and only text a teacher approved comes
/// back - never a draft. Nothing comes back once the pupil's consent to AI
/// reading is withdrawn; the answer says so, and the screen says why.
///
/// Not in the change feed, so the last answer is kept on the phone (the read
/// cache, as books and kit keep theirs, S4-MOB-29) and shown, with its age,
/// when the phone cannot reach the server.

class ReadingFigure {
  const ReadingFigure({required this.label, required this.value});

  final String label;
  final String value;
}

class ReadingPoint {
  const ReadingPoint({required this.point, this.figures = const []});

  final String point;

  /// The figures it rests on, as the school's rows gave them.
  final List<ReadingFigure> figures;
}

class ApprovedReading {
  const ApprovedReading({
    required this.id,
    required this.edited,
    required this.summary,
    required this.strengths,
    required this.concerns,
    required this.nextSteps,
    required this.approvedBy,
    required this.approvedAt,
    required this.asOf,
  });

  final String id;

  /// The teacher changed the model's wording before approving.
  final bool edited;
  final String summary;
  final List<ReadingPoint> strengths;
  final List<ReadingPoint> concerns;
  final List<String> nextSteps;

  /// The teacher who checked it, by name.
  final String approvedBy;
  final DateTime approvedAt;

  /// When the figures it was written from were read.
  final DateTime asOf;
}

class ChildReadings {
  const ChildReadings({required this.consent, required this.items});

  /// granted, withdrawn or none: the pupil's ai_performance_analysis consent.
  final String consent;

  /// Newest approval first.
  final List<ApprovedReading> items;

  bool get consentInForce => consent == 'granted';
  ApprovedReading? get latest => items.isEmpty ? null : items.first;
  List<ApprovedReading> get earlier =>
      items.length <= 1 ? const [] : items.sublist(1);

  /// Reads the API's answer, or the copy of it kept on the phone. Throws
  /// [ParentFailure] (server) for a body this build cannot read.
  static ChildReadings fromJson(Object? json) {
    try {
      final j = json! as Map;
      List<Map> list(Object? v) => [
        for (final e in (v as List? ?? const [])) e as Map,
      ];
      List<ReadingPoint> points(Object? v) => [
        for (final p in list(v))
          ReadingPoint(
            point: p['point'] as String,
            figures: [
              for (final f in list(p['figures']))
                ReadingFigure(
                  label: f['label'] as String? ?? '',
                  value: f['value'] as String? ?? '',
                ),
            ],
          ),
      ];
      return ChildReadings(
        consent: j['consent'] as String? ?? 'none',
        items: [
          for (final r in list(j['items']))
            ApprovedReading(
              id: r['id'] as String,
              edited: r['status'] == 'edited_and_approved',
              summary: r['summary'] as String,
              strengths: points(r['strengths']),
              concerns: points(r['concerns']),
              nextSteps: [
                for (final s in list(r['nextSteps'])) s['step'] as String,
              ],
              approvedBy: r['approvedBy'] as String,
              approvedAt: DateTime.parse(r['approvedAt'] as String).toLocal(),
              asOf: DateTime.parse(r['asOf'] as String).toLocal(),
            ),
        ],
      );
    } on Object catch (error) {
      throw ParentFailure(ParentFailureKind.server, cause: error);
    }
  }
}

/// The call behind the screen, behind an interface a test can fake. Throws
/// [ParentFailure] and nothing else. Returns the body as sent, so the phone
/// keeps exactly what the server said.
abstract interface class AiReadingsGateway {
  Future<Object?> fetch(String studentId);
}

class ApiAiReadingsGateway implements AiReadingsGateway {
  ApiAiReadingsGateway(api.CampusOsApi client) : _dio = signedInDio(client.dio);

  final Dio _dio;

  @override
  Future<Object?> fetch(String studentId) async {
    try {
      final response = await _dio.get<Object?>(
        '/v1/me/children/$studentId/ai-readings',
      );
      return response.data;
    } on Object catch (error) {
      throw ParentFailure.of(error);
    }
  }
}

final aiReadingsGatewayProvider = Provider<AiReadingsGateway>(
  (ref) => ApiAiReadingsGateway(ref.watch(apiProvider)),
);

/// Where the phone keeps the last answer, in the read cache.
String aiReadingsCacheKey(String studentId) => 'ai.readings.child.$studentId';

final aiReadingsProvider = AsyncNotifierProvider.autoDispose
    .family<AiReadingsNotifier, Fetched<ChildReadings>, String>(
      AiReadingsNotifier.new,
      retry: (_, _) => null,
    );

/// Asks the server; keeps the answer on the phone; and when the server cannot
/// be reached (or fails), shows what was kept, with when it was saved. A
/// refusal (403/404) is never covered by an older copy: the phone may no
/// longer show it. A fresh answer replaces the copy whatever it says - so a
/// withdrawn consent empties the phone's copy too.
class AiReadingsNotifier extends AsyncNotifier<Fetched<ChildReadings>> {
  AiReadingsNotifier(this.studentId);

  final String studentId;

  @override
  Future<Fetched<ChildReadings>> build() => _load();

  Future<Fetched<ChildReadings>> _load() async {
    final db = ref.read(localDatabaseProvider);
    final key = aiReadingsCacheKey(studentId);
    try {
      final body = await ref.read(aiReadingsGatewayProvider).fetch(studentId);
      final readings = ChildReadings.fromJson(body);
      await db?.writeCached(key, body);
      return Fetched(readings, clock.now());
    } on ParentFailure catch (failure) {
      final kept = switch (failure.kind) {
        ParentFailureKind.offline ||
        ParentFailureKind.server => await db?.readCached(key),
        _ => null,
      };
      if (kept == null) rethrow;
      return Fetched(
        ChildReadings.fromJson(kept.json),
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
