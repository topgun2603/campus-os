import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/ais_tokens.dart';
import '../theme/learn_style.dart';
import '../ui/kit.dart';
import 'learn_motion.dart';

/// The learning app's own pieces (S3-MOB-20): a hero gradient, a cover for
/// every course, a progress bar, a pill chip, a tag and a drawn scene.
/// Everything takes its colours and corners from [LearnStyle], which is the
/// brand's tokens, so nothing here is a school component with a new coat of
/// paint.

/// The green gradient behind a welcome, a sign-in and a "continue" card.
BoxDecoration learnHero(BuildContext context, {BorderRadius? radius}) {
  final look = LearnStyle.of(context).look;
  return BoxDecoration(
    borderRadius: radius,
    gradient: LinearGradient(
      begin: Alignment.topLeft,
      end: Alignment.bottomRight,
      colors: [look.heroFrom, look.heroTo],
    ),
  );
}

/// A picture, the words, and something at the end - side by side while the
/// words have room, and the picture above them when they would not
/// (S4-MOB-01).
///
/// A row of a fixed cover, a fixed button and the words between leaves the
/// words what is over. On a 320 dp phone at 200% text that is a few letters
/// a line, and a course title breaks inside its words ("Motio / n an…"). So
/// when the words would get fewer than [minEms] of the scaled body size, the
/// row stacks: [leading] and [trailing] share the top line, the words take
/// the whole width below.
///
/// [reserve] is how wide [leading], [trailing] and the gaps between them are
/// together, which the caller knows: they are fixed sizes.
class LearnFlexRow extends StatelessWidget {
  const LearnFlexRow({
    super.key,
    required this.body,
    required this.reserve,
    this.leading,
    this.trailing,
    this.gap = AisSpace.base,
    this.trailingGap = AisSpace.tight,
    this.minEms = 7,
    this.crossAxisAlignment = CrossAxisAlignment.center,
    this.width,
  });

  final Widget? leading;
  final Widget body;
  final Widget? trailing;
  final double reserve;

  /// After [leading], and under the top line once stacked.
  final double gap;

  /// Before [trailing], side by side.
  final double trailingGap;
  final double minEms;
  final CrossAxisAlignment crossAxisAlignment;

  /// Whether, [width] wide, the words would be squeezed: what [reserve]
  /// leaves is under [minEms] of 16 sp at the phone's text size.
  static bool stacks(
    BuildContext context,
    double width, {
    required double reserve,
    double minEms = 7,
  }) => width - reserve < minEms * MediaQuery.textScalerOf(context).scale(16);

  /// How wide the row is, when the caller knows it - under a parent that
  /// measures its child's intrinsic height (a SliverFillRemaining), where a
  /// LayoutBuilder cannot answer. Otherwise it is measured.
  final double? width;

  @override
  Widget build(BuildContext context) {
    if (width case final known?) return _laidOut(context, known);
    return LayoutBuilder(
      builder: (context, box) => _laidOut(context, box.maxWidth),
    );
  }

  Widget _laidOut(BuildContext context, double width) {
    if (!stacks(context, width, reserve: reserve, minEms: minEms)) {
      return Row(
        crossAxisAlignment: crossAxisAlignment,
        children: [
          if (leading != null) ...[leading!, SizedBox(width: gap)],
          Expanded(child: body),
          if (trailing != null) ...[SizedBox(width: trailingGap), trailing!],
        ],
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (leading != null || trailing != null)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [?leading, const Spacer(), ?trailing],
          ),
        if (leading != null || trailing != null) SizedBox(height: gap),
        body,
      ],
    );
  }
}

/// A sum of money at a display size: one line, always. Where the line is too
/// short (320 dp, 200% text) it shrinks to fit rather than break - "₹588." on
/// one line and "82" on the next reads as two amounts (S4-MOB-01).
class LearnAmount extends StatelessWidget {
  const LearnAmount(this.text, {super.key, required this.style});

  final String text;
  final TextStyle style;

