import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/learn_style.dart';
import 'foundation.dart';

/// The friendly pictures on empty, offline, error and no-permission screens.
///
/// Drawn in code rather than shipped as files: they take the theme's own
/// colours (each state's tint and ink), so they are right in dark mode and
/// for every flavour without a second set, and they cost the APK nothing.
///
/// One style throughout: a soft blob of the state's tint behind, the object
/// in the card's colour with a 2.5px ink outline and round joins, and a
/// couple of small sparkles. Never a face, never a mascot - the school's
/// voice is calm.
///
/// In the learning app (a theme with [LearnStyle]) the same pictures are
/// drawn in its own colours: a mint blob, the brand's green ink - an error
/// keeps its red and a lock its warm amber, so a state still reads as itself
/// - and a small yellow sun in place of a sparkle, the sun of its welcome
/// scene.
enum CosIllustrationKind {
  empty,
  offline,
  error,
  noPermission,
  loading,
  search,
  success,
  family,
  messages,
}

class CosIllustration extends StatelessWidget {
  const CosIllustration(this.kind, {super.key, this.size = 120});

  final CosIllustrationKind kind;

  /// The width; the height is three quarters of it.
  final double size;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final (bg, ink) = switch (kind) {
      CosIllustrationKind.empty => (t.stateEmptyBg, t.stateEmptyInk),
      CosIllustrationKind.offline => (t.stateOfflineBg, t.stateOfflineInk),
      CosIllustrationKind.error => (t.stateErrorBg, t.stateErrorInk),
      CosIllustrationKind.noPermission => (
        t.stateNoPermissionBg,
        t.stateNoPermissionInk,
      ),
      CosIllustrationKind.loading => (t.stateLoadingBg, t.stateLoadingInk),
      CosIllustrationKind.search => (t.pillReadBg, t.pillReadInk),
      CosIllustrationKind.success => (t.pillPaidBg, t.pillPaidInk),
      CosIllustrationKind.family => (t.pillSelectedBg, t.pillSelectedInk),
      CosIllustrationKind.messages => (
        t.moduleOperationsBg,
        t.moduleOperationsInk,
      ),
    };
    final learn = LearnStyle.maybeOf(context)?.look;
    final (shownBg, shownInk) = learn == null
        ? (bg, ink)
        : (
            learn.mint,
            switch (kind) {
              CosIllustrationKind.error => t.stateErrorInk,
              CosIllustrationKind.offline => t.stateOfflineInk,
              CosIllustrationKind.noPermission => learn.highlightInk,
              _ => learn.mintInk,
            },
          );
    return ExcludeSemantics(
      child: SizedBox(
        width: size,
        height: size * 0.75,
        child: CustomPaint(
          painter: _IllustrationPainter(
            kind: kind,
            bg: shownBg,
            ink: shownInk,
            paper: t.colorSurfaceCard,
            accent: learn?.cta ?? t.colorAccentLime,
            sun: learn?.cta,
          ),
        ),
      ),
    );
  }
}

class _IllustrationPainter extends CustomPainter {
  _IllustrationPainter({
    required this.kind,
    required this.bg,
    required this.ink,
    required this.paper,
    required this.accent,
    this.sun,
  });

  final CosIllustrationKind kind;
  final Color bg;
  final Color ink;
  final Color paper;
  final Color accent;

  /// The learning app's sun, drawn where the small sparkle is.
  final Color? sun;

  late Paint _fill;
  late Paint _line;
  late Paint _inkFill;

  @override
  void paint(Canvas canvas, Size size) {
    // Drawn on a 160 x 120 grid and scaled, so every picture shares one
    // stroke weight and one set of proportions.
    final s = size.width / 160;
    canvas.scale(s);
    _fill = Paint()..color = paper;
    _line = Paint()
      ..color = ink
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.5
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    _inkFill = Paint()..color = ink;

    _blob(canvas);
    switch (kind) {
      case CosIllustrationKind.empty:
        _notebook(canvas);
      case CosIllustrationKind.offline:
        _cloud(canvas);
      case CosIllustrationKind.error:
        _page(canvas);
      case CosIllustrationKind.noPermission:
        _lock(canvas);
      case CosIllustrationKind.loading:
        _clock(canvas);
      case CosIllustrationKind.search:
        _magnifier(canvas);
      case CosIllustrationKind.success:
        _medal(canvas);
      case CosIllustrationKind.family:
        _people(canvas);
      case CosIllustrationKind.messages:
        _bubbles(canvas);
    }
  }

