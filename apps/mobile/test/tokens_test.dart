import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// The generator's output, checked against packages/tokens/src/tokens.json by
/// value. If one of these fails after a token change, the generated file is
/// stale: run `pnpm --filter @campus-os/tokens build:dart`.
void main() {
  test('light and dark are different themes over the same names', () {
    expect(CosTokens.light.colorSurfacePaper, const Color(0xFFF2F4F8));
    expect(CosTokens.dark.colorSurfacePaper, const Color(0xFF0B0E1C));
    // Not overridden in dark, so it carries through from light.
    expect(CosTokens.dark.colorAccentLime, CosTokens.light.colorAccentLime);
  });

  test('rgba tokens keep their alpha', () {
    // rgba(15, 18, 24, 0.07)
    expect(CosTokens.light.colorBorderHairline, const Color(0x120F1218));
  });

  test('shadows drop the inset layer Flutter cannot paint', () {
    expect(CosTokens.light.shadowCard, hasLength(2));
    expect(CosTokens.dark.shadowCard, hasLength(1));
  });

  test('em tracking becomes logical pixels', () {
    // sectionLabel: 10.5px at 0.1em.
    expect(CosType.sectionLabel.letterSpacing, closeTo(1.05, 1e-9));
    expect(CosType.sectionLabel.fontFamily, CosFont.mono);
  });

  test('the eight accents arrive, each with a light and a dark set', () {
    expect(CosAccents.all, hasLength(8)); // navy and violet joined in S4-WEB-20
    // accent.plum in tokens.json.
    expect(CosAccents.plum.light.base, const Color(0xFF8B2C7E));
    expect(CosAccents.plum.dark.base, const Color(0xFFDB8ACF));
    // Indigo is the base theme's own values, so it changes nothing.
    expect(CosAccents.indigo.light.base, CosTokens.light.colorAccentIndigo);
    expect(CosAccents.indigo.dark.ink, CosTokens.dark.colorSurfaceInk);
  });

  test("the phone's register is generated, and no smaller than the console's", () {
    expect(CosMobileType.body.fontSize, 14);
    expect(CosMobileType.body.fontSize, greaterThanOrEqualTo(CosType.body.fontSize!));
    expect(CosMobileLayout.touchTarget, 48);
    expect(CosMobileType.overline.fontFamily, CosFont.mono);
    // Hindi finds its face through the fallback on every style.
    // And Tamil, for the learning app.
    const faces = ['Noto Sans Devanagari', 'Noto Sans Tamil'];
    expect(CosMobileType.body.fontFamilyFallback, faces);
    expect(CosType.body.fontFamilyFallback, faces);
  });

  test('lerp reaches both ends', () {
    expect(
      CosTokens.light.lerp(CosTokens.dark, 0).colorSurfaceCard,
      CosTokens.light.colorSurfaceCard,
    );
    expect(
      CosTokens.light.lerp(CosTokens.dark, 1).colorSurfaceCard,
      CosTokens.dark.colorSurfaceCard,
    );
    expect(CosTokens.light.lerp(null, 0.5), same(CosTokens.light));
  });
}
