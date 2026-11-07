import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';
import '../theme/cos_tokens.dart';
import 'foundation.dart';
import 'motion.dart';

/// Charts that explain rather than decorate.
///
/// Small, single-series and drawn with CustomPainter - no charting package,
/// because a parent's phone needs a ring and a line, not a library, and every
/// colour here has to come from the tokens. The rules, from the design
/// system and the dataviz method it follows:
///
/// * one series per chart, in the accent or in a tone that means something;
/// * thin marks: 2px lines, rounded ends, a recessive track;
/// * text in text colours, never in the series colour;
/// * status (present, absent) is never colour alone - it has an icon too;
/// * every chart carries a sentence for TalkBack, because a screen reader
///   cannot see a slope. The caller writes it; the chart only draws.

/// A ring that fills to [value] (0-1): a course's progress, a term's fees.
class ProgressRing extends StatelessWidget {
  const ProgressRing({
    super.key,
    required this.value,
    this.size = 64,
    this.stroke,
    this.tone = CosTone.accent,
    this.center,
    this.semanticLabel,
    this.onInk = false,
  });

  final double value;
  final double size;
  final double? stroke;
  final CosTone tone;

  /// What sits in the hole - a percentage, an icon. Defaults to the percent.
  final Widget? center;
  final String? semanticLabel;
  final bool onInk;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final percent = (value.clamp(0.0, 1.0) * 100).round();
    final width = stroke ?? math.max(4.0, size / 10);
    final arc = onInk ? t.colorAccentLime : tone.mark(t);
    final track = onInk ? t.colorBorderOnInk : t.colorBorderHairline;
    return Semantics(
      label: semanticLabel ?? l.percentValue(percent),
      excludeSemantics: true,
      child: SizedBox.square(
        dimension: size,
        child: AnimatedFill(
          value: value,
          builder: (context, v) => CustomPaint(
            painter: _RingPainter(v, arc, track, width),
            child: Center(
              child:
                  center ??
                  Text(
                    '$percent%',
                    textScaler: TextScaler.noScaling,
                    style: CosMobileType.label.copyWith(
                      color: onInk ? t.colorTextOnInk : t.colorTextPrimary,
                      fontSize: math.max(11, size * 0.22),
                      fontWeight: CosWeight.black,
                      fontFeatures: tabularFigures,
                    ),
                  ),
            ),
          ),
        ),
      ),
    );
  }
}

class _RingPainter extends CustomPainter {
  _RingPainter(this.value, this.arc, this.track, this.stroke);

  final double value;
  final Color arc;
  final Color track;
  final double stroke;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final r = rect.deflate(stroke / 2);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(r, 0, math.pi * 2, false, paint..color = track);
    if (value <= 0) return;
    canvas.drawArc(
      r,
      -math.pi / 2,
      math.pi * 2 * value,
      false,
      paint..color = arc,
    );
  }

  @override
  bool shouldRepaint(_RingPainter old) =>
      old.value != value ||
      old.arc != arc ||
      old.track != track ||
      old.stroke != stroke;
}

/// A rounded bar that fills to [value] (0-1).
class ProgressBar extends StatelessWidget {
  const ProgressBar({
    super.key,
    required this.value,
    this.tone = CosTone.accent,
    this.height = 8,
    this.semanticLabel,
    this.onInk = false,
  });

