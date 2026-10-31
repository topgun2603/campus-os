import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/physics.dart';

import '../theme/ais_tokens.dart';
import 'foundation.dart';

/// Motion with a purpose, and only that.
///
/// Four kinds of movement exist in the apps, and these are their widgets:
///
/// * a press answers the finger - [Pressable];
/// * something arrives - [Appear], staggered down a list;
/// * a value fills to what it is - [AnimatedFill], [AnimatedCount];
/// * a state changes in place - [PopIn], for the tick that says "done".
///
/// Each reads `context.reduceMotion` and, when the phone asked for less
/// motion, skips to the end. Nothing here loops except a skeleton's shimmer and
/// a typing indicator, and both stop under reduced motion too.
///
/// The press: a spring rather than a duration (tokens.json, motion.pressSpring),
/// because a press is released at a time nobody can predict.
class Pressable extends StatefulWidget {
  const Pressable({
    super.key,
    required this.child,
    this.onTap,
    this.onLongPress,
    this.borderRadius,
    this.semanticLabel,
    this.button = true,
    this.decoration,
  });

  final Widget child;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final BorderRadius? borderRadius;

  /// The surface to press - a card's fill, border and shadow - drawn under
  /// the ripple and scaled with it.
  final Decoration? decoration;

  /// Read by TalkBack instead of the child's own text, when the child is a
  /// picture or a sentence too long to be a label.
  final String? semanticLabel;
  final bool button;

  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable>
    with SingleTickerProviderStateMixin {
  late final AnimationController _scale = AnimationController.unbounded(
    vsync: this,
    value: 1,
  );

  static const _spring = SpringDescription(
    mass: 1,
    stiffness: AisMotion.pressStiffness,
    damping: AisMotion.pressDamping,
  );

  void _press(bool down) {
    if (context.reduceMotion) return;
    _scale.animateWith(
      SpringSimulation(
        _spring,
        _scale.value,
        down ? AisMotion.pressScale : 1,
        _scale.velocity,
      ),
    );
  }

  @override
  void dispose() {
    _scale.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final enabled = widget.onTap != null || widget.onLongPress != null;
    Widget child = Material(
      type: MaterialType.transparency,
      child: InkWell(
        onTap: widget.onTap,
        onLongPress: widget.onLongPress,
        onHighlightChanged: enabled ? _press : null,
        borderRadius: widget.borderRadius,
        excludeFromSemantics: widget.semanticLabel != null,
        child: widget.child,
      ),
    );
    if (widget.decoration != null) {
      // The surface under the ink, so the ripple shows on it and the whole
      // card - not only its words - answers the press.
      child = DecoratedBox(
        decoration: widget.decoration!,
        child: ClipRRect(
          borderRadius: widget.borderRadius ?? BorderRadius.zero,
          child: child,
        ),
      );
    }
    // A Transform never claims a hit for itself, which makes a tap on the
    // widget look missed to a test, and to anything else asking "what is
    // here?". MetaData claims it whenever a child is hit.
    child = MetaData(
      behavior: HitTestBehavior.deferToChild,
      child: AnimatedBuilder(
        animation: _scale,
        builder: (context, child) =>
            Transform.scale(scale: _scale.value, child: child),
        child: child,
      ),
    );
    if (widget.semanticLabel != null) {
      child = Semantics(
        button: widget.button,
        enabled: enabled,
        label: widget.semanticLabel,
        onTap: widget.onTap,
        excludeSemantics: true,
        child: child,
      );
    }
    return child;
  }
}

/// Arrives: fades in and rises a few pixels, once, when first built.
///
/// [index] staggers a list - each item [AisMobileMotion.stagger] after the
/// last, capped at the sixth so a long list is not still arriving when the
/// reader has started scrolling.
class Appear extends StatefulWidget {
  const Appear({super.key, required this.child, this.index = 0});

  final Widget child;
  final int index;

