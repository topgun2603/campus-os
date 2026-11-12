import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';
import '../theme/cos_tokens.dart';
import 'foundation.dart';
import 'motion.dart';

/// A status, in the design system's pill colours: tint behind, full-strength
/// ink of the same hue on top. "Paid", "Pending", "Bought", "Due 12 Sep".
class StatusPill extends StatelessWidget {
  const StatusPill({
    super.key,
    required this.label,
    this.tone = CosTone.neutral,
    this.icon,
    this.onInk = false,
  });

  final String label;
  final CosTone tone;
  final IconData? icon;

  /// On an ink card: lime for good news, the tint for the rest.
  final bool onInk;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final (bg, ink) = onInk && tone == CosTone.positive
        ? (t.colorAccentLime, t.colorSurfaceInk)
        : (tone.bg(t), tone.ink(t));
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(CosRadius.pill),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 14, color: ink),
            const SizedBox(width: 4),
          ],
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: CosMobileType.caption.copyWith(
                color: ink,
                fontWeight: CosWeight.bold,
                height: 1.3,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// A filter or a choice: a class, a subject, a range. Selected is the
/// accent's tint with a tick; unselected is a quiet outline.
class CosChoiceChip extends StatelessWidget {
  const CosChoiceChip({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
    this.icon,
  });

  final String label;
  final bool selected;
  final VoidCallback? onTap;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final fg = selected ? t.pillSelectedInk : t.colorTextSecondary;
    return Semantics(
      selected: selected,
      button: true,
      label: label,
      excludeSemantics: true,
      onTap: onTap,
      child: Pressable(
        button: false,
        onTap: onTap,
        borderRadius: BorderRadius.circular(CosRadius.pill),
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            minHeight: CosMobileLayout.touchTarget,
          ),
          child: Center(
            widthFactor: 1,
            child: AnimatedContainer(
              duration: context.reduceMotion ? Duration.zero : CosMotion.base,
              curve: CosMotion.ease,
              padding: const EdgeInsets.symmetric(
                horizontal: CosSpace.base + 2,
                vertical: CosSpace.tight,
              ),
              decoration: BoxDecoration(
                color: selected ? t.pillSelectedBg : t.colorSurfaceCard,
                borderRadius: BorderRadius.circular(CosRadius.pill),
                border: Border.all(
                  color: selected ? t.pillSelectedBg : t.colorBorderStrong,
                ),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (selected)
                    Padding(
                      padding: const EdgeInsetsDirectional.only(end: 6),
                      child: PopIn(
                        child: Icon(Icons.check_rounded, size: 16, color: fg),
                      ),
                    )
                  else if (icon != null)
                    Padding(
                      padding: const EdgeInsetsDirectional.only(end: 6),
                      child: Icon(icon, size: 16, color: fg),
                    ),
                  // Flexible, so a label longer than the line wraps inside
                  // the chip at 200% text instead of overflowing it.
                  Flexible(
                    child: Text(
                      label,
                      style: CosMobileType.label.copyWith(color: fg),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Which way a change went, and whether that is good. An arrow and a figure
/// in the tone that says what it means - attendance up is good, fees overdue
/// up is not, so the caller decides [good], not the sign.
class DeltaChip extends StatelessWidget {
  const DeltaChip({
    super.key,
    required this.label,
    required this.direction,
    this.good,
  });

  /// "4%", "2 days", "₹1,200" - the size of the change without its sign.
  final String label;

  /// Up, down, or flat (0).
  final int direction;

  /// Whether this change is good news; null for neither.
  final bool? good;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final tone = switch (good) {
      true => CosTone.positive,
      false => CosTone.alert,
      null => CosTone.neutral,
    };
    final icon = direction > 0
        ? Icons.arrow_upward_rounded
        : direction < 0
        ? Icons.arrow_downward_rounded
        : Icons.arrow_forward_rounded;
    final spoken = direction > 0
        ? l.deltaUp(label)
        : direction < 0
        ? l.deltaDown(label)
        : l.deltaSame;
    return Semantics(
      label: spoken,
      excludeSemantics: true,
      child: StatusPill(
        label: direction == 0 ? l.deltaSame : label,
        tone: tone,
        icon: icon,
      ),
    );
  }
}

/// An unread count, a badge on a tab. 99+ past ninety-nine.
class CountBadge extends StatelessWidget {
  const CountBadge({
    super.key,
    required this.count,
    this.muted = false,
    this.chat = false,
  });

  final int count;

  /// Grey rather than accent: a muted chat still counts, quietly.
  final bool muted;

  /// In the list of chats: the chat green, not the accent (S4-MOB-28).
  final bool chat;

  @override
  Widget build(BuildContext context) {
    if (count <= 0) return const SizedBox.shrink();
    final t = context.tokens;
    final text = count > 99 ? '99+' : '$count';
    return Container(
      constraints: const BoxConstraints(minWidth: 20, minHeight: 20),
      padding: const EdgeInsets.symmetric(horizontal: 6),
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: muted
            ? t.colorTextMuted
            : chat
            ? t.chatAction
            : t.colorAccentIndigo,
        borderRadius: BorderRadius.circular(CosRadius.pill),
      ),
      child: Text(
        text,
        style: CosMobileType.caption.copyWith(
          color: muted
              ? t.colorSurfaceCard
              : chat
              ? t.chatOnAction
              : t.colorTextOnAccent,
          fontWeight: CosWeight.black,
          height: 1.2,
          fontFeatures: tabularFigures,
        ),
      ),
    );
  }
}
