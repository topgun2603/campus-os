import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';
import '../theme/cos_tokens.dart';
import 'buttons.dart';
import 'foundation.dart';
import 'motion.dart';

/// A student's moment: a course finished, a streak kept, a badge earned.
///
/// Short ([CosMobileMotion.celebrate]), skippable (a tap anywhere closes it),
/// and still under reduced motion - the medal and the words, no confetti.
/// Parents and teachers do not get these: their apps are calm (the brief's
/// third principle).
Future<void> showCelebration(
  BuildContext context, {
  required String title,
  String? message,
  IconData icon = Icons.emoji_events_rounded,
  String? actionLabel,
}) {
  final t = context.tokens;
  return showGeneralDialog<void>(
    context: context,
    barrierDismissible: true,
    barrierLabel: AppLocalizations.of(context).celebrateSkip,
    barrierColor: t.colorTextPrimary.withValues(alpha: 0.45),
    transitionDuration: context.reduceMotion ? Duration.zero : CosMotion.slow,
    pageBuilder: (context, _, _) => CelebrationView(
      title: title,
      message: message,
      icon: icon,
      actionLabel: actionLabel,
      onDone: () => Navigator.of(context).pop(),
    ),
  );
}

/// The celebration itself, as a widget, so the gallery and a golden can
/// draw it without a route.
class CelebrationView extends StatelessWidget {
  const CelebrationView({
    super.key,
    required this.title,
    required this.onDone,
    this.message,
    this.icon = Icons.emoji_events_rounded,
    this.actionLabel,
  });

  final String title;
  final String? message;
  final IconData icon;
  final String? actionLabel;
  final VoidCallback onDone;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: onDone,
      child: Stack(
        children: [
          if (!context.reduceMotion)
            const Positioned.fill(child: IgnorePointer(child: ConfettiBurst())),
          // Scrolls when large text makes the card taller than the screen.
          Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(CosMobileLayout.gutter * 1.5),
              child: Material(
                type: MaterialType.transparency,
                child: Container(
                  constraints: const BoxConstraints(maxWidth: 360),
                  padding: const EdgeInsets.all(CosMobileLayout.gutter + 4),
                  decoration: BoxDecoration(
                    color: t.colorSurfaceCard,
                    borderRadius: BorderRadius.circular(CosMobileRadius.sheet),
                    boxShadow: t.shadowRaised,
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      PopIn(child: _Medal(icon: icon)),
                      const SizedBox(height: CosSpace.loose),
                      Semantics(
                        liveRegion: true,
                        header: true,
                        child: Text(
                          title,
                          textAlign: TextAlign.center,
                          style: context.style(CosMobileType.headline),
                        ),
                      ),
                      if (message != null) ...[
                        const SizedBox(height: CosSpace.tight),
                        Text(
                          message!,
                          textAlign: TextAlign.center,
                          style: context.style(
                            CosMobileType.body,
                            t.colorTextMuted,
                          ),
                        ),
                      ],
                      const SizedBox(height: CosSpace.loose),
                      CosButton(
                        label: actionLabel ?? l.continueAction,
                        onPressed: onDone,
                        expand: true,
                      ),
                      const SizedBox(height: CosSpace.tight),
                      Text(
                        l.celebrateSkip,
                        textAlign: TextAlign.center,
                        style: context.style(
                          CosMobileType.caption,
                          t.colorTextFaint,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Medal extends StatelessWidget {
  const _Medal({required this.icon});

  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Container(
      width: 96,
      height: 96,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: t.colorAccentLime,
        border: Border.all(color: t.colorSurfaceInk, width: 3),
        boxShadow: t.shadowRaised,
      ),
      child: Icon(icon, size: 48, color: t.colorSurfaceInk),
    );
  }
}

/// A burst of confetti that falls once and is gone. Seeded, so it falls the
/// same way in a golden as on a phone.
class ConfettiBurst extends StatefulWidget {
  const ConfettiBurst({super.key, this.seed = 7, this.count = 70});

  final int seed;
  final int count;

  @override
  State<ConfettiBurst> createState() => _ConfettiBurstState();
}

class _ConfettiBurstState extends State<ConfettiBurst>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: CosMobileMotion.celebrate,
  )..forward();

  late final List<_Piece> _pieces = () {
    final r = math.Random(widget.seed);
    return List.generate(widget.count, (i) {
      final angle = -math.pi / 2 + (r.nextDouble() - 0.5) * math.pi * 0.9;
      final speed = 0.55 + r.nextDouble() * 0.6;
      return _Piece(
        vx: math.cos(angle) * speed,
        vy: math.sin(angle) * speed,
        spin: (r.nextDouble() - 0.5) * 12,
        size: 5 + r.nextDouble() * 6,
        colour: i % 7,
        round: r.nextBool(),
      );
    });
  }();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final palette = [
      t.colorAccentIndigo,
      t.colorAccentLime,
      t.moduleAcademicsInk,
      t.moduleExamsInk,
      t.moduleFinanceInk,
      t.moduleOperationsInk,
      t.colorSemanticSuccess,
    ];
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) =>
          CustomPaint(painter: _ConfettiPainter(_pieces, _c.value, palette)),
    );
  }
}

class _Piece {
  const _Piece({
    required this.vx,
    required this.vy,
    required this.spin,
    required this.size,
    required this.colour,
    required this.round,
  });

