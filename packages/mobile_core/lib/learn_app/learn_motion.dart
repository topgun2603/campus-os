import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/cos_tokens.dart';
import '../theme/learn_style.dart';
import '../ui/kit.dart';

/// The learning app's own motion (S3-MOB-20), on top of the kit's
/// (lib/src/ui/motion.dart: Pressable, Appear, AnimatedFill, AnimatedCount,
/// PopIn, Swap). The kit's rules hold here too:
///
/// * everything reads `context.reduceMotion` and, when the phone asked for
///   less motion, draws its final state at once and schedules no frame;
/// * nothing loops forever - the welcome scene floats for a few breaths and
///   comes to rest, so a budget phone is not drawing a picture nobody is
///   watching, and a test can `pumpAndSettle`;
/// * what moves is painted, not rebuilt: a [CustomPainter] repaints from its
///   animation, or a [Transform] wraps a child built once.

/// How the welcome scene breathes: one slow rise and fall, a few times.
abstract final class LearnFloat {
  static const Duration cycle = Duration(milliseconds: 2800);
  static const int cycles = 3;
  static const Duration total = Duration(
    milliseconds: 2800 * LearnFloat.cycles,
  );

  /// Where a floating thing is at [t] (0 to 1 over [total]), from -1 to 1:
  /// a sine, eased in over the first tenth and out over the last fifth, so it
  /// starts and ends exactly at rest. [phase] staggers one item from another.
  static double at(double t, {double phase = 0}) {
    final envelope = t < 0.1
        ? t / 0.1
        : t > 0.8
        ? (1 - t) / 0.2
        : 1.0;
    return envelope * math.sin(2 * math.pi * cycles * t + phase);
  }
}

/// A one-shot controller that starts itself when first built, or jumps to its
/// end under reduced motion. The base of the learning app's entrances.
mixin LearnOneShot<T extends StatefulWidget> on State<T>, TickerProvider {
  late final AnimationController motion = AnimationController(
    vsync: this,
    duration: oneShotDuration,
  );
  bool _started = false;

  Duration get oneShotDuration;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    if (context.reduceMotion) {
      motion.value = 1;
    } else {
      motion.forward();
    }
  }

  @override
  void dispose() {
    motion.dispose();
    super.dispose();
  }
}

/// Rises from below and fades in over [animation]'s [interval]: the welcome
/// sheet arriving. The child is built once and only moved.
class RiseIn extends StatelessWidget {
  const RiseIn({
    super.key,
    required this.animation,
    required this.child,
    this.interval = const Interval(0, 1),
    this.distance = 56,
  });

  final Animation<double> animation;
  final Interval interval;
  final double distance;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = CurvedAnimation(
      parent: animation,
      curve: Interval(interval.begin, interval.end, curve: Curves.easeOutCubic),
    );
    return AnimatedBuilder(
      animation: t,
      builder: (context, child) => Opacity(
        opacity: t.value.clamp(0.0, 1.0),
        child: Transform.translate(
          offset: Offset(0, (1 - t.value) * distance),
          child: child,
        ),
      ),
      child: child,
    );
  }
}

/// Grows gently in over [animation]'s [interval], with a little overshoot:
/// the welcome scene landing.
class GrowIn extends StatelessWidget {
  const GrowIn({
    super.key,
    required this.animation,
    required this.child,
    this.interval = const Interval(0, 1),
  });

  final Animation<double> animation;
  final Interval interval;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = CurvedAnimation(
      parent: animation,
      curve: Interval(interval.begin, interval.end, curve: Curves.easeOutBack),
    );
    final fade = CurvedAnimation(
      parent: animation,
      curve: Interval(interval.begin, interval.end, curve: Curves.easeOut),
    );
    return AnimatedBuilder(
      animation: t,
      builder: (context, child) => Opacity(
        opacity: fade.value.clamp(0.0, 1.0),
        child: Transform.scale(scale: 0.86 + 0.14 * t.value, child: child),
      ),
      child: child,
    );
  }
}

/// Breathes [times] times - a slight swell and back - after [delay], to say
/// "this is the button". Then it is still, at exactly its own size.
class Pulse extends StatefulWidget {
  const Pulse({
    super.key,
    required this.child,
    this.delay = Duration.zero,
    this.times = 2,
    this.amount = 0.035,
  });

  final Widget child;
  final Duration delay;
  final int times;
  final double amount;

  static const Duration beat = Duration(milliseconds: 900);

  @override
  State<Pulse> createState() => _PulseState();
}

