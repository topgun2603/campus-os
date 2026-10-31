import 'package:flutter/material.dart';

import 'ais_tokens.dart';
import 'learn_style.dart';
import 'learn_transitions.dart';

/// The Material theme, built from the design tokens and nothing else.
///
/// `ais_tokens.dart` is generated from packages/tokens; this file only decides
/// which token fills which Material slot. It holds no colour and no size of its
/// own - one written here is one the console never sees.
///
/// [accent] is the flavour's (lib/src/flavor.dart): it repaints the action
/// colour, the selected tint and the ink surface, exactly as a school's accent
/// repaints the console. Without one the theme is the design system's indigo.
///
/// [brand] is the look of an app that is not a school's (the learning app): it
/// repaints the same five things and the paper and card under them, and wins
/// over [accent].
ThemeData aisTheme(
  Brightness brightness, {
  AisAccent? accent,
  AisBrand? brand,
}) {
  final base = brightness == Brightness.dark ? AisTokens.dark : AisTokens.light;
  final t = brand != null
      ? base.withBrand(brand.of(brightness))
      : accent == null
      ? base
      : base.withAccent(accent.of(brightness));

  final scheme = ColorScheme(
    brightness: brightness,
    primary: t.colorAccentIndigo,
    onPrimary: t.colorTextOnAccent,
    primaryContainer: t.pillSelectedBg,
    onPrimaryContainer: t.pillSelectedInk,
    // Ink is the second surface: headers, live telemetry, AI output. Lime is
    // deliberately absent - it is reserved for what the AI proposes and for a
    // call to action on ink.
    secondary: t.colorSurfaceInk,
    onSecondary: t.colorTextOnInk,
    error: t.colorSemanticDanger,
    onError: t.colorTextOnAccent,
    errorContainer: t.stateErrorBg,
    onErrorContainer: t.stateErrorInk,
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
    inverseSurface: t.colorSurfaceInk,
    onInverseSurface: t.colorTextOnInk,
    shadow: t.colorTextPrimary,
    scrim: t.colorTextPrimary,
  );

  // The phone's scale (AisMobileType), placed in Material's roles so that a
  // stock widget - a ListTile, a dialog, a text field - draws in it too.
  final text = const TextTheme(
    displayLarge: AisMobileType.display,
    displayMedium: AisMobileType.display,
    displaySmall: AisMobileType.display,
    headlineLarge: AisMobileType.metric,
    headlineMedium: AisMobileType.headline,
    headlineSmall: AisMobileType.headline,
    titleLarge: AisMobileType.title,
    titleMedium: AisMobileType.subtitle,
    titleSmall: AisMobileType.label,
    bodyLarge: AisMobileType.body,
    bodyMedium: AisMobileType.body,
    bodySmall: AisMobileType.caption,
    labelLarge: AisMobileType.label,
    labelMedium: AisMobileType.caption,
    labelSmall: AisMobileType.overline,
  ).apply(bodyColor: t.colorTextPrimary, displayColor: t.colorTextPrimary);

  final pill = WidgetStateProperty.all(const StadiumBorder());
  final buttonSize = WidgetStateProperty.all(
    const Size(AisMobileLayout.touchTarget, AisMobileLayout.touchTarget),
  );
  const buttonPadding = WidgetStatePropertyAll(
    EdgeInsets.symmetric(horizontal: AisMobileLayout.gutter),
  );
  final label = WidgetStateProperty.all(AisMobileType.label);

  OutlineInputBorder field(Color color, [double width = 1]) =>
      OutlineInputBorder(
        borderRadius: BorderRadius.circular(AisMobileRadius.control),
        borderSide: BorderSide(color: color, width: width),
      );

  final themed = ThemeData(
    useMaterial3: true,
    brightness: brightness,
    colorScheme: scheme,
    scaffoldBackgroundColor: t.colorSurfacePaper,
    canvasColor: t.colorSurfacePaper,
    fontFamily: AisFont.sans,
    fontFamilyFallback: AisFont.sansFallback,
    textTheme: text,
    primaryTextTheme: text,
    // The cheaper ripple: InkSparkle compiles a shader on first touch, and the
    // first touch on a budget phone is the one that must not stutter.
    splashFactory: InkRipple.splashFactory,
    iconTheme: IconThemeData(color: t.colorTextSecondary, size: 24),
    appBarTheme: AppBarTheme(
      backgroundColor: t.colorSurfacePaper,
      foregroundColor: t.colorTextPrimary,
      surfaceTintColor: t.colorSurfacePaper,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      toolbarHeight: AisMobileLayout.appBar,
      titleTextStyle: AisMobileType.title.copyWith(color: t.colorTextPrimary),
    ),
    cardTheme: CardThemeData(
      color: t.colorSurfaceCard,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AisMobileRadius.card),
        side: BorderSide(color: t.colorBorderHairline),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: ButtonStyle(
        shape: pill,
        minimumSize: buttonSize,
        padding: buttonPadding,
        textStyle: label,
        backgroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.disabled)
              ? t.colorBorderHairline
              : t.colorAccentIndigo,
        ),
        foregroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.disabled)
              ? t.colorTextDisabled
              : t.colorTextOnAccent,
        ),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: ButtonStyle(
        shape: pill,
        minimumSize: buttonSize,
        padding: buttonPadding,
        textStyle: label,
        foregroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.disabled)
              ? t.colorTextDisabled
              : t.colorTextSecondary,
        ),
        side: WidgetStateProperty.all(BorderSide(color: t.colorBorderStrong)),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: ButtonStyle(
        shape: pill,
        minimumSize: buttonSize,
        textStyle: label,
        foregroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.disabled)
              ? t.colorTextDisabled
              : t.colorAccentIndigo,
        ),
      ),
    ),
    iconButtonTheme: IconButtonThemeData(
      style: ButtonStyle(minimumSize: buttonSize),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: t.colorSurfaceCard,
      contentPadding: const EdgeInsets.symmetric(
        horizontal: AisMobileLayout.cardPadding,
        vertical: AisSpace.base + 2,
      ),
      labelStyle: AisMobileType.body.copyWith(color: t.colorTextMuted),
      floatingLabelStyle: AisMobileType.caption.copyWith(
        color: t.colorAccentIndigo,
        fontWeight: AisWeight.bold,
      ),
      hintStyle: AisMobileType.body.copyWith(color: t.colorTextFaint),
      helperStyle: AisMobileType.caption.copyWith(color: t.colorTextMuted),
      errorStyle: AisMobileType.caption.copyWith(color: t.colorSemanticDanger),
      prefixStyle: AisMobileType.body.copyWith(color: t.colorTextSecondary),
      prefixIconColor: t.colorTextMuted,
      suffixIconColor: t.colorTextMuted,
      border: field(t.colorBorderStrong),
      enabledBorder: field(t.colorBorderStrong),
      disabledBorder: field(t.colorBorderHairline),
      focusedBorder: field(t.colorAccentIndigo, 2),
      errorBorder: field(t.colorSemanticDanger),
      focusedErrorBorder: field(t.colorSemanticDanger, 2),
    ),
    textSelectionTheme: TextSelectionThemeData(
      cursorColor: t.colorAccentIndigo,
      selectionColor: t.pillSelectedBg,
      selectionHandleColor: t.colorAccentIndigo,
    ),
    chipTheme: ChipThemeData(
      backgroundColor: t.colorSurfaceCard,
      selectedColor: t.pillSelectedBg,
      labelStyle: AisMobileType.label.copyWith(color: t.colorTextSecondary),
      side: BorderSide(color: t.colorBorderStrong),
      shape: const StadiumBorder(),
      checkmarkColor: t.pillSelectedInk,
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: t.colorSurfaceCard,
      surfaceTintColor: t.colorSurfaceCard,
      modalBackgroundColor: t.colorSurfaceCard,
      showDragHandle: true,
      dragHandleColor: t.colorBorderStrong,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(AisMobileRadius.sheet),
        ),
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: t.colorSurfaceInk,
      contentTextStyle: AisMobileType.body.copyWith(color: t.colorTextOnInk),
      actionTextColor: t.colorAccentLime,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AisRadius.card),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: t.colorSurfaceCard,
      surfaceTintColor: t.colorSurfaceCard,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AisMobileRadius.sheet),
      ),
      titleTextStyle: AisMobileType.title.copyWith(color: t.colorTextPrimary),
      contentTextStyle: AisMobileType.body.copyWith(
        color: t.colorTextSecondary,
      ),
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: t.colorSurfaceCard,
      surfaceTintColor: t.colorSurfaceCard,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AisRadius.card),
      ),
      textStyle: AisMobileType.body.copyWith(color: t.colorTextPrimary),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(
      color: t.colorAccentIndigo,
      linearTrackColor: t.colorBorderHairline,
      circularTrackColor: t.colorBorderHairline,
    ),
    listTileTheme: ListTileThemeData(
      minTileHeight: AisMobileLayout.touchTarget,
      iconColor: t.colorTextMuted,
      titleTextStyle: AisMobileType.subtitle.copyWith(
        color: t.colorTextPrimary,
      ),
      subtitleTextStyle: AisMobileType.caption.copyWith(
        color: t.colorTextMuted,
      ),
      contentPadding: const EdgeInsets.symmetric(
        horizontal: AisMobileLayout.cardPadding,
      ),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith(
        (s) => s.contains(WidgetState.selected)
            ? t.colorTextOnAccent
            : t.colorTextMuted,
      ),
      trackColor: WidgetStateProperty.resolveWith(
        (s) => s.contains(WidgetState.selected)
            ? t.colorAccentIndigo
            : t.colorBorderHairline,
      ),
    ),
    tooltipTheme: TooltipThemeData(
      decoration: BoxDecoration(
        color: t.colorSurfaceInk,
        borderRadius: BorderRadius.circular(AisRadius.chip),
      ),
      textStyle: AisMobileType.caption.copyWith(color: t.colorTextOnInk),
    ),
    dividerTheme: DividerThemeData(
      color: t.colorBorderHairline,
      space: 1,
      thickness: 1,
    ),
    materialTapTargetSize: MaterialTapTargetSize.padded,
    extensions: [
      t,
      if (brand?.shape != null && brand?.of(brightness).look != null)
        LearnStyle(shape: brand!.shape!, look: brand.of(brightness).look!),
    ],
  );

  final shape = brand?.shape;
  return shape == null ? themed : _learnOverrides(themed, t, shape);
}