  void _blob(Canvas canvas) {
    final p = Path()
      ..moveTo(80, 10)
      ..cubicTo(118, 6, 150, 30, 146, 66)
      ..cubicTo(142, 100, 112, 114, 78, 112)
      ..cubicTo(40, 110, 14, 92, 16, 60)
      ..cubicTo(18, 28, 46, 13, 80, 10)
      ..close();
    canvas.drawPath(p, Paint()..color = bg);
    _sparkle(canvas, const Offset(132, 24), 5);
    final sun = this.sun;
    if (sun == null) {
      _sparkle(canvas, const Offset(26, 30), 3.5);
    } else {
      final rays = Paint()
        ..color = sun
        ..strokeWidth = 2
        ..strokeCap = StrokeCap.round;
      for (var i = 0; i < 8; i++) {
        final a = i * math.pi / 4;
        final d = Offset(math.cos(a), math.sin(a));
        canvas.drawLine(
          const Offset(28, 28) + d * 10,
          const Offset(28, 28) + d * 13.5,
          rays,
        );
      }
      canvas.drawCircle(const Offset(28, 28), 7, Paint()..color = sun);
    }
    canvas.drawCircle(const Offset(140, 92), 3, _inkFill..color = ink);
  }

  void _sparkle(Canvas canvas, Offset c, double r) {
    final p = Path();
    for (var i = 0; i < 4; i++) {
      final a = i * math.pi / 2;
      final tip = c + Offset(math.cos(a), math.sin(a)) * r * 2;
      final side =
          c +
          Offset(math.cos(a + math.pi / 4), math.sin(a + math.pi / 4)) *
              r *
              0.45;
      if (i == 0) p.moveTo(tip.dx, tip.dy);
      p.lineTo(tip.dx, tip.dy);
      p.lineTo(side.dx, side.dy);
    }
    p.close();
    canvas.drawPath(p, Paint()..color = ink.withValues(alpha: 0.55));
  }

  void _shape(Canvas canvas, Path p) {
    canvas.drawPath(p, _fill);
    canvas.drawPath(p, _line);
  }

  RRect _rr(double l, double t, double w, double h, double r) =>
      RRect.fromLTRBR(l, t, l + w, t + h, Radius.circular(r));

  // An open exercise book with a sprout growing out of it: nothing here yet,
  // and that is a beginning.
  void _notebook(Canvas canvas) {
    final left = Path()
      ..moveTo(80, 52)
      ..quadraticBezierTo(62, 44, 40, 48)
      ..lineTo(40, 94)
      ..quadraticBezierTo(62, 90, 80, 98)
      ..close();
    final right = Path()
      ..moveTo(80, 52)
      ..quadraticBezierTo(98, 44, 120, 48)
      ..lineTo(120, 94)
      ..quadraticBezierTo(98, 90, 80, 98)
      ..close();
    _shape(canvas, left);
    _shape(canvas, right);
    for (final y in [62.0, 71.0, 80.0]) {
      canvas.drawLine(Offset(48, y), Offset(70, y + 1), _line..strokeWidth = 2);
      canvas.drawLine(Offset(90, y + 1), Offset(112, y), _line);
    }
    _line.strokeWidth = 2.5;
    final stem = Path()
      ..moveTo(80, 52)
      ..cubicTo(80, 42, 82, 34, 84, 26);
    canvas.drawPath(stem, _line);
    final leafA = Path()
      ..moveTo(82, 36)
      ..cubicTo(70, 34, 64, 26, 66, 20)
      ..cubicTo(74, 20, 82, 26, 82, 36)
      ..close();
    final leafB = Path()
      ..moveTo(84, 30)
      ..cubicTo(92, 22, 102, 22, 104, 26)
      ..cubicTo(100, 32, 92, 34, 84, 30)
      ..close();
    canvas.drawPath(leafA, _inkFill);
    canvas.drawPath(leafB, _inkFill);
  }

