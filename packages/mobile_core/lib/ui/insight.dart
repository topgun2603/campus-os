import 'package:flutter/material.dart';

import '../theme/cos_tokens.dart';
import 'foundation.dart';
import 'motion.dart';
import 'pills.dart';
import 'surfaces.dart';

/// Where an insight's picture goes: beside the sentence (a ring, a small
/// number) or under it (a trend, a week, bars that need the width).
enum InsightVisualPlacement { trailing, below }

/// The home screen's unit of meaning: one sentence a parent can act on, the
/// comparison that makes it mean something, and a small picture of it.
///
///     InsightCard(
///       label: 'Attendance · this week',
///       icon: Icons.event_available_rounded,
///       hue: CosHue.academics,
///       sentence: 'Aarav was present every day this week',
///       support: '5 of 5 days · class average 92%',
///       delta: DeltaChip(label: '1 day', direction: 1, good: true),
///       visual: WeekStrip(...),
///       placement: InsightVisualPlacement.below,
///     )
///
/// The rules (apps/mobile/docs/design.md): the sentence says what happened
/// in the reader's words; [support] says compared with what; the delta says
/// which way and whether that is good; the visual never carries a fact the
/// sentence does not. No bare tables, no number without a comparison.
class InsightCard extends StatelessWidget {
  const InsightCard({
    super.key,
    required this.label,
    required this.sentence,
    this.support,
    this.icon,
    this.hue = CosHue.academics,
    this.delta,
    this.visual,
    this.placement = InsightVisualPlacement.trailing,
    this.action,
    this.onTap,
    this.tone,
  });

  /// The standing label: "Attendance · this week", "Fees · term 2".
  final String label;

  /// The insight, in one sentence.
  final String sentence;

  /// What it is compared with, or the figures behind it.
  final String? support;
  final IconData? icon;

  /// Which module the insight belongs to - its icon's tint.
  final CosHue hue;
  final Widget? delta;
  final Widget? visual;
  final InsightVisualPlacement placement;

  /// "See attendance" - the way into the detail.
  final String? action;
  final VoidCallback? onTap;

  /// A tinted card for an insight that needs attention (fees overdue); null
  /// for the ordinary white card, which is nearly all of them.
  final CosTone? tone;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    // The label keeps the room it needs; the delta takes at most 40% and
    // wraps inside that - on a 360dp phone, half each wrapped the label.
    final head = LayoutBuilder(
      builder: (context, box) => Row(
        children: [
          if (icon != null) ...[
            Container(
              width: 28,
              height: 28,
              decoration: BoxDecoration(
                color: hue.bg(t),
                borderRadius: BorderRadius.circular(CosRadius.chip),
              ),
              child: Icon(icon, size: 16, color: hue.ink(t)),
            ),
            const SizedBox(width: CosSpace.tight),
          ],
          Expanded(child: CosOverline(label)),
          if (delta != null) ...[
            const SizedBox(width: CosSpace.tight),
            ConstrainedBox(
              constraints: BoxConstraints(maxWidth: box.maxWidth * 0.4),
              child: delta!,
            ),
          ],
        ],
      ),
    );

    final words = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(sentence, style: context.style(CosMobileType.title)),
        if (support != null) ...[
          const SizedBox(height: 4),
          Text(
            support!,
            style: context.style(CosMobileType.caption, t.colorTextMuted),
          ),
        ],
      ],
    );

    final body = switch ((visual, placement)) {
      (null, _) => words,
      (final v?, InsightVisualPlacement.trailing) => Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(child: words),
          const SizedBox(width: CosSpace.base),
          v,
        ],
      ),
      (final v?, InsightVisualPlacement.below) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          words,
          const SizedBox(height: CosSpace.base + 2),
          v,
        ],
      ),
    };

    return CosCard(
      kind: tone == null ? CosCardKind.surface : CosCardKind.tinted,
      tone: tone ?? CosTone.neutral,
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          head,
          const SizedBox(height: CosSpace.base),
          body,
          if (action != null) ...[
            const SizedBox(height: CosSpace.base),
            Row(
              children: [
                Flexible(
                  child: Text(
                    action!,
                    style: context.style(
                      CosMobileType.label,
                      t.colorAccentIndigo,
                    ),
                  ),
                ),
                const SizedBox(width: 2),
                Icon(
                  Icons.arrow_forward_rounded,
                  size: 16,
                  color: t.colorAccentIndigo,
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

/// A number with its meaning: label, figure, the comparison, the change.
/// "Every KPI carries a denominator or a comparison in the note line. A
/// number alone is not a metric." (design system)
class StatTile extends StatelessWidget {
  const StatTile({
    super.key,
    required this.label,
    required this.value,
    required this.note,
    this.count,
    this.format,
    this.delta,
    this.onInk = false,
    this.onTap,
  });

  final String label;

  /// The figure as shown - "94%", "₹4,200".
  final String value;

  /// When the figure is a whole number, it counts up to [count] as it lands.
  final int? count;
  final String Function(int)? format;

  /// The comparison: "of 1,842 present", "class average 88%".
  final String note;
  final Widget? delta;
  final bool onInk;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final ink = onInk ? t.colorTextOnInk : t.colorTextPrimary;
    final style = CosMobileType.metric.copyWith(
      color: ink,
      fontFeatures: tabularFigures,
    );
    return CosCard(
      kind: onInk ? CosCardKind.ink : CosCardKind.surface,
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          CosOverline(label, color: onInk ? t.colorTextOnInkMuted : null),
          const SizedBox(height: CosSpace.tight),
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: CosSpace.tight,
            runSpacing: 4,
            children: [
              if (count != null)
                AnimatedCount(value: count!, style: style, format: format)
              else
                Text(value, style: style),
              ?delta,
            ],
          ),
          const SizedBox(height: 4),
          Text(
            note,
            style: CosMobileType.caption.copyWith(
              color: onInk ? t.colorTextOnInkSoft : t.colorTextMuted,
            ),
          ),
        ],
      ),
    );
  }
}

/// A shortcut tile: the design system's module tile at a phone's size -
/// a tinted square, a mark, a label. Four in a row under a home header.
class QuickTile extends StatelessWidget {
  const QuickTile({
    super.key,
    required this.label,
    required this.icon,
    required this.hue,
    required this.onTap,
    this.badge = 0,
  });

  final String label;
  final IconData icon;
  final CosHue hue;
  final VoidCallback? onTap;
  final int badge;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Pressable(
      onTap: onTap,
      borderRadius: BorderRadius.circular(CosRadius.card),
      semanticLabel: label,
      decoration: BoxDecoration(
        color: hue.bg(t),
        borderRadius: BorderRadius.circular(CosRadius.card),
      ),
      child: Container(
        constraints: const BoxConstraints(minHeight: 84),
        padding: const EdgeInsets.symmetric(
          vertical: CosSpace.base,
          horizontal: 6,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: t.colorSurfaceCard,
                    borderRadius: BorderRadius.circular(CosRadius.inner),
                  ),
                  child: Icon(icon, size: 20, color: hue.ink(t)),
                ),
                if (badge > 0)
                  PositionedDirectional(
                    top: -6,
                    end: -8,
                    child: CountBadge(count: badge),
                  ),
              ],
            ),
            const SizedBox(height: CosSpace.tight),
            // One line, shrunk to fit rather than broken mid-word: four
            // tiles share a phone's width, and "Messa-ges" reads as a typo.
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                label,
                textAlign: TextAlign.center,
                maxLines: 1,
                style: CosMobileType.caption.copyWith(
                  color: t.colorTextPrimary,
                  fontWeight: CosWeight.semibold,
                  height: 1.25,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
