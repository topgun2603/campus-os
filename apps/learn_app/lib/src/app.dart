import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/locale.dart';
import 'package:campus_os_mobile_core/theme/learn_text_scale.dart';
import 'package:campus_os_mobile_core/theme/theme.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/upgrade/update_screen.dart';
import 'package:campus_os_mobile_core/upgrade/upgrade_gate.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'router.dart';
import 'white_label.dart';

/// The Learn app (S4-MOB-07): its own project and releases, on the core it
/// shares with the school apps.
class LearnApp extends ConsumerStatefulWidget {
  const LearnApp({super.key});

  @override
  ConsumerState<LearnApp> createState() => _LearnAppState();
}

class _LearnAppState extends ConsumerState<LearnApp> {
  static const _flavor = Flavor.learn;
  // Learn, or a white-label customer's build of it (S4-MOB-15).
  static final _identity = AppIdentity.current;
  final _status = ValueNotifier(AuthStatus.unknown);

  // Built once: a router rebuilt on every frame loses its navigation stack.
  // It hears about sign-in and sign-out through [_status] instead.
  late final GoRouter _router = buildRouter(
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
      title: _identity.title,
      debugShowCheckedModeBanner: false,
      // A brand of its own rather than a school accent: Learn's, or a
      // white-label customer's.
      theme: aisTheme(
        Brightness.light,
        accent: _flavor.accent,
        brand: _identity.brand,
      ),
      darkTheme: aisTheme(
        Brightness.dark,
        accent: _flavor.accent,
        brand: _identity.brand,
      ),
      // Always in its light look, whatever the phone's dark-mode setting
      // (owner, 2026-10-28): the dark theme stays defined for when that
      // changes.
      themeMode: ThemeMode.light,
      // The phone's language unless somebody picked one on sign-in.
      locale: ref.watch(localeProvider).value,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      routerConfig: _router,
      // Above the router, so a 426 replaces whatever screen is showing. No
      // school roll to sync and no school push to receive: running them would
      // only ask the server for what it must refuse.
      // The compact type of the Learn app (S4-MOB-22), over every screen it
      // draws, a step smaller again in Tamil.
      builder: (context, child) => LearnTextScale(
        child: AisBrand(
          glyph: _flavor.glyph,
          child: _UpgradeGateView(child: child),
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
