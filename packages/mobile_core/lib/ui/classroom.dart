import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/cos_tokens.dart';
import 'foundation.dart';
import 'motion.dart';
import 'pills.dart';

/// Classroom cards (S4-MOB-35): the bold, class-coloured look of a teacher's
/// sections and of the class groups in Messages.
///
/// A class has one colour. [ClassHue.of] picks it from the section's id, so
/// "9-B" is the same indigo on the Class tab, in the strip at the top of
/// Messages and in the header of its thread, because people learn colours
/// faster than names. Where the phone knows every section its owner teaches,
/// [ClassHue.assign] shares the hues out so no two of them match (S4-MOB-37:
/// six hues hashed over three classes came out one colour too often).
///
/// A class has two groups, and they must not look alike: Parents wear the
/// class's hue, Pupils its [ClassHue.companion] - a fixed partner from the
/// far side of the palette.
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
  amber(Color(0xFFC2410C), Color(0xFFB45309), Color(0xFFFDBA74)),
  emerald(Color(0xFF047857), Color(0xFF166534), Color(0xFF6EE7B7)),
  sky(Color(0xFF1D4ED8), Color(0xFF0369A1), Color(0xFF7DD3FC)),
  fuchsia(Color(0xFFA21CAF), Color(0xFF86198F), Color(0xFFF0ABFC)),
  slate(Color(0xFF334155), Color(0xFF475569), Color(0xFFCBD5E1)),
  olive(Color(0xFF3F6212), Color(0xFF4D7C0F), Color(0xFFBEF264)),
  honey(Color(0xFF854D0E), Color(0xFFA16207), Color(0xFFFDE047));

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

  /// The hue of the class's other group: Pupils, beside the Parents' own.
  /// Pairs sit far apart on the wheel, and each is the other's partner.
  ClassHue get companion => switch (this) {
    indigo => amber,
    amber => indigo,
    teal => rose,
    rose => teal,
    emerald => fuchsia,
    fuchsia => emerald,
    sky => honey,
    honey => sky,
    slate => olive,
    olive => slate,
  };

  /// A hue for each of [sectionIds], no two alike while the palette lasts.
  ///
  /// Taken in id order, so the answer does not depend on how a list happened
  /// to be sorted. Each section gets its hashed hue unless that is taken,
  /// else the next free one. While it can, a section also stays clear of the
  /// other sections' [companion]s, so one class's Pupils bubble is not
  /// another's Parents colour. Past ten sections the hash is all there is.
  static Map<String, ClassHue> assign(Iterable<String> sectionIds) {
    final ids = sectionIds.toSet().toList()..sort();
    final taken = <ClassHue>{};
    final shades = <ClassHue>{};
    final out = <String, ClassHue>{};
    for (final id in ids) {
      final first = ClassHue.of(id);
      final order = [
        for (var i = 0; i < ClassHue.values.length; i++)
          ClassHue.values[(first.index + i) % ClassHue.values.length],
      ];
      final hue =
          order
              .where(
                (h) => !shades.contains(h) && !shades.contains(h.companion),
              )
              .firstOrNull ??
          order.where((h) => !taken.contains(h)).firstOrNull ??
          first;
      taken.add(hue);
      shades
        ..add(hue)
        ..add(hue.companion);
      out[id] = hue;
    }
    return out;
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
    this.doodle = ClassDoodle.cap,
  });

  final ClassHue hue;

  /// What is drawn, large and faint, in the card's corner: the class's
  /// first subject ([ClassDoodle.forSubject]).
  final ClassDoodle doodle;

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
          child: Stack(
            children: [
              // Under everything, and only ever darker than the gradient:
              // the white text over it gains contrast, never loses it.
              PositionedDirectional(
                top: -22,
                end: 48,
                child: _Doodle(doodle.icon, size: 148, turn: -0.28),
              ),
              PositionedDirectional(
                bottom: -18,
                start: -14,
                child: _Doodle(doodle.small, size: 76, turn: 0.35),
              ),
              Padding(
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
            ],
          ),
        ),
      ),
    );
  }
}

