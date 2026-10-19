// Generated from packages/tokens/src/tokens.json by
// packages/tokens/scripts/build-dart.mjs. Do not edit.
// Run: pnpm --filter @ai-school/tokens build:dart
//
// ignore_for_file: lines_longer_than_80_chars

import 'package:flutter/material.dart';

/// The design tokens that change with the theme.
///
/// Read it with `AisTokens.of(context)`. A colour written into a widget
/// instead is a bug: the console would never see it.
@immutable
class AisTokens extends ThemeExtension<AisTokens> {
  const AisTokens({
    required this.colorSurfaceInk,
    required this.colorSurfacePaper,
    required this.colorSurfaceCard,
    required this.colorAccentIndigo,
    required this.colorAccentIndigoDeep,
    required this.colorAccentLime,
    required this.colorTextPrimary,
    required this.colorTextSecondary,
    required this.colorTextMuted,
    required this.colorTextFaint,
    required this.colorTextDisabled,
    required this.colorTextOnInk,
    required this.colorTextOnInkSoft,
    required this.colorTextOnInkMuted,
    required this.colorTextOnAccent,
    required this.colorBorderHairline,
    required this.colorBorderStrong,
    required this.colorBorderOnInk,
    required this.colorSemanticSuccess,
    required this.colorSemanticWarning,
    required this.colorSemanticDanger,
    required this.colorSemanticLive,
    required this.moduleAcademicsBg,
    required this.moduleAcademicsInk,
    required this.moduleExamsBg,
    required this.moduleExamsInk,
    required this.moduleFinanceBg,
    required this.moduleFinanceInk,
    required this.moduleOperationsBg,
    required this.moduleOperationsInk,
    required this.pillPaidBg,
    required this.pillPaidInk,
    required this.pillPendingBg,
    required this.pillPendingInk,
    required this.pillHighRiskBg,
    required this.pillHighRiskInk,
    required this.pillSelectedBg,
    required this.pillSelectedInk,
    required this.pillReadBg,
    required this.pillReadInk,
    required this.pillSkippedBg,
    required this.pillSkippedInk,
    required this.stateLoadingBg,
    required this.stateLoadingInk,
    required this.stateEmptyBg,
    required this.stateEmptyInk,
    required this.stateOfflineBg,
    required this.stateOfflineInk,
    required this.stateErrorBg,
    required this.stateErrorInk,
    required this.stateNoPermissionBg,
    required this.stateNoPermissionInk,
    required this.shadowCard,
    required this.shadowRaised,
    required this.shadowModal,
  });

  final Color colorSurfaceInk;
  final Color colorSurfacePaper;
  final Color colorSurfaceCard;
  final Color colorAccentIndigo;
  final Color colorAccentIndigoDeep;
  final Color colorAccentLime;
  final Color colorTextPrimary;
  final Color colorTextSecondary;
  final Color colorTextMuted;
  final Color colorTextFaint;
  final Color colorTextDisabled;
  final Color colorTextOnInk;
  final Color colorTextOnInkSoft;
  final Color colorTextOnInkMuted;
  final Color colorTextOnAccent;
  final Color colorBorderHairline;
  final Color colorBorderStrong;
  final Color colorBorderOnInk;
  final Color colorSemanticSuccess;
  final Color colorSemanticWarning;
  final Color colorSemanticDanger;
  final Color colorSemanticLive;
  final Color moduleAcademicsBg;
  final Color moduleAcademicsInk;
  final Color moduleExamsBg;
  final Color moduleExamsInk;
  final Color moduleFinanceBg;
  final Color moduleFinanceInk;
  final Color moduleOperationsBg;
  final Color moduleOperationsInk;
  final Color pillPaidBg;
  final Color pillPaidInk;
  final Color pillPendingBg;
  final Color pillPendingInk;
  final Color pillHighRiskBg;
  final Color pillHighRiskInk;
  final Color pillSelectedBg;
  final Color pillSelectedInk;
  final Color pillReadBg;
  final Color pillReadInk;
  final Color pillSkippedBg;
  final Color pillSkippedInk;
  final Color stateLoadingBg;
  final Color stateLoadingInk;
  final Color stateEmptyBg;
  final Color stateEmptyInk;
  final Color stateOfflineBg;
  final Color stateOfflineInk;
  final Color stateErrorBg;
  final Color stateErrorInk;
  final Color stateNoPermissionBg;
  final Color stateNoPermissionInk;
  final List<BoxShadow> shadowCard;
  final List<BoxShadow> shadowRaised;
  final List<BoxShadow> shadowModal;

