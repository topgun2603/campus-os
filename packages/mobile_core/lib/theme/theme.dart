import 'package:flutter/cupertino.dart' show CupertinoPageTransitionsBuilder;
import 'package:flutter/material.dart';

import 'cos_tokens.dart';
import 'learn_style.dart';

/// The Material theme, built from the design tokens and nothing else.
///
/// `cos_tokens.dart` is generated from packages/tokens; this file only decides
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
ThemeData cosTheme(
  Brightness brightness, {
  CosAccent? accent,
  CosBrand? brand,
}) {
  final base = brightness == Brightness.dark ? CosTokens.dark : CosTokens.light;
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

  // The phone's scale (CosMobileType), placed in Material's roles so that a
  // stock widget - a ListTile, a dialog, a text field - draws in it too.
  final text = const TextTheme(
    displayLarge: CosMobileType.display,
    displayMedium: CosMobileType.display,
    displaySmall: CosMobileType.display,
    headlineLarge: CosMobileType.metric,
    headlineMedium: CosMobileType.headline,
    headlineSmall: CosMobileType.headline,
    titleLarge: CosMobileType.title,
    titleMedium: CosMobileType.subtitle,
    titleSmall: CosMobileType.label,
    bodyLarge: CosMobileType.body,
    bodyMedium: CosMobileType.body,
    bodySmall: CosMobileType.caption,
    labelLarge: CosMobileType.label,
    labelMedium: CosMobileType.caption,
    labelSmall: CosMobileType.overline,
  ).apply(bodyColor: t.colorTextPrimary, displayColor: t.colorTextPrimary);

  final pill = WidgetStateProperty.all(const StadiumBorder());
  final buttonSize = WidgetStateProperty.all(
    const Size(CosMobileLayout.touchTarget, CosMobileLayout.touchTarget),
  );
  const buttonPadding = WidgetStatePropertyAll(
    EdgeInsets.symmetric(horizontal: CosMobileLayout.gutter),
  );
  final label = WidgetStateProperty.all(CosMobileType.label);

  OutlineInputBorder field(Color color, [double width = 1]) =>
      OutlineInputBorder(
        borderRadius: BorderRadius.circular(CosMobileRadius.control),
        borderSide: BorderSide(color: color, width: width),
      );

  final themed = ThemeData(
    useMaterial3: true,
    brightness: brightness,
    colorScheme: scheme,
    scaffoldBackgroundColor: t.colorSurfacePaper,
    canvasColor: t.colorSurfacePaper,
    fontFamily: CosFont.sans,
    fontFamilyFallback: CosFont.sansFallback,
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
      toolbarHeight: CosMobileLayout.appBar,
      titleTextStyle: CosMobileType.title.copyWith(color: t.colorTextPrimary),
    ),
    cardTheme: CardThemeData(
      color: t.colorSurfaceCard,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(CosMobileRadius.card),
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
        horizontal: CosMobileLayout.cardPadding,
        vertical: CosSpace.base + 2,
      ),
      labelStyle: CosMobileType.body.copyWith(color: t.colorTextMuted),
      floatingLabelStyle: CosMobileType.caption.copyWith(
        color: t.colorAccentIndigo,
        fontWeight: CosWeight.bold,
      ),
      hintStyle: CosMobileType.body.copyWith(color: t.colorTextFaint),
      helperStyle: CosMobileType.caption.copyWith(color: t.colorTextMuted),
      errorStyle: CosMobileType.caption.copyWith(color: t.colorSemanticDanger),
      prefixStyle: CosMobileType.body.copyWith(color: t.colorTextSecondary),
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
      labelStyle: CosMobileType.label.copyWith(color: t.colorTextSecondary),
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
          top: Radius.circular(CosMobileRadius.sheet),
        ),
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: t.colorSurfaceInk,
      contentTextStyle: CosMobileType.body.copyWith(color: t.colorTextOnInk),
      actionTextColor: t.colorAccentLime,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(CosRadius.card),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: t.colorSurfaceCard,
      surfaceTintColor: t.colorSurfaceCard,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(CosMobileRadius.sheet),
      ),
      titleTextStyle: CosMobileType.title.copyWith(color: t.colorTextPrimary),
      contentTextStyle: CosMobileType.body.copyWith(
        color: t.colorTextSecondary,
      ),
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: t.colorSurfaceCard,
      surfaceTintColor: t.colorSurfaceCard,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(CosRadius.card),
      ),
      textStyle: CosMobileType.body.copyWith(color: t.colorTextPrimary),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(
      color: t.colorAccentIndigo,
      linearTrackColor: t.colorBorderHairline,
      circularTrackColor: t.colorBorderHairline,
    ),
    listTileTheme: ListTileThemeData(
      minTileHeight: CosMobileLayout.touchTarget,
      iconColor: t.colorTextMuted,
      titleTextStyle: CosMobileType.subtitle.copyWith(
        color: t.colorTextPrimary,
      ),
      subtitleTextStyle: CosMobileType.caption.copyWith(
        color: t.colorTextMuted,
      ),
      contentPadding: const EdgeInsets.symmetric(
        horizontal: CosMobileLayout.cardPadding,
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
        borderRadius: BorderRadius.circular(CosRadius.chip),
      ),
      textStyle: CosMobileType.caption.copyWith(color: t.colorTextOnInk),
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
        LearnStyle(
          shape: phoneShape(brand!.shape!),
          look: brand.of(brightness).look!,
        ),
    ],
  );

  final shape = brand?.shape;
  return shape == null ? themed : _learnOverrides(themed, t, phoneShape(shape));
}

