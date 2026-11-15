import 'package:flutter/material.dart';

import '../theme/cos_tokens.dart';
import 'foundation.dart';
import 'motion.dart';

/// The design system's data row at a phone's size: mark, title and meta,
/// status, chevron - and the whole row is the target.
///
/// Wraps rather than truncates at large text: a parent who reads at 200%
/// gets a taller row, not "Kavya Iy…".
class CosListRow extends StatelessWidget {
  const CosListRow({
    super.key,
    required this.title,
    this.subtitle,
    this.leading,
    this.trailing,
    this.trailingText,
    this.trailingTone,
    this.onTap,
    this.chevron,
    this.enabled = true,
    this.boxed = false,
    this.dense = false,
    this.semanticLabel,
    this.titleMaxLines = 2,
  });

  final String title;
  final String? subtitle;
  final Widget? leading;

  /// A pill, a switch, a count - anything at the end of the row.
  final Widget? trailing;

  /// A short word at the end in a tone: "Done", "Due Thu", "18/20".
  final String? trailingText;
  final CosTone? trailingTone;
  final VoidCallback? onTap;

  /// Defaults to shown whenever the row opens something.
  final bool? chevron;

  /// A row for something that is coming or not allowed: drawn, greyed, and
  /// says why in its subtitle rather than vanishing.
  final bool enabled;

  /// Drawn as its own outlined box, for a row standing alone in a card.
  final bool boxed;
  final bool dense;
  final String? semanticLabel;
  final int titleMaxLines;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final titleColor = enabled ? t.colorTextPrimary : t.colorTextDisabled;
    final metaColor = enabled ? t.colorTextMuted : t.colorTextDisabled;
    final showChevron = chevron ?? (onTap != null && enabled);

    final row = ConstrainedBox(
      constraints: BoxConstraints(
        minHeight: dense ? CosMobileLayout.touchTarget : 56,
      ),
      child: Padding(
        padding: EdgeInsets.symmetric(
          horizontal: boxed ? CosSpace.base : CosMobileLayout.cardPadding,
          vertical: dense ? 6 : 10,
        ),
        child: Row(
          children: [
            if (leading != null) ...[
              Opacity(opacity: enabled ? 1 : 0.5, child: leading),
              const SizedBox(width: CosSpace.base),
            ],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    title,
                    maxLines: titleMaxLines,
                    overflow: TextOverflow.ellipsis,
                    style: CosMobileType.subtitle.copyWith(color: titleColor),
                  ),
                  if (subtitle != null) ...[
                    const SizedBox(height: 2),
                    Text(
                      subtitle!,
                      style: CosMobileType.caption.copyWith(color: metaColor),
                    ),
                  ],
                ],
              ),
            ),
            if (trailingText != null) ...[
              const SizedBox(width: CosSpace.tight),
              Text(
                trailingText!,
                style: CosMobileType.label.copyWith(
                  color: enabled
                      ? (trailingTone?.mark(t) ?? t.colorTextMuted)
                      : t.colorTextDisabled,
                  fontFeatures: tabularFigures,
                ),
              ),
            ],
            if (trailing != null) ...[
              const SizedBox(width: CosSpace.tight),
              trailing!,
            ],
            if (showChevron) ...[
              const SizedBox(width: 4),
              Icon(
                Icons.chevron_right_rounded,
                color: t.colorTextDisabled,
                size: 22,
              ),
            ],
          ],
        ),
      ),
    );

    final radius = BorderRadius.circular(
      boxed ? CosRadius.card : CosMobileRadius.card,
    );
    Widget content = row;
    if (boxed) {
      content = DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: radius,
          border: Border.all(color: t.colorBorderHairline),
        ),
        child: row,
      );
    }
    if (onTap != null && enabled) {
      return Pressable(
        onTap: onTap,
        borderRadius: radius,
        semanticLabel: semanticLabel,
        child: content,
      );
    }
    return Semantics(
      label: semanticLabel,
      enabled: enabled,
      container: true,
      child: content,
    );
  }
}
