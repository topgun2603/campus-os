// Generated from packages/tokens/src/tokens.json by
// packages/tokens/scripts/build-dart.mjs. Do not edit.
// Run: pnpm --filter @campus-os/tokens build:dart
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
    required this.tintBlueBg,
    required this.tintBlueInk,
    required this.tintBlueSolid,
    required this.tintBlueOnRail,
    required this.tintGreenBg,
    required this.tintGreenInk,
    required this.tintGreenSolid,
    required this.tintGreenOnRail,
    required this.tintAmberBg,
    required this.tintAmberInk,
    required this.tintAmberSolid,
    required this.tintAmberOnRail,
    required this.tintPurpleBg,
    required this.tintPurpleInk,
    required this.tintPurpleSolid,
    required this.tintPurpleOnRail,
    required this.tintRoseBg,
    required this.tintRoseInk,
    required this.tintRoseSolid,
    required this.tintRoseOnRail,
    required this.tintTealBg,
    required this.tintTealInk,
    required this.tintTealSolid,
    required this.tintTealOnRail,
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
  final Color tintBlueBg;
  final Color tintBlueInk;
  final Color tintBlueSolid;
  final Color tintBlueOnRail;
  final Color tintGreenBg;
  final Color tintGreenInk;
  final Color tintGreenSolid;
  final Color tintGreenOnRail;
  final Color tintAmberBg;
  final Color tintAmberInk;
  final Color tintAmberSolid;
  final Color tintAmberOnRail;
  final Color tintPurpleBg;
  final Color tintPurpleInk;
  final Color tintPurpleSolid;
  final Color tintPurpleOnRail;
  final Color tintRoseBg;
  final Color tintRoseInk;
  final Color tintRoseSolid;
  final Color tintRoseOnRail;
  final Color tintTealBg;
  final Color tintTealInk;
  final Color tintTealSolid;
  final Color tintTealOnRail;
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
    tintBlueBg: Color(0xFFEAF1FF),
    tintBlueInk: Color(0xFF1D4ED8),
    tintBlueSolid: Color(0xFF2563EB),
    tintBlueOnRail: Color(0xFF8DB8FF),
    tintGreenBg: Color(0xFFE8F7EE),
    tintGreenInk: Color(0xFF166534),
    tintGreenSolid: Color(0xFF16A34A),
    tintGreenOnRail: Color(0xFF6EE3A2),
    tintAmberBg: Color(0xFFFFF4E0),
    tintAmberInk: Color(0xFF92400E),
    tintAmberSolid: Color(0xFFD97706),
    tintAmberOnRail: Color(0xFFFFC96B),
    tintPurpleBg: Color(0xFFF2ECFE),
    tintPurpleInk: Color(0xFF6D28D9),
    tintPurpleSolid: Color(0xFF7C3AED),
    tintPurpleOnRail: Color(0xFFC9B0FF),
    tintRoseBg: Color(0xFFFFEDF1),
    tintRoseInk: Color(0xFFBE123C),
    tintRoseSolid: Color(0xFFE11D48),
    tintRoseOnRail: Color(0xFFFF9DB2),
    tintTealBg: Color(0xFFE3F6F4),
    tintTealInk: Color(0xFF0F766E),
    tintTealSolid: Color(0xFF0D9488),
    tintTealOnRail: Color(0xFF6ADBCF),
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
    tintBlueBg: Color(0xFF1B2A4D),
    tintBlueInk: Color(0xFFA8C6FF),
    tintBlueSolid: Color(0xFF3B82F6),
    tintBlueOnRail: Color(0xFF8DB8FF),
    tintGreenBg: Color(0xFF163826),
    tintGreenInk: Color(0xFF7EE2A8),
    tintGreenSolid: Color(0xFF22A355),
    tintGreenOnRail: Color(0xFF6EE3A2),
    tintAmberBg: Color(0xFF3B2C14),
    tintAmberInk: Color(0xFFFBC56B),
    tintAmberSolid: Color(0xFFD97706),
    tintAmberOnRail: Color(0xFFFFC96B),
    tintPurpleBg: Color(0xFF2C2450),
    tintPurpleInk: Color(0xFFCDB8FD),
    tintPurpleSolid: Color(0xFF8B5CF6),
    tintPurpleOnRail: Color(0xFFC9B0FF),
    tintRoseBg: Color(0xFF43202B),
    tintRoseInk: Color(0xFFFDA9BC),
    tintRoseSolid: Color(0xFFE11D48),
    tintRoseOnRail: Color(0xFFFF9DB2),
    tintTealBg: Color(0xFF123936),
    tintTealInk: Color(0xFF72E3D6),
    tintTealSolid: Color(0xFF0D9488),
    tintTealOnRail: Color(0xFF6ADBCF),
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
    Color? tintBlueBg,
    Color? tintBlueInk,
    Color? tintBlueSolid,
    Color? tintBlueOnRail,
    Color? tintGreenBg,
    Color? tintGreenInk,
    Color? tintGreenSolid,
    Color? tintGreenOnRail,
    Color? tintAmberBg,
    Color? tintAmberInk,
    Color? tintAmberSolid,
    Color? tintAmberOnRail,
    Color? tintPurpleBg,
    Color? tintPurpleInk,
    Color? tintPurpleSolid,
    Color? tintPurpleOnRail,
    Color? tintRoseBg,
    Color? tintRoseInk,
    Color? tintRoseSolid,
    Color? tintRoseOnRail,
    Color? tintTealBg,
    Color? tintTealInk,
    Color? tintTealSolid,
    Color? tintTealOnRail,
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
      tintBlueBg: tintBlueBg ?? this.tintBlueBg,
      tintBlueInk: tintBlueInk ?? this.tintBlueInk,
      tintBlueSolid: tintBlueSolid ?? this.tintBlueSolid,
      tintBlueOnRail: tintBlueOnRail ?? this.tintBlueOnRail,
      tintGreenBg: tintGreenBg ?? this.tintGreenBg,
      tintGreenInk: tintGreenInk ?? this.tintGreenInk,
      tintGreenSolid: tintGreenSolid ?? this.tintGreenSolid,
      tintGreenOnRail: tintGreenOnRail ?? this.tintGreenOnRail,
      tintAmberBg: tintAmberBg ?? this.tintAmberBg,
      tintAmberInk: tintAmberInk ?? this.tintAmberInk,
      tintAmberSolid: tintAmberSolid ?? this.tintAmberSolid,
      tintAmberOnRail: tintAmberOnRail ?? this.tintAmberOnRail,
      tintPurpleBg: tintPurpleBg ?? this.tintPurpleBg,
      tintPurpleInk: tintPurpleInk ?? this.tintPurpleInk,
      tintPurpleSolid: tintPurpleSolid ?? this.tintPurpleSolid,
      tintPurpleOnRail: tintPurpleOnRail ?? this.tintPurpleOnRail,
      tintRoseBg: tintRoseBg ?? this.tintRoseBg,
      tintRoseInk: tintRoseInk ?? this.tintRoseInk,
      tintRoseSolid: tintRoseSolid ?? this.tintRoseSolid,
      tintRoseOnRail: tintRoseOnRail ?? this.tintRoseOnRail,
      tintTealBg: tintTealBg ?? this.tintTealBg,
      tintTealInk: tintTealInk ?? this.tintTealInk,
      tintTealSolid: tintTealSolid ?? this.tintTealSolid,
      tintTealOnRail: tintTealOnRail ?? this.tintTealOnRail,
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
      tintBlueBg: Color.lerp(tintBlueBg, other.tintBlueBg, t)!,
      tintBlueInk: Color.lerp(tintBlueInk, other.tintBlueInk, t)!,
      tintBlueSolid: Color.lerp(tintBlueSolid, other.tintBlueSolid, t)!,
      tintBlueOnRail: Color.lerp(tintBlueOnRail, other.tintBlueOnRail, t)!,
      tintGreenBg: Color.lerp(tintGreenBg, other.tintGreenBg, t)!,
      tintGreenInk: Color.lerp(tintGreenInk, other.tintGreenInk, t)!,
      tintGreenSolid: Color.lerp(tintGreenSolid, other.tintGreenSolid, t)!,
      tintGreenOnRail: Color.lerp(tintGreenOnRail, other.tintGreenOnRail, t)!,
      tintAmberBg: Color.lerp(tintAmberBg, other.tintAmberBg, t)!,
      tintAmberInk: Color.lerp(tintAmberInk, other.tintAmberInk, t)!,
      tintAmberSolid: Color.lerp(tintAmberSolid, other.tintAmberSolid, t)!,
      tintAmberOnRail: Color.lerp(tintAmberOnRail, other.tintAmberOnRail, t)!,
      tintPurpleBg: Color.lerp(tintPurpleBg, other.tintPurpleBg, t)!,
      tintPurpleInk: Color.lerp(tintPurpleInk, other.tintPurpleInk, t)!,
      tintPurpleSolid: Color.lerp(tintPurpleSolid, other.tintPurpleSolid, t)!,
      tintPurpleOnRail: Color.lerp(tintPurpleOnRail, other.tintPurpleOnRail, t)!,
      tintRoseBg: Color.lerp(tintRoseBg, other.tintRoseBg, t)!,
      tintRoseInk: Color.lerp(tintRoseInk, other.tintRoseInk, t)!,
      tintRoseSolid: Color.lerp(tintRoseSolid, other.tintRoseSolid, t)!,
      tintRoseOnRail: Color.lerp(tintRoseOnRail, other.tintRoseOnRail, t)!,
      tintTealBg: Color.lerp(tintTealBg, other.tintTealBg, t)!,
      tintTealInk: Color.lerp(tintTealInk, other.tintTealInk, t)!,
      tintTealSolid: Color.lerp(tintTealSolid, other.tintTealSolid, t)!,
      tintTealOnRail: Color.lerp(tintTealOnRail, other.tintTealOnRail, t)!,
      shadowCard: BoxShadow.lerpList(shadowCard, other.shadowCard, t)!,
      shadowRaised: BoxShadow.lerpList(shadowRaised, other.shadowRaised, t)!,
      shadowModal: BoxShadow.lerpList(shadowModal, other.shadowModal, t)!,
    );
  }

  /// These tokens with [accent] laid over them: the action colour, its
  /// hover, the selected tint and the ink surface - what [data-accent] does
  /// in the console, from the same table (scripts/accent-fields.mjs).
  AisTokens withAccent(AisAccentShades accent) => copyWith(
    colorAccentIndigo: accent.base,
    colorAccentIndigoDeep: accent.deep,
    pillSelectedBg: accent.selectedBg,
    pillSelectedInk: accent.selectedInk,
    colorSurfaceInk: accent.ink,
  );

  /// These tokens in the look of [brand]: its accent and both surfaces.
  AisTokens withBrand(AisBrandShades brand) => withAccent(brand.accent).copyWith(
    colorSurfacePaper: brand.paper,
    colorSurfaceCard: brand.card,
  );
}

