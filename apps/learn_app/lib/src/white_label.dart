import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:flutter/painting.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Who this build of the Learn app is (S4-MOB-15, ADR-0026): Learn itself, or
/// a white-label customer's app built from the same code.
///
/// A white-label build is given its name and four colours at compile time -
/// `--dart-define-from-file=brands/<key>.json` (scripts/white-label-app.mjs) -
/// and wears a brand made from them: the Learn app's shape, covers and type,
/// with the customer's colours where the Learn brand has its own. Never a
/// fork: a build without the defines is the Learn app, unchanged.
class AppIdentity {
  const AppIdentity({
    required this.title,
    required this.brand,
    this.brandHost,
    this.showsMarketplace = true,
    this.mark,
  });

  /// The name on the launcher, the app's title and its headers.
  final String title;

  /// The look every screen wears.
  final CosBrand brand;

  /// The brand's proven domain (S4-MOB-18): sent with every catalogue read,
  /// so the API lists this customer's courses alone (S4-API-40). Null for the
  /// Learn app, which lists everything.
  final String? brandHost;

  /// Whether the brand lists the whole marketplace. False hides Shorts, which
  /// are every creator's, as the LMS site does for such a brand.
  final bool showsMarketplace;

  /// The app's own icon as an asset, drawn in its top bar (S4-MOB-22). Null
  /// for a white-label build, which shows its colours' tile instead.
  final String? mark;

  /// The Learn app.
  static final learn = AppIdentity(
    title: Flavor.learn.title,
    brand: Flavor.learn.brand!,
    mark: 'assets/brand/learn_icon.png',
  );

  /// This build's identity, from its compile-time defines.
  static final AppIdentity current = fromDefines(const {
    'COS_APP_NAME': String.fromEnvironment('COS_APP_NAME'),
    'COS_BRAND_PRIMARY': String.fromEnvironment('COS_BRAND_PRIMARY'),
    'COS_BRAND_DEEP': String.fromEnvironment('COS_BRAND_DEEP'),
    'COS_BRAND_CTA': String.fromEnvironment('COS_BRAND_CTA'),
    'COS_BRAND_INK': String.fromEnvironment('COS_BRAND_INK'),
    'COS_BRAND_HOST': String.fromEnvironment('COS_BRAND_HOST'),
    'COS_BRAND_SHOWS_MARKETPLACE': String.fromEnvironment(
      'COS_BRAND_SHOWS_MARKETPLACE',
    ),
  });

  /// The identity [defines] describe, or the Learn app's when they describe
  /// none. A white-label build names all five; one with a colour missing or
  /// malformed is refused rather than shipped half in another's colours.
  static AppIdentity fromDefines(Map<String, String> defines) {
    final name = (defines['COS_APP_NAME'] ?? '').trim();
    final keys = [
      'COS_BRAND_PRIMARY',
      'COS_BRAND_DEEP',
      'COS_BRAND_CTA',
      'COS_BRAND_INK',
    ];
    final given = keys.where((k) => (defines[k] ?? '').isNotEmpty).toList();
    if (name.isEmpty && given.isEmpty) return learn;
    if (name.isEmpty || given.length != keys.length) {
      throw StateError(
        'A white-label build needs COS_APP_NAME and all four COS_BRAND_* colours; '
        'build it with scripts/white-label-app.mjs.',
      );
    }
    final c = [for (final k in keys) _hex(k, defines[k]!)];
    final host = (defines['COS_BRAND_HOST'] ?? '').trim().toLowerCase();
    if (host.isNotEmpty && !_host.hasMatch(host)) {
      throw StateError('COS_BRAND_HOST is not a host name: "$host".');
    }
    return AppIdentity(
      title: name,
      brandHost: host.isEmpty ? null : host,
      // A brand lists its own courses unless its record says otherwise.
      showsMarketplace: defines['COS_BRAND_SHOWS_MARKETPLACE'] == 'true',
      brand: brandFrom(
        name: name,
        primary: c[0],
        deep: c[1],
        cta: c[2],
        ink: c[3],
      ),
    );
  }
}

/// The Learn brand in a customer's four colours: every shade the Learn brand
/// names is mixed from them, as the LMS site does (apps/learn/src/brand.ts),
/// so the two look like one product.
CosBrand brandFrom({
  required String name,
  required Color primary,
  required Color deep,
  required Color cta,
  required Color ink,
}) {
  final learn = CosBrands.learn.light;
  const white = Color(0xFFFFFFFF);
  final light = CosBrandShades(
    accent: CosAccentShades(
      base: primary,
      deep: deep,
      selectedBg: _mix(primary, white, 0.14),
      selectedInk: deep,
      // The ink header: deeper than deep, so white reads on it.
      ink: _mix(deep, const Color(0xFF000000), 0.35),
    ),
    paper: _mix(primary, white, 0.05),
    card: white,
    look: CosBrandLook(
      heroFrom: deep,
      heroTo: primary,
      onHero: inkOn(primary),
      cta: cta,
      onCta: inkOn(cta),
      mint: _mix(primary, white, 0.10),
      mintInk: deep,
      highlight: _mix(cta, white, 0.22),
      highlightInk: ink,
      // The course covers stay the Learn brand's six: they tell subjects
      // apart, which a customer's colours would not.
      cover0From: learn.look!.cover0From,
      cover0To: learn.look!.cover0To,
      cover1From: learn.look!.cover1From,
      cover1To: learn.look!.cover1To,
      cover2From: learn.look!.cover2From,
      cover2To: learn.look!.cover2To,
      cover3From: learn.look!.cover3From,
      cover3To: learn.look!.cover3To,
      cover4From: learn.look!.cover4From,
      cover4To: learn.look!.cover4To,
      cover5From: learn.look!.cover5From,
      cover5To: learn.look!.cover5To,
    ),
  );
  return CosBrand(
    key: 'white-label',
    name: name,
    light: light,
    // The Learn app is always light (owner, 2026-10-28); the dark shades are
    // kept for when that changes, and are the Learn brand's until then.
    dark: CosBrands.learn.dark,
    shape: CosBrands.learn.shape,
  );
}

/// Black or white, whichever reads better on [background] (WCAG contrast).
Color inkOn(Color background) {
  double contrast(Color a, Color b) {
    final la = a.computeLuminance();
    final lb = b.computeLuminance();
    return ((la > lb ? la : lb) + 0.05) / ((la > lb ? lb : la) + 0.05);
  }

  const black = Color(0xFF000000);
  const white = Color(0xFFFFFFFF);
  return contrast(background, black) >= contrast(background, white)
      ? black
      : white;
}

/// [a] with [amount] of it kept over [b]: 0.14 is a 14% tint of [a] on [b].
Color _mix(Color a, Color b, double amount) => Color.lerp(b, a, amount)!;

final _host = RegExp(r'^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$');

/// This build's identity, as a provider so a test can be any brand.
final appIdentityProvider = Provider<AppIdentity>((ref) => AppIdentity.current);

/// The Learn home's tabs for [identity]: Shorts only where the whole
/// marketplace is listed.
List<String> tabsFor(AppIdentity identity) => [
  'home',
  'explore',
  if (identity.showsMarketplace) 'shorts',
  'you',
];

Color _hex(String key, String value) {
  final m = RegExp(r'^#([0-9A-Fa-f]{6})$').firstMatch(value.trim());
  if (m == null) throw StateError('$key is not a #RRGGBB colour: "$value".');
  return Color(0xFF000000 | int.parse(m.group(1)!, radix: 16));
}
