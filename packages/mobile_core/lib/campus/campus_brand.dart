import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../flavor.dart';
import '../l10n/app_localizations.dart';

/// The Campus OS look of the three school apps (owner, 2026-11-01): one
/// family - the cap in every mark, the navy night - and each app its own
/// colour: Student green, Teacher purple, Parent blue (the owner's icons).
@immutable
class CampusBrand {
  const CampusBrand({
    required this.name,
    required this.from,
    required this.to,
    required this.deep,
    required this.icon,
  });

  /// "Student", "Teacher" or "Parent", after "Campus OS".
  final String name;

  /// The app's gradient, light to deep.
  final Color from;
  final Color to;

  /// The app's darkest colour, for the night behind the splash.
  final Color deep;

  /// The app icon, as an asset.
  final String icon;

  static const navy = Color(0xFF0B1B3B);
  static const blue = Color(0xFF0A66FF);
  static const cyan = Color(0xFF00D4FF);

  static CampusBrand of(Flavor flavor) => switch (flavor) {
    Flavor.student => const CampusBrand(
      name: 'Student',
      from: Color(0xFF02AA75),
      to: Color(0xFF015A4B),
      deep: Color(0xFF012E26),
      icon: 'assets/brand/student_icon.png',
    ),
    Flavor.teacher => const CampusBrand(
      name: 'Teacher',
      from: Color(0xFF8B3DF0),
      to: Color(0xFF4A12A0),
      deep: Color(0xFF1E0848),
      icon: 'assets/brand/teacher_icon.png',
    ),
    _ => const CampusBrand(
      name: 'Parent',
      from: Color(0xFF0184ED),
      to: Color(0xFF012A6F),
      deep: Color(0xFF011A45),
      icon: 'assets/brand/parent_icon.png',
    ),
  };

  LinearGradient get gradient => LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [from, to],
  );
}

/// The app's icon, "Campus OS" and the app's name: the horizontal logo.
class CampusLogo extends StatelessWidget {
  const CampusLogo({
    super.key,
    required this.brand,
    this.onDark = false,
    this.size = 44,
  });

  final CampusBrand brand;
  final bool onDark;
  final double size;

  @override
  Widget build(BuildContext context) {
    final ink = onDark ? Colors.white : CampusBrand.navy;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(size * 0.24),
          child: Image.asset(brand.icon, width: size, height: size),
        ),
        SizedBox(width: size * 0.28),
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text.rich(
              TextSpan(
                children: [
                  TextSpan(
                    text: 'Campus ',
                    style: TextStyle(color: ink),
                  ),
                  const TextSpan(
                    text: 'OS',
                    style: TextStyle(color: CampusBrand.blue),
                  ),
                ],
              ),
              textScaler: TextScaler.noScaling,
              style: TextStyle(
                fontSize: size * 0.5,
                fontWeight: FontWeight.w800,
                height: 1,
                letterSpacing: -0.3,
              ),
            ),
            SizedBox(height: size * 0.08),
            Text(
              brand.name.toUpperCase(),
              textScaler: TextScaler.noScaling,
              style: TextStyle(
                fontSize: size * 0.22,
                fontWeight: FontWeight.w800,
                letterSpacing: 2.4,
                color: onDark ? brand.from : brand.to,
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// The splash: the app's night, its icon large, Campus OS, the app's name,
/// the platform line, and the blue wave along the foot.
class CampusSplash extends StatelessWidget {
  const CampusSplash({super.key, required this.flavor});

  final Flavor flavor;

  @override
  Widget build(BuildContext context) {
    final brand = CampusBrand.of(flavor);
    final l = AppLocalizations.of(context);
    final bottom = MediaQuery.viewPaddingOf(context).bottom;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(
        statusBarColor: Colors.transparent,
        systemNavigationBarColor: Colors.transparent,
        systemNavigationBarContrastEnforced: false,
      ),
      child: Scaffold(
        key: const Key('launch'),
        body: DecoratedBox(
          decoration: BoxDecoration(
            gradient: RadialGradient(
              center: const Alignment(0, -0.35),
              radius: 1.1,
              colors: [
                Color.lerp(brand.deep, Colors.white, 0.08)!,
                brand.deep,
                CampusBrand.navy,
              ],
              stops: const [0, 0.55, 1],
            ),
          ),
          child: Stack(
            fit: StackFit.expand,
            children: [
              Positioned(
                left: 0,
                right: 0,
                bottom: 0,
                height: 140 + bottom,
                child: CustomPaint(painter: CampusWave(brand: brand)),
              ),
              Center(
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 80),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(44),
                          boxShadow: [
                            BoxShadow(
                              color: brand.from.withValues(alpha: 0.45),
                              blurRadius: 40,
                              spreadRadius: 2,
                            ),
                          ],
                        ),
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(44),
                          child: Image.asset(
                            brand.icon,
                            width: 128,
                            height: 128,
                          ),
                        ),
                      ),
                      const SizedBox(height: 22),

                      Text(
                        l.campusTagline,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: Colors.white.withValues(alpha: 0.75),
                          fontSize: 13,
                          letterSpacing: 1.2,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The foot's waves, in the app's own colour (owner, 2026-11-01: no blue
/// under a green or purple app): a light wave behind a deep one.
class CampusWave extends CustomPainter {
  const CampusWave({required this.brand});

  final CampusBrand brand;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final back = Path()
      ..moveTo(0, h * 0.45)
      ..quadraticBezierTo(w * 0.35, h * 0.05, w, h * 0.3)
      ..lineTo(w, h)
      ..lineTo(0, h)
      ..close();
    canvas.drawPath(
      back,
      Paint()
        ..shader = LinearGradient(
          colors: [
            Color.lerp(brand.from, Colors.white, 0.35)!,
            brand.from,
          ],
        ).createShader(Offset.zero & size),
    );
    final front = Path()
      ..moveTo(0, h * 0.65)
      ..quadraticBezierTo(w * 0.55, h * 0.25, w, h * 0.55)
      ..lineTo(w, h)
      ..lineTo(0, h)
      ..close();
    canvas.drawPath(
      front,
      Paint()
        ..shader = LinearGradient(
          colors: [brand.to, brand.from],
        ).createShader(Offset.zero & size),
    );
  }

  @override
  bool shouldRepaint(CampusWave old) => old.brand != brand;
}
