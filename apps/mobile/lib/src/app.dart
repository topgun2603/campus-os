import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/locale.dart';
import 'push/push_lifecycle.dart';
import 'package:campus_os_mobile_core/campus/campus_brand.dart';
import 'campus/campus_welcome.dart';
import 'router.dart';
import 'sync/sync_lifecycle.dart';
import 'package:campus_os_mobile_core/theme/theme.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/upgrade/update_screen.dart';
import 'package:campus_os_mobile_core/upgrade/upgrade_gate.dart';

/// One of the three school apps. Which one is [flavor]; everything else is
/// shared. The Learn app is apps/learn_app (S4-MOB-07).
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
    ref.listenManual(
      authControllerProvider,
      (_, _) => _settle(),
      fireImmediately: true,
    );
    // Signed out on a phone that never saw the welcome: the slides first.
    ref.listenManual(
      onboardedProvider,
      (_, _) => _settle(),
      fireImmediately: true,
    );
  }

  void _settle() {
    final auth = ref.read(authControllerProvider);
    final onboarded = ref.read(onboardedProvider);
    final signedOut = switch (auth) {
      AsyncData(:final value) => value == null,
      // A session that cannot be read is no session.
      AsyncError() => true,
      _ => null,
    };
    _status.value = switch (signedOut) {
      null => _status.value,
      false => AuthStatus.signedIn,
      true => switch (onboarded) {
        AsyncData(value: false) => AuthStatus.welcome,
        AsyncData() || AsyncError() => AuthStatus.signedOut,
        _ => _status.value,
      },
    };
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
      // The flavour's accent over the design system: plum, indigo or teal.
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
      // The phone decides.
      themeMode: ThemeMode.system,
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
        icon: CampusBrand.of(widget.flavor).icon,
        gradient: [
          CampusBrand.of(widget.flavor).from,
          CampusBrand.of(widget.flavor).to,
        ],
        child: _UpgradeGateView(
          child: PushLifecycle(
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
