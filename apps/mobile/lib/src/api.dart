import 'package:ai_school_api/ai_school_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'config.dart';

/// The API base URL for this build. Overridden in tests.
final apiBaseUrlProvider = Provider<String>((ref) => resolveApiBaseUrl());

/// The generated client (contracts/openapi.json, dart-dio).
///
/// Nothing calls it yet. Sign-in (S3-MOB-05) adds the token interceptor and
/// the outbox (S3-MOB-04) the idempotency key, both on this one Dio,
/// which is why it is built here once rather than per screen.
final apiProvider = Provider<AiSchoolApi>(
  (ref) => AiSchoolApi(basePathOverride: ref.watch(apiBaseUrlProvider)),
);
