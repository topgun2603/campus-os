import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/cos_tokens.dart';
import 'foundation.dart';
import 'motion.dart';
import 'pills.dart';

/// Classroom cards (S4-MOB-35): the bold, class-coloured look of a teacher's
/// sections and of the class groups in Messages.
///
/// A class has one colour, everywhere. [ClassHue.of] picks it from the
/// section's id, so "9-B" is the same indigo on the teacher's Class tab, in
/// the strip at the top of Messages and in the header of its thread - on every
/// phone, for the teacher and for the parents - because people learn colours
/// faster than names.
///
/// Each hue is a pair of deep stops. White reads on both at 4.5:1 or better
/// (checked in `test/ui/classroom_test.dart`), so a card is the same in light
/// and dark and its text is never tinted. Where a hue has to read as ink on a
/// page (a sender's name), [ClassHue.ink] gives the shade that holds contrast
/// on the page it is in.
enum ClassHue {
  indigo(Color(0xFF3730A3), Color(0xFF6D28D9), Color(0xFFA5B4FC)),
  teal(Color(0xFF0F766E), Color(0xFF0E7490), Color(0xFF5EEAD4)),
  rose(Color(0xFFBE123C), Color(0xFF9D174D), Color(0xFFFDA4AF)),
  amber(Color(0xFFB45309), Color(0xFF9A3412), Color(0xFFFCD34D)),
  emerald(Color(0xFF047857), Color(0xFF166534), Color(0xFF6EE7B7)),
  sky(Color(0xFF1D4ED8), Color(0xFF0369A1), Color(0xFF7DD3FC));

  const ClassHue(this.from, this.to, this.light);

  /// The gradient's two deep stops: white text sits on either.
  final Color from;
  final Color to;

  /// The same hue, light enough to read as ink on a dark page.
  final Color light;

  /// A stable hue for [seed] - a section's id.
  static ClassHue of(String seed) {
    var h = 0;
    for (final unit in seed.codeUnits) {
      h = (h * 31 + unit) & 0x7fffffff;
    }
    return ClassHue.values[h % ClassHue.values.length];
  }

  LinearGradient get gradient => LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [from, to],
  );

  /// Ink in this hue on the page the reader has: the deep stop on a light
  /// page, the light one on a dark page.
  Color ink(BuildContext context) =>
      Theme.of(context).brightness == Brightness.dark ? light : from;

  /// A bubble's fill for the reader's own messages: the hue washed into the
  /// chat's own bubble colour, light enough that the ordinary text colours
  /// keep their contrast on it.
  Color ownFill(BuildContext context) {
    final t = context.tokens;
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Color.alphaBlend(
      from.withValues(alpha: dark ? 0.42 : 0.10),
      t.chatOther,
    );
  }

  /// The chat wall in this hue's faint wash.
  Color wall(BuildContext context) {
    final t = context.tokens;
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Color.alphaBlend(
      from.withValues(alpha: dark ? 0.16 : 0.07),
      t.chatWallpaper,
    );
  }
}

/// The class a conversation belongs to, handed down a thread so every bubble
/// draws in the class colour without each one being told.
class ClassAccent extends InheritedWidget {
  const ClassAccent({super.key, required this.hue, required super.child});

  final ClassHue hue;

  static ClassHue? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<ClassAccent>()?.hue;

  @override
  bool updateShouldNotify(ClassAccent old) => old.hue != hue;
}

/// White on the gradient: every text on a class card.
const Color _onClass = Color(0xFFFFFFFF);

/// A section as a hero card: a gradient in the class's own hue, the section
/// large, what it is, a ring for how today's register is going, and the
/// buttons that go on from here. The whole card opens the section; the
/// buttons are their own targets.
class ClassHeroCard extends StatelessWidget {
  const ClassHeroCard({
    super.key,
    required this.hue,
    required this.title,
    this.eyebrow,
    this.subtitle,
    this.chips = const [],
    this.ring,
    this.actions,
    this.onTap,
    this.semanticLabel,
  });

  final ClassHue hue;

  /// The section, large: "9-B".
  final String title;

  /// Over the title: the class, "Grade 9".
  final String? eyebrow;

