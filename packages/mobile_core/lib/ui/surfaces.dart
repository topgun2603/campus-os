import 'package:flutter/material.dart';

import '../theme/cos_tokens.dart';
import '../theme/learn_style.dart';
import 'foundation.dart';
import 'motion.dart';

/// Which surface a card is painted on.
///
/// * [surface] - nearly everything: a white (or lifted navy) record card.
/// * [tinted] - a card that carries a tone: a gentle "all good" or "needs a
///   look", in the tone's own tint. Never for decoration.
/// * [ink] - the one card per screen that is not an ordinary record: live,
///   AI, or the money (the design system's mobile rule).
/// * [outline] - a card inside a card, or a row that wants a box.
enum CosCardKind { surface, tinted, ink, outline }

/// A card. The kit's one container.
///
/// Padding, corners and depth come from the tokens; give it a child. With
/// [onTap] the whole card is the target and answers the press.
class CosCard extends StatelessWidget {
  const CosCard({
    super.key,
    required this.child,
    this.kind = CosCardKind.surface,
    this.tone = CosTone.neutral,
    this.onTap,
    this.padding = const EdgeInsets.all(CosMobileLayout.cardPadding),
    this.semanticLabel,
  });

  final Widget child;
  final CosCardKind kind;

  /// The tint of an [CosCardKind.tinted] card.
  final CosTone tone;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry padding;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    // The learning app's cards are rounder and borderless, and sit on a soft
    // shadow instead of a hairline (LearnStyle is null in a school app).
    final learn = LearnStyle.maybeOf(context);
    final radius = BorderRadius.circular(
      learn?.shape.card ?? CosMobileRadius.card,
    );
    final decoration = switch (kind) {
      CosCardKind.surface => BoxDecoration(
        color: t.colorSurfaceCard,
        borderRadius: radius,
        border: learn == null ? Border.all(color: t.colorBorderHairline) : null,
        boxShadow: learn == null ? t.shadowCard : learn.shadow(context),
      ),
      CosCardKind.tinted => BoxDecoration(
        color: tone.bg(t),
        borderRadius: radius,
      ),
      CosCardKind.ink => BoxDecoration(
        color: t.colorSurfaceInk,
        borderRadius: radius,
        boxShadow: t.shadowRaised,
      ),
      CosCardKind.outline => BoxDecoration(
        borderRadius: radius,
        border: Border.all(color: t.colorBorderHairline),
      ),
    };

    Widget content = Padding(padding: padding, child: child);
    if (kind == CosCardKind.ink) {
      // Everything inside an ink card reads on ink without being told.
      content = DefaultTextStyle.merge(
        style: TextStyle(color: t.colorTextOnInk),
        child: IconTheme.merge(
          data: IconThemeData(color: t.colorTextOnInkSoft),
          child: content,
        ),
      );
    }
    if (onTap != null) {
      return Pressable(
        onTap: onTap,
        borderRadius: radius,
        semanticLabel: semanticLabel,
        decoration: decoration,
        child: content,
      );
    }
    return DecoratedBox(decoration: decoration, child: content);
  }
}

/// The heading above a group of cards: a title, and the one action that
/// opens the rest ("See all").
class CosSectionHeader extends StatelessWidget {
  const CosSectionHeader({
    super.key,
    required this.title,
    this.action,
    this.onAction,
    this.padding = const EdgeInsets.fromLTRB(4, CosSpace.tight, 0, 4),
  });

  final String title;
  final String? action;
  final VoidCallback? onAction;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Padding(
      padding: padding,
      child: Row(
        children: [
          Expanded(
            flex: 2,
            child: Semantics(
              header: true,
              child: Text(title, style: context.style(CosMobileType.title)),
            ),
          ),
          if (action != null && onAction != null)
            // Flexible, so at large text the action wraps under itself
            // rather than pushing the title off the screen; held to the end
            // edge, where it sat mid-row on the phone (S3-MOB-18).
            Flexible(
              child: Align(
                alignment: AlignmentDirectional.centerEnd,
                child: TextButton(
                  onPressed: onAction,
                  style: TextButton.styleFrom(
                    foregroundColor: t.colorAccentIndigo,
                    padding: const EdgeInsets.symmetric(
                      horizontal: CosSpace.base,
                    ),
                  ),
                  child: Text(action!, textAlign: TextAlign.end),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// A standing label above a group - the console's section label at a
/// phone's size. Upper case in English; Hindi has no case and keeps its own.
class CosOverline extends StatelessWidget {
  const CosOverline(this.text, {super.key, this.color});

  final String text;
  final Color? color;

  static final _indic = RegExp('[ऀ-ॿ஀-௿]');

  @override
  Widget build(BuildContext context) {
    final style = context.style(
      CosMobileType.overline,
      color ?? context.tokens.colorTextFaint,
    );
    // Tracking pulls a Devanagari word's letters off its head-line, and
    // crowds Tamil's vowel signs, so Hindi and Tamil keep the weight and the
    // size and drop the spacing.
    final indic = _indic.hasMatch(text);
    return Text(
      // A word joiner after each hyphen: a narrow label broke "HALF-YEARLY"
      // across two lines on the phone (S3-MOB-18); it now moves whole.
      text.toUpperCase().replaceAll('-', '-⁠'),
      style: indic ? style.copyWith(letterSpacing: 0) : style,
    );
  }
}

/// Rows in one card, divided by hairlines inset past their leading marks.
class CosListGroup extends StatelessWidget {
  const CosListGroup({super.key, required this.children, this.inset = 68});

  final List<Widget> children;

  /// Where the hairline starts: past the leading mark, like a mail app.
  final double inset;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return CosCard(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0)
              Padding(
                padding: EdgeInsetsDirectional.only(start: inset),
                child: Divider(height: 1, color: t.colorBorderHairline),
              ),
            children[i],
          ],
        ],
      ),
    );
  }
}

/// A screen's column: the gutter on both sides, and centred at
/// [CosMobileLayout.contentMax] on a tablet or a phone on its side.
class CosContent extends StatelessWidget {
  const CosContent({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Center(
    child: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: CosMobileLayout.contentMax),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: CosMobileLayout.gutter),
        child: child,
      ),
    ),
  );
}

/// Vertical rhythm: [children] with [gap] between them. The design system
/// spaces siblings with gaps, never with margins.
class CosStack extends StatelessWidget {
  const CosStack({
    super.key,
    required this.children,
    this.gap = CosSpace.base,
    this.crossAxisAlignment = CrossAxisAlignment.stretch,
  });

  final List<Widget> children;
  final double gap;
  final CrossAxisAlignment crossAxisAlignment;

  @override
  Widget build(BuildContext context) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: crossAxisAlignment,
    children: [
      for (var i = 0; i < children.length; i++) ...[
        if (i > 0) SizedBox(height: gap),
        children[i],
      ],
    ],
  );
}