  @override
  Widget build(BuildContext context) => FittedBox(
    fit: BoxFit.scaleDown,
    alignment: AlignmentDirectional.centerStart,
    child: Text(text, maxLines: 1, softWrap: false, style: style),
  );
}

/// The corner of a pill that holds text, [half] its one-line height: round
/// at the ends while it is one line, a rounded box once large text wraps it
/// (a 999 radius on two lines draws a circle).
BorderRadius learnPillRadius(BuildContext context, double half) =>
    BorderRadius.circular(MediaQuery.textScalerOf(context).scale(half));

/// Concentric rings and dots on a hero, like the references' soft circles.
class HeroRings extends StatelessWidget {
  const HeroRings({super.key, this.child});

  final Widget? child;

  @override
  Widget build(BuildContext context) => CustomPaint(
    painter: _RingsPainter(
      Colors.white.withValues(alpha: 0.07),
      LearnStyle.of(context).look.cta.withValues(alpha: 0.16),
    ),
    child: child,
  );
}

class _RingsPainter extends CustomPainter {
  _RingsPainter(this.colour, this.warm);

  final Color colour;
  final Color warm;

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = colour
      ..style = PaintingStyle.fill;
    final c = Offset(size.width * 0.82, size.height * 0.18);
    for (var i = 4; i >= 1; i--) {
      canvas.drawCircle(c, size.shortestSide * 0.16 * i, p);
    }
    canvas.drawCircle(
      Offset(size.width * 0.05, size.height * 0.62),
      size.shortestSide * 0.12,
      p,
    );
    // A low, warm glow: the sun the scene's leaves are turned towards.
    canvas.drawCircle(
      Offset(size.width * 0.12, size.height * 0.08),
      size.shortestSide * 0.1,
      Paint()..color = warm,
    );
  }

  @override
  bool shouldRepaint(_RingsPainter old) =>
      old.colour != colour || old.warm != warm;
}

/// A subject's icon, by what its name says; a book when it says nothing.
IconData subjectIcon(String? name) {
  final n = (name ?? '').toLowerCase();
  bool has(List<String> words) => words.any(n.contains);
  if (has(['math', 'கணித', 'गणित'])) return Icons.calculate_rounded;
  if (has(['science', 'physics', 'chem', 'அறிவியல்', 'विज्ञान'])) {
    return Icons.science_rounded;
  }
  if (has(['bio', 'evs', 'nature'])) return Icons.eco_rounded;
  if (has(['social', 'history', 'geo', 'civic', 'சமூக', 'सामाजिक'])) {
    return Icons.public_rounded;
  }
  if (has(['comput', 'code', 'it'])) return Icons.computer_rounded;
  if (has(['english', 'hindi', 'tamil', 'language', 'தமிழ்', 'हिन्दी'])) {
    return Icons.translate_rounded;
  }
  if (has(['art', 'draw', 'music', 'dance'])) return Icons.palette_rounded;
  return Icons.auto_stories_rounded;
}

/// A course's face, with no photograph: a gradient from the cover palette
/// (stable per subject), soft circles, a grid of dots, and the subject's icon
/// on a frosted disc.
class LearnCover extends StatelessWidget {
  const LearnCover({
    super.key,
    required this.seed,
    this.icon,
    this.width,
    this.height,
    this.radius,
    this.iconSize = 44,
    this.borderRadius,
  });

  /// What picks the colours: the subject, so a subject always looks the same.
  final String seed;
  final IconData? icon;
  final double? width;
  final double? height;
  final double? radius;
  final double iconSize;

  /// Instead of [radius], for a cover rounded on some corners only.
  final BorderRadius? borderRadius;