  /// Under it: the subjects, the room.
  final String? subtitle;

  /// Small facts as pills: class teacher, 38 pupils.
  final List<String> chips;

  /// Today's register, drawn by the caller as a [ClassRing].
  final Widget? ring;

  /// The buttons along the bottom, usually two [ClassGroupButton]s.
  final Widget? actions;
  final VoidCallback? onTap;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    const radius = BorderRadius.all(Radius.circular(CosMobileRadius.card + 4));
    final t = context.tokens;
    return Semantics(
      container: true,
      label: semanticLabel,
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: radius,
          gradient: hue.gradient,
          boxShadow: [
            BoxShadow(
              color: hue.from.withValues(alpha: 0.28),
              blurRadius: 18,
              offset: const Offset(0, 8),
            ),
          ],
        ),
        child: ClipRRect(
          borderRadius: radius,
          child: CustomPaint(
            painter: _CirclesPainter(t.colorTextOnInk.withValues(alpha: 0.08)),
            child: Padding(
              padding: const EdgeInsets.all(CosMobileLayout.cardPadding),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Pressable(
                    onTap: onTap,
                    borderRadius: BorderRadius.circular(
                      CosMobileRadius.control,
                    ),
                    semanticLabel: semanticLabel,
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (eyebrow != null)
                                Text(
                                  eyebrow!.toUpperCase(),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: CosMobileType.overline.copyWith(
                                    color: _onClass.withValues(alpha: 0.86),
                                  ),
                                ),
                              Text(
                                title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: CosMobileType.display.copyWith(
                                  color: _onClass,
                                  fontSize: 32,
                                  height: 1.1,
                                ),
                              ),
                              if (subtitle != null && subtitle!.isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.only(top: 2),
                                  child: Text(
                                    subtitle!,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: CosMobileType.body.copyWith(
                                      color: _onClass.withValues(alpha: 0.92),
                                    ),
                                  ),
                                ),
                              if (chips.isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.only(
                                    top: CosSpace.tight,
                                  ),
                                  child: Wrap(
                                    spacing: 6,
                                    runSpacing: 6,
                                    children: [
                                      for (final c in chips) _ClassChip(c),
                                    ],
                                  ),
                                ),
                            ],
                          ),
                        ),
                        if (ring != null) ...[
                          const SizedBox(width: CosSpace.base),
                          ring!,
                        ],
                      ],
                    ),
                  ),
                  if (actions != null) ...[
                    const SizedBox(height: CosSpace.base),
                    actions!,
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ClassChip extends StatelessWidget {
  const _ClassChip(this.label);

  final String label;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(
      color: _onClass.withValues(alpha: 0.18),
      borderRadius: BorderRadius.circular(CosRadius.pill),
    ),
    child: Text(
      label,
      style: CosMobileType.caption.copyWith(
        color: _onClass,
        fontWeight: CosWeight.bold,
      ),
    ),
  );
}

/// Faint rings in the card's corner: the card's only decoration, and still.
class _CirclesPainter extends CustomPainter {
  _CirclesPainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = color;
    canvas.drawCircle(Offset(size.width * 0.92, size.height * 0.1), 74, paint);
    canvas.drawCircle(Offset(size.width * 0.74, size.height * 0.04), 38, paint);
    canvas.drawCircle(Offset(size.width * 0.04, size.height * 1.02), 56, paint);
  }

  @override
  bool shouldRepaint(_CirclesPainter old) => old.color != color;
}

/// Today's register on a class card: a ring that fills to [value] with the
/// share in the middle, or an empty ring with a dash when nothing is marked.
/// [caption] sits under it: "In the room" or "Not taken".
class ClassRing extends StatelessWidget {
  const ClassRing({
    super.key,
    required this.value,
    required this.caption,
    this.size = 68,
    this.semanticLabel,
  });