  /// The tokens in force for [context]. Throws if the theme was not built by
  /// `aisTheme`, which is the point - a screen outside the design system
  /// should fail in a test, not render in default Material blue.
  static AisTokens of(BuildContext context) => Theme.of(context).extension<AisTokens>()!;

  static const AisTokens light = AisTokens(
    colorSurfaceInk: Color(0xFF2E3A69),
    colorSurfacePaper: Color(0xFFF2F4F8),
    colorSurfaceCard: Color(0xFFFFFFFF),
    colorAccentIndigo: Color(0xFF4F46E5),
    colorAccentIndigoDeep: Color(0xFF3730A3),
    colorAccentLime: Color(0xFFD6F24B),
    colorTextPrimary: Color(0xFF0F1218),
    colorTextSecondary: Color(0xFF3D4453),
    colorTextMuted: Color(0xFF5E6577),
    colorTextFaint: Color(0xFF676E7F),
    colorTextDisabled: Color(0xFFB4BAC6),
    colorTextOnInk: Color(0xFFFFFFFF),
    colorTextOnInkSoft: Color(0xD1FFFFFF),
    colorTextOnInkMuted: Color(0x8CFFFFFF),
    colorTextOnAccent: Color(0xFFFFFFFF),
    colorBorderHairline: Color(0x120F1218),
    colorBorderStrong: Color(0x240F1218),
    colorBorderOnInk: Color(0x17FFFFFF),
    colorSemanticSuccess: Color(0xFF1E7A4E),
    colorSemanticWarning: Color(0xFF95601A),
    colorSemanticDanger: Color(0xFFC0372C),
    colorSemanticLive: Color(0xFF7BE38B),
    moduleAcademicsBg: Color(0xFFE4E1FB),
    moduleAcademicsInk: Color(0xFF4F46E5),
    moduleExamsBg: Color(0xFFEAF4CE),
    moduleExamsInk: Color(0xFF55700F),
    moduleFinanceBg: Color(0xFFFFE6D8),
    moduleFinanceInk: Color(0xFFA54E19),
    moduleOperationsBg: Color(0xFFD9EDF9),
    moduleOperationsInk: Color(0xFF1E6C99),
    pillPaidBg: Color(0xFFE9F6EF),
    pillPaidInk: Color(0xFF1E7A4E),
    pillPendingBg: Color(0xFFFFF3E0),
    pillPendingInk: Color(0xFF95601A),
    pillHighRiskBg: Color(0xFFFDECEA),
    pillHighRiskInk: Color(0xFFC0372C),
    pillSelectedBg: Color(0xFFE4E1FB),
    pillSelectedInk: Color(0xFF4F46E5),
    pillReadBg: Color(0xFFD9EDF9),
    pillReadInk: Color(0xFF1E6C99),
    pillSkippedBg: Color(0xFFF0F1F5),
    pillSkippedInk: Color(0xFF5A6273),
    stateLoadingBg: Color(0xFFE4E1FB),
    stateLoadingInk: Color(0xFF4F46E5),
    stateEmptyBg: Color(0xFFEAF4CE),
    stateEmptyInk: Color(0xFF55700F),
    stateOfflineBg: Color(0xFFFFF3E0),
    stateOfflineInk: Color(0xFF95601A),
    stateErrorBg: Color(0xFFFDECEA),
    stateErrorInk: Color(0xFFC0372C),
    stateNoPermissionBg: Color(0xFFF0F1F5),
    stateNoPermissionInk: Color(0xFF5A6273),
    shadowCard: [BoxShadow(offset: Offset(0.0, 1.0), blurRadius: 2.0, spreadRadius: -1.0, color: Color(0x140F1218)), BoxShadow(offset: Offset(0.0, 2.0), blurRadius: 6.0, spreadRadius: -2.0, color: Color(0x0F0F1218))],
    shadowRaised: [BoxShadow(offset: Offset(0.0, 2.0), blurRadius: 4.0, spreadRadius: -2.0, color: Color(0x1A0F1218)), BoxShadow(offset: Offset(0.0, 8.0), blurRadius: 20.0, spreadRadius: -6.0, color: Color(0x240F1218))],
    shadowModal: [BoxShadow(offset: Offset(0.0, 8.0), blurRadius: 16.0, spreadRadius: -8.0, color: Color(0x330F1218)), BoxShadow(offset: Offset(0.0, 32.0), blurRadius: 72.0, spreadRadius: -16.0, color: Color(0x660F1218))],
  );

