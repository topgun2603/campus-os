import 'package:flutter/material.dart';

import '../theme/cos_tokens.dart';
import '../theme/learn_style.dart';
import 'foundation.dart';
import 'motion.dart';

/// What a button is for, which decides how loud it is.
enum CosButtonVariant {
  /// The one thing this screen is for. One per screen.
  primary,

  /// Everything else a person might do here.
  secondary,

  /// A quieter primary, in the accent's tint - "Browse courses" under a list.
  tonal,

  /// The call to action on an ink card: lime, which on ink means "do this".
  onInk,

  /// The second action on an ink card.
  ghostOnInk,

  /// A link-weight action inside a sentence's worth of space.
  text,

  /// Something that cannot be undone. Never red-filled (the design system):
  /// a red fill reads as the safe default to a hurried thumb.
  destructive,
}

enum CosButtonSize { small, medium, large }

/// The kit's button.
///
/// Pill-shaped, at least 48dp tall to the touch whatever it looks like, and
/// it answers a press. Three states beyond enabled and disabled:
///
/// * [busy] - working; the label keeps its width so nothing jumps;
/// * [done] - the design system's "confirmed actions become their own done
///   state in place - no toasts": the button turns into its own receipt;
/// * disabled, when [onPressed] is null.
class CosButton extends StatelessWidget {
  const CosButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.variant = CosButtonVariant.primary,
    this.size = CosButtonSize.medium,
    this.icon,
    this.trailingIcon,
    this.busy = false,
    this.done = false,
    this.doneLabel,
    this.expand = false,
    this.semanticLabel,
    this.trailingText,
  });

  final String label;
  final VoidCallback? onPressed;
  final CosButtonVariant variant;
  final CosButtonSize size;
  final IconData? icon;
  final IconData? trailingIcon;
  final bool busy;
  final bool done;

  /// What the button says once [done]; its own label if not given.
  final String? doneLabel;

  /// Fill the width it is given - the primary action at the foot of a form.
  final bool expand;
  final String? semanticLabel;

  /// A second word after the label, set apart by space alone - the price on
  /// "Enroll now   ₹942" (S4-MOB-22), never strung on with a dot.
  final String? trailingText;

  bool get _enabled => onPressed != null && !busy && !done;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final learn = LearnStyle.maybeOf(context);
    var (bg, fg, border) = _colours(t);
    // The learning app's primary action is its warm call-to-action colour.
    if (learn != null && variant == CosButtonVariant.primary && _enabled) {
      bg = learn.look.cta;
      fg = learn.look.onCta;
    }
    final height = switch (size) {
      CosButtonSize.small => 40.0,
      CosButtonSize.medium => CosMobileLayout.touchTarget,
      CosButtonSize.large => learn?.shape.button ?? 56.0,
    };
    final textStyle =
        (size == CosButtonSize.large
                ? CosMobileType.subtitle
                : CosMobileType.label)
            .copyWith(color: fg);
    final iconSize = size == CosButtonSize.small ? 18.0 : 20.0;
    final shown = done ? (doneLabel ?? label) : label;

    final labelRow = Row(
      mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (done)
          Padding(
            padding: const EdgeInsetsDirectional.only(end: CosSpace.tight),
            child: PopIn(
              child: Icon(Icons.check_rounded, size: iconSize, color: fg),
            ),
          )
        else if (icon != null)
          Padding(
            padding: const EdgeInsetsDirectional.only(end: CosSpace.tight),
            child: Icon(icon, size: iconSize, color: fg),
          ),
        Flexible(
          child: Text(
            shown,
            style: textStyle,
            textAlign: TextAlign.center,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
          ),
        ),
        if (trailingText != null && !done)
          Padding(
            padding: const EdgeInsetsDirectional.only(start: CosSpace.loose),
            child: Text(
              trailingText!,
              maxLines: 1,
              style: textStyle.copyWith(fontWeight: FontWeight.w800),
            ),
          ),
        if (trailingIcon != null && !done)
          Padding(
            padding: const EdgeInsetsDirectional.only(start: CosSpace.tight),
            child: Icon(trailingIcon, size: iconSize, color: fg),
          ),
      ],
    );

    final content = busy
        ? Stack(
            alignment: Alignment.center,
            children: [
              // Keeps the label's width, invisibly, so the button does not
              // shrink to a spinner and grow back.
              Opacity(opacity: 0, child: labelRow),
              SizedBox.square(
                key: const Key('busy'),
                dimension: 18,
                // Still under reduced motion: an arc that says "working"
                // without spinning.
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: fg,
                  value: context.reduceMotion ? 0.3 : null,
                ),
              ),
            ],
          )
        : labelRow;

    final horizontal = variant == CosButtonVariant.text
        ? CosSpace.base
        : size == CosButtonSize.small
        ? CosSpace.base + 4
        : CosMobileLayout.gutter;
    final shape = StadiumBorder(
      side: border == null ? BorderSide.none : BorderSide(color: border),
    );

    final pill = Pressable(
      button: false,
      onTap: _enabled ? onPressed : null,
      borderRadius: BorderRadius.circular(height),
      decoration: ShapeDecoration(color: bg, shape: shape),
      child: Container(
        constraints: BoxConstraints(minHeight: height),
        padding: EdgeInsets.symmetric(horizontal: horizontal, vertical: 6),
        alignment: expand ? Alignment.center : null,
        child: content,
      ),
    );

    // A small button is 40dp to the eye and 48dp to the thumb: the band
    // above and below the pill takes the tap too, and the semantics node -
    // what TalkBack focuses and what the tap-target check measures - is the
    // whole 48dp, not the pill drawn inside it (S3-MOB-18).
    final target = size == CosButtonSize.small
        ? GestureDetector(
            behavior: HitTestBehavior.opaque,
            excludeFromSemantics: true,
            onTap: _enabled ? onPressed : null,
            child: ConstrainedBox(
              constraints: const BoxConstraints(
                minHeight: CosMobileLayout.touchTarget,
              ),
              child: Center(widthFactor: 1, child: pill),
            ),
          )
        : pill;
    final button = Semantics(
      button: true,
      enabled: _enabled,
      label: semanticLabel ?? [shown, ?trailingText].join(', '),
      excludeSemantics: true,
      onTap: _enabled ? onPressed : null,
      child: target,
    );
    return expand ? SizedBox(width: double.infinity, child: button) : button;
  }

  (Color bg, Color fg, Color? border) _colours(CosTokens t) {
    if (done) return (t.pillPaidBg, t.pillPaidInk, null);
    final disabled = onPressed == null;
    return switch (variant) {
      _ when disabled && variant != CosButtonVariant.text => (
        variant == CosButtonVariant.onInk ||
                variant == CosButtonVariant.ghostOnInk
            ? t.colorBorderOnInk
            : t.pillSkippedBg,
        variant == CosButtonVariant.onInk ||
                variant == CosButtonVariant.ghostOnInk
            ? t.colorTextOnInkMuted
            : t.colorTextDisabled,
        null,
      ),
      CosButtonVariant.primary => (
        t.colorAccentIndigo,
        t.colorTextOnAccent,
        null,
      ),
      CosButtonVariant.secondary => (
        t.colorSurfaceCard.withValues(alpha: 0),
        t.colorTextPrimary,
        t.colorBorderStrong,
      ),
      CosButtonVariant.tonal => (t.pillSelectedBg, t.pillSelectedInk, null),
      CosButtonVariant.onInk => (t.colorAccentLime, t.colorSurfaceInk, null),
      CosButtonVariant.ghostOnInk => (
        t.colorSurfaceInk.withValues(alpha: 0),
        t.colorTextOnInk,
        t.colorTextOnInkMuted,
      ),
      CosButtonVariant.text => (
        t.colorSurfaceCard.withValues(alpha: 0),
        disabled ? t.colorTextDisabled : t.colorAccentIndigo,
        null,
      ),
      CosButtonVariant.destructive => (
        t.colorSurfaceCard.withValues(alpha: 0),
        t.colorSemanticDanger,
        t.colorBorderStrong,
      ),
    };
  }
}