/// The learning app's corners over the school theme's: softer, rounder and
/// borderless, so a stock widget (a text field, a chip, a sheet) is already
/// in the other family before any screen styles it.
ThemeData _learnOverrides(ThemeData base, AisTokens t, AisBrandShape shape) {
  OutlineInputBorder field(Color color, [double width = 0]) =>
      OutlineInputBorder(
        borderRadius: BorderRadius.circular(shape.control),
        borderSide: width == 0
            ? BorderSide.none
            : BorderSide(color: color, width: width),
      );
  return base.copyWith(
    cardTheme: base.cardTheme.copyWith(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(shape.card),
      ),
    ),
    inputDecorationTheme: base.inputDecorationTheme.copyWith(
      border: field(t.colorSurfaceCard),
      enabledBorder: field(t.colorSurfaceCard),
      disabledBorder: field(t.colorSurfaceCard),
      focusedBorder: field(t.colorAccentIndigo, 2),
      errorBorder: field(t.colorSemanticDanger, 1),
      focusedErrorBorder: field(t.colorSemanticDanger, 2),
    ),
    chipTheme: base.chipTheme.copyWith(side: BorderSide.none),
    bottomSheetTheme: base.bottomSheetTheme.copyWith(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(shape.sheet)),
      ),
    ),
    dialogTheme: base.dialogTheme.copyWith(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(shape.sheet),
      ),
    ),
    // Its own page transition (learn_transitions.dart), on every platform the
    // app is built for.
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: {
        TargetPlatform.android: LearnPageTransitionsBuilder(),
        TargetPlatform.iOS: LearnPageTransitionsBuilder(),
        TargetPlatform.windows: LearnPageTransitionsBuilder(),
        TargetPlatform.linux: LearnPageTransitionsBuilder(),
        TargetPlatform.macOS: LearnPageTransitionsBuilder(),
        TargetPlatform.fuchsia: LearnPageTransitionsBuilder(),
      },
    ),
  );
}