  static const AisTokens dark = AisTokens(
    colorSurfaceInk: Color(0xFF2A3356),
    colorSurfacePaper: Color(0xFF0B0E1C),
    colorSurfaceCard: Color(0xFF1A2039),
    colorAccentIndigo: Color(0xFF8B84F7),
    colorAccentIndigoDeep: Color(0xFFA9A3FA),
    colorAccentLime: Color(0xFFD6F24B),
    colorTextPrimary: Color(0xFFE9EBF4),
    colorTextSecondary: Color(0xFFB7BDD2),
    colorTextMuted: Color(0xFF9AA3BC),
    colorTextFaint: Color(0xFF868FA9),
    colorTextDisabled: Color(0xFF515A75),
    colorTextOnInk: Color(0xFFFFFFFF),
    colorTextOnInkSoft: Color(0xD1FFFFFF),
    colorTextOnInkMuted: Color(0x8CFFFFFF),
    colorTextOnAccent: Color(0xFF101528),
    colorBorderHairline: Color(0x14FFFFFF),
    colorBorderStrong: Color(0x2EFFFFFF),
    colorBorderOnInk: Color(0x1FFFFFFF),
    colorSemanticSuccess: Color(0xFF4FBE86),
    colorSemanticWarning: Color(0xFFD9A44E),
    colorSemanticDanger: Color(0xFFE8746A),
    colorSemanticLive: Color(0xFF7BE38B),
    moduleAcademicsBg: Color(0xFF2B2850),
    moduleAcademicsInk: Color(0xFFA9A2FB),
    moduleExamsBg: Color(0xFF2F3720),
    moduleExamsInk: Color(0xFFBCD866),
    moduleFinanceBg: Color(0xFF422B23),
    moduleFinanceInk: Color(0xFFF0A177),
    moduleOperationsBg: Color(0xFF1B3344),
    moduleOperationsInk: Color(0xFF7FC2E8),
    pillPaidBg: Color(0xFF1B3A29),
    pillPaidInk: Color(0xFF5FCB92),
    pillPendingBg: Color(0xFF3B2E1B),
    pillPendingInk: Color(0xFFE0B063),
    pillHighRiskBg: Color(0xFF422123),
    pillHighRiskInk: Color(0xFFF08A80),
    pillSelectedBg: Color(0xFF2B2850),
    pillSelectedInk: Color(0xFFA9A2FB),
    pillReadBg: Color(0xFF1B3344),
    pillReadInk: Color(0xFF7FC2E8),
    pillSkippedBg: Color(0xFF262C44),
    pillSkippedInk: Color(0xFF9AA3BC),
    stateLoadingBg: Color(0xFF2B2850),
    stateLoadingInk: Color(0xFFA9A2FB),
    stateEmptyBg: Color(0xFF2F3720),
    stateEmptyInk: Color(0xFFBCD866),
    stateOfflineBg: Color(0xFF3B2E1B),
    stateOfflineInk: Color(0xFFE0B063),
    stateErrorBg: Color(0xFF422123),
    stateErrorInk: Color(0xFFF08A80),
    stateNoPermissionBg: Color(0xFF262C44),
    stateNoPermissionInk: Color(0xFF9AA3BC),
    shadowCard: [BoxShadow(offset: Offset(0.0, 1.0), blurRadius: 2.0, spreadRadius: -1.0, color: Color(0x80000000))],
    shadowRaised: [BoxShadow(offset: Offset(0.0, 6.0), blurRadius: 18.0, spreadRadius: -4.0, color: Color(0xA6000000))],
    shadowModal: [BoxShadow(offset: Offset(0.0, 28.0), blurRadius: 68.0, spreadRadius: -12.0, color: Color(0xCC000000))],
  );

