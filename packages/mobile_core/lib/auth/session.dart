import 'dart:convert';

/// A signed-in session: the token pair, when the access token runs out, and
/// which school it belongs to.
class Session {
  const Session({
    required this.tenantSlug,
    required this.accessToken,
    required this.refreshToken,
    required this.expiresAt,
  });

  /// From a token pair that arrived at [now] and lasts [expiresInSeconds].
  factory Session.issued({
    required String tenantSlug,
    required String accessToken,
    required String refreshToken,
    required num expiresInSeconds,
    required DateTime now,
  }) => Session(
    tenantSlug: tenantSlug,
    accessToken: accessToken,
    refreshToken: refreshToken,
    expiresAt: now.add(Duration(seconds: expiresInSeconds.round())),
  );

  final String tenantSlug;
  final String accessToken;

  /// Single use: every refresh returns a new one and revokes this one.
  final String refreshToken;
  final DateTime expiresAt;

  /// How early to refresh. A request sent with seconds to spare can still
  /// arrive after the token has gone, and a phone's clock is not the server's.
  static const margin = Duration(seconds: 30);

  bool expiresSoon(DateTime now) => !now.isBefore(expiresAt.subtract(margin));

  String encode() => jsonEncode({
    'tenantSlug': tenantSlug,
    'accessToken': accessToken,
    'refreshToken': refreshToken,
    'expiresAt': expiresAt.toUtc().toIso8601String(),
  });

  /// Null for nothing stored, and for anything stored that is not a session -
  /// a corrupt entry signs the person out rather than crashing the app.
  static Session? decode(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    try {
      final json = jsonDecode(raw) as Map<String, dynamic>;
      return Session(
        tenantSlug: json['tenantSlug'] as String,
        accessToken: json['accessToken'] as String,
        refreshToken: json['refreshToken'] as String,
        expiresAt: DateTime.parse(json['expiresAt'] as String),
      );
    } on Object {
      return null;
    }
  }
}