/// One accent in one theme: the five colours an accent repaints.
@immutable
class AisAccentShades {
  const AisAccentShades({required this.base, required this.deep, required this.selectedBg, required this.selectedInk, required this.ink});

  /// Lays over `colorAccentIndigo`.
  final Color base;
  /// Lays over `colorAccentIndigoDeep`.
  final Color deep;
  /// Lays over `pillSelectedBg`.
  final Color selectedBg;
  /// Lays over `pillSelectedInk`.
  final Color selectedInk;
  /// Lays over `colorSurfaceInk`.
  final Color ink;
}

/// A school accent, both themes. `name` is what a picker shows.
@immutable
class AisAccent {
  const AisAccent({required this.key, required this.name, required this.light, required this.dark});

  final String key;
  final String name;
  final AisAccentShades light;
  final AisAccentShades dark;

  AisAccentShades of(Brightness brightness) => brightness == Brightness.dark ? dark : light;
}

/// The six accents a school can choose, contrast-checked in packages/tokens.
abstract final class AisAccents {
  static const AisAccent navy = AisAccent(key: 'navy', name: 'Navy', light: AisAccentShades(base: Color(0xFF2563EB), deep: Color(0xFF1D4ED8), selectedBg: Color(0xFFE0EAFF), selectedInk: Color(0xFF1D4ED8), ink: Color(0xFF16205A)), dark: AisAccentShades(base: Color(0xFF7FA8FF), deep: Color(0xFFA9C4FF), selectedBg: Color(0xFF1E2C52), selectedInk: Color(0xFFA3C0FF), ink: Color(0xFF18224C)));
  static const AisAccent indigo = AisAccent(key: 'indigo', name: 'Indigo', light: AisAccentShades(base: Color(0xFF4F46E5), deep: Color(0xFF3730A3), selectedBg: Color(0xFFE4E1FB), selectedInk: Color(0xFF4F46E5), ink: Color(0xFF2E3A69)), dark: AisAccentShades(base: Color(0xFF8B84F7), deep: Color(0xFFA9A3FA), selectedBg: Color(0xFF2B2850), selectedInk: Color(0xFFA9A2FB), ink: Color(0xFF2A3356)));
  static const AisAccent teal = AisAccent(key: 'teal', name: 'Teal', light: AisAccentShades(base: Color(0xFF0C767F), deep: Color(0xFF095A61), selectedBg: Color(0xFFEBF8F9), selectedInk: Color(0xFF0C767F), ink: Color(0xFF1B4145)), dark: AisAccentShades(base: Color(0xFF5AC8D2), deep: Color(0xFF86DBE2), selectedBg: Color(0xFF1C3F43), selectedInk: Color(0xFF7ED4DD), ink: Color(0xFF1C3F46)));
  static const AisAccent emerald = AisAccent(key: 'emerald', name: 'Emerald', light: AisAccentShades(base: Color(0xFF0F7B4F), deep: Color(0xFF0A5A39), selectedBg: Color(0xFFE3F5EC), selectedInk: Color(0xFF0F7B4F), ink: Color(0xFF1C4034)), dark: AisAccentShades(base: Color(0xFF4FC98B), deep: Color(0xFF7FDCAB), selectedBg: Color(0xFF193D2C), selectedInk: Color(0xFF66D49B), ink: Color(0xFF1C4135)));
  static const AisAccent plum = AisAccent(key: 'plum', name: 'Plum', light: AisAccentShades(base: Color(0xFF8B2C7E), deep: Color(0xFF661E5C), selectedBg: Color(0xFFF6DFF3), selectedInk: Color(0xFF8B2C7E), ink: Color(0xFF4A2145)), dark: AisAccentShades(base: Color(0xFFDB8ACF), deep: Color(0xFFE9AEE0), selectedBg: Color(0xFF44283F), selectedInk: Color(0xFFE09BD5), ink: Color(0xFF472644)));
  static const AisAccent violet = AisAccent(key: 'violet', name: 'Violet', light: AisAccentShades(base: Color(0xFF7C3AED), deep: Color(0xFF6D28D9), selectedBg: Color(0xFFF0E8FE), selectedInk: Color(0xFF6D28D9), ink: Color(0xFF2B1B5C)), dark: AisAccentShades(base: Color(0xFFB79BFA), deep: Color(0xFFCDB9FC), selectedBg: Color(0xFF32265A), selectedInk: Color(0xFFC7AEFB), ink: Color(0xFF2C2154)));
  static const AisAccent amber = AisAccent(key: 'amber', name: 'Amber', light: AisAccentShades(base: Color(0xFFA65A0B), deep: Color(0xFF7C4207), selectedBg: Color(0xFFFDF0DF), selectedInk: Color(0xFFA65A0B), ink: Color(0xFF4A331A)), dark: AisAccentShades(base: Color(0xFFE5A85A), deep: Color(0xFFF0BE7A), selectedBg: Color(0xFF43331D), selectedInk: Color(0xFFEDB169), ink: Color(0xFF493620)));
  static const AisAccent slate = AisAccent(key: 'slate', name: 'Slate', light: AisAccentShades(base: Color(0xFF41506B), deep: Color(0xFF2C3850), selectedBg: Color(0xFFE2E6EE), selectedInk: Color(0xFF41506B), ink: Color(0xFF28303F)), dark: AisAccentShades(base: Color(0xFF9AACC9), deep: Color(0xFFB8C6DC), selectedBg: Color(0xFF2C3444), selectedInk: Color(0xFFA9B8D2), ink: Color(0xFF2B3242)));