class _PulseState extends State<Pulse>
    with SingleTickerProviderStateMixin, LearnOneShot<Pulse> {
  @override
  Duration get oneShotDuration => widget.delay + Pulse.beat * widget.times;

  @override
  Widget build(BuildContext context) {
    final total = oneShotDuration.inMicroseconds;
    final start = total == 0 ? 0.0 : widget.delay.inMicroseconds / total;
    return AnimatedBuilder(
      animation: motion,
      builder: (context, child) {
        final v = motion.value;
        var scale = 1.0;
        if (v > start && v < 1) {
          final local = (v - start) / (1 - start) * widget.times;
          // Half a sine per beat: up and back, never below its own size.
          scale = 1 + widget.amount * math.sin(math.pi * (local % 1));
        }
        return Transform.scale(scale: scale, child: child);
      },
      child: widget.child,
    );
  }
}

/// A burst of green, yellow and white confetti from the top of the screen,
/// once, then [onDone]. For the learner's moments: their first sign-in, and
/// a course finished. Under reduced motion there is no burst; [onDone] still
/// runs, after the frame, so whoever asked for it can stop asking.
class LearnConfetti extends StatefulWidget {
  const LearnConfetti({
    super.key,
    this.onDone,
    this.seed = 11,
    this.count = 56,
  });

  final VoidCallback? onDone;
  final int seed;
  final int count;

  @override
  State<LearnConfetti> createState() => _LearnConfettiState();
}

class _LearnConfettiState extends State<LearnConfetti>
    with SingleTickerProviderStateMixin, LearnOneShot<LearnConfetti> {
  @override
  Duration get oneShotDuration => CosMobileMotion.celebrate;

  late final List<_Bit> _bits = () {
    final r = math.Random(widget.seed);
    return List.generate(widget.count, (i) {
      // Two fountains, from the top corners, falling towards the middle.
      final left = i.isEven;
      final angle =
          (left ? 0.35 : math.pi - 0.35) + (r.nextDouble() - 0.5) * 0.9;
      final speed = 0.55 + r.nextDouble() * 0.55;
      return _Bit(
        left: left,
        vx: math.cos(angle) * speed,
        vy: -math.sin(angle) * speed * 0.35,
        spin: (r.nextDouble() - 0.5) * 14,
        size: 6 + r.nextDouble() * 6,
        colour: i % 5,
        shape: i % 3,
      );
    });
  }();

  @override
  void initState() {
    super.initState();
    // After the frame: under reduced motion the controller completes while
    // this is being built, and onDone usually changes its parent.
    motion.addStatusListener((s) {
      if (s != AnimationStatus.completed) return;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) widget.onDone?.call();
      });
    });
  }

  @override
  Widget build(BuildContext context) {
    if (context.reduceMotion) return const SizedBox.shrink();
    final look = LearnStyle.of(context).look;
    final palette = [
      look.cta,
      context.tokens.colorAccentIndigo,
      look.cover3From,
      Colors.white,
      look.cover0From,
    ];
    return IgnorePointer(
      child: ExcludeSemantics(
        child: RepaintBoundary(
          child: CustomPaint(
            key: const Key('learn-confetti'),
            size: Size.infinite,
            painter: _ConfettiPainter(_bits, motion, palette),
          ),
        ),
      ),
    );
  }
}

class _Bit {
  const _Bit({
    required this.left,
    required this.vx,
    required this.vy,
    required this.spin,
    required this.size,
    required this.colour,
    required this.shape,
  });

  final bool left;
  final double vx;
  final double vy;
  final double spin;
  final double size;
  final int colour;
  final int shape;
}

class _ConfettiPainter extends CustomPainter {
  _ConfettiPainter(this.bits, this.t, this.palette) : super(repaint: t);

  final List<_Bit> bits;
  final Animation<double> t;
  final List<Color> palette;

  @override
  void paint(Canvas canvas, Size size) {
    final v = t.value;
    if (v <= 0 || v >= 1) return;
    final w = size.width;
    final fade = v < 0.75 ? 1.0 : (1 - (v - 0.75) / 0.25);
    final paint = Paint();
    for (final b in bits) {
      final x = (b.left ? 0.0 : w) + b.vx * w * v;
      final y = -12 + b.vy * w * v + 1.25 * size.height * v * v;
      paint.color = palette[b.colour].withValues(alpha: fade.clamp(0.0, 1.0));
      canvas.save();
      canvas.translate(x, y);
      canvas.rotate(b.spin * v);
      switch (b.shape) {
        case 0:
          canvas.drawCircle(Offset.zero, b.size / 2.6, paint);
        case 1:
          canvas.drawRRect(
            RRect.fromRectAndRadius(
              Rect.fromCenter(
                center: Offset.zero,
                width: b.size,
                height: b.size * 0.45,
              ),
              const Radius.circular(1.5),
            ),
            paint,
          );
        default:
          // A small leaf: two arcs.
          final leaf = Path()
            ..moveTo(-b.size / 2, 0)
            ..quadraticBezierTo(0, -b.size / 2, b.size / 2, 0)
            ..quadraticBezierTo(0, b.size / 2, -b.size / 2, 0)
            ..close();
          canvas.drawPath(leaf, paint);
      }
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_ConfettiPainter old) =>
      old.bits != bits || old.palette != palette;
}
