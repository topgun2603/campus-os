import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'auth/auth_controller.dart';
import 'flavor.dart';
import 'l10n/app_localizations.dart';
import 'locale.dart';
import 'push/push_lifecycle.dart';
import 'router.dart';
import 'sync/sync_lifecycle.dart';
import 'theme/theme.dart';
import 'ui/kit.dart';
import 'upgrade/update_screen.dart';
import 'upgrade/upgrade_gate.dart';

/// One of the four apps. Which one is [flavor]; everything else is shared.
class AisApp extends ConsumerStatefulWidget {
  const AisApp({super.key, required this.flavor});

  final Flavor flavor;

  @override
  ConsumerState<AisApp> createState() => _AisAppState();
}

class _AisAppState extends ConsumerState<AisApp> {
  final _status = ValueNotifier(AuthStatus.unknown);

  // Built once: a router rebuilt on every frame loses its navigation stack.
  // It hears about sign-in and sign-out through [_status] instead.
  late final GoRouter _router = buildRouter(
    widget.flavor,
    status: () => _status.value,
    refresh: _status,
  );

  @override
  void initState() {
    super.initState();
    ref.listenManual(authControllerProvider, (_, next) {
      _status.value = switch (next) {
        AsyncData(:final value) =>
          value == null ? AuthStatus.signedOut : AuthStatus.signedIn,
        // A session that cannot be read is no session.
        AsyncError() => AuthStatus.signedOut,
        _ => _status.value,
      };
    }, fireImmediately: true);
  }

  @override
  void dispose() {
    _router.dispose();
    _status.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp.router(
      title: widget.flavor.title,
      debugShowCheckedModeBanner: false,
      // The flavour's accent over the design system: plum, indigo or teal - or,
      // for the learning app, a brand of its own.
      theme: aisTheme(
        Brightness.light,
        accent: widget.flavor.accent,
        brand: widget.flavor.brand,
      ),
      darkTheme: aisTheme(
        Brightness.dark,
        accent: widget.flavor.accent,
        brand: widget.flavor.brand,
      ),
      // The phone decides for the school apps. The learning app is always in
      // its light look, whatever the phone's dark-mode setting (owner,
      // 2026-10-28): the dark theme stays defined for when that changes. A
      // switch in settings can come later; the tokens already carry both.
      themeMode: widget.flavor == Flavor.learn
          ? ThemeMode.light
          : ThemeMode.system,
      // The phone's language unless somebody picked one on sign-in.
      locale: ref.watch(localeProvider).value,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      routerConfig: _router,
      // Above the router, so a 426 replaces whatever screen is showing -
      // and keeps the theme, because it is still inside MaterialApp. Inside
      // it, once, sync pulls at sign-in, on coming to the foreground and on a
      // timer while the app is open.
      builder: (context, child) => AisBrand(
        glyph: widget.flavor.glyph,
        child: _UpgradeGateView(
          // The learning app has no school behind it, so there is no roll to
          // sync and no school push to receive: running them would only ask
          // the server for what it must refuse (S3-MOB-21 gives a learner
          // pushes of their own).
          child: widget.flavor == Flavor.learn
              ? (child ?? const SizedBox.shrink())
              : PushLifecycle(
                  flavor: widget.flavor,
                  open: (route) =>
                      route == '/' ? _router.go(route) : _router.push(route),
                  navigatorContext: () =>
                      _router.routerDelegate.navigatorKey.currentContext,
                  child: SyncLifecycle(child: child ?? const SizedBox.shrink()),
                ),
        ),
      ),
    );
  }
}

/// The app, or the update screen once the API has refused this build.
class _UpgradeGateView extends ConsumerWidget {
  const _UpgradeGateView({required this.child});

  final Widget? child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final required = ref.watch(upgradeGateProvider);
    if (required != null) return UpdateScreen(required: required);
    return child ?? const SizedBox.shrink();
  }
}