  static const List<AisAccent> all = [navy, indigo, teal, emerald, plum, violet, amber, slate];
}

/// Colours only one brand app uses, in one theme (tokens.json, brand.*.look).
@immutable
class AisBrandLook {
  const AisBrandLook({required this.heroFrom, required this.heroTo, required this.onHero, required this.cta, required this.onCta, required this.mint, required this.mintInk, required this.highlight, required this.highlightInk, required this.cover0From, required this.cover0To, required this.cover1From, required this.cover1To, required this.cover2From, required this.cover2To, required this.cover3From, required this.cover3To, required this.cover4From, required this.cover4To, required this.cover5From, required this.cover5To});

  final Color heroFrom;
  final Color heroTo;
  final Color onHero;
  final Color cta;
  final Color onCta;
  final Color mint;
  final Color mintInk;
  final Color highlight;
  final Color highlightInk;
  final Color cover0From;
  final Color cover0To;
  final Color cover1From;
  final Color cover1To;
  final Color cover2From;
  final Color cover2To;
  final Color cover3From;
  final Color cover3To;
  final Color cover4From;
  final Color cover4To;
  final Color cover5From;
  final Color cover5To;
}

/// One brand in one theme: an accent and the two surfaces under every card.
@immutable
class AisBrandShades {
  const AisBrandShades({required this.accent, required this.paper, required this.card, this.look});