  @override
  AisTokens copyWith({
    Color? colorSurfaceInk,
    Color? colorSurfacePaper,
    Color? colorSurfaceCard,
    Color? colorAccentIndigo,
    Color? colorAccentIndigoDeep,
    Color? colorAccentLime,
    Color? colorTextPrimary,
    Color? colorTextSecondary,
    Color? colorTextMuted,
    Color? colorTextFaint,
    Color? colorTextDisabled,
    Color? colorTextOnInk,
    Color? colorTextOnInkSoft,
    Color? colorTextOnInkMuted,
    Color? colorTextOnAccent,
    Color? colorBorderHairline,
    Color? colorBorderStrong,
    Color? colorBorderOnInk,
    Color? colorSemanticSuccess,
    Color? colorSemanticWarning,
    Color? colorSemanticDanger,
    Color? colorSemanticLive,
    Color? moduleAcademicsBg,
    Color? moduleAcademicsInk,
    Color? moduleExamsBg,
    Color? moduleExamsInk,
    Color? moduleFinanceBg,
    Color? moduleFinanceInk,
    Color? moduleOperationsBg,
    Color? moduleOperationsInk,
    Color? pillPaidBg,
    Color? pillPaidInk,
    Color? pillPendingBg,
    Color? pillPendingInk,
    Color? pillHighRiskBg,
    Color? pillHighRiskInk,
    Color? pillSelectedBg,
    Color? pillSelectedInk,
    Color? pillReadBg,
    Color? pillReadInk,
    Color? pillSkippedBg,
    Color? pillSkippedInk,
    Color? stateLoadingBg,
    Color? stateLoadingInk,
    Color? stateEmptyBg,
    Color? stateEmptyInk,
    Color? stateOfflineBg,
    Color? stateOfflineInk,
    Color? stateErrorBg,
    Color? stateErrorInk,
    Color? stateNoPermissionBg,
    Color? stateNoPermissionInk,
    List<BoxShadow>? shadowCard,
    List<BoxShadow>? shadowRaised,
    List<BoxShadow>? shadowModal,
  }) {
    return AisTokens(
      colorSurfaceInk: colorSurfaceInk ?? this.colorSurfaceInk,
      colorSurfacePaper: colorSurfacePaper ?? this.colorSurfacePaper,
      colorSurfaceCard: colorSurfaceCard ?? this.colorSurfaceCard,
      colorAccentIndigo: colorAccentIndigo ?? this.colorAccentIndigo,
      colorAccentIndigoDeep: colorAccentIndigoDeep ?? this.colorAccentIndigoDeep,
      colorAccentLime: colorAccentLime ?? this.colorAccentLime,
      colorTextPrimary: colorTextPrimary ?? this.colorTextPrimary,
      colorTextSecondary: colorTextSecondary ?? this.colorTextSecondary,
      colorTextMuted: colorTextMuted ?? this.colorTextMuted,
      colorTextFaint: colorTextFaint ?? this.colorTextFaint,
      colorTextDisabled: colorTextDisabled ?? this.colorTextDisabled,
      colorTextOnInk: colorTextOnInk ?? this.colorTextOnInk,
      colorTextOnInkSoft: colorTextOnInkSoft ?? this.colorTextOnInkSoft,
      colorTextOnInkMuted: colorTextOnInkMuted ?? this.colorTextOnInkMuted,
      colorTextOnAccent: colorTextOnAccent ?? this.colorTextOnAccent,
      colorBorderHairline: colorBorderHairline ?? this.colorBorderHairline,
      colorBorderStrong: colorBorderStrong ?? this.colorBorderStrong,
      colorBorderOnInk: colorBorderOnInk ?? this.colorBorderOnInk,
      colorSemanticSuccess: colorSemanticSuccess ?? this.colorSemanticSuccess,
      colorSemanticWarning: colorSemanticWarning ?? this.colorSemanticWarning,
      colorSemanticDanger: colorSemanticDanger ?? this.colorSemanticDanger,
      colorSemanticLive: colorSemanticLive ?? this.colorSemanticLive,
      moduleAcademicsBg: moduleAcademicsBg ?? this.moduleAcademicsBg,
      moduleAcademicsInk: moduleAcademicsInk ?? this.moduleAcademicsInk,
      moduleExamsBg: moduleExamsBg ?? this.moduleExamsBg,
      moduleExamsInk: moduleExamsInk ?? this.moduleExamsInk,
      moduleFinanceBg: moduleFinanceBg ?? this.moduleFinanceBg,
      moduleFinanceInk: moduleFinanceInk ?? this.moduleFinanceInk,
      moduleOperationsBg: moduleOperationsBg ?? this.moduleOperationsBg,
      moduleOperationsInk: moduleOperationsInk ?? this.moduleOperationsInk,
      pillPaidBg: pillPaidBg ?? this.pillPaidBg,
      pillPaidInk: pillPaidInk ?? this.pillPaidInk,
      pillPendingBg: pillPendingBg ?? this.pillPendingBg,
      pillPendingInk: pillPendingInk ?? this.pillPendingInk,
      pillHighRiskBg: pillHighRiskBg ?? this.pillHighRiskBg,
      pillHighRiskInk: pillHighRiskInk ?? this.pillHighRiskInk,
      pillSelectedBg: pillSelectedBg ?? this.pillSelectedBg,
      pillSelectedInk: pillSelectedInk ?? this.pillSelectedInk,
      pillReadBg: pillReadBg ?? this.pillReadBg,
      pillReadInk: pillReadInk ?? this.pillReadInk,
      pillSkippedBg: pillSkippedBg ?? this.pillSkippedBg,
      pillSkippedInk: pillSkippedInk ?? this.pillSkippedInk,
      stateLoadingBg: stateLoadingBg ?? this.stateLoadingBg,
      stateLoadingInk: stateLoadingInk ?? this.stateLoadingInk,
      stateEmptyBg: stateEmptyBg ?? this.stateEmptyBg,
      stateEmptyInk: stateEmptyInk ?? this.stateEmptyInk,
      stateOfflineBg: stateOfflineBg ?? this.stateOfflineBg,
      stateOfflineInk: stateOfflineInk ?? this.stateOfflineInk,
      stateErrorBg: stateErrorBg ?? this.stateErrorBg,
      stateErrorInk: stateErrorInk ?? this.stateErrorInk,
      stateNoPermissionBg: stateNoPermissionBg ?? this.stateNoPermissionBg,
      stateNoPermissionInk: stateNoPermissionInk ?? this.stateNoPermissionInk,
      shadowCard: shadowCard ?? this.shadowCard,
      shadowRaised: shadowRaised ?? this.shadowRaised,
      shadowModal: shadowModal ?? this.shadowModal,
    );
  }