/// A brand's corners and heights on a phone (S4-MOB-22).
///
/// tokens.json's brand shapes are the web's - 28px cards, 32px sheets, 56px
/// buttons and a deep shadow suit a wide marketplace page. On a 360dp phone
/// they made every card a slab and every button a bar. The phone keeps the
/// brand's character (rounder than the school apps) at a phone's size.
CosBrandShape phoneShape(CosBrandShape web) => const CosBrandShape(
  card: 16,
  sheet: 20,
  control: 12,
  cover: 14,
  button: 48,
  nav: 20,
  shadowBlur: 16,
  shadowDrop: 4,
  shadowAlpha: 0.07,
);

/// The learning app's corners over the school theme's: softer, rounder and
/// borderless, so a stock widget (a text field, a chip, a sheet) is already
/// in the other family before any screen styles it.
ThemeData _learnOverrides(ThemeData base, CosTokens t, CosBrandShape shape) {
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
    // An outlined field, as the showcase draws it: on a white page a
    // borderless white field is not there at all (S4-MOB-22).
    inputDecorationTheme: base.inputDecorationTheme.copyWith(
      border: field(t.colorBorderStrong),
      enabledBorder: field(t.colorBorderStrong),
      disabledBorder: field(t.colorBorderHairline),
      focusedBorder: field(t.colorAccentIndigo, 2),
      errorBorder: field(t.colorSemanticDanger, 1),
      focusedErrorBorder: field(t.colorSemanticDanger, 2),
    ),
    chipTheme: base.chipTheme.copyWith(side: BorderSide.none),
    // Every inner page has a real top bar (S4-MOB-22): back, a one-line
    // title, actions; a hairline shadow once the page scrolls under it.
    appBarTheme: base.appBarTheme.copyWith(
      scrolledUnderElevation: 1.5,
      shadowColor: t.colorBorderHairline,
      titleSpacing: 0,
      titleTextStyle: CosMobileType.title.copyWith(
        color: t.colorTextPrimary,
        fontWeight: FontWeight.w700,
      ),
    ),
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
    // The platform's own way from one screen to the next (S4-MOB-22): a page
    // that rose from the bottom read as the screen crawling up. Android's
    // current fade-forwards, and iOS's slide with its swipe back.
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: {
        TargetPlatform.android: FadeForwardsPageTransitionsBuilder(),
        TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
        TargetPlatform.windows: FadeForwardsPageTransitionsBuilder(),
        TargetPlatform.linux: FadeForwardsPageTransitionsBuilder(),
        TargetPlatform.macOS: CupertinoPageTransitionsBuilder(),
        TargetPlatform.fuchsia: FadeForwardsPageTransitionsBuilder(),
      },
    ),
  );
}
