import 'package:flutter/foundation.dart';

/// Where the API is, fixed at compile time.
///
/// One define, `API_BASE_URL`, set per environment from a file:
///
///     flutter run --flavor teacher --dart-define-from-file=env/dev.json
///
/// A compile-time constant rather than a settings screen, so a release build
/// cannot be pointed somewhere else after it ships.
const String _definedApiBaseUrl = String.fromEnvironment('API_BASE_URL');

/// The API from the Android emulator: 10.0.2.2 is the host machine's loopback.
/// Only ever used by a debug build that was given no define.
const String devApiBaseUrl = 'http://10.0.2.2:3000';

/// The base URL for this build.
///
/// A debug build without the define falls back to [devApiBaseUrl]. A release
/// build without it refuses to start: the fallback is a developer's laptop, and
/// a store build quietly talking to `10.0.2.2` fails every request with an
/// error that says nothing about why.
String resolveApiBaseUrl({
  String defined = _definedApiBaseUrl,
  bool release = kReleaseMode,
}) {
  final url = defined.trim();
  if (url.isNotEmpty) {
    final uri = Uri.tryParse(url);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) {
      throw StateError('API_BASE_URL "$url" is not an absolute URL.');
    }
    if (release && uri.scheme != 'https') {
      throw StateError(
        'API_BASE_URL must be https in a release build, not "$url".',
      );
    }
    return url.endsWith('/') ? url.substring(0, url.length - 1) : url;
  }
  if (release) {
    throw StateError(
      'API_BASE_URL is not set. A release build needs '
      '--dart-define-from-file=env/<environment>.json.',
    );
  }
  return devApiBaseUrl;
}