  @override
  AisTokens lerp(covariant ThemeExtension<AisTokens>? other, double t) {
    if (other is! AisTokens) return this;
    return AisTokens(
      colorSurfaceInk: Color.lerp(colorSurfaceInk, other.colorSurfaceInk, t)!,
      colorSurfacePaper: Color.lerp(colorSurfacePaper, other.colorSurfacePaper, t)!,
      colorSurfaceCard: Color.lerp(colorSurfaceCard, other.colorSurfaceCard, t)!,
      colorAccentIndigo: Color.lerp(colorAccentIndigo, other.colorAccentIndigo, t)!,
      colorAccentIndigoDeep: Color.lerp(colorAccentIndigoDeep, other.colorAccentIndigoDeep, t)!,
      colorAccentLime: Color.lerp(colorAccentLime, other.colorAccentLime, t)!,
      colorTextPrimary: Color.lerp(colorTextPrimary, other.colorTextPrimary, t)!,
      colorTextSecondary: Color.lerp(colorTextSecondary, other.colorTextSecondary, t)!,
      colorTextMuted: Color.lerp(colorTextMuted, other.colorTextMuted, t)!,
      colorTextFaint: Color.lerp(colorTextFaint, other.colorTextFaint, t)!,
      colorTextDisabled: Color.lerp(colorTextDisabled, other.colorTextDisabled, t)!,
      colorTextOnInk: Color.lerp(colorTextOnInk, other.colorTextOnInk, t)!,
      colorTextOnInkSoft: Color.lerp(colorTextOnInkSoft, other.colorTextOnInkSoft, t)!,
      colorTextOnInkMuted: Color.lerp(colorTextOnInkMuted, other.colorTextOnInkMuted, t)!,
      colorTextOnAccent: Color.lerp(colorTextOnAccent, other.colorTextOnAccent, t)!,
      colorBorderHairline: Color.lerp(colorBorderHairline, other.colorBorderHairline, t)!,
      colorBorderStrong: Color.lerp(colorBorderStrong, other.colorBorderStrong, t)!,
      colorBorderOnInk: Color.lerp(colorBorderOnInk, other.colorBorderOnInk, t)!,
      colorSemanticSuccess: Color.lerp(colorSemanticSuccess, other.colorSemanticSuccess, t)!,
      colorSemanticWarning: Color.lerp(colorSemanticWarning, other.colorSemanticWarning, t)!,
      colorSemanticDanger: Color.lerp(colorSemanticDanger, other.colorSemanticDanger, t)!,
      colorSemanticLive: Color.lerp(colorSemanticLive, other.colorSemanticLive, t)!,
      moduleAcademicsBg: Color.lerp(moduleAcademicsBg, other.moduleAcademicsBg, t)!,
      moduleAcademicsInk: Color.lerp(moduleAcademicsInk, other.moduleAcademicsInk, t)!,
      moduleExamsBg: Color.lerp(moduleExamsBg, other.moduleExamsBg, t)!,
      moduleExamsInk: Color.lerp(moduleExamsInk, other.moduleExamsInk, t)!,
      moduleFinanceBg: Color.lerp(moduleFinanceBg, other.moduleFinanceBg, t)!,
      moduleFinanceInk: Color.lerp(moduleFinanceInk, other.moduleFinanceInk, t)!,
      moduleOperationsBg: Color.lerp(moduleOperationsBg, other.moduleOperationsBg, t)!,
      moduleOperationsInk: Color.lerp(moduleOperationsInk, other.moduleOperationsInk, t)!,
      pillPaidBg: Color.lerp(pillPaidBg, other.pillPaidBg, t)!,
      pillPaidInk: Color.lerp(pillPaidInk, other.pillPaidInk, t)!,
      pillPendingBg: Color.lerp(pillPendingBg, other.pillPendingBg, t)!,
      pillPendingInk: Color.lerp(pillPendingInk, other.pillPendingInk, t)!,
      pillHighRiskBg: Color.lerp(pillHighRiskBg, other.pillHighRiskBg, t)!,
      pillHighRiskInk: Color.lerp(pillHighRiskInk, other.pillHighRiskInk, t)!,
      pillSelectedBg: Color.lerp(pillSelectedBg, other.pillSelectedBg, t)!,
      pillSelectedInk: Color.lerp(pillSelectedInk, other.pillSelectedInk, t)!,
      pillReadBg: Color.lerp(pillReadBg, other.pillReadBg, t)!,
      pillReadInk: Color.lerp(pillReadInk, other.pillReadInk, t)!,
      pillSkippedBg: Color.lerp(pillSkippedBg, other.pillSkippedBg, t)!,
      pillSkippedInk: Color.lerp(pillSkippedInk, other.pillSkippedInk, t)!,
      stateLoadingBg: Color.lerp(stateLoadingBg, other.stateLoadingBg, t)!,
      stateLoadingInk: Color.lerp(stateLoadingInk, other.stateLoadingInk, t)!,
      stateEmptyBg: Color.lerp(stateEmptyBg, other.stateEmptyBg, t)!,
      stateEmptyInk: Color.lerp(stateEmptyInk, other.stateEmptyInk, t)!,
      stateOfflineBg: Color.lerp(stateOfflineBg, other.stateOfflineBg, t)!,
      stateOfflineInk: Color.lerp(stateOfflineInk, other.stateOfflineInk, t)!,
      stateErrorBg: Color.lerp(stateErrorBg, other.stateErrorBg, t)!,
      stateErrorInk: Color.lerp(stateErrorInk, other.stateErrorInk, t)!,
      stateNoPermissionBg: Color.lerp(stateNoPermissionBg, other.stateNoPermissionBg, t)!,
      stateNoPermissionInk: Color.lerp(stateNoPermissionInk, other.stateNoPermissionInk, t)!,
      shadowCard: BoxShadow.lerpList(shadowCard, other.shadowCard, t)!,
      shadowRaised: BoxShadow.lerpList(shadowRaised, other.shadowRaised, t)!,
      shadowModal: BoxShadow.lerpList(shadowModal, other.shadowModal, t)!,
    );
  }
}

