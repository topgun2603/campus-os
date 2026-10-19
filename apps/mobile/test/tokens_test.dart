import 'package:ai_school_mobile/src/theme/ais_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// The generator's output, checked against packages/tokens/src/tokens.json by
/// value. If one of these fails after a token change, the generated file is
/// stale: run `pnpm --filter @ai-school/tokens build:dart`.
void main() {
  test('light and dark are different themes over the same names', () {
    expect(AisTokens.light.colorSurfacePaper, const Color(0xFFF2F4F8));
    expect(AisTokens.dark.colorSurfacePaper, const Color(0xFF0B0E1C));
    // Not overridden in dark, so it carries through from light.
    expect(AisTokens.dark.colorAccentLime, AisTokens.light.colorAccentLime);
  });

  test('rgba tokens keep their alpha', () {
    // rgba(15, 18, 24, 0.07)
    expect(AisTokens.light.colorBorderHairline, const Color(0x120F1218));
  });

  test('shadows drop the inset layer Flutter cannot paint', () {
    expect(AisTokens.light.shadowCard, hasLength(2));
    expect(AisTokens.dark.shadowCard, hasLength(1));
  });

  test('em tracking becomes logical pixels', () {
    // sectionLabel: 10.5px at 0.1em.
    expect(AisType.sectionLabel.letterSpacing, closeTo(1.05, 1e-9));
    expect(AisType.sectionLabel.fontFamily, AisFont.mono);
  });

  test('lerp reaches both ends', () {
    expect(
      AisTokens.light.lerp(AisTokens.dark, 0).colorSurfaceCard,
      AisTokens.light.colorSurfaceCard,
    );
    expect(
      AisTokens.light.lerp(AisTokens.dark, 1).colorSurfaceCard,
      AisTokens.dark.colorSurfaceCard,
    );
    expect(AisTokens.light.lerp(null, 0.5), same(AisTokens.light));
  });
}
