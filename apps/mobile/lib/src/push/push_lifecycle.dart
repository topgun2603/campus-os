import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/push/push_client.dart';
import 'push_explainer.dart';
import 'push_routes.dart';
import 'package:campus_os_mobile_core/push/push_service.dart';

/// Wires the phone's notifications to the app, once, above every screen
/// (CosApp's builder; the router is handed in because the builder sits above
/// it).
///
/// * **After sign-in:** registers the phone if it may show notifications, and
///   again whenever FCM rotates the token; and the first time, offers the
///   explainer sheet (never a bare system prompt).
/// * **A tap** on a notification - app in the background, or the one that
///   launched it - opens the screen it is about ([routeForPush]); anything
///   unrecognised just leaves the app on home. A tap while signed out is
///   dropped: the router would send the person to sign-in, which would lose
///   the route anyway, and a notification is never a reason to skip signing in.
/// * **Open in the foreground:** a snackbar with the event's generic text and
///   an Open button. The text is ours, from the app's own strings; the push
///   carries none.
class PushLifecycle extends ConsumerStatefulWidget {
  const PushLifecycle({
    super.key,
    required this.flavor,
    required this.open,
    required this.navigatorContext,
    required this.child,
  });

  final Flavor flavor;

  /// Opens a route on top of home.
  final void Function(String route) open;

  /// A context below the router's navigator (the builder's is above it), for
  /// sheets and snackbars. Null before the first frame.
  final BuildContext? Function() navigatorContext;
  final Widget child;

  @override
  ConsumerState<PushLifecycle> createState() => _PushLifecycleState();
}

class _PushLifecycleState extends ConsumerState<PushLifecycle> {
  final _subscriptions = <StreamSubscription<Object?>>[];
  String? _signedInAs;

  @override
  void initState() {
    super.initState();
    ref.listenManual(authControllerProvider, (_, next) {
      final session = next.value;
      if (session == null) {
        _signedInAs = null;
        return;
      }
      // A refreshed token pair is the same sign-in.
      if (_signedInAs == session.tenantSlug) return;
      _signedInAs = session.tenantSlug;
      unawaited(_signedIn());
    }, fireImmediately: true);
  }

  Future<void> _signedIn() async {
    final client = ref.read(pushClientProvider);
    if (!client.available) return;
    final service = ref.read(pushServiceProvider);
    try {
      await service.syncRegistration();
    } on Object {
      // Offline: the next sign-in or token refresh registers it.
    }
    if (!mounted || _subscriptions.isNotEmpty) return;
    _subscriptions
      ..add(
        client.tokenRefreshes.listen((token) {
          if (_signedInAs == null) return;
          unawaited(
            service.syncRegistration(token).then((_) {}, onError: (_) {}),
          );
        }),
      )
      ..add(client.opened.listen(_tapped))
      ..add(client.foreground.listen(_arrived));
    final launch = await client.launchedBy();
    if (launch != null) _tapped(launch);
    if (mounted && await service.shouldExplain() && mounted) {
      // After the home has drawn: a sheet over a blank launch screen reads as
      // a permission wall.
      await Future<void>.delayed(const Duration(milliseconds: 600));
      if (!mounted) return;
      final context = _navigatorContext();
      if (context != null && context.mounted) {
        await showPushExplainer(context, service);
      }
    }
  }

  BuildContext? _navigatorContext() => widget.navigatorContext();

  void _tapped(Map<String, String> data) {
    if (_signedInAs == null) return;
    final route = routeForPush(widget.flavor, data);
    if (route != null) widget.open(route);
  }

  void _arrived(Map<String, String> data) {
    final text = pushBannerText(data['kind']);
    final context = _navigatorContext();
    if (text == null || context == null || !context.mounted) return;
    final l = AppLocalizations.of(context);
    final route = routeForPush(widget.flavor, data);
    ScaffoldMessenger.maybeOf(context)
      ?..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(text(l)),
          action: route == null
              ? null
              : SnackBarAction(
                  label: l.pushOpen,
                  onPressed: () => widget.open(route),
                ),
        ),
      );
  }

  @override
  void dispose() {
    for (final s in _subscriptions) {
      unawaited(s.cancel());
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

/// The generic line for an event, in the app's language. Null for a kind this
/// build does not know.
String Function(AppLocalizations)? pushBannerText(String? kind) =>
    switch (kind) {
      'chat_message' => (l) => l.pushBannerChatMessage,
      'notice' => (l) => l.pushBannerNotice,
      'homework' => (l) => l.pushBannerHomework,
      'fee_due' => (l) => l.pushBannerFeeDue,
      'payment_receipt' => (l) => l.pushBannerPaymentReceipt,
      'absence_alert' => (l) => l.pushBannerAbsenceAlert,
      'pupil_login' => (l) => l.pushBannerPupilLogin,
      'pre_trip_failed' => (l) => l.pushBannerPreTripFailed,
      'stop_change_decided' => (l) => l.pushBannerStopChangeDecided,
      'paper_due' => (l) => l.pushBannerPaperDue,
      'library' => (l) => l.pushBannerLibrary,
      _ => null,
    };