/// Font families. Only the first CSS family survives; the generic fallbacks
/// are a browser concept.
abstract final class AisFont {
  static const String sans = 'Plus Jakarta Sans';
  static const String mono = 'JetBrains Mono';
}

/// Font weights.
abstract final class AisWeight {
  static const FontWeight regular = FontWeight.w400;
  static const FontWeight medium = FontWeight.w500;
  static const FontWeight semibold = FontWeight.w600;
  static const FontWeight bold = FontWeight.w700;
  static const FontWeight black = FontWeight.w800;
}

/// Type styles. Size, weight, leading and tracking travel together - a
/// widget that picks three of them is a bug. Colour comes from the theme.
abstract final class AisType {
  static const TextStyle pageTitle = TextStyle(fontFamily: AisFont.sans, fontSize: 30.0, fontWeight: FontWeight.w800, height: 1.15, letterSpacing: -0.8);
  static const TextStyle metric = TextStyle(fontFamily: AisFont.sans, fontSize: 27.0, fontWeight: FontWeight.w800, height: 1.1, letterSpacing: -0.8);
  static const TextStyle cardTitle = TextStyle(fontFamily: AisFont.sans, fontSize: 16.0, fontWeight: FontWeight.w700, height: 1.25, letterSpacing: -0.2);
  static const TextStyle rowTitle = TextStyle(fontFamily: AisFont.sans, fontSize: 14.0, fontWeight: FontWeight.w700, height: 1.3, letterSpacing: -0.1);
  static const TextStyle body = TextStyle(fontFamily: AisFont.sans, fontSize: 13.0, fontWeight: FontWeight.w500, height: 1.6, letterSpacing: 0.0);
  static const TextStyle meta = TextStyle(fontFamily: AisFont.sans, fontSize: 11.5, fontWeight: FontWeight.w500, height: 1.45, letterSpacing: 0.0);
  static const TextStyle sectionLabel = TextStyle(fontFamily: AisFont.mono, fontSize: 10.5, fontWeight: FontWeight.w700, height: 1.0, letterSpacing: 1.05);
}

