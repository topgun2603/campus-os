import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// The generator's output, checked against packages/tokens/src/tokens.json by
/// value. If one of these fails after a token change, the generated file is
/// stale: run `pnpm --filter @campus-os/tokens build:dart`.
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

  test('the eight accents arrive, each with a light and a dark set', () {
    expect(AisAccents.all, hasLength(8)); // navy and violet joined in S4-WEB-20
    // accent.plum in tokens.json.
    expect(AisAccents.plum.light.base, const Color(0xFF8B2C7E));
    expect(AisAccents.plum.dark.base, const Color(0xFFDB8ACF));
    // Indigo is the base theme's own values, so it changes nothing.
    expect(AisAccents.indigo.light.base, AisTokens.light.colorAccentIndigo);
    expect(AisAccents.indigo.dark.ink, AisTokens.dark.colorSurfaceInk);
  });

  test("the phone's register is generated, and larger than the console's", () {
    expect(AisMobileType.body.fontSize, 15);
    expect(AisMobileType.body.fontSize, greaterThan(AisType.body.fontSize!));
    expect(AisMobileLayout.touchTarget, 48);
    expect(AisMobileType.overline.fontFamily, AisFont.mono);
    // Hindi finds its face through the fallback on every style.
    // And Tamil, for the learning app.
    const faces = ['Noto Sans Devanagari', 'Noto Sans Tamil'];
    expect(AisMobileType.body.fontFamilyFallback, faces);
    expect(AisType.body.fontFamilyFallback, faces);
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
