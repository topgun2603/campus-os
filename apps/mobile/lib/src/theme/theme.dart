import 'package:flutter/material.dart';

import 'ais_tokens.dart';

/// The Material theme, built from the design tokens and nothing else.
///
/// `ais_tokens.dart` is generated from packages/tokens; this file only decides
/// which token fills which Material slot. It holds no colour and no size of its
/// own - one written here is one the console never sees.
ThemeData aisTheme(Brightness brightness) {
  final t = brightness == Brightness.dark ? AisTokens.dark : AisTokens.light;

  final scheme = ColorScheme(
    brightness: brightness,
    primary: t.colorAccentIndigo,
    onPrimary: t.colorTextOnAccent,
    // Ink is the second surface: nav, live telemetry, AI output. Lime is
    // deliberately absent - it is reserved for what the AI proposes.
    secondary: t.colorSurfaceInk,
    onSecondary: t.colorTextOnInk,
    error: t.colorSemanticDanger,
    onError: t.colorTextOnAccent,
    surface: t.colorSurfaceCard,
    onSurface: t.colorTextPrimary,
    onSurfaceVariant: t.colorTextSecondary,
    surfaceContainerLowest: t.colorSurfaceCard,
    surfaceContainerLow: t.colorSurfaceCard,
    surfaceContainer: t.colorSurfacePaper,
    surfaceContainerHigh: t.colorSurfacePaper,
    surfaceContainerHighest: t.colorSurfacePaper,
    outline: t.colorBorderStrong,
    outlineVariant: t.colorBorderHairline,
  );

  final text = const TextTheme(
    headlineMedium: AisType.pageTitle,
    headlineSmall: AisType.metric,
    titleMedium: AisType.cardTitle,
    titleSmall: AisType.rowTitle,
    bodyLarge: AisType.body,
    bodyMedium: AisType.body,
    bodySmall: AisType.meta,
    labelLarge: AisType.rowTitle,
    labelMedium: AisType.meta,
    labelSmall: AisType.sectionLabel,
  ).apply(bodyColor: t.colorTextPrimary, displayColor: t.colorTextPrimary);

  return ThemeData(
    useMaterial3: true,
    brightness: brightness,
    colorScheme: scheme,
    scaffoldBackgroundColor: t.colorSurfacePaper,
    fontFamily: AisFont.sans,
    textTheme: text,
    appBarTheme: AppBarTheme(
      backgroundColor: t.colorSurfacePaper,
      foregroundColor: t.colorTextPrimary,
      elevation: 0,
      scrolledUnderElevation: 0,
      titleTextStyle: AisType.cardTitle.copyWith(color: t.colorTextPrimary),
    ),
    cardTheme: CardThemeData(
      color: t.colorSurfaceCard,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AisRadius.card),
        side: BorderSide(color: t.colorBorderHairline),
      ),
    ),
    dividerTheme: DividerThemeData(color: t.colorBorderHairline),
    materialTapTargetSize: MaterialTapTargetSize.padded,
    extensions: [t],
  );
}
