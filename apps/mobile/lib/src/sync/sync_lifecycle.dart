import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../chat/chat_controller.dart';
import 'package:campus_os_mobile_core/sync/background_sync.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';

/// Keeps the sync running while the app is open, and tells it when the app
/// comes and goes. Sits once above every screen (AisApp's builder).
///
/// Coming to the foreground pulls at once, and reconnects chat: that is the moment somebody is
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
        // Chat's socket may have dropped in the pocket: connect again and
        // catch up (chat README section 2, step 4). Only if chat is running;
        // the foreground is no reason to start it.
        if (ref.exists(chatControllerProvider)) {
          unawaited(ref.read(chatControllerProvider.notifier).resumed());
        }
      case AppLifecycleState.paused:
      case AppLifecycleState.detached:
        sync.paused();
        // Anything still queued (or put back by a failed send) goes when the
        // phone is next online, app open or not (S3-MOB-19).
        final queued = ref.read(outboxSummaryProvider).value?.queued ?? 0;
        if (queued > 0) {
          unawaited(
            ref.read(backgroundSyncProvider).schedule().catchError((_) {}),
          );
        }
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
    // Kept current, so going to the background knows whether anything is
    // still queued without waiting on a query.
    ref.listen(outboxSummaryProvider, (_, _) {});
    return widget.child;
  }
}