  // A cloud, and the signal that cannot reach it.
  void _cloud(Canvas canvas) {
    Path circle(double x, double y, double r) =>
        Path()..addOval(Rect.fromCircle(center: Offset(x, y), radius: r));
    var cloud = circle(62, 74, 20);
    for (final part in [
      circle(86, 62, 26),
      circle(108, 76, 18),
      Path()..addRRect(_rr(46, 72, 78, 22, 11)),
    ]) {
      cloud = Path.combine(PathOperation.union, cloud, part);
    }
    _shape(canvas, cloud);
    for (final r in [8.0, 15.0]) {
      canvas.drawArc(
        Rect.fromCircle(center: const Offset(86, 78), radius: r),
        math.pi * 1.2,
        math.pi * 0.6,
        false,
        _line,
      );
    }
    canvas.drawCircle(const Offset(86, 80), 2.6, _inkFill);
    canvas.drawLine(const Offset(70, 92), const Offset(102, 60), _line);
  }

  // A page with a folded corner, and a calm "!" beside it.
  void _page(Canvas canvas) {
    final page = Path()
      ..moveTo(52, 26)
      ..lineTo(92, 26)
      ..lineTo(108, 42)
      ..lineTo(108, 98)
      ..quadraticBezierTo(108, 102, 104, 102)
      ..lineTo(56, 102)
      ..quadraticBezierTo(52, 102, 52, 98)
      ..close();
    _shape(canvas, page);
    final fold = Path()
      ..moveTo(92, 26)
      ..lineTo(92, 42)
      ..lineTo(108, 42);
    canvas.drawPath(fold, _line);
    for (final (y, w) in [(52.0, 36.0), (62.0, 28.0), (72.0, 32.0)]) {
      canvas.drawLine(Offset(60, y), Offset(60 + w, y), _line..strokeWidth = 2);
    }
    _line.strokeWidth = 2.5;
    canvas.drawCircle(const Offset(110, 88), 15, _inkFill);
    final mark = Paint()
      ..color = paper
      ..strokeWidth = 3.5
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(const Offset(110, 80), const Offset(110, 89), mark);
    canvas.drawCircle(const Offset(110, 95.5), 2.2, Paint()..color = paper);
  }

  // A padlock: here, but not for this account.
  void _lock(Canvas canvas) {
    canvas.drawArc(
      Rect.fromCircle(center: const Offset(80, 56), radius: 17),
      math.pi,
      math.pi,
      false,
      _line..strokeWidth = 5,
    );
    canvas.drawLine(const Offset(63, 56), const Offset(63, 62), _line);
    canvas.drawLine(const Offset(97, 56), const Offset(97, 62), _line);
    _line.strokeWidth = 2.5;
    final body = Path()..addRRect(_rr(54, 60, 52, 42, 10));
    _shape(canvas, body);
    canvas.drawCircle(const Offset(80, 77), 5, _inkFill);
    canvas.drawLine(
      const Offset(80, 80),
      const Offset(80, 90),
      _line..strokeWidth = 4,
    );
    _line.strokeWidth = 2.5;
  }

  // A clock, for the moment before the content.
  void _clock(Canvas canvas) {
    final face = Path()
      ..addOval(Rect.fromCircle(center: const Offset(80, 62), radius: 32));
    _shape(canvas, face);
    canvas.drawLine(const Offset(80, 62), const Offset(80, 44), _line);
    canvas.drawLine(const Offset(80, 62), const Offset(94, 70), _line);
    canvas.drawCircle(const Offset(80, 62), 3, _inkFill);
  }