/// Corner radii, in logical pixels.
abstract final class AisRadius {
  static const double chip = 8.0;
  static const double inner = 12.0;
  static const double card = 16.0;
  static const double pill = 20.0;
  static const double section = 22.0;
  static const double phone = 34.0;
}

/// Spacing, on a 4px grid.
abstract final class AisSpace {
  static const double tight = 8.0;
  static const double base = 12.0;
  static const double loose = 20.0;
  static const double section = 32.0;
}

/// Layout dimensions. `touchTarget` is the one a phone needs most.
abstract final class AisLayout {
  static const double navRail = 238.0;
  static const double navRailCollapsed = 68.0;
  static const double contentGutter = 28.0;
  static const double contextColumnMin = 280.0;
  static const double contextColumnMax = 330.0;
  static const double phoneFrame = 390.0;
  static const double touchTarget = 44.0;
}

/// Durations, the one easing curve, and the press spring.
abstract final class AisMotion {
  static const Duration fast = Duration(milliseconds: 120);
  static const Duration base = Duration(milliseconds: 180);
  static const Duration slow = Duration(milliseconds: 260);
  static const Curve ease = Cubic(0.2, 0.0, 0.0, 1.0);
  static const double pressScale = 0.97;
  static const double pressStiffness = 500.0;
  static const double pressDamping = 32.0;
}
