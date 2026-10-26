import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'sync_providers.dart';

/// Keeps the sync running while the app is open, and tells it when the app
/// comes and goes. Sits once above every screen (AisApp's builder).
///
/// Coming to the foreground pulls at once: that is the moment somebody is
/// about to look, and the phone may have been in a pocket without signal for
/// an hour.
class SyncLifecycle extends ConsumerStatefulWidget {
  const SyncLifecycle({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<SyncLifecycle> createState() => _SyncLifecycleState();
}

class _SyncLifecycleState extends ConsumerState<SyncLifecycle>
    with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final sync = ref.read(syncControllerProvider.notifier);
    switch (state) {
      case AppLifecycleState.resumed:
        sync.resumed();
      case AppLifecycleState.paused:
      case AppLifecycleState.detached:
        sync.paused();
      case AppLifecycleState.inactive:
      case AppLifecycleState.hidden:
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    // Listened to, not read: this is what keeps the controller (and its
    // timers) alive for as long as the app is, without redrawing the app
    // every time its status changes.
    ref.listen(syncControllerProvider, (_, _) {});
    return widget.child;
  }
}