/// The school doodle in a class card's corner, by what the class is taught.
enum ClassDoodle {
  flask(Icons.science_rounded, Icons.bubble_chart_rounded),
  calculator(Icons.calculate_rounded, Icons.percent_rounded),
  book(Icons.menu_book_rounded, Icons.edit_rounded),
  globe(Icons.public_rounded, Icons.explore_rounded),
  palette(Icons.palette_rounded, Icons.brush_rounded),
  note(Icons.music_note_rounded, Icons.graphic_eq_rounded),
  football(Icons.sports_soccer_rounded, Icons.emoji_events_rounded),
  laptop(Icons.laptop_chromebook_rounded, Icons.code_rounded),
  cap(Icons.school_rounded, Icons.edit_rounded);

  const ClassDoodle(this.icon, this.small);

  /// Drawn large in the top corner.
  final IconData icon;

  /// Its smaller friend in the bottom corner.
  final IconData small;

  /// Whole words, most particular first: "Computer Science" is a laptop and
  /// "Social Science" a globe before either is a flask, and "Physical
  /// Education" is a football before "Physics" is.
  static final _rules = <(RegExp, ClassDoodle)>[
    (_words('computer|computers|computing|coding|ict|it|informatics'), laptop),
    (
      _words(
        'social|history|geography|civics|economics|sst|politics|political',
      ),
      globe,
    ),
    (
      _words('pe|pt|physical|sport|sports|games|yoga|athletics|football'),
      football,
    ),
    (_words('math|maths|mathematics|algebra|geometry|arithmetic'), calculator),
    (
      _words(
        'science|sciences|physics|chemistry|biology|evs|environmental|botany|zoology',
      ),
      flask,
    ),
    (_words('art|arts|drawing|craft|crafts|painting'), palette),
    (_words('music|singing|vocal|dance|band'), note),
    (
      _words(
        'english|hindi|tamil|telugu|kannada|malayalam|marathi|bengali|'
        'gujarati|punjabi|urdu|sanskrit|french|german|language|languages|'
        'literature|grammar|reading',
      ),
      book,
    ),
  ];

  static RegExp _words(String any) =>
      RegExp('\\b($any)\\b', caseSensitive: false);

  /// The doodle for a class whose first subject is [subject]; the graduation
  /// cap when there is none, or none we know.
  static ClassDoodle forSubject(String? subject) {
    if (subject == null || subject.trim().isEmpty) return cap;
    for (final (pattern, doodle) in _rules) {
      if (pattern.hasMatch(subject)) return doodle;
    }
    return cap;
  }
}

/// One doodle: an icon, large, tilted, a shade darker than what it is on.
class _Doodle extends StatelessWidget {
  const _Doodle(this.icon, {required this.size, required this.turn});

  final IconData icon;
  final double size;
  final double turn;

  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: ExcludeSemantics(
      child: Transform.rotate(
        angle: turn,
        child: Icon(icon, size: size, color: _doodleInk),
      ),
    ),
  );
}

