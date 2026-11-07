import 'package:campus_os_learn/src/white_label.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:flutter/painting.dart';
import 'package:flutter_test/flutter_test.dart';

/// A white-label build's identity (S4-MOB-15): the Learn app unless the build
/// was given a whole brand, and that brand's colours where Learn has its own.
void main() {
  const defines = {
    'COS_APP_NAME': ' Meenakshi Academy ',
    'COS_BRAND_PRIMARY': '#2563EB',
    'COS_BRAND_DEEP': '#1E3A8A',
    'COS_BRAND_CTA': '#F97316',
    'COS_BRAND_INK': '#0F172A',
  };

  test('no defines is the Learn app, unchanged', () {
    final id = AppIdentity.fromDefines(const {});
    expect(id.title, 'Learn');
    expect(identical(id.brand, CosBrands.learn), isTrue);
    // And this test build was given none.
    expect(AppIdentity.current.title, 'Learn');
  });

  test("a whole brand is worn: its name, and its colours where Learn's were", () {
    final id = AppIdentity.fromDefines(defines);
    expect(id.title, 'Meenakshi Academy');
    final light = id.brand.light;
    expect(light.accent.base, const Color(0xFF2563EB));
    expect(light.accent.deep, const Color(0xFF1E3A8A));
    expect(light.look!.cta, const Color(0xFFF97316));
    expect(light.look!.heroFrom, const Color(0xFF1E3A8A));
    expect(light.look!.heroTo, const Color(0xFF2563EB));
    expect(light.card, const Color(0xFFFFFFFF));
    // Text on the orange call to action is black; on the blue, white.
    expect(light.look!.onCta, const Color(0xFF000000));
    expect(light.look!.onHero, const Color(0xFFFFFFFF));
    // The shape and the subject covers stay the Learn app's.
    expect(identical(id.brand.shape, CosBrands.learn.shape), isTrue);
    expect(light.look!.cover3From, CosBrands.learn.light.look!.cover3From);
    // The ink header is darker than deep, so white reads on it.
    expect(
      light.accent.ink.computeLuminance(),
      lessThan(light.accent.deep.computeLuminance()),
    );
  });

  test('half a brand is refused rather than shipped in mixed colours', () {
    expect(
      () => AppIdentity.fromDefines({...defines, 'COS_BRAND_CTA': ''}),
      throwsStateError,
    );
    expect(
      () => AppIdentity.fromDefines({...defines, 'COS_APP_NAME': ''}),
      throwsStateError,
    );
    expect(
      () => AppIdentity.fromDefines({...defines, 'COS_BRAND_INK': 'navy'}),
      throwsStateError,
    );
  });

  test('ink on a colour is whichever of black and white reads better', () {
    expect(inkOn(const Color(0xFFFFC83D)), const Color(0xFF000000));
    expect(inkOn(const Color(0xFF0B3B24)), const Color(0xFFFFFFFF));
  });
}
