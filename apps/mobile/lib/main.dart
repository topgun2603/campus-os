import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'src/app.dart';
import 'src/auth/session_lock.dart';
import 'src/flavor.dart';
import 'src/push/firebase_push_client.dart';
import 'src/push/push_client.dart';
import 'src/sync/background_sync.dart';

/// One entry point for all four apps.
///
///     flutter run --flavor parent  --dart-define-from-file=env/dev.json
///     flutter run --flavor student --dart-define-from-file=env/dev.json
///     flutter run --flavor teacher --dart-define-from-file=env/dev.json
///     flutter run --flavor learn   --dart-define-from-file=env/dev.json
///
/// `--flavor` picks the Android application id and launcher name and reaches
/// Dart as [appFlavor], so the flavor is chosen in one place, not two.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  LicenseRegistry.addLicense(_fontLicences);
  final flavor = Flavor.fromName(appFlavor);
  // The outbox keeps sending while the app is closed (S3-MOB-19). Not
  // awaited: the first frame does not wait on the OS scheduler.
  final background = backgroundSyncSupported;
  if (background) initBackgroundSync().catchError((Object _) {});
  // Push is on only when the build was given Firebase's values (S3-MOB-10);
  // a build without them, or a phone without Play services, runs without it.
  final push = await FirebasePushClient.create();
  runApp(
    ProviderScope(
      overrides: [
        if (push != null) pushClientProvider.overrideWithValue(push),
        // Shared with the background isolate: one refresh at a time.
        sessionLockProvider.overrideWithValue(FileSessionLock()),
        if (background)
          backgroundSyncProvider.overrideWithValue(
            const WorkmanagerBackgroundSync(),
          ),
      ],
      child: AisApp(flavor: flavor),
    ),
  );
}

/// The bundled faces are SIL OFL 1.1, which asks that the licence travel
/// with them: it does, as assets, and shows in the app's licence page.
Stream<LicenseEntry> _fontLicences() async* {
  const fonts = {
    'Plus Jakarta Sans': 'assets/fonts/OFL-PlusJakartaSans.txt',
    'Noto Sans Devanagari': 'assets/fonts/OFL-NotoSansDevanagari.txt',
    'Noto Sans Tamil': 'assets/fonts/OFL-NotoSansTamil.txt',
    'JetBrains Mono': 'assets/fonts/OFL-JetBrainsMono.txt',
  };
  for (final MapEntry(key: family, value: path) in fonts.entries) {
    yield LicenseEntryWithLineBreaks([
      family,
    ], await rootBundle.loadString(path));
  }
}