  @override
  State<Appear> createState() => _AppearState();
}

class _AppearState extends State<Appear> with SingleTickerProviderStateMixin {
  // The delay is the front of one longer animation rather than a timer, so
  // nothing is left pending when the screen closes early.
  late final Duration _delay =
      AisMobileMotion.stagger * math.min(widget.index, 6);
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: AisMobileMotion.enter + _delay,
  );
  late final Animation<double> _t = CurvedAnimation(
    parent: _c,
    curve: Interval(
      _delay.inMicroseconds / (AisMobileMotion.enter + _delay).inMicroseconds,
      1,
      curve: AisMotion.ease,
    ),
  );
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    if (context.reduceMotion) {
      _c.value = 1;
    } else {
      _c.forward();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _t,
    builder: (context, child) => Opacity(
      opacity: _t.value,
      child: Transform.translate(
        offset: Offset(0, (1 - _t.value) * AisSpace.tight),
        child: child,
      ),
    ),
    child: widget.child,
  );
}

/// A value from 0 to 1 that fills to where it is, and moves from there when
/// it changes. The builder draws it - a ring, a bar, a chart.
class AnimatedFill extends StatelessWidget {
  const AnimatedFill({
    super.key,
    required this.value,
    required this.builder,
    this.duration = AisMobileMotion.fill,
  });

  final double value;
  final Duration duration;
  final Widget Function(BuildContext context, double value) builder;

  @override
  Widget build(BuildContext context) {
    final target = value.clamp(0.0, 1.0);
    if (context.reduceMotion) return builder(context, target);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: target),
      duration: duration,
      curve: AisMotion.ease,
      builder: (context, v, _) => builder(context, v),
    );
  }
}

/// A whole number that counts up to itself - a stat landing, a streak
/// growing. The words around it are the label; this is only the figure.
class AnimatedCount extends StatelessWidget {
  const AnimatedCount({
    super.key,
    required this.value,
    required this.style,
    this.format,
  });

  final int value;
  final TextStyle style;
  final String Function(int value)? format;

  @override
  Widget build(BuildContext context) {
    final f = format ?? (int v) => '$v';
    final shown = style.copyWith(fontFeatures: tabularFigures);
    if (context.reduceMotion) return Text(f(value), style: shown);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: value.toDouble()),
      duration: AisMobileMotion.fill,
      curve: AisMotion.ease,
      builder: (context, v, _) =>
          Text(f(v.round()), style: shown, semanticsLabel: f(value)),
    );
  }
}

/// Grows into place with a small overshoot: the tick on a button that has
/// just done its job, a badge earned. When [visible] turns false it leaves
/// without ceremony.
class PopIn extends StatelessWidget {
  const PopIn({super.key, required this.child, this.visible = true});

  final Widget child;
  final bool visible;

  @override
  Widget build(BuildContext context) {
    if (!visible) return const SizedBox.shrink();
    if (context.reduceMotion) return child;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0.4, end: 1),
      duration: AisMotion.slow,
      curve: Curves.easeOutBack,
      builder: (context, s, child) => Opacity(
        opacity: ((s - 0.4) / 0.6).clamp(0.0, 1.0),
        child: Transform.scale(scale: s, child: child),
      ),
      child: child,
    );
  }
}

/// Swaps one child for another with a quick cross-fade - a label changing,
/// a mic becoming a send button. Keys tell it what changed.
class Swap extends StatelessWidget {
  const Swap({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => AnimatedSwitcher(
    duration: context.reduceMotion ? Duration.zero : AisMotion.base,
    switchInCurve: AisMotion.ease,
    switchOutCurve: AisMotion.ease,
    transitionBuilder: (child, a) => FadeTransition(
      opacity: a,
      child: ScaleTransition(
        scale: Tween<double>(begin: 0.85, end: 1).animate(a),
        child: child,
      ),
    ),
    child: child,
  );
}
