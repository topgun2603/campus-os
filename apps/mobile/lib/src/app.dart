import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import 'flavor.dart';
import 'router.dart';
import 'theme/theme.dart';

/// One of the three apps. Which one is [flavor]; everything else is shared.
class AisApp extends StatefulWidget {
  const AisApp({super.key, required this.flavor});

  final Flavor flavor;

  @override
  State<AisApp> createState() => _AisAppState();
}

class _AisAppState extends State<AisApp> {
  // Built once: a router rebuilt on every frame loses its navigation stack.
  late final GoRouter _router = buildRouter(widget.flavor);

  @override
  void dispose() {
    _router.dispose();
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
      routerConfig: _router,
    );
  }
}
