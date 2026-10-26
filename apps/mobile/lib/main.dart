import 'package:flutter/foundation.dart';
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
  LicenseRegistry.addLicense(_fontLicences);
  final flavor = Flavor.fromName(appFlavor);
  runApp(ProviderScope(child: AisApp(flavor: flavor)));
}

/// The bundled faces are SIL OFL 1.1, which asks that the licence travel
/// with them: it does, as assets, and shows in the app's licence page.
Stream<LicenseEntry> _fontLicences() async* {
  const fonts = {
    'Plus Jakarta Sans': 'assets/fonts/OFL-PlusJakartaSans.txt',
    'Noto Sans Devanagari': 'assets/fonts/OFL-NotoSansDevanagari.txt',
    'JetBrains Mono': 'assets/fonts/OFL-JetBrainsMono.txt',
  };
  for (final MapEntry(key: family, value: path) in fonts.entries) {
    yield LicenseEntryWithLineBreaks([
      family,
    ], await rootBundle.loadString(path));
  }
}