  final AisAccentShades accent;

  /// What only this brand app has; null for a brand that has none.
  final AisBrandLook? look;

  /// Lays over `colorSurfacePaper`.
  final Color paper;

  /// Lays over `colorSurfaceCard`.
  final Color card;
}

/// The corners and heights of one brand app (tokens.json, brand.*.shape).
@immutable
class AisBrandShape {
  const AisBrandShape({required this.card, required this.sheet, required this.control, required this.cover, required this.button, required this.nav, required this.shadowBlur, required this.shadowDrop, required this.shadowAlpha});

  final double card;
  final double sheet;
  final double control;
  final double cover;
  final double button;
  final double nav;
  final double shadowBlur;
  final double shadowDrop;
  final double shadowAlpha;
}

/// A whole look of its own, both themes. Not a school accent.
@immutable
class AisBrand {
  const AisBrand({required this.key, required this.name, required this.light, required this.dark, this.shape});

  final AisBrandShape? shape;

  final String key;
  final String name;
  final AisBrandShades light;
  final AisBrandShades dark;

  AisBrandShades of(Brightness brightness) => brightness == Brightness.dark ? dark : light;
}

/// The brands an app can wear instead of a school accent, contrast-checked in packages/tokens.
abstract final class AisBrands {
  static const AisBrand learn = AisBrand(key: 'learn', name: 'Learn', light: AisBrandShades(accent: AisAccentShades(base: Color(0xFF005B2A), deep: Color(0xFF00461F), selectedBg: Color(0xFFE2F5E9), selectedInk: Color(0xFF005B2A), ink: Color(0xFF00371A)), paper: Color(0xFFF5FAF6), card: Color(0xFFFFFFFF), look: AisBrandLook(heroFrom: Color(0xFF005B2A), heroTo: Color(0xFF00813C), onHero: Color(0xFFFFFFFF), cta: Color(0xFFFFC107), onCta: Color(0xFF1E2A0F), mint: Color(0xFFE2F5E9), mintInk: Color(0xFF005B2A), highlight: Color(0xFFFFF1B5), highlightInk: Color(0xFF6B4A00), cover0From: Color(0xFF0F8F6B), cover0To: Color(0xFF146B4A), cover1From: Color(0xFFC98500), cover1To: Color(0xFFB86200), cover2From: Color(0xFF0E8C8C), cover2To: Color(0xFF1673A8), cover3From: Color(0xFF6E8F0E), cover3To: Color(0xFF3F7D20), cover4From: Color(0xFFC4600F), cover4To: Color(0xFFB7472A), cover5From: Color(0xFF9C3D7A), cover5To: Color(0xFF6E3FA3))), dark: AisBrandShades(accent: AisAccentShades(base: Color(0xFF5ED39A), deep: Color(0xFF8FE3B8), selectedBg: Color(0xFF1B3F2D), selectedInk: Color(0xFF8FE3B8), ink: Color(0xFF0E3523)), paper: Color(0xFF0A1F15), card: Color(0xFF11291D), look: AisBrandLook(heroFrom: Color(0xFF0B4D2E), heroTo: Color(0xFF11683D), onHero: Color(0xFFFFFFFF), cta: Color(0xFFFFD54F), onCta: Color(0xFF1E2A0F), mint: Color(0xFF133A27), mintInk: Color(0xFF8EE6B4), highlight: Color(0xFF3D3410), highlightInk: Color(0xFFFFE07A), cover0From: Color(0xFF0B6E55), cover0To: Color(0xFF0F5539), cover1From: Color(0xFF9E6800), cover1To: Color(0xFF8F4C00), cover2From: Color(0xFF0B6B6B), cover2To: Color(0xFF11597F), cover3From: Color(0xFF556E0B), cover3To: Color(0xFF2F5F18), cover4From: Color(0xFF9A4A0B), cover4To: Color(0xFF8E3720), cover5From: Color(0xFF7A2F60), cover5To: Color(0xFF55317F))), shape: AisBrandShape(card: 28.0, sheet: 32.0, control: 24.0, cover: 24.0, button: 56.0, nav: 32.0, shadowBlur: 28.0, shadowDrop: 10.0, shadowAlpha: 0.16));
  static const AisBrand transport = AisBrand(key: 'transport', name: 'Transport', light: AisBrandShades(accent: AisAccentShades(base: Color(0xFF1F57D6), deep: Color(0xFF163F9E), selectedBg: Color(0xFFE0EBFF), selectedInk: Color(0xFF1A4FC4), ink: Color(0xFF0E2350)), paper: Color(0xFFF2F6FF), card: Color(0xFFFFFFFF), look: AisBrandLook(heroFrom: Color(0xFF0E2F7A), heroTo: Color(0xFF1A47AE), onHero: Color(0xFFFFFFFF), cta: Color(0xFFFF8A1F), onCta: Color(0xFF2B1400), mint: Color(0xFFE0EBFF), mintInk: Color(0xFF1A4FC4), highlight: Color(0xFFFFEBD6), highlightInk: Color(0xFF8A3B00), cover0From: Color(0xFF1F57D6), cover0To: Color(0xFF3B2FC9), cover1From: Color(0xFFC9560A), cover1To: Color(0xFFB23A0C), cover2From: Color(0xFF0B7A88), cover2To: Color(0xFF16689A), cover3From: Color(0xFF7A3FD1), cover3To: Color(0xFF5B2BB0), cover4From: Color(0xFFC9356A), cover4To: Color(0xFFA82D58), cover5From: Color(0xFF1B7D52), cover5To: Color(0xFF0F6A5C))), dark: AisBrandShades(accent: AisAccentShades(base: Color(0xFF7FA8FF), deep: Color(0xFFA9C4FF), selectedBg: Color(0xFF1E2C52), selectedInk: Color(0xFFA3C0FF), ink: Color(0xFF14275A)), paper: Color(0xFF0A1428), card: Color(0xFF111D38), look: AisBrandLook(heroFrom: Color(0xFF0A1F52), heroTo: Color(0xFF143A8F), onHero: Color(0xFFFFFFFF), cta: Color(0xFFFF9A3D), onCta: Color(0xFF2B1400), mint: Color(0xFF1E2C52), mintInk: Color(0xFFA3C0FF), highlight: Color(0xFF3D2A14), highlightInk: Color(0xFFFFC48A), cover0From: Color(0xFF1A47AE), cover0To: Color(0xFF2F25A0), cover1From: Color(0xFFA3460A), cover1To: Color(0xFF8E300B), cover2From: Color(0xFF09636E), cover2To: Color(0xFF12547D), cover3From: Color(0xFF6232A8), cover3To: Color(0xFF48228C), cover4From: Color(0xFFA32B56), cover4To: Color(0xFF862447), cover5From: Color(0xFF156442), cover5To: Color(0xFF0C554A))), shape: AisBrandShape(card: 28.0, sheet: 32.0, control: 24.0, cover: 24.0, button: 56.0, nav: 32.0, shadowBlur: 28.0, shadowDrop: 10.0, shadowAlpha: 0.16));
}