  @override
  Widget build(BuildContext context) {
    final style = LearnStyle.of(context);
    final (from, to) = style.cover(seed);
    return Container(
      width: width,
      height: height,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        borderRadius:
            borderRadius ?? BorderRadius.circular(radius ?? style.shape.cover),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [from, to],
        ),
      ),
      child: Stack(
        fit: StackFit.expand,
        children: [
          CustomPaint(
            painter: _CoverPainter(Colors.white.withValues(alpha: 0.14)),
          ),
          Center(
            child: Container(
              padding: EdgeInsets.all(iconSize * 0.28),
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: Colors.white.withValues(alpha: 0.18),
              ),
              child: Icon(
                icon ?? subjectIcon(seed),
                size: iconSize,
                color: Colors.white,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CoverPainter extends CustomPainter {
  _CoverPainter(this.colour);

  final Color colour;

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()..color = colour;
    canvas.drawCircle(
      Offset(size.width * 0.9, size.height * 0.1),
      size.shortestSide * 0.45,
      p,
    );
    canvas.drawCircle(
      Offset(size.width * 0.1, size.height * 0.95),
      size.shortestSide * 0.32,
      p,
    );
    // A small grid of dots in the bottom corner, like a notebook's margin -
    // clear of a back button over the top of a header cover.
    final gap = math.max(6.0, size.shortestSide * 0.07);
    final r = gap * 0.16;
    for (var i = 0; i < 4; i++) {
      for (var j = 0; j < 3; j++) {
        canvas.drawCircle(
          Offset(size.width - gap * (1.4 + i), size.height - gap * (1.4 + j)),
          r,
          Paint()..color = colour.withValues(alpha: 0.5),
        );
      }
    }
  }

  @override
  bool shouldRepaint(_CoverPainter old) => old.colour != colour;
}

/// A thick, rounded progress bar that fills to where it is. [onHero] draws
/// it for a gradient card, in the brand's yellow; on a surface it fills in
/// the brand's green, because yellow on white is under the 3:1 a graphic
/// needs (tokens.json, brand.learn.$look).
class LearnProgress extends StatelessWidget {
  const LearnProgress({
    super.key,
    required this.value,
    this.onHero = false,
    this.semanticLabel,
    this.height = 8,
  });

  final double value;
  final bool onHero;
  final String? semanticLabel;
  final double height;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final track = onHero ? Colors.white.withValues(alpha: 0.28) : look.mint;
    final fill = onHero ? look.cta : t.colorAccentIndigo;
    final v = value.clamp(0.0, 1.0);
    return Semantics(
      label: semanticLabel,
      value: semanticLabel == null ? null : '${(v * 100).round()}%',
      child: ClipRRect(
        borderRadius: BorderRadius.circular(height),
        child: SizedBox(
          height: height,
          child: ColoredBox(
            color: track,
            child: AnimatedFill(
              value: v,
              builder: (context, shown) => Align(
                alignment: AlignmentDirectional.centerStart,
                child: FractionallySizedBox(
                  widthFactor: shown,
                  heightFactor: 1,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: fill,
                      borderRadius: BorderRadius.circular(height),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A pill the learner can pick, in the brand's colours. It answers a press
/// like every button, and its fill moves between picked and not.
class LearnChip extends StatelessWidget {
  const LearnChip({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
    this.icon,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final bg = selected ? t.colorAccentIndigo : t.colorSurfaceCard;
    final fg = selected ? t.colorTextOnAccent : t.colorTextSecondary;
    final radius = learnPillRadius(context, AisMobileLayout.touchTarget / 2);
    return Semantics(
      button: true,
      selected: selected,
      label: label,
      excludeSemantics: true,
      child: Pressable(
        button: false,
        onTap: onTap,
        borderRadius: radius,
        child: AnimatedContainer(
          duration: context.reduceMotion ? Duration.zero : AisMotion.base,
          curve: AisMotion.ease,
          // Never wider than the screen's text column, even in a sideways
          // scroller that would let it run on forever: the label wraps.
          constraints: BoxConstraints(
            minHeight: AisMobileLayout.touchTarget,
            maxWidth:
                MediaQuery.sizeOf(context).width - 2 * AisMobileLayout.gutter,
          ),
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 6),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: radius,
            boxShadow: selected ? null : LearnStyle.of(context).shadow(context),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[
                Icon(icon, size: 18, color: fg),
                const SizedBox(width: 6),
              ],
              // Flexible: a Tamil name at large text, in a chip as wide as
              // the screen, wraps inside it rather than running off the edge.
              Flexible(
                child: Text(
                  label,
                  style: AisMobileType.label.copyWith(
                    color: fg,
                    fontWeight: FontWeight.w700,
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

/// How loud a [LearnTag] is.
enum LearnTagTone {
  /// Mint: a plain fact - "2 lessons", "Physics".
  mint,

  /// Yellow: the one thing worth a look - "Bought", "Lesson 2 of 5".
  highlight,

  /// White on a hero.
  onHero,
}

/// A small rounded label with an optional icon.
class LearnTag extends StatelessWidget {
  const LearnTag({
    super.key,
    required this.label,
    this.icon,
    this.tone = LearnTagTone.mint,
  });

  final String label;
  final IconData? icon;
  final LearnTagTone tone;

  @override
  Widget build(BuildContext context) {
    final look = LearnStyle.of(context).look;
    final (bg, ink) = switch (tone) {
      LearnTagTone.mint => (look.mint, look.mintInk),
      LearnTagTone.highlight => (look.highlight, look.highlightInk),
      LearnTagTone.onHero => (
        Colors.white.withValues(alpha: 0.18),
        look.onHero,
      ),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: learnPillRadius(context, 16),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 16, color: ink),
            const SizedBox(width: 5),
          ],
          Flexible(
            child: Text(
              label,
              style: context
                  .scripted(AisMobileType.caption)
                  .copyWith(color: ink, fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}

/// The scene on the welcome and sign-in screens, drawn in code: a stack of
/// books under a graduation cap, two leaves growing from them, a pencil, a
/// sun and sparkles. No image is bundled, so it is the same sharp on any
/// phone and in any theme.
///
/// With [float], its pieces rise and fall for a few breaths after it is
/// first shown (LearnFloat), each a little out of step, and come to rest; the
/// painter repaints from the animation and nothing is rebuilt.
class LearnScene extends StatefulWidget {
  const LearnScene({super.key, this.size = 220, this.float = true});

  final double size;
  final bool float;

  @override
  State<LearnScene> createState() => _LearnSceneState();
}

class _LearnSceneState extends State<LearnScene>
    with SingleTickerProviderStateMixin, LearnOneShot<LearnScene> {
  @override
  Duration get oneShotDuration =>
      widget.float ? LearnFloat.total : Duration.zero;

  @override
  Widget build(BuildContext context) {
    final look = LearnStyle.of(context).look;
    final t = context.tokens;
    return ExcludeSemantics(
      child: RepaintBoundary(
        child: SizedBox.square(
          dimension: widget.size,
          child: CustomPaint(
            painter: _ScenePainter(
              float: motion,
              cta: look.cta,
              ctaInk: look.onCta,
              book1: look.cover0From,
              book2: look.cover1From,
              book3: look.cover2From,
              leaf: look.mint,
              leafVein: look.mintInk,
              cap: t.colorSurfaceCard,
              capInk: look.heroFrom,
            ),
          ),
        ),
      ),
    );
  }
}

class _ScenePainter extends CustomPainter {
  _ScenePainter({
    required this.float,
    required this.cta,
    required this.ctaInk,
    required this.book1,
    required this.book2,
    required this.book3,
    required this.leaf,
    required this.leafVein,
    required this.cap,
    required this.capInk,
  }) : super(repaint: float);

  final Animation<double> float;
  final Color cta;
  final Color ctaInk;
  final Color book1;
  final Color book2;
  final Color book3;
  final Color leaf;
  final Color leafVein;
  final Color cap;
  final Color capInk;

  @override
  void paint(Canvas canvas, Size size) {
    final u = size.width / 100;
    final f = float.value;
    double bob(double phase, double amp) =>
        LearnFloat.at(f, phase: phase) * amp * u;
    Paint fill(Color c) => Paint()..color = c;

    // A soft disc behind everything.
    canvas.drawCircle(
      Offset(50 * u, 52 * u),
      46 * u,
      fill(Colors.white.withValues(alpha: 0.14)),
    );

    // The sun, top left, turning very slightly.
    canvas.save();
    canvas.translate(16 * u, 20 * u + bob(1.2, 1.2));
    canvas.rotate(LearnFloat.at(f, phase: 0.4) * 0.12);
    final rays = Paint()
      ..color = cta
      ..strokeWidth = 1.8 * u
      ..strokeCap = StrokeCap.round;
    for (var i = 0; i < 8; i++) {
      final a = i * math.pi / 4;
      canvas.drawLine(
        Offset(math.cos(a), math.sin(a)) * 8.5 * u,
        Offset(math.cos(a), math.sin(a)) * 11.5 * u,
        rays,
      );
    }
    canvas.drawCircle(Offset.zero, 6.2 * u, fill(cta));
    canvas.restore();

    // Three books, each a little off the one below; the top ones sway most.
    void book(double x, double y, double w, Color c, double dy) {
      final r = RRect.fromRectAndRadius(
        Rect.fromLTWH(x * u, y * u + dy, w * u, 14 * u),
        Radius.circular(4 * u),
      );
      canvas.drawRRect(r, fill(c));
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromLTWH((x + 3) * u, (y + 4.5) * u + dy, (w - 6) * u, 2.4 * u),
          Radius.circular(1.2 * u),
        ),
        fill(Colors.white.withValues(alpha: 0.55)),
      );
    }

    final lift = bob(0, 2.2);
    book(18, 74, 64, book3, 0);
    book(24, 60, 56, book2, lift * 0.35);
    book(20, 46, 60, book1, lift * 0.65);

    // Two leaves, growing from the left of the stack, towards the sun.
    canvas.save();
    canvas.translate(21 * u, 66 * u + lift * 0.5);
    canvas.rotate(math.pi + 0.35 + LearnFloat.at(f, phase: 2.1) * 0.08);
    void leafAt(double angle, double len) {
      canvas.save();
      canvas.rotate(angle);
      final p = Path()
        ..moveTo(0, 0)
        ..quadraticBezierTo(len * 0.5 * u, -len * 0.42 * u, len * u, 0)
        ..quadraticBezierTo(len * 0.5 * u, len * 0.42 * u, 0, 0)
        ..close();
      canvas.drawPath(p, fill(leaf));
      canvas.drawLine(
        Offset.zero,
        Offset(len * 0.8 * u, 0),
        Paint()
          ..color = leafVein
          ..strokeWidth = 1.1 * u
          ..strokeCap = StrokeCap.round,
      );
      canvas.restore();
    }

    leafAt(-0.9, 15);
    leafAt(-0.1, 12);
    canvas.restore();

    // The cap: a board, a crown and a tassel, floating over the books.
    final capLift = bob(0.8, 3);
    canvas.save();
    canvas.translate(0, capLift);
    final board = Path()
      ..moveTo(50 * u, 14 * u)
      ..lineTo(84 * u, 28 * u)
      ..lineTo(50 * u, 42 * u)
      ..lineTo(16 * u, 28 * u)
      ..close();
    canvas.drawPath(board, fill(cap));
    final crown = Path()
      ..moveTo(30 * u, 34 * u)
      ..lineTo(30 * u, 44 * u)
      ..quadraticBezierTo(50 * u, 54 * u, 70 * u, 44 * u)
      ..lineTo(70 * u, 34 * u)
      ..lineTo(50 * u, 42 * u)
      ..close();
    canvas.drawPath(crown, fill(cap.withValues(alpha: 0.88)));
    // The tassel swings a little behind the cap.
    final swing = LearnFloat.at(f, phase: 1.6) * 2.4 * u;
    canvas.drawLine(
      Offset(84 * u, 28 * u),
      Offset(84 * u + swing, 44 * u),
      Paint()
        ..color = cta
        ..strokeWidth = 2.4 * u
        ..strokeCap = StrokeCap.round,
    );
    canvas.drawCircle(Offset(84 * u + swing, 46 * u), 3.2 * u, fill(cta));
    canvas.drawCircle(Offset(50 * u, 28 * u), 2.6 * u, fill(capInk));
    canvas.restore();

    // A pencil, leaning on the books.
    canvas.save();
    canvas.translate(88 * u, 70 * u);
    canvas.rotate(-0.5 + LearnFloat.at(f, phase: 2.8) * 0.05);
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(-3 * u, -24 * u, 6 * u, 34 * u),
        Radius.circular(2 * u),
      ),
      fill(cta),
    );
    canvas.drawRect(
      Rect.fromLTWH(-3 * u, -24 * u, 6 * u, 4 * u),
      fill(ctaInk.withValues(alpha: 0.35)),
    );
    final tip = Path()
      ..moveTo(-3 * u, 10 * u)
      ..lineTo(3 * u, 10 * u)
      ..lineTo(0, 17 * u)
      ..close();
    canvas.drawPath(tip, fill(Colors.white));
    canvas.restore();

    // Sparkles, twinkling: each one grows and shrinks a little.
    void spark(double x, double y, double r, double phase) {
      final s = 1 + LearnFloat.at(f, phase: phase) * 0.25;
      final path = Path();
      for (var i = 0; i < 8; i++) {
        final a = i * math.pi / 4;
        final rr = (i.isEven ? r : r * 0.35) * s;
        final pt = Offset(
          x * u + rr * u * math.cos(a),
          y * u + rr * u * math.sin(a),
        );
        if (i == 0) {
          path.moveTo(pt.dx, pt.dy);
        } else {
          path.lineTo(pt.dx, pt.dy);
        }
      }
      path.close();
      canvas.drawPath(path, fill(Colors.white.withValues(alpha: 0.9)));
    }

    spark(92, 8, 4, 0.3);
    spark(6, 40, 3.5, 1.9);
    spark(66, 6, 2.8, 3.3);
  }

  @override
  bool shouldRepaint(_ScenePainter old) =>
      old.float != float ||
      old.cta != cta ||
      old.book1 != book1 ||
      old.leaf != leaf ||
      old.cap != cap;
}

/// An icon on a soft round tint: the mark beside a choice or a setting.
class LearnIconDisc extends StatelessWidget {
  const LearnIconDisc({
    super.key,
    required this.icon,
    this.size = 52,
    this.warm = false,
  });

  final IconData icon;
  final double size;

  /// The yellow highlight instead of mint.
  final bool warm;

  @override
  Widget build(BuildContext context) {
    final look = LearnStyle.of(context).look;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: warm ? look.highlight : look.mint,
        shape: BoxShape.circle,
      ),
      child: Icon(
        icon,
        size: size * 0.46,
        color: warm ? look.highlightInk : look.mintInk,
      ),
    );
  }
}

/// A heading over a group, in the learning app's weight, with its one
/// action. A Wrap, so a long title (Tamil words are) keeps its line and the
/// action drops under it instead of squeezing the word in half.
class LearnSectionTitle extends StatelessWidget {
  const LearnSectionTitle({
    super.key,
    required this.title,
    this.action,
    this.onAction,
  });

  final String title;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Wrap(
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        Semantics(
          header: true,
          child: Text(
            title,
            style: context
                .scripted(AisMobileType.title)
                .copyWith(
                  color: t.colorTextPrimary,
                  fontWeight: FontWeight.w800,
                ),
          ),
        ),
        if (action != null)
          TextButton(
            onPressed: onAction,
            child: Text(
              action!,
              style: AisMobileType.label.copyWith(
                color: t.colorAccentIndigo,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
      ],
    );
  }
}