  final double value;
  final CosTone tone;
  final double height;
  final String? semanticLabel;
  final bool onInk;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final percent = (value.clamp(0.0, 1.0) * 100).round();
    final fill = onInk ? t.colorAccentLime : tone.mark(t);
    final track = onInk ? t.colorBorderOnInk : t.colorBorderHairline;
    return Semantics(
      label: semanticLabel ?? l.percentValue(percent),
      excludeSemantics: true,
      child: AnimatedFill(
        value: value,
        builder: (context, v) => Container(
          height: height,
          decoration: BoxDecoration(
            color: track,
            borderRadius: BorderRadius.circular(height),
          ),
          alignment: AlignmentDirectional.centerStart,
          child: FractionallySizedBox(
            widthFactor: v,
            child: Container(
              decoration: BoxDecoration(
                color: fill,
                borderRadius: BorderRadius.circular(height),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A trend in a line: the last few weeks of something, with today's point
/// marked. No axes - a sparkline says "rising" or "falling", and the sentence
/// beside it says how much.
class Sparkline extends StatelessWidget {
  const Sparkline({
    super.key,
    required this.values,
    required this.semanticLabel,
    this.tone = CosTone.accent,
    this.height = 48,
    this.target,
    this.fill = true,
    this.minSpan,
  });

  /// The [minSpan] for a trend of percentages: a line from 79% to 78% is
  /// level, not a slide down the card.
  static const double percentSpan = 20;

  final List<double> values;
  final String semanticLabel;
  final CosTone tone;
  final double height;

  /// The least range, in the values' own units, the height stands for.
  /// Without it the line fills the height whatever the change, and a one
  /// point dip draws as a fall (seen on the phone, S3-MOB-18).
  final double? minSpan;

  /// A dashed line for a goal or an average, in the same units as [values].
  final double? target;
  final bool fill;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Semantics(
      label: semanticLabel,
      excludeSemantics: true,
      child: SizedBox(
        height: height,
        width: double.infinity,
        child: AnimatedFill(
          value: 1,
          builder: (context, reveal) => CustomPaint(
            painter: _SparkPainter(
              values: values,
              line: tone.mark(t),
              halo: t.colorSurfaceCard,
              guide: t.colorBorderStrong,
              target: target,
              fill: fill,
              reveal: reveal,
              minSpan: minSpan,
            ),
          ),
        ),
      ),
    );
  }
}

class _SparkPainter extends CustomPainter {
  _SparkPainter({
    required this.values,
    required this.line,
    required this.halo,
    required this.guide,
    required this.target,
    required this.fill,
    required this.reveal,
    this.minSpan,
  });

  final double? minSpan;
  final List<double> values;
  final Color line;
  final Color halo;
  final Color guide;
  final double? target;
  final bool fill;
  final double reveal;

  @override
  void paint(Canvas canvas, Size size) {
    if (values.length < 2) return;
    final all = [...values, ?target];
    var lo = all.reduce(math.min);
    var hi = all.reduce(math.max);
    final span = math.max(minSpan ?? 0, 1e-9);
    if (hi - lo < span) {
      final mid = (hi + lo) / 2;
      final half = math.max(span / 2, 1);
      hi = mid + half;
      lo = mid - half;
    }
    const pad = 5.0;
    final h = size.height - pad * 2;
    final w = size.width - pad * 2;
    Offset at(int i) => Offset(
      pad + w * i / (values.length - 1),
      pad + h * (1 - (values[i] - lo) / (hi - lo)),
    );
    final points = [for (var i = 0; i < values.length; i++) at(i)];

    // A gently curved line through the points (a cardinal spline kept low so
    // it never overshoots into a value that was not there).
    final path = Path()..moveTo(points.first.dx, points.first.dy);
    for (var i = 0; i < points.length - 1; i++) {
      final p0 = i == 0 ? points[i] : points[i - 1];
      final p1 = points[i];
      final p2 = points[i + 1];
      final p3 = i + 2 < points.length ? points[i + 2] : p2;
      const k = 0.16;
      final c1 = p1 + (p2 - p0) * k;
      final c2 = p2 - (p3 - p1) * k;
      path.cubicTo(c1.dx, c1.dy, c2.dx, c2.dy, p2.dx, p2.dy);
    }

    canvas.save();
    canvas.clipRect(Rect.fromLTWH(0, 0, size.width * reveal, size.height));

    if (target != null) {
      final y = pad + h * (1 - (target! - lo) / (hi - lo));
      final dash = Paint()
        ..color = guide
        ..strokeWidth = 1;
      for (var x = 0.0; x < size.width; x += 6) {
        canvas.drawLine(Offset(x, y), Offset(x + 3, y), dash);
      }
    }

    if (fill) {
      final area = Path.from(path)
        ..lineTo(points.last.dx, size.height)
        ..lineTo(points.first.dx, size.height)
        ..close();
      canvas.drawPath(
        area,
        Paint()
          ..shader = LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [line.withValues(alpha: 0.18), line.withValues(alpha: 0)],
          ).createShader(Offset.zero & size),
      );
    }
    canvas.drawPath(
      path,
      Paint()
        ..color = line
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round,
    );
    canvas.restore();

    if (reveal >= 1) {
      final last = points.last;
      canvas.drawCircle(last, 5.5, Paint()..color = halo);
      canvas.drawCircle(last, 4, Paint()..color = line);
    }
  }

  @override
  bool shouldRepaint(_SparkPainter old) =>
      old.reveal != reveal ||
      old.line != line ||
      old.target != target ||
      old.minSpan != minSpan ||
      !identical(old.values, values);
}

/// One bar per day or week, labelled underneath, the latest in full colour
/// and the rest quieter - "this week against the ones before".
class MiniBarChart extends StatelessWidget {
  const MiniBarChart({
    super.key,
    required this.values,
    required this.labels,
    required this.semanticLabel,
    this.tone = CosTone.accent,
    this.height = 72,
    this.highlight,
    this.target,
  });

  final List<double> values;
  final List<String> labels;
  final String semanticLabel;
  final CosTone tone;
  final double height;

  /// Which bar is "now"; the last if not given.
  final int? highlight;

  /// A dashed line for the class average or a goal.
  final double? target;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final now = highlight ?? values.length - 1;
    final top = [...values, ?target].fold<double>(0, math.max);
    return Semantics(
      label: semanticLabel,
      excludeSemantics: true,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox(
            height: height,
            child: AnimatedFill(
              value: 1,
              builder: (context, grow) => CustomPaint(
                size: Size.infinite,
                painter: _BarsPainter(
                  values: values,
                  max: top <= 0 ? 1 : top,
                  now: now,
                  strong: tone.mark(t),
                  quiet: tone.bg(t),
                  guide: t.colorBorderStrong,
                  target: target,
                  grow: grow,
                ),
              ),
            ),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              for (var i = 0; i < labels.length; i++)
                Expanded(
                  child: Text(
                    labels[i],
                    textAlign: TextAlign.center,
                    maxLines: 1,
                    overflow: TextOverflow.clip,
                    style: CosMobileType.caption.copyWith(
                      color: i == now ? t.colorTextPrimary : t.colorTextMuted,
                      fontWeight: i == now ? CosWeight.bold : CosWeight.medium,
                      fontSize: 12,
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _BarsPainter extends CustomPainter {
  _BarsPainter({
    required this.values,
    required this.max,
    required this.now,
    required this.strong,
    required this.quiet,
    required this.guide,
    required this.target,
    required this.grow,
  });

  final List<double> values;
  final double max;
  final int now;
  final Color strong;
  final Color quiet;
  final Color guide;
  final double? target;
  final double grow;

  @override
  void paint(Canvas canvas, Size size) {
    if (values.isEmpty) return;
    final slot = size.width / values.length;
    final barW = math.min(22.0, slot * 0.56);
    for (var i = 0; i < values.length; i++) {
      final h = math.max(4.0, size.height * (values[i] / max) * grow);
      final x = slot * i + (slot - barW) / 2;
      final rect = RRect.fromRectAndCorners(
        Rect.fromLTWH(x, size.height - h, barW, h),
        topLeft: const Radius.circular(4),
        topRight: const Radius.circular(4),
        bottomLeft: const Radius.circular(2),
        bottomRight: const Radius.circular(2),
      );
      canvas.drawRRect(rect, Paint()..color = i == now ? strong : quiet);
    }
    if (target != null) {
      final y = size.height * (1 - target! / max);
      final dash = Paint()
        ..color = guide
        ..strokeWidth = 1;
      for (var x = 0.0; x < size.width; x += 6) {
        canvas.drawLine(Offset(x, y), Offset(x + 3, y), dash);
      }
    }
  }

  @override
  bool shouldRepaint(_BarsPainter old) =>
      old.grow != grow ||
      old.strong != strong ||
      !identical(old.values, values) ||
      old.target != target;
}

/// A day at school, as a week strip shows it.
enum DayMark { present, absent, late, holiday, upcoming }

/// Five or six days in a row, each a disc with an icon - "present every day
/// this week" at a glance, and never colour alone.
class WeekStrip extends StatelessWidget {
  const WeekStrip({
    super.key,
    required this.days,
    required this.labels,
    this.today,
  });

  final List<DayMark> days;

  /// Short day names - from intl, so Hindi gets its own.
  final List<String> labels;
  final int? today;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Row(
      children: [
        for (var i = 0; i < days.length; i++)
          Expanded(
            child: Semantics(
              label: '${labels[i]}: ${_word(l, days[i])}',
              excludeSemantics: true,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _disc(t, days[i]),
                  const SizedBox(height: 6),
                  Text(
                    labels[i],
                    maxLines: 1,
                    overflow: TextOverflow.clip,
                    style: CosMobileType.caption.copyWith(
                      fontSize: 12,
                      color: i == today ? t.colorTextPrimary : t.colorTextMuted,
                      fontWeight: i == today
                          ? CosWeight.bold
                          : CosWeight.medium,
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }

  static String _word(AppLocalizations l, DayMark d) => switch (d) {
    DayMark.present => l.dayPresent,
    DayMark.absent => l.dayAbsent,
    DayMark.late => l.dayLate,
    DayMark.holiday => l.dayHoliday,
    DayMark.upcoming => l.dayUpcoming,
  };

  Widget _disc(CosTokens t, DayMark d) {
    final (bg, ink, icon, border) = switch (d) {
      DayMark.present => (
        t.colorSemanticSuccess,
        t.colorTextOnAccent,
        Icons.check_rounded,
        null,
      ),
      DayMark.absent => (
        t.pillHighRiskBg,
        t.pillHighRiskInk,
        Icons.close_rounded,
        null,
      ),
      DayMark.late => (
        t.pillPendingBg,
        t.pillPendingInk,
        Icons.schedule_rounded,
        null,
      ),
      DayMark.holiday => (
        t.pillSkippedBg,
        t.pillSkippedInk,
        Icons.remove_rounded,
        null,
      ),
      DayMark.upcoming => (
        t.colorSurfaceCard,
        t.colorTextDisabled,
        null,
        t.colorBorderStrong,
      ),
    };
    return Container(
      width: 32,
      height: 32,
      decoration: BoxDecoration(
        color: bg,
        shape: BoxShape.circle,
        border: border == null ? null : Border.all(color: border, width: 1.5),
      ),
      child: icon == null ? null : Icon(icon, size: 18, color: ink),
    );
  }
}

/// Parts of a whole in one bar: paid and due, present and absent. Two to
/// four segments, each with its own tone, separated by a hairline gap.
class SegmentBar extends StatelessWidget {
  const SegmentBar({
    super.key,
    required this.segments,
    required this.semanticLabel,
    this.height = 10,
  });

  final List<({double value, CosTone tone})> segments;
  final String semanticLabel;
  final double height;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final total = this.segments.fold<double>(0, (s, e) => s + e.value);
    // A part worth nothing is not drawn: "0 absent, 0 late" were two slivers
    // and two gaps at the end of a full green bar (seen on the phone,
    // S3-MOB-18). With nothing at all, the parts share the bar evenly.
    final segments = total <= 0
        ? this.segments
        : [
            for (final s in this.segments)
              if (s.value > 0) s,
          ];
    return Semantics(
      label: semanticLabel,
      excludeSemantics: true,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(height),
        child: SizedBox(
          height: height,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (var i = 0; i < segments.length; i++) ...[
                if (i > 0) const SizedBox(width: 2),
                Expanded(
                  flex: total <= 0
                      ? 1
                      : math.max(1, (segments[i].value / total * 1000).round()),
                  child: ColoredBox(color: segments[i].tone.mark(t)),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
