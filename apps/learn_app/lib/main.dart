import 'package:campus_os_mobile_core/auth/session_lock.dart';
import 'package:campus_os_mobile_core/brand_scope.dart';
import 'package:campus_os_mobile_core/push/firebase_push_client.dart';
import 'package:campus_os_mobile_core/push/push_client.dart';
import 'package:campus_os_mobile_core/sync/background_sync.dart';
import 'package:campus_os_mobile_core/theme/learn_style.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'src/app.dart';
import 'src/white_label.dart';

/// The Learn app (S4-MOB-07, ADR-0025): its own project, versions and
/// releases, on packages/mobile_core.
///
///     flutter run --flavor learn --dart-define-from-file=env/dev.json
///
/// One flavor today; a white-label build adds its own (S4-MOB-15).
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  LicenseRegistry.addLicense(_fontLicences);
  // Drawn edge to edge, the phone's bars see-through (S4-MOB-22): every
  // screen leaves room for them itself, so nothing sits on a black band.
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  SystemChrome.setSystemUIOverlayStyle(learnSystemBars());
  // The outbox keeps sending while the app is closed (S3-MOB-19). Not
  // awaited: the first frame does not wait on the OS scheduler.
  final background = backgroundSyncSupported;
  if (background) initBackgroundSync().catchError((Object _) {});
  // Push is on only when the build was given Firebase's values (S3-MOB-10).
  final push = await FirebasePushClient.create();
  runApp(
    ProviderScope(
      overrides: [
        if (push != null) pushClientProvider.overrideWithValue(push),
        // Shared with the background isolate: one refresh at a time.
        sessionLockProvider.overrideWithValue(FileSessionLock()),
        // A white-label build's catalogue is its customer's (S4-MOB-18).
        brandHostProvider.overrideWithValue(AppIdentity.current.brandHost),
        if (background)
          backgroundSyncProvider.overrideWithValue(
            const WorkmanagerBackgroundSync(),
          ),
      ],
      child: const LearnApp(),
    ),
  );
}

/// The bundled faces are SIL OFL 1.1, which asks that the licence travel
/// with them: it does, as assets, and shows in the app's licence page.
Stream<LicenseEntry> _fontLicences() async* {
  const fonts = {
    'Plus Jakarta Sans':
        'packages/campus_os_mobile_core/fonts/OFL-PlusJakartaSans.txt',
    'Noto Sans Devanagari':
        'packages/campus_os_mobile_core/fonts/OFL-NotoSansDevanagari.txt',
    'Noto Sans Tamil':
        'packages/campus_os_mobile_core/fonts/OFL-NotoSansTamil.txt',
    'JetBrains Mono':
        'packages/campus_os_mobile_core/fonts/OFL-JetBrainsMono.txt',
  };
  for (final MapEntry(key: family, value: path) in fonts.entries) {
    yield LicenseEntryWithLineBreaks([
      family,
    ], await rootBundle.loadString(path));
  }
}