  // A magnifier that found nothing - yet.
  void _magnifier(Canvas canvas) {
    canvas.drawLine(
      const Offset(96, 78),
      const Offset(116, 98),
      _line..strokeWidth = 8,
    );
    _line.strokeWidth = 2.5;
    final glass = Path()
      ..addOval(Rect.fromCircle(center: const Offset(76, 58), radius: 28));
    _shape(canvas, glass);
    canvas.drawArc(
      Rect.fromCircle(center: const Offset(76, 58), radius: 18),
      math.pi * 1.05,
      math.pi * 0.45,
      false,
      _line,
    );
  }

  // A medal with a star: done, and worth a moment.
  void _medal(Canvas canvas) {
    final ribbonL = Path()
      ..moveTo(66, 20)
      ..lineTo(78, 20)
      ..lineTo(88, 48)
      ..lineTo(76, 50)
      ..close();
    final ribbonR = Path()
      ..moveTo(94, 20)
      ..lineTo(82, 20)
      ..lineTo(72, 48)
      ..lineTo(84, 50)
      ..close();
    canvas.drawPath(ribbonL, _inkFill);
    canvas.drawPath(ribbonR, Paint()..color = accent);
    canvas.drawPath(ribbonR, _line);
    final disc = Path()
      ..addOval(Rect.fromCircle(center: const Offset(80, 74), radius: 28));
    _shape(canvas, disc);
    canvas.drawPath(_star(const Offset(80, 74), 15, 6.5), _inkFill);
  }

  Path _star(Offset c, double outer, double inner) {
    final p = Path();
    for (var i = 0; i < 10; i++) {
      final r = i.isEven ? outer : inner;
      final a = -math.pi / 2 + i * math.pi / 5;
      final pt = c + Offset(math.cos(a), math.sin(a)) * r;
      i == 0 ? p.moveTo(pt.dx, pt.dy) : p.lineTo(pt.dx, pt.dy);
    }
    return p..close();
  }

  // Two people: a grown-up and a child, side by side.
  void _people(Canvas canvas) {
    _shape(
      canvas,
      Path()
        ..addOval(Rect.fromCircle(center: const Offset(66, 46), radius: 13)),
    );
    _shape(
      canvas,
      Path()
        ..moveTo(42, 100)
        ..quadraticBezierTo(42, 66, 66, 66)
        ..quadraticBezierTo(90, 66, 90, 100)
        ..close(),
    );
    _shape(
      canvas,
      Path()
        ..addOval(Rect.fromCircle(center: const Offset(102, 62), radius: 10)),
    );
    _shape(
      canvas,
      Path()
        ..moveTo(84, 100)
        ..quadraticBezierTo(84, 76, 102, 76)
        ..quadraticBezierTo(120, 76, 120, 100)
        ..close(),
    );
  }

  // Two speech bubbles: a conversation waiting to start.
  void _bubbles(Canvas canvas) {
    final a = Path.combine(
      PathOperation.union,
      Path()..addRRect(_rr(38, 30, 62, 38, 14)),
      Path()
        ..moveTo(50, 64)
        ..lineTo(46, 80)
        ..lineTo(64, 66)
        ..close(),
    );
    _shape(canvas, a);
    final b = Path.combine(
      PathOperation.union,
      Path()..addRRect(_rr(70, 58, 54, 34, 14)),
      Path()
        ..moveTo(110, 90)
        ..lineTo(116, 102)
        ..lineTo(100, 92)
        ..close(),
    );
    canvas.drawPath(b, _inkFill);
    for (final x in [86.0, 97.0, 108.0]) {
      canvas.drawCircle(Offset(x, 75), 3, Paint()..color = paper);
    }
    for (final (y, end) in [(44.0, 86.0), (54.0, 74.0)]) {
      canvas.drawLine(Offset(50, y), Offset(end, y), _line..strokeWidth = 2);
    }
    _line.strokeWidth = 2.5;
  }

  @override
  bool shouldRepaint(_IllustrationPainter old) =>
      old.kind != kind ||
      old.bg != bg ||
      old.ink != ink ||
      old.paper != paper ||
      old.accent != accent ||
      old.sun != sun;
}