/// A doodle's ink: black, faint. Darker than any gradient stop, so white
/// text crossing it reads better than beside it.
const Color _doodleInk = Color(0x24000000);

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
    this.accent,
  });

  final ClassHue hue;

  /// The colour of the group this opens, when it is not the card's own: the
  /// icon sits on a chip of it and the unread count is inked in it, so the
  /// button is seen to lead to the bubble and the thread of that colour.
  final ClassHue? accent;
  final String label;
  final IconData icon;
  final int unread;
  final VoidCallback? onPressed;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final enabled = onPressed != null && !busy;
    final tint = accent != null && accent != hue ? accent : null;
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
            Container(
              width: 26,
              height: 26,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: tint == null ? _onClass.withValues(alpha: 0.2) : null,
                gradient: tint?.gradient,
                border: tint == null
                    ? null
                    : Border.all(color: _onClass, width: 1.5),
              ),
              child: Icon(
                icon,
                size: 15,
                color: _onClass.withValues(alpha: enabled ? 1 : 0.6),
              ),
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
            _OnClassBadge(count: unread, hue: tint ?? hue),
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
    this.unopened = false,
  });

  final ClassHue hue;

  /// Nobody has started this group yet: a small bell sits on the bubble.
  final bool unopened;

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
                  )
                else if (unopened && !busy)
                  PositionedDirectional(
                    bottom: -2,
                    end: -4,
                    child: Container(
                      key: const Key('class-bubble-bell'),
                      width: 24,
                      height: 24,
                      decoration: BoxDecoration(
                        color: t.colorSurfaceCard,
                        shape: BoxShape.circle,
                        border: Border.all(color: t.colorBorderHairline),
                      ),
                      child: Icon(
                        Icons.notifications_active_rounded,
                        size: 14,
                        color: hue.ink(context),
                      ),
                    ),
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

/// The chalkboard's own colours. They are a picture of a thing - a green
/// board in a wooden frame - so they are the same in light and dark, as the
/// class gradients are. Chalk on the board is far past 4.5:1.
abstract final class Chalkboard {
  static const Color board = Color(0xFF1F4D3B);
  static const Color boardDeep = Color(0xFF163A2C);
  static const Color wood = Color(0xFF8A5A2B);
  static const Color woodDeep = Color(0xFF6B4423);
  static const Color chalk = Color(0xFFF7F5EA);
  static const Color chalkYellow = Color(0xFFFDE68A);
}

/// The way into Messages, drawn as the classroom's chalkboard (S4-MOB-37):
/// a dark green board in a thin wooden frame, the words in chalk, a formula
/// somebody left in the corner and two sticks of chalk on the ledge. It is
/// not a class, so it does not wear a class's gradient.
class ChalkboardCard extends StatelessWidget {
  const ChalkboardCard({
    super.key,
    required this.title,
    required this.subtitle,
    this.icon = Icons.forum_outlined,
    this.unread = 0,
    this.onTap,
    this.semanticLabel,
  });

  final String title;
  final String subtitle;
  final IconData icon;
  final int unread;
  final VoidCallback? onTap;
  final String? semanticLabel;

  /// The frame's thickness.
  static const double _frame = 4;

  @override
  Widget build(BuildContext context) {
    const outer = BorderRadius.all(Radius.circular(CosMobileRadius.card));
    const inner = BorderRadius.all(
      Radius.circular(CosMobileRadius.card - _frame),
    );
    return Semantics(
      container: true,
      label: semanticLabel,
      child: Pressable(
        onTap: onTap,
        borderRadius: outer,
        decoration: BoxDecoration(
          borderRadius: outer,
          gradient: const LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [Chalkboard.wood, Chalkboard.woodDeep],
          ),
          boxShadow: [
            BoxShadow(
              color: Chalkboard.boardDeep.withValues(alpha: 0.28),
              blurRadius: 14,
              offset: const Offset(0, 6),
            ),
          ],
        ),
        child: Padding(
          padding: const EdgeInsets.all(_frame),
          child: ClipRRect(
            borderRadius: inner,
            child: DecoratedBox(
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [Chalkboard.board, Chalkboard.boardDeep],
                ),
              ),
              child: Stack(
                children: [
                  // Left on the board from the last lesson.
                  PositionedDirectional(
                    top: 5,
                    end: 14,
                    child: ExcludeSemantics(
                      child: Transform.rotate(
                        angle: -0.06,
                        child: Text(
                          'E = mc²',
                          textScaler: TextScaler.noScaling,
                          style: CosMobileType.caption.copyWith(
                            color: Chalkboard.chalk.withValues(alpha: 0.3),
                            fontStyle: FontStyle.italic,
                            fontWeight: CosWeight.semibold,
                          ),
                        ),
                      ),
                    ),
                  ),
                  // Chalk on the ledge.
                  const PositionedDirectional(
                    bottom: 0,
                    end: 22,
                    child: Row(
                      children: [
                        _ChalkStick(Chalkboard.chalk, 16),
                        SizedBox(width: 4),
                        _ChalkStick(Chalkboard.chalkYellow, 10),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.all(
                      CosMobileLayout.cardPadding - _frame + 2,
                    ),
                    child: Row(
                      children: [
                        Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: Chalkboard.chalk.withValues(alpha: 0.75),
                              width: 1.5,
                            ),
                          ),
                          child: Icon(icon, color: Chalkboard.chalk, size: 22),
                        ),
                        const SizedBox(width: CosSpace.base),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                title,
                                style: CosMobileType.title.copyWith(
                                  color: Chalkboard.chalk,
                                ),
                              ),
                              Text(
                                subtitle,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: CosMobileType.caption.copyWith(
                                  color: Chalkboard.chalk.withValues(
                                    alpha: 0.9,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: CosSpace.tight),
                        if (unread > 0)
                          Container(
                            constraints: const BoxConstraints(
                              minWidth: 26,
                              minHeight: 26,
                            ),
                            padding: const EdgeInsets.symmetric(horizontal: 8),
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: Chalkboard.chalk,
                              borderRadius: BorderRadius.circular(
                                CosRadius.pill,
                              ),
                            ),
                            child: Text(
                              unread > 99 ? '99+' : '$unread',
                              style: CosMobileType.caption.copyWith(
                                color: Chalkboard.boardDeep,
                                fontWeight: CosWeight.black,
                                fontFeatures: tabularFigures,
                              ),
                            ),
                          )
                        else
                          const Icon(
                            Icons.chevron_right_rounded,
                            color: Chalkboard.chalk,
                          ),
                      ],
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

class _ChalkStick extends StatelessWidget {
  const _ChalkStick(this.color, this.length);

  final Color color;
  final double length;

  @override
  Widget build(BuildContext context) => Container(
    width: length,
    height: 4,
    decoration: BoxDecoration(
      color: color,
      borderRadius: const BorderRadius.vertical(top: Radius.circular(2)),
    ),
  );
}

/// A paper plane leaves [from] and flies off up the screen: the one small
/// delight when a class group is opened (S4-MOB-37). Half a second, over
/// whatever opens beneath it, touching nothing. A phone that asked for less
/// motion gets none.
void flyPaperPlane(BuildContext from, {required Color color}) {
  if (!from.mounted || from.reduceMotion) return;
  final overlay = Overlay.maybeOf(from, rootOverlay: true);
  final box = from.findRenderObject();
  if (overlay == null || box is! RenderBox || !box.hasSize) return;
  final start = box.localToGlobal(box.size.center(Offset.zero));
  final rtl = Directionality.of(from) == TextDirection.rtl;
  late final OverlayEntry entry;
  entry = OverlayEntry(
    builder: (_) => _PaperPlane(
      start: start,
      rtl: rtl,
      color: color,
      onDone: () => entry.remove(),
    ),
  );
  overlay.insert(entry);
}

class _PaperPlane extends StatefulWidget {
  const _PaperPlane({
    required this.start,
    required this.rtl,
    required this.color,
    required this.onDone,
  });

  final Offset start;
  final bool rtl;
  final Color color;
  final VoidCallback onDone;

  @override
  State<_PaperPlane> createState() => _PaperPlaneState();
}

class _PaperPlaneState extends State<_PaperPlane>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 520),
  );

  static const double _size = 28;

  @override
  void initState() {
    super.initState();
    _c.forward().whenCompleteOrCancel(() {
      if (mounted) widget.onDone();
    });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _c,
    builder: (context, _) {
      final t = Curves.easeOutCubic.transform(_c.value);
      final side = widget.rtl ? -1.0 : 1.0;
      // Out and up, climbing less as it goes: a thrown plane's arc.
      final x = widget.start.dx + side * 150 * t;
      final y = widget.start.dy - 210 * t * (1 - 0.3 * t);
      final fade = _c.value < 0.55 ? 1.0 : 1 - (_c.value - 0.55) / 0.45;
      return Positioned(
        left: x - _size / 2,
        top: y - _size / 2,
        child: IgnorePointer(
          child: ExcludeSemantics(
            child: Opacity(
              opacity: fade.clamp(0.0, 1.0),
              child: Transform.scale(
                scaleX: side * (1 - 0.25 * t),
                scaleY: 1 - 0.25 * t,
                child: Transform.rotate(
                  angle: -0.6,
                  child: Icon(
                    Icons.send_rounded,
                    key: const Key('paper-plane'),
                    size: _size,
                    color: widget.color,
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    },
  );
}
