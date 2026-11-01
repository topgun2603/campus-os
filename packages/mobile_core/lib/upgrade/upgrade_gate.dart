import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../flavor.dart';

/// The forced-upgrade gate, the app's half (S3-MOB-09, DEC-04).
///
/// Every request carries the build number and the flavor. When the API
/// answers 426 Upgrade Required, this build is too old for the contract the
/// API now speaks, and the app shows the update screen instead of failing on
/// a response it no longer understands. Updates go through the Play Store,
/// so the screen's one action is the store link the API sent.

/// What the build sends as `X-App-Build`: the Android versionCode, which is
/// the number the Play Store compares and the API's floor is written in.
final appBuildProvider = FutureProvider<int>((ref) async {
  final info = await PackageInfo.fromPlatform();
  return int.tryParse(info.buildNumber) ?? 0;
});

/// Which of the three apps this is, for `X-App-Flavor`. Overridden in tests.
final appFlavorProvider = Provider<Flavor>((ref) => Flavor.fromName(appFlavor));

/// Opens the store listing. Overridden in tests, where there is no platform.
final storeLauncherProvider = Provider<Future<void> Function(Uri)>(
  (ref) =>
      (uri) => launchUrl(uri, mode: LaunchMode.externalApplication),
);

/// What a 426 said: how old this build is, the floor, and where to update.
class UpgradeRequired {
  const UpgradeRequired({
    required this.build,
    required this.minimumBuild,
    required this.storeUrl,
  });

  final int build;
  final int minimumBuild;
  final Uri storeUrl;

  /// The 426 body, or null when it is not one the gate can act on.
  ///
  /// A store link that is not https is ignored rather than opened: the link
  /// sends a child's phone somewhere, and the API only ever sends https.
  static UpgradeRequired? fromBody(Object? body) {
    if (body is! Map) return null;
    final build = body['currentBuild'];
    final minimum = body['minimumBuild'];
    final store = Uri.tryParse('${body['storeUrl'] ?? ''}');
    if (build is! int || minimum is! int || store == null) return null;
    if (store.scheme != 'https' || store.host.isEmpty) return null;
    return UpgradeRequired(
      build: build,
      minimumBuild: minimum,
      storeUrl: store,
    );
  }
}

/// Null until the API has said this build is too old; then the 426's details.
///
/// One-way for the life of the process. A build below the floor does not get
/// newer by retrying, and the only way out is the store.
class UpgradeGate extends Notifier<UpgradeRequired?> {
  @override
  UpgradeRequired? build() => null;

  void require(UpgradeRequired required) => state = required;
}

final upgradeGateProvider = NotifierProvider<UpgradeGate, UpgradeRequired?>(
  UpgradeGate.new,
);

/// Sends the two headers, and closes the gate on a 426.
///
/// On the one Dio the generated client uses, so every call made through it -
/// today's and the ones later screens add - is covered without remembering.
class AppBuildInterceptor extends Interceptor {
  AppBuildInterceptor(this._ref);

  final Ref _ref;

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    try {
      final build = await _ref.read(appBuildProvider.future);
      if (build > 0) {
        options.headers['X-App-Build'] = '$build';
        options.headers['X-App-Flavor'] = _ref.read(appFlavorProvider).name;
      }
    } catch (_) {
      // No build number is no header, which the API serves as before. A
      // phone that cannot read its own version must not be locked out by it.
    }
    handler.next(options);
  }

  @override
  void onError(DioException err, ErrorInterceptorHandler handler) {
    final response = err.response;
    if (response?.statusCode == 426) {
      final required = UpgradeRequired.fromBody(response?.data);
      if (required != null) {
        _ref.read(upgradeGateProvider.notifier).require(required);
      }
    }
    handler.next(err);
  }
}