/// Font families. The first CSS family is the family; the other named ones
/// are its fallbacks, which is how Hindi finds a face. The unquoted generics
/// are a browser concept and are dropped.
abstract final class AisFont {
  static const String sans = 'Plus Jakarta Sans';
  static const List<String> sansFallback = ['Noto Sans Devanagari', 'Noto Sans Tamil'];
  static const String mono = 'JetBrains Mono';
  static const List<String> monoFallback = ['Noto Sans Devanagari'];
  static const String ui = 'Figtree';
  static const List<String> uiFallback = ['Noto Sans Devanagari', 'Noto Sans Tamil'];
  static const String display = 'Lexend';
  static const List<String> displayFallback = ['Noto Sans Devanagari', 'Noto Sans Tamil'];
}

/// Font weights.
abstract final class AisWeight {
  static const FontWeight regular = FontWeight.w400;
  static const FontWeight medium = FontWeight.w500;
  static const FontWeight semibold = FontWeight.w600;
  static const FontWeight bold = FontWeight.w700;
  static const FontWeight black = FontWeight.w800;
}

/// Type styles - the console's scale. Size, weight, leading and tracking
/// travel together; a widget that picks three of them is a bug. Colour
/// comes from the theme. A phone screen reads AisMobileType instead.
abstract final class AisType {
  static const TextStyle pageTitle = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 28.0, fontWeight: FontWeight.w600, height: 1.25, letterSpacing: 0.0);
  static const TextStyle metric = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 26.0, fontWeight: FontWeight.w600, height: 1.15, letterSpacing: 0.0);
  static const TextStyle cardTitle = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 17.0, fontWeight: FontWeight.w600, height: 1.35, letterSpacing: 0.0);
  static const TextStyle rowTitle = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 15.0, fontWeight: FontWeight.w600, height: 1.4, letterSpacing: 0.0);
  static const TextStyle body = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 14.0, fontWeight: FontWeight.w400, height: 1.55, letterSpacing: 0.0);
  static const TextStyle meta = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 12.0, fontWeight: FontWeight.w500, height: 1.45, letterSpacing: 0.06);
  static const TextStyle sectionLabel = TextStyle(fontFamily: AisFont.mono, fontFamilyFallback: AisFont.monoFallback, fontSize: 10.5, fontWeight: FontWeight.w700, height: 1.0, letterSpacing: 1.05);
}