  final double vx;
  final double vy;
  final double spin;
  final double size;
  final int colour;
  final bool round;
}

class _ConfettiPainter extends CustomPainter {
  _ConfettiPainter(this.pieces, this.t, this.palette);

  final List<_Piece> pieces;
  final double t;
  final List<Color> palette;

  @override
  void paint(Canvas canvas, Size size) {
    if (t <= 0 || t >= 1) return;
    final origin = Offset(size.width / 2, size.height * 0.42);
    final scale = size.shortestSide;
    final fade = t < 0.7 ? 1.0 : (1 - (t - 0.7) / 0.3);
    for (final p in pieces) {
      final x = origin.dx + p.vx * scale * t;
      final y = origin.dy + p.vy * scale * t + 1.1 * scale * t * t;
      final paint = Paint()
        ..color = palette[p.colour].withValues(alpha: fade.clamp(0, 1));
      canvas.save();
      canvas.translate(x, y);
      canvas.rotate(p.spin * t);
      if (p.round) {
        canvas.drawCircle(Offset.zero, p.size / 2.4, paint);
      } else {
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromCenter(
              center: Offset.zero,
              width: p.size,
              height: p.size * 0.5,
            ),
            const Radius.circular(1.5),
          ),
          paint,
        );
      }
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_ConfettiPainter old) => old.t != t;
}

/// A badge a student has earned - or not yet, drawn quieter with a lock.
class AchievementBadge extends StatelessWidget {
  const AchievementBadge({
    super.key,
    required this.label,
    required this.icon,
    this.earned = true,
    this.hue = CosHue.exams,
  });

  final String label;
  final IconData icon;
  final bool earned;
  final CosHue hue;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final bg = earned ? hue.bg(t) : t.pillSkippedBg;
    final ink = earned ? hue.ink(t) : t.colorTextDisabled;
    return Semantics(
      label: '$label, ${earned ? l.badgeEarned : l.badgeLocked}',
      excludeSemantics: true,
      child: SizedBox(
        width: 84,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                Container(
                  width: 64,
                  height: 64,
                  decoration: BoxDecoration(
                    color: bg,
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: earned ? ink : t.colorBorderStrong,
                      width: 2.5,
                    ),
                  ),
                  child: Icon(icon, size: 30, color: ink),
                ),
                if (!earned)
                  PositionedDirectional(
                    end: -2,
                    bottom: -2,
                    child: Container(
                      padding: const EdgeInsets.all(3),
                      decoration: BoxDecoration(
                        color: t.colorSurfaceCard,
                        shape: BoxShape.circle,
                        border: Border.all(color: t.colorBorderHairline),
                      ),
                      child: Icon(
                        Icons.lock_rounded,
                        size: 14,
                        color: t.colorTextMuted,
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              label,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              textAlign: TextAlign.center,
              style: CosMobileType.caption.copyWith(
                color: earned ? t.colorTextPrimary : t.colorTextMuted,
                fontWeight: CosWeight.semibold,
                height: 1.25,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Days in a row of learning, for a student - the warmth of a flame and a
/// number that counts up.
class StreakCounter extends StatelessWidget {
  const StreakCounter({super.key, required this.days});

  final int days;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Semantics(
      label: l.streakDays(days),
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsetsDirectional.fromSTEB(10, 6, 14, 6),
        decoration: BoxDecoration(
          color: t.moduleFinanceBg,
          borderRadius: BorderRadius.circular(CosRadius.pill),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            PopIn(
              child: Icon(
                Icons.local_fire_department_rounded,
                size: 22,
                color: t.moduleFinanceInk,
              ),
            ),
            const SizedBox(width: 4),
            Flexible(
              child: Text(
                l.streakDays(days),
                style: CosMobileType.label.copyWith(
                  color: t.moduleFinanceInk,
                  fontFeatures: tabularFigures,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
