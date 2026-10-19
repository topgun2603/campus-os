import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'src/app.dart';
import 'src/flavor.dart';

/// One entry point for all three apps.
///
///     flutter run --flavor parent  --dart-define-from-file=env/dev.json
///     flutter run --flavor student --dart-define-from-file=env/dev.json
///     flutter run --flavor teacher --dart-define-from-file=env/dev.json
///
/// `--flavor` picks the Android application id and launcher name and reaches
/// Dart as [appFlavor], so the flavor is chosen in one place, not two.
void main() {
  final flavor = Flavor.fromName(appFlavor);
  runApp(ProviderScope(child: AisApp(flavor: flavor)));
}