/// A round icon button with a 48dp target and a tooltip TalkBack reads.
class CosIconButton extends StatelessWidget {
  const CosIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.onInk = false,
    this.filled = false,
    this.badge = false,
    this.color,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;

  /// Drawn on an ink header.
  final bool onInk;

  /// A soft disc behind the icon, as on a header.
  final bool filled;

  /// A dot for "something new here".
  final bool badge;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final fg =
        color ??
        (onPressed == null
            ? t.colorTextDisabled
            : onInk
            ? t.colorTextOnInk
            : t.colorTextSecondary);
    final disc = onInk ? t.colorBorderOnInk : t.colorSurfaceCard;
    return Tooltip(
      message: tooltip,
      child: Semantics(
        button: true,
        enabled: onPressed != null,
        label: tooltip,
        excludeSemantics: true,
        onTap: onPressed,
        child: Pressable(
          button: false,
          onTap: onPressed,
          borderRadius: BorderRadius.circular(CosMobileLayout.touchTarget),
          child: SizedBox.square(
            dimension: CosMobileLayout.touchTarget,
            child: Center(
              child: Container(
                width: 40,
                height: 40,
                decoration: filled
                    ? BoxDecoration(
                        color: disc,
                        shape: BoxShape.circle,
                        border: onInk
                            ? null
                            : Border.all(color: t.colorBorderHairline),
                      )
                    : null,
                child: Stack(
                  alignment: Alignment.center,
                  children: [
                    Icon(icon, size: 22, color: fg),
                    if (badge)
                      PositionedDirectional(
                        top: 9,
                        end: 10,
                        child: Container(
                          width: 8,
                          height: 8,
                          decoration: BoxDecoration(
                            color: t.colorSemanticDanger,
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: onInk
                                  ? t.colorSurfaceInk
                                  : t.colorSurfaceCard,
                              width: 1.5,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
