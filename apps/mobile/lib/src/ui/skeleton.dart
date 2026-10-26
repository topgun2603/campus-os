import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import 'foundation.dart';
import 'surfaces.dart';

/// The loading state, by the design system's rule: "Skeletons mirror the
/// final layout so nothing shifts when data lands. No spinners on full
/// pages."
///
/// So each skeleton here is the exact frame of a real component - the same
/// card, the same padding, the same heights - with grey where the words will
/// be. Wrap a group of them in one [Shimmer] so the light sweeps across them
/// together, the way light would.
class Shimmer extends StatefulWidget {
  const Shimmer({super.key, required this.child});

  final Widget child;

  @override
  State<Shimmer> createState() => _ShimmerState();
}

class _ShimmerState extends State<Shimmer> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: AisMobileMotion.shimmer,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Under reduced motion the skeleton holds still: the grey shapes already
    // say "loading", and a sweep that never ends is the kind of motion the
    // setting exists to stop.
    if (context.reduceMotion) {
      _c.stop();
    } else if (!_c.isAnimating) {
      _c.repeat();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final child = Semantics(
      // One announcement for the whole group, not one per grey bar.
      label: AppLocalizations.of(context).loading,
      liveRegion: true,
      child: ExcludeSemantics(child: widget.child),
    );
    if (context.reduceMotion) return child;
    return AnimatedBuilder(
      animation: _c,
      child: child,
      builder: (context, child) => ShaderMask(
        blendMode: BlendMode.srcATop,
        shaderCallback: (bounds) {
          // A soft band of the card's own colour, passing left to right.
          final x = -1.0 + _c.value * 3.0;
          return LinearGradient(
            begin: Alignment(x - 1, -0.3),
            end: Alignment(x + 1, 0.3),
            colors: [
              t.colorBorderHairline.withValues(alpha: 0),
              t.colorSurfaceCard.withValues(alpha: 0.55),
              t.colorBorderHairline.withValues(alpha: 0),
            ],
            stops: const [0.35, 0.5, 0.65],
          ).createShader(bounds);
        },
        child: child,
      ),
    );
  }
}

/// One grey shape where content will be.
class SkeletonBox extends StatelessWidget {
  const SkeletonBox({
    super.key,
    this.width,
    required this.height,
    this.radius = AisRadius.chip,
    this.circle = false,
    this.strong = false,
  });

  final double? width;
  final double height;
  final double radius;
  final bool circle;

  /// A shade darker: a title's bar, or a box straight on the canvas.
  final bool strong;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: strong ? t.colorBorderStrong : t.colorBorderHairline,
        shape: circle ? BoxShape.circle : BoxShape.rectangle,
        borderRadius: circle ? null : BorderRadius.circular(radius),
      ),
    );
  }
}

/// A line of text that has not arrived: as tall as the line will be, and
/// [widthFactor] of the width it will fill.
class SkeletonText extends StatelessWidget {
  const SkeletonText({
    super.key,
    required this.style,
    this.widthFactor = 1,
    this.strong = false,
  });

  final TextStyle style;
  final double widthFactor;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    final scaled = MediaQuery.textScalerOf(context).scale(style.fontSize ?? 14);
    final line = scaled * (style.height ?? 1.3);
    // The bar is the x-height band, centred in the line box, so the column of
    // bars has the rhythm of the column of text.
    return SizedBox(
      height: line,
      child: Align(
        alignment: AlignmentDirectional.centerStart,
        child: FractionallySizedBox(
          widthFactor: widthFactor,
          child: SkeletonBox(height: scaled * 0.62, strong: strong),
        ),
      ),
    );
  }
}

/// The frame of an [AisListRow].
class SkeletonListRow extends StatelessWidget {
  const SkeletonListRow({
    super.key,
    this.leading = true,
    this.titleWidth = 0.62,
    this.subtitle = true,
  });

  final bool leading;
  final double titleWidth;
  final bool subtitle;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
    constraints: const BoxConstraints(minHeight: 60),
    child: Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: AisMobileLayout.cardPadding,
        vertical: 10,
      ),
      child: Row(
        children: [
          if (leading) ...[
            const SkeletonBox(width: 40, height: 40, radius: 12),
            const SizedBox(width: AisSpace.base),
          ],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                SkeletonText(
                  style: AisMobileType.subtitle,
                  widthFactor: titleWidth,
                  strong: true,
                ),
                if (subtitle) ...[
                  const SizedBox(height: 2),
                  const SkeletonText(
                    style: AisMobileType.caption,
                    widthFactor: 0.42,
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

/// The frame of an [InsightCard] with a trailing ring.
class SkeletonInsightCard extends StatelessWidget {
  const SkeletonInsightCard({super.key, this.visual = true});

  final bool visual;

  @override
  Widget build(BuildContext context) => AisCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        const Row(
          children: [
            SkeletonBox(width: 28, height: 28),
            SizedBox(width: AisSpace.tight),
            Expanded(
              child: SkeletonText(
                style: AisMobileType.overline,
                widthFactor: 0.4,
              ),
            ),
          ],
        ),
        const SizedBox(height: AisSpace.base),
        Row(
          children: [
            const Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  SkeletonText(style: AisMobileType.title, strong: true),
                  SkeletonText(
                    style: AisMobileType.title,
                    widthFactor: 0.55,
                    strong: true,
                  ),
                  SizedBox(height: 4),
                  SkeletonText(style: AisMobileType.caption, widthFactor: 0.5),
                ],
              ),
            ),
            if (visual) ...[
              const SizedBox(width: AisSpace.base),
              const SkeletonBox(width: 64, height: 64, circle: true),
            ],
          ],
        ),
      ],
    ),
  );
}

/// The frame of a [StatTile].
class SkeletonStatTile extends StatelessWidget {
  const SkeletonStatTile({super.key});

  @override
  Widget build(BuildContext context) => const AisCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        SkeletonText(style: AisMobileType.overline, widthFactor: 0.5),
        SizedBox(height: AisSpace.tight),
        SkeletonText(
          style: AisMobileType.metric,
          widthFactor: 0.45,
          strong: true,
        ),
        SizedBox(height: 4),
        SkeletonText(style: AisMobileType.caption, widthFactor: 0.7),
      ],
    ),
  );
}

/// A card of [rows] list rows - the frame of an [AisListGroup].
class SkeletonList extends StatelessWidget {
  const SkeletonList({super.key, this.rows = 3});

  final int rows;

  @override
  Widget build(BuildContext context) => AisCard(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (var i = 0; i < rows; i++)
          SkeletonListRow(titleWidth: const [0.62, 0.48, 0.7, 0.55][i % 4]),
      ],
    ),
  );
}