/// The phone's type scale (tokens.json, mobile.type). Larger than AisType,
/// which is the console's: these are read at arm's length. Colour comes
/// from the theme; the Devanagari fallback travels with every style.
abstract final class AisMobileType {
  static const TextStyle display = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 32.0, fontWeight: FontWeight.w800, height: 1.15, letterSpacing: -0.8);
  static const TextStyle metric = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 28.0, fontWeight: FontWeight.w800, height: 1.1, letterSpacing: -0.6);
  static const TextStyle headline = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 24.0, fontWeight: FontWeight.w800, height: 1.25, letterSpacing: -0.5);
  static const TextStyle title = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 18.0, fontWeight: FontWeight.w700, height: 1.3, letterSpacing: -0.2);
  static const TextStyle subtitle = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 16.0, fontWeight: FontWeight.w700, height: 1.35, letterSpacing: -0.1);
  static const TextStyle body = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 15.0, fontWeight: FontWeight.w500, height: 1.5, letterSpacing: 0.0);
  static const TextStyle label = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 14.0, fontWeight: FontWeight.w700, height: 1.3, letterSpacing: 0.0);
  static const TextStyle caption = TextStyle(fontFamily: AisFont.sans, fontFamilyFallback: AisFont.sansFallback, fontSize: 13.0, fontWeight: FontWeight.w500, height: 1.45, letterSpacing: 0.0);
  static const TextStyle overline = TextStyle(fontFamily: AisFont.mono, fontFamilyFallback: AisFont.monoFallback, fontSize: 11.0, fontWeight: FontWeight.w700, height: 1.3, letterSpacing: 0.88);
}

/// The phone's layout dimensions. `touchTarget` is 48, not the console's 44.
abstract final class AisMobileLayout {
  static const double gutter = 20.0;
  static const double cardPadding = 16.0;
  static const double touchTarget = 48.0;
  static const double navBar = 72.0;
  static const double appBar = 56.0;
  static const double avatar = 40.0;
  static const double avatarLarge = 48.0;
  static const double contentMax = 600.0;
}

/// Corners only a phone has, under the same 22px ceiling.
abstract final class AisMobileRadius {
  static const double card = 20.0;
  static const double sheet = 22.0;
  static const double bubble = 18.0;
  static const double control = 14.0;
}

/// Durations only a phone animates. All skipped under reduced motion.
abstract final class AisMobileMotion {
  static const Duration enter = Duration(milliseconds: 240);
  static const Duration stagger = Duration(milliseconds: 40);
  static const Duration fill = Duration(milliseconds: 700);
  static const Duration shimmer = Duration(milliseconds: 1400);
  static const Duration celebrate = Duration(milliseconds: 1600);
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
