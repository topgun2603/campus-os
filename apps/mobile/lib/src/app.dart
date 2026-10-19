import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'auth/auth_controller.dart';
import 'flavor.dart';
import 'l10n/app_localizations.dart';
import 'locale.dart';
import 'router.dart';
import 'theme/theme.dart';

/// One of the three apps. Which one is [flavor]; everything else is shared.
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
      theme: aisTheme(Brightness.light),
      darkTheme: aisTheme(Brightness.dark),
      // The phone decides. A switch in settings can come later; the tokens
      // already carry both.
      themeMode: ThemeMode.system,
      // The phone's language unless somebody picked one on sign-in.
      locale: ref.watch(localeProvider).value,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      routerConfig: _router,
    );
  }
}
