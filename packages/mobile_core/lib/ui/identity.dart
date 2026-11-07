import 'package:flutter/material.dart';

import '../theme/cos_tokens.dart';
import 'foundation.dart';

/// A person: their photo when there is one, otherwise their initials on a
/// tint chosen from their name - so a child is the same colour on every
/// screen, and a parent learns the colour before the name.
class CosAvatar extends StatelessWidget {
  const CosAvatar({
    super.key,
    required this.name,
    this.size = CosMobileLayout.avatar,
    this.image,
    this.online = false,
    this.ring = false,
    this.icon,
    this.onInk = false,
  });

  final String name;
  final double size;
  final ImageProvider? image;

  /// A live dot: typing now, on the bus now.
  final bool online;

  /// A ring in the accent: the selected child, the speaker.
  final bool ring;

  /// For a group or a channel rather than a person.
  final IconData? icon;

  /// On an ink header, where the tint is the ink's own lighter self.
  final bool onInk;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final hue = CosHueColors.of(name);
    final bg = onInk ? t.colorBorderOnInk : hue.bg(t);
    final ink = onInk ? t.colorTextOnInk : hue.ink(t);

    // A ring takes its room from inside the avatar, so a ringed face lines
    // up with the plain ones above and below it.
    final faceSize = ring ? size - 8 : size;
    Widget face = Container(
      width: faceSize,
      height: faceSize,
      decoration: BoxDecoration(
        color: bg,
        shape: BoxShape.circle,
        image: image == null
            ? null
            : DecorationImage(image: image!, fit: BoxFit.cover),
      ),
      alignment: Alignment.center,
      child: image != null
          ? null
          : icon != null
          ? Icon(icon, size: faceSize * 0.5, color: ink)
          : Text(
              initialsOf(name),
              textScaler: TextScaler.noScaling,
              style: CosMobileType.label.copyWith(
                color: ink,
                fontSize: faceSize * 0.36,
                fontWeight: CosWeight.black,
                height: 1,
              ),
            ),
    );

    if (ring) {
      face = Container(
        padding: const EdgeInsets.all(2),
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          border: Border.all(
            color: onInk ? t.colorAccentLime : t.colorAccentIndigo,
            width: 2,
          ),
        ),
        child: face,
      );
    }

    return Semantics(
      label: name,
      image: true,
      excludeSemantics: true,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          face,
          if (online)
            PositionedDirectional(
              end: 0,
              bottom: 0,
              child: Container(
                width: size * 0.28,
                height: size * 0.28,
                decoration: BoxDecoration(
                  color: t.colorSemanticSuccess,
                  shape: BoxShape.circle,
                  border: Border.all(
                    color: onInk ? t.colorSurfaceInk : t.colorSurfaceCard,
                    width: 2,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Up to three faces overlapping, then "+N": who is in a group.
class AvatarStack extends StatelessWidget {
  const AvatarStack({super.key, required this.names, this.size = 28});

  final List<String> names;
  final double size;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final shown = names.take(3).toList();
    final rest = names.length - shown.length;
    final step = size * 0.68;
    final count = shown.length + (rest > 0 ? 1 : 0);
    return Semantics(
      label: names.join(', '),
      excludeSemantics: true,
      child: SizedBox(
        width: count == 0 ? 0 : step * (count - 1) + size,
        height: size,
        child: Stack(
          children: [
            for (var i = 0; i < shown.length; i++)
              PositionedDirectional(
                start: step * i,
                child: _Bordered(
                  child: CosAvatar(name: shown[i], size: size - 3),
                ),
              ),
            if (rest > 0)
              PositionedDirectional(
                start: step * shown.length,
                child: _Bordered(
                  child: Container(
                    width: size - 3,
                    height: size - 3,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: t.pillSkippedBg,
                      shape: BoxShape.circle,
                    ),
                    child: Text(
                      '+$rest',
                      textScaler: TextScaler.noScaling,
                      style: CosMobileType.caption.copyWith(
                        color: t.pillSkippedInk,
                        fontWeight: CosWeight.bold,
                        fontSize: size * 0.36,
                        height: 1,
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _Bordered extends StatelessWidget {
  const _Bordered({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(1.5),
    decoration: BoxDecoration(
      color: context.tokens.colorSurfaceCard,
      shape: BoxShape.circle,
    ),
    child: child,
  );
}

/// A thing rather than a person: a subject, a module, a kind of file. A
/// rounded tile with a two-letter mark or an icon - the design system's
/// module tile, which prefers marks to icons because no icon set survives
/// forty modules honestly.
class ModuleMark extends StatelessWidget {
  const ModuleMark({
    super.key,
    this.mark,
    this.icon,
    this.hue,
    this.tone,
    this.size = 40,
    this.seed,
  });

  /// One or two letters: "MA", "PH", "FE".
  final String? mark;
  final IconData? icon;

  /// The module tint to paint it in, or one chosen from [seed].
  final CosHue? hue;

  /// A tone instead of a hue, when the mark carries meaning (a done lesson).
  final CosTone? tone;
  final double size;
  final String? seed;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final h = hue ?? CosHueColors.of(seed ?? mark ?? '');
    final bg = tone?.bg(t) ?? h.bg(t);
    final ink = tone?.ink(t) ?? h.ink(t);
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(size * 0.3),
        ),
        child: icon != null
            ? Icon(icon, size: size * 0.5, color: ink)
            : Text(
                (mark ?? '').toUpperCase(),
                textScaler: TextScaler.noScaling,
                style: CosMobileType.label.copyWith(
                  color: ink,
                  fontWeight: CosWeight.black,
                  fontSize: size * 0.32,
                  height: 1,
                ),
              ),
      ),
    );
  }
}

/// A two-letter mark from a subject or course title: "Physics" -> "PH",
/// "Motion and measurement" -> "MM". Hindi keeps its first letter.
String markOf(String title) {
  final words = title
      .trim()
      .split(RegExp(r'\s+'))
      .where((w) => w.isNotEmpty && w[0].toUpperCase() != w[0].toLowerCase())
      .toList();
  if (words.isEmpty) return initialsOf(title);
  if (words.length == 1) {
    final w = words.first.characters;
    return w.take(2).toString().toUpperCase();
  }
  return initialsOf(title);
}