  /// 0-1, or null when no register has been taken.
  final double? value;
  final String caption;
  final double size;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final percent = value == null
        ? null
        : (value!.clamp(0.0, 1.0) * 100).round();
    return Semantics(
      label: semanticLabel ?? '$caption ${percent ?? '-'}',
      excludeSemantics: true,
      child: SizedBox(
        width: math.max(size, 76),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox.square(
              dimension: size,
              child: AnimatedFill(
                value: value ?? 0,
                builder: (context, v) => CustomPaint(
                  painter: _ClassRingPainter(v),
                  child: Center(
                    child: Text(
                      percent == null ? '—' : '$percent%',
                      textScaler: TextScaler.noScaling,
                      style: CosMobileType.label.copyWith(
                        color: _onClass,
                        fontSize: size * 0.26,
                        fontWeight: CosWeight.black,
                        fontFeatures: tabularFigures,
                      ),
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 4),
            Text(
              caption,
              maxLines: 2,
              textAlign: TextAlign.center,
              overflow: TextOverflow.ellipsis,
              style: CosMobileType.caption.copyWith(
                color: _onClass.withValues(alpha: 0.92),
                fontSize: 12,
                height: 1.2,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ClassRingPainter extends CustomPainter {
  _ClassRingPainter(this.value);

  final double value;

  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 7.0;
    final r = (Offset.zero & size).deflate(stroke / 2);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(
      r,
      0,
      math.pi * 2,
      false,
      paint..color = _onClass.withValues(alpha: 0.24),
    );
    if (value <= 0) return;
    canvas.drawArc(
      r,
      -math.pi / 2,
      math.pi * 2 * value,
      false,
      paint..color = _onClass,
    );
  }

  @override
  bool shouldRepaint(_ClassRingPainter old) => old.value != value;
}

/// A button on a class card: "Message parents", with how many are unread.
/// Frosted white on the gradient; with [onPressed] null it dims and says
/// nothing is possible, rather than disappearing.
class ClassGroupButton extends StatelessWidget {
  const ClassGroupButton({
    super.key,
    required this.hue,
    required this.label,
    required this.icon,
    this.unread = 0,
    this.onPressed,
    this.busy = false,
  });

  final ClassHue hue;
  final String label;
  final IconData icon;
  final int unread;
  final VoidCallback? onPressed;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final enabled = onPressed != null && !busy;
    final body = Container(
      constraints: const BoxConstraints(minHeight: CosMobileLayout.touchTarget),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: _onClass.withValues(alpha: enabled ? 0.2 : 0.1),
        borderRadius: BorderRadius.circular(CosMobileRadius.control),
        border: Border.all(
          color: _onClass.withValues(alpha: enabled ? 0.55 : 0.25),
        ),
      ),
      child: Row(
        children: [
          if (busy)
            SizedBox.square(
              dimension: 18,
              child: CircularProgressIndicator(
                strokeWidth: 2.5,
                color: _onClass,
                value: context.reduceMotion ? 0.3 : null,
              ),
            )
          else
            Icon(
              icon,
              size: 18,
              color: _onClass.withValues(alpha: enabled ? 1 : 0.6),
            ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              label,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: CosMobileType.label.copyWith(
                color: _onClass.withValues(alpha: enabled ? 1 : 0.7),
              ),
            ),
          ),
          if (unread > 0) ...[
            const SizedBox(width: 6),
            _OnClassBadge(count: unread, hue: hue),
          ],
        ],
      ),
    );
    return Pressable(
      onTap: enabled ? onPressed : null,
      borderRadius: BorderRadius.circular(CosMobileRadius.control),
      child: body,
    );
  }
}

/// An unread count that stands out on the gradient: a white pill with the
/// class's own ink.
class _OnClassBadge extends StatelessWidget {
  const _OnClassBadge({required this.count, required this.hue});

  final int count;
  final ClassHue hue;

  @override
  Widget build(BuildContext context) => Container(
    constraints: const BoxConstraints(minWidth: 22, minHeight: 22),
    padding: const EdgeInsets.symmetric(horizontal: 6),
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: _onClass,
      borderRadius: BorderRadius.circular(CosRadius.pill),
    ),
    child: Text(
      count > 99 ? '99+' : '$count',
      style: CosMobileType.caption.copyWith(
        color: hue.from,
        fontWeight: CosWeight.black,
        fontFeatures: tabularFigures,
      ),
    ),
  );
}

/// One class group in the strip at the top of Messages: a round bubble in the
/// class's gradient with the section on it, a ring that is the class colour
/// while something is unread, and who it is for underneath: "9-B · Parents".
class ClassBubble extends StatelessWidget {
  const ClassBubble({
    super.key,
    required this.hue,
    required this.mark,
    required this.label,
    this.unread = 0,
    this.onTap,
    this.busy = false,
    this.semanticLabel,
  });

  final ClassHue hue;

  /// On the bubble: "9-B".
  final String mark;

  /// Under it: "9-B · Parents".
  final String label;
  final int unread;
  final VoidCallback? onTap;
  final bool busy;
  final String? semanticLabel;

  static const double size = 60;
  static const double width = 84;

  /// The strip's height at the reader's text size: the bubble, its ring, and
  /// two lines of label.
  static double stripHeight(BuildContext context) {
    final line = MediaQuery.textScalerOf(context).scale(13 * 1.3);
    return size + 12 + 4 + line * 2 + 8;
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final fresh = unread > 0;
    return Pressable(
      onTap: busy ? null : onTap,
      borderRadius: BorderRadius.circular(CosMobileRadius.control),
      semanticLabel: semanticLabel ?? label,
      child: SizedBox(
        width: width,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                Container(
                  padding: const EdgeInsets.all(3),
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: fresh ? hue.ink(context) : t.colorBorderHairline,
                      width: fresh ? 3 : 1.5,
                    ),
                  ),
                  child: Container(
                    width: size,
                    height: size,
                    padding: const EdgeInsets.all(6),
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: hue.gradient,
                    ),
                    child: busy
                        ? SizedBox.square(
                            dimension: 22,
                            child: CircularProgressIndicator(
                              strokeWidth: 2.5,
                              color: _onClass,
                              value: context.reduceMotion ? 0.3 : null,
                            ),
                          )
                        : FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(
                              mark,
                              textScaler: TextScaler.noScaling,
                              style: CosMobileType.title.copyWith(
                                color: _onClass,
                                fontWeight: CosWeight.black,
                              ),
                            ),
                          ),
                  ),
                ),
                if (fresh)
                  PositionedDirectional(
                    top: -2,
                    end: -4,
                    child: CountBadge(count: unread, chat: true),
                  ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              label,
              maxLines: 2,
              textAlign: TextAlign.center,
              overflow: TextOverflow.ellipsis,
              style: CosMobileType.caption.copyWith(
                color: fresh ? t.colorTextPrimary : t.colorTextSecondary,
                fontWeight: fresh ? CosWeight.bold : CosWeight.semibold,
                height: 1.3,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A group thread's header: the class's gradient, its section as a badge,
/// the audience and how many are in it. Sits as the app bar's flexible
/// background; the title is the group's name in white.
class ClassHeaderTitle extends StatelessWidget {
  const ClassHeaderTitle({
    super.key,
    required this.hue,
    required this.mark,
    required this.name,
    this.subtitle,
    this.typing,
  });

  final ClassHue hue;
  final String mark;
  final String name;

  /// "Parents · 61 members".
  final String? subtitle;

  /// Replaces [subtitle] while somebody is typing.
  final String? typing;

  @override
  Widget build(BuildContext context) {
    final line = typing ?? subtitle;
    return Row(
      children: [
        Container(
          width: 42,
          height: 42,
          padding: const EdgeInsets.all(4),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: _onClass.withValues(alpha: 0.2),
            borderRadius: BorderRadius.circular(13),
            border: Border.all(color: _onClass.withValues(alpha: 0.6)),
          ),
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              mark,
              textScaler: TextScaler.noScaling,
              style: CosMobileType.label.copyWith(
                color: _onClass,
                fontWeight: CosWeight.black,
              ),
            ),
          ),
        ),
        const SizedBox(width: CosSpace.base),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: CosMobileType.subtitle.copyWith(color: _onClass),
              ),
              if (line != null)
                Text(
                  line,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: CosMobileType.caption.copyWith(
                    color: _onClass.withValues(alpha: 0.92),
                    fontWeight: typing != null
                        ? CosWeight.bold
                        : CosWeight.medium,
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}
