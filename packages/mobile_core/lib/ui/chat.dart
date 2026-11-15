import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';
import '../theme/cos_tokens.dart';
import 'buttons.dart';
import 'classroom.dart';
import 'foundation.dart';
import 'identity.dart';
import 'motion.dart';
import 'pills.dart';

/// The building blocks of Messages (S3-MOB-16): what a chat looks like, with
/// no networking in it. Each piece takes plain values and callbacks; the
/// feature decides what they are.
///
/// WhatsApp is the reference people bring with them, so the grammar is
/// theirs: own messages on the right in green, others on the left in white,
/// on a doodled wallpaper; the first bubble of a run has a tail, the rest
/// tuck under it; ticks for sent, delivered and read, a clock for a message
/// waiting on the phone. So is the look (S4-MOB-28, the owner's choice): the
/// colours are the `chat` tokens, not the accent. What is ours is the
/// safety: who can read a chat is said on it.

/// Where a message stands on its way to the reader.
enum MessageStatus { queued, sent, delivered, read, failed }

/// Where a bubble sits in a run of messages from the same sender.
enum BubblePosition { single, first, middle, last }

/// The ticks: a clock while it waits on the phone, one tick sent, two
/// delivered, two in the read colour read, and a warning when it failed.
class MessageTicks extends StatelessWidget {
  const MessageTicks({
    super.key,
    required this.status,
    this.onImage = false,
    this.onOwn = false,
  });

  final MessageStatus status;

  /// Drawn over a photo, where everything is the colour of text on ink.
  final bool onImage;

  /// Drawn in my own bubble, where the grey is the bubble's own.
  final bool onOwn;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final quiet = onImage
        ? t.colorTextOnInkSoft
        : onOwn
        ? t.chatOwnMeta
        : t.colorTextMuted;
    final (icon, colour, label) = switch (status) {
      MessageStatus.queued => (
        Icons.schedule_rounded,
        onImage ? quiet : t.stateOfflineInk,
        l.chatStatusQueued,
      ),
      MessageStatus.sent => (Icons.check_rounded, quiet, l.chatStatusSent),
      MessageStatus.delivered => (
        Icons.done_all_rounded,
        quiet,
        l.chatStatusDelivered,
      ),
      MessageStatus.read => (
        Icons.done_all_rounded,
        onImage ? t.colorAccentLime : t.chatRead,
        l.chatStatusRead,
      ),
      MessageStatus.failed => (
        Icons.error_rounded,
        t.colorSemanticDanger,
        l.chatStatusFailed,
      ),
    };
    return Semantics(
      label: label,
      excludeSemantics: true,
      child: Icon(icon, size: 16, color: colour),
    );
  }
}

/// The quoted message inside a reply: who said it, and the start of it.
class ReplyQuote extends StatelessWidget {
  const ReplyQuote({
    super.key,
    required this.name,
    required this.text,
    this.own = false,
    this.onTap,
  });

  final String name;
  final String text;

  /// Sits in one of the reader's own bubbles.
  final bool own;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final hue = CosHueColors.of(name);
    return Pressable(
      onTap: onTap,
      borderRadius: BorderRadius.circular(CosRadius.chip),
      child: Container(
        decoration: BoxDecoration(
          // A shade of whatever bubble it sits in, as WhatsApp does.
          color: t.colorTextPrimary.withValues(alpha: 0.06),
          borderRadius: BorderRadius.circular(CosRadius.chip),
          border: BorderDirectional(
            start: BorderSide(color: hue.ink(t), width: 4),
          ),
        ),
        padding: const EdgeInsetsDirectional.fromSTEB(10, 6, 10, 6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: CosMobileType.caption.copyWith(
                color: hue.ink(t),
                fontWeight: CosWeight.bold,
              ),
            ),
            Text(
              text,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: CosMobileType.caption.copyWith(color: t.colorTextMuted),
            ),
          ],
        ),
      ),
    );
  }
}

/// One reaction under a bubble: the emoji and how many.
@immutable
class Reaction {
  const Reaction(this.emoji, this.count, {this.mine = false});

  final String emoji;
  final int count;

  /// The reader is one of them - drawn in the accent's tint.
  final bool mine;
}

/// The frame every message is drawn in. [MessageBubble] puts text in it;
/// the voice, photo and document bubbles put their own content.
class BubbleFrame extends StatelessWidget {
  const BubbleFrame({
    super.key,
    required this.own,
    required this.child,
    this.position = BubblePosition.single,
    this.senderName,
    this.reply,
    this.reactions = const [],
    this.padding = const EdgeInsets.fromLTRB(12, 8, 12, 8),
    this.onLongPress,
    this.onTap,
    this.semanticLabel,
  });

  final bool own;
  final Widget child;
  final BubblePosition position;

  /// A group's sender, shown over the first bubble of their run.
  final String? senderName;

  /// The quoted message, usually a [ReplyQuote].
  final Widget? reply;
  final List<Reaction> reactions;
  final EdgeInsets padding;

  /// The long-press menu: react, reply, copy, report, withdraw.
  final VoidCallback? onLongPress;
  final VoidCallback? onTap;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    const round = Radius.circular(CosMobileRadius.bubble);
    final startsRun =
        position == BubblePosition.single || position == BubblePosition.first;
    final endsRun =
        position == BubblePosition.single || position == BubblePosition.last;
    // The first bubble of a run squares the sender's top corner and grows a
    // tail from it; the rest of the run tucks in under it, all corners round.
    final radius = !startsRun
        ? const BorderRadiusDirectional.all(round)
        : own
        ? const BorderRadiusDirectional.only(
            topStart: round,
            bottomStart: round,
            bottomEnd: round,
          )
        : const BorderRadiusDirectional.only(
            topEnd: round,
            bottomEnd: round,
            bottomStart: round,
          );
    final rtl = Directionality.of(context) == TextDirection.rtl;
    final resolved = radius.resolve(Directionality.of(context));
    final hue = senderName == null ? null : CosHueColors.of(senderName!);
    // In a class group the bubbles wear the class colour (S4-MOB-35).
    final accent = ClassAccent.maybeOf(context);
    final fill = accent != null && own
        ? accent.ownFill(context)
        : own
        ? t.chatOwn
        : t.chatOther;
    // A tail on the right is mine in LTR and theirs in RTL.
    final tailRight = own != rtl;

    final bubble = Container(
      decoration: BoxDecoration(
        color: fill,
        borderRadius: resolved,
        boxShadow: t.shadowCard,
        border: accent == null
            ? null
            : Border.all(
                color: accent.ink(context).withValues(alpha: own ? 0.7 : 0.35),
                width: own ? 1.5 : 1,
              ),
      ),
      padding: padding,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (senderName != null && !own && startsRun)
            Padding(
              padding: EdgeInsets.only(
                bottom: 2,
                left: padding.left == 0 ? 12 : 0,
                top: padding.top == 0 ? 8 : 0,
              ),
              child: Text(
                senderName!,
                style: CosMobileType.caption.copyWith(
                  color: hue!.ink(t),
                  fontWeight: CosWeight.bold,
                ),
              ),
            ),
          if (reply != null)
            Padding(padding: const EdgeInsets.only(bottom: 6), child: reply),
          child,
        ],
      ),
    );

    final width = MediaQuery.sizeOf(context).width;
    return Semantics(
      container: true,
      label: semanticLabel,
      child: Padding(
        padding: EdgeInsetsDirectional.only(
          top: startsRun ? CosSpace.tight : 2,
          bottom: reactions.isEmpty ? (endsRun ? 2 : 0) : 14,
          // Room for the tail on the sender's side, kept by every bubble of
          // the run so they line up under the first.
          start: own ? 0 : _tail,
          end: own ? _tail : 0,
        ),
        child: Align(
          alignment: own
              ? AlignmentDirectional.centerEnd
              : AlignmentDirectional.centerStart,
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: math.min(width * 0.8, 420)),
            child: GestureDetector(
              onLongPress: onLongPress,
              onTap: onTap,
              child: Stack(
                clipBehavior: Clip.none,
                children: [
                  bubble,
                  if (startsRun)
                    Positioned(
                      top: 0,
                      left: tailRight ? null : -_tail,
                      right: tailRight ? -_tail : null,
                      child: CustomPaint(
                        size: const Size(_tail, _tail + 2),
                        painter: _TailPainter(color: fill, right: tailRight),
                      ),
                    ),
                  if (reactions.isNotEmpty)
                    PositionedDirectional(
                      bottom: -14,
                      end: own ? null : 8,
                      start: own ? 8 : null,
                      child: ReactionsRow(reactions: reactions),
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

/// Behind a conversation: the chat wall, with faint school doodles - books,
/// pencils, stars - tiled across it the way WhatsApp tiles its own. Nothing
/// is read against the doodles; they only tell a chat from every other page.
class ChatWallpaper extends StatelessWidget {
  const ChatWallpaper({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final accent = ClassAccent.maybeOf(context);
    return ColoredBox(
      color: accent?.wall(context) ?? t.chatWallpaper,
      child: CustomPaint(
        painter: _DoodlePainter(t.chatWallpaperMark),
        child: child,
      ),
    );
  }
}

class _DoodlePainter extends CustomPainter {
  _DoodlePainter(this.color);

  final Color color;

  static const _tile = 168.0;

  /// Where each doodle sits in a tile: x, y (0-1), turn (radians), size.
  static const _marks = <(IconData, double, double, double, double)>[
    (Icons.menu_book_rounded, 0.08, 0.06, -0.3, 24),
    (Icons.edit_rounded, 0.46, 0.02, 0.5, 20),
    (Icons.star_border_rounded, 0.80, 0.10, 0.2, 22),
    (Icons.calculate_outlined, 0.26, 0.30, 0.25, 22),
    (Icons.lightbulb_outline_rounded, 0.64, 0.34, -0.4, 22),
    (Icons.science_outlined, 0.04, 0.52, 0.35, 22),
    (Icons.music_note_rounded, 0.42, 0.58, -0.2, 20),
    (Icons.palette_outlined, 0.82, 0.60, 0.3, 22),
    (Icons.sports_soccer_rounded, 0.20, 0.80, 0.0, 20),
    (Icons.school_outlined, 0.58, 0.82, -0.25, 24),
    (Icons.favorite_border_rounded, 0.90, 0.88, 0.4, 16),
  ];

  @override
  void paint(Canvas canvas, Size size) {
    final glyphs = [
      for (final (icon, x, y, turn, px) in _marks)
        (
          TextPainter(
            text: TextSpan(
              text: String.fromCharCode(icon.codePoint),
              style: TextStyle(
                fontFamily: icon.fontFamily,
                package: icon.fontPackage,
                fontSize: px,
                color: color,
              ),
            ),
            textDirection: TextDirection.ltr,
          )..layout(),
          x,
          y,
          turn,
        ),
    ];
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    for (var ty = 0.0; ty < size.height; ty += _tile) {
      for (var tx = 0.0; tx < size.width; tx += _tile) {
        for (final (p, x, y, turn) in glyphs) {
          canvas
            ..save()
            ..translate(tx + x * _tile, ty + y * _tile)
            ..rotate(turn);
          p.paint(canvas, Offset.zero);
          canvas.restore();
        }
      }
    }
    canvas.restore();
    for (final (p, _, _, _) in glyphs) {
      p.dispose();
    }
  }

  @override
  bool shouldRepaint(_DoodlePainter old) => old.color != color;
}

/// How far a bubble's tail reaches past its square corner.
const double _tail = 8;

/// The tail: a curved wedge from the bubble's square top corner, pointing
/// out at the sender's side.
class _TailPainter extends CustomPainter {
  _TailPainter({required this.color, required this.right});

  final Color color;

  /// Points right (my bubble in LTR); otherwise left.
  final bool right;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    // Drawn pointing left, then mirrored. The wedge's inner edge overlaps
    // the bubble by a pixel so no seam shows between them.
    final path = Path()
      ..moveTo(w + 1, 0)
      ..lineTo(1.5, 0)
      ..quadraticBezierTo(-0.5, 0, 0.8, 1.6)
      ..lineTo(w + 1, h)
      ..close();
    if (right) {
      canvas
        ..translate(w, 0)
        ..scale(-1, 1);
    }
    canvas.drawPath(path, Paint()..color = color);
  }

  @override
  bool shouldRepaint(_TailPainter old) =>
      old.color != color || old.right != right;
}

/// The reactions pinned under a bubble.
class ReactionsRow extends StatelessWidget {
  const ReactionsRow({super.key, required this.reactions});

  final List<Reaction> reactions;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final r in reactions) ...[
          Semantics(
            label: l.chatReactions(r.count, r.emoji),
            excludeSemantics: true,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: r.mine ? t.chatOwn : t.chatOther,
                borderRadius: BorderRadius.circular(CosRadius.pill),
                border: Border.all(
                  color: r.mine ? t.chatAction : t.colorBorderHairline,
                ),
              ),
              child: Text(
                r.count > 1 ? '${r.emoji} ${r.count}' : r.emoji,
                textScaler: TextScaler.noScaling,
                style: CosMobileType.caption.copyWith(
                  color: t.colorTextSecondary,
                  fontWeight: CosWeight.bold,
                  height: 1.3,
                  fontFeatures: tabularFigures,
                ),
              ),
            ),
          ),
          const SizedBox(width: 4),
        ],
      ],
    );
  }
}

/// The time, "edited" and the ticks, at the foot of a bubble.
class _Meta extends StatelessWidget {
  const _Meta({
    required this.time,
    this.status,
    this.edited = false,
    this.onImage = false,
    this.own = false,
  });

  final String time;
  final MessageStatus? status;
  final bool edited;
  final bool onImage;

  /// In my own bubble, whose grey is its own.
  final bool own;

  static TextStyle style(CosTokens t, bool onImage, [bool own = false]) =>
      CosMobileType.caption.copyWith(
        fontSize: 11.5,
        height: 1.2,
        color: onImage
            ? t.colorTextOnInkSoft
            : own
            ? t.chatOwnMeta
            : t.colorTextMuted,
        fontFeatures: tabularFigures,
      );

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (edited) ...[
          Text(l.chatEdited, style: style(t, onImage, own)),
          const SizedBox(width: 4),
        ],
        Text(time, style: style(t, onImage, own)),
        if (status != null) ...[
          const SizedBox(width: 3),
          MessageTicks(status: status!, onImage: onImage, onOwn: own),
        ],
      ],
    );
  }

  /// How wide this will draw, so the text before it can leave room.
  static double widthOf(
    BuildContext context, {
    required String time,
    required bool edited,
    required bool ticks,
  }) {
    final t = context.tokens;
    final scaler = MediaQuery.textScalerOf(context);
    double measure(String s) {
      final p = TextPainter(
        text: TextSpan(text: s, style: style(t, false)),
        textDirection: Directionality.of(context),
        textScaler: scaler,
      )..layout();
      final w = p.width;
      p.dispose();
      return w;
    }

    var w = measure(time);
    if (edited) w += measure(AppLocalizations.of(context).chatEdited) + 4;
    if (ticks) w += 19;
    return w;
  }
}

/// A text message. The time and ticks tuck into the end of the last line
/// when there is room, as people expect, and drop below it when there is not.
class MessageBubble extends StatelessWidget {
  const MessageBubble({
    super.key,
    required this.own,
    required this.text,
    required this.time,
    this.status,
    this.position = BubblePosition.single,
    this.senderName,
    this.reply,
    this.reactions = const [],
    this.edited = false,
    this.withdrawn = false,
    this.withdrawnReason,
    this.onLongPress,
    this.onRetry,
  });

  final bool own;
  final String text;
  final String time;

  /// The reader's own messages only.
  final MessageStatus? status;
  final BubblePosition position;
  final String? senderName;
  final ReplyQuote? reply;
  final List<Reaction> reactions;
  final bool edited;

  /// Taken back by its sender: the bubble stays, the words do not.
  final bool withdrawn;

  /// Why, in the withdrawer's words - shown under the tombstone, so a reader
  /// is never left guessing what happened.
  final String? withdrawnReason;
  final VoidCallback? onLongPress;

  /// For a failed send: the bubble becomes the retry button.
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final shownStatus = own ? status : null;
    final metaWidth = _Meta.widthOf(
      context,
      time: time,
      edited: edited,
      ticks: shownStatus != null,
    );
    final body = withdrawn
        ? Text.rich(
            TextSpan(
              children: [
                WidgetSpan(
                  alignment: PlaceholderAlignment.middle,
                  child: Padding(
                    padding: const EdgeInsetsDirectional.only(end: 4),
                    child: Icon(
                      Icons.block_rounded,
                      size: 16,
                      color: t.colorTextMuted,
                    ),
                  ),
                ),
                TextSpan(text: l.chatWithdrawn),
                if (withdrawnReason != null && withdrawnReason!.isNotEmpty)
                  TextSpan(
                    text: '\n${l.chatWithdrawnReason(withdrawnReason!)}',
                    style: CosMobileType.caption.copyWith(
                      fontStyle: FontStyle.normal,
                    ),
                  ),
                WidgetSpan(child: SizedBox(width: metaWidth + 8)),
              ],
            ),
            style: CosMobileType.body.copyWith(
              color: t.colorTextMuted,
              fontStyle: FontStyle.italic,
            ),
          )
        : Text.rich(
            TextSpan(
              children: [
                TextSpan(text: text),
                // Room at the end of the last line for the time and ticks.
                WidgetSpan(child: SizedBox(width: metaWidth + 8, height: 4)),
              ],
            ),
            style: CosMobileType.body.copyWith(color: t.colorTextPrimary),
          );

    final spoken = [
      if (senderName != null && !own) senderName!,
      if (withdrawn) l.chatWithdrawn else text,
      if (withdrawn && (withdrawnReason?.isNotEmpty ?? false))
        l.chatWithdrawnReason(withdrawnReason!),
      time,
    ].join(', ');

    return BubbleFrame(
      own: own,
      position: position,
      senderName: senderName,
      reply: reply,
      reactions: reactions,
      onLongPress: onLongPress,
      onTap: status == MessageStatus.failed ? onRetry : null,
      semanticLabel: spoken,
      child: Stack(
        children: [
          Padding(padding: const EdgeInsets.only(bottom: 2), child: body),
          PositionedDirectional(
            end: 0,
            bottom: 0,
            child: _Meta(
              time: time,
              status: shownStatus,
              edited: edited,
              own: own,
            ),
          ),
        ],
      ),
    );
  }
}

/// A voice note: play, the waveform filling as it plays, the length.
class VoiceNoteBubble extends StatelessWidget {
  const VoiceNoteBubble({
    super.key,
    required this.own,
    required this.duration,
    required this.waveform,
    required this.time,
    this.progress = 0,
    this.playing = false,
    this.onPlay,
    this.status,
    this.position = BubblePosition.single,
    this.senderName,
    this.reply,
    this.reactions = const [],
  });

  final bool own;
  final ReplyQuote? reply;
  final List<Reaction> reactions;

  /// "0:42".
  final String duration;

  /// Loudness samples, 0-1, as many as there are; drawn as up to 36 bars.
  final List<double> waveform;
  final String time;
  final double progress;
  final bool playing;
  final VoidCallback? onPlay;
  final MessageStatus? status;
  final BubblePosition position;
  final String? senderName;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return BubbleFrame(
      own: own,
      position: position,
      senderName: senderName,
      reply: reply,
      reactions: reactions,
      semanticLabel: l.chatVoiceNote(duration),
      child: SizedBox(
        width: 230,
        child: Row(
          children: [
            Semantics(
              button: true,
              label: playing ? l.lessonPause : l.lessonPlay,
              excludeSemantics: true,
              onTap: onPlay,
              child: Pressable(
                button: false,
                onTap: onPlay,
                borderRadius: BorderRadius.circular(24),
                child: Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    color: t.chatAction,
                    shape: BoxShape.circle,
                  ),
                  child: Swap(
                    child: Icon(
                      playing ? Icons.pause_rounded : Icons.play_arrow_rounded,
                      key: ValueKey(playing),
                      color: t.chatOnAction,
                      size: 26,
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(width: CosSpace.tight + 2),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: [
                  SizedBox(
                    height: 28,
                    child: CustomPaint(
                      painter: _WavePainter(
                        samples: waveform,
                        progress: progress,
                        played: t.chatAction,
                        rest: t.colorBorderStrong,
                      ),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          duration,
                          maxLines: 1,
                          overflow: TextOverflow.fade,
                          softWrap: false,
                          style: _Meta.style(t, false, own),
                        ),
                      ),
                      _Meta(time: time, status: own ? status : null, own: own),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _WavePainter extends CustomPainter {
  _WavePainter({
    required this.samples,
    required this.progress,
    required this.played,
    required this.rest,
  });

  final List<double> samples;
  final double progress;
  final Color played;
  final Color rest;

  @override
  void paint(Canvas canvas, Size size) {
    if (samples.isEmpty) return;
    const bars = 36;
    final step = size.width / bars;
    final paint = Paint()
      ..strokeWidth = math.max(2, step * 0.55)
      ..strokeCap = StrokeCap.round;
    for (var i = 0; i < bars; i++) {
      final s = samples[(i * samples.length / bars).floor()].clamp(0.08, 1.0);
      final h = size.height * s;
      final x = step * i + step / 2;
      paint.color = (i + 0.5) / bars <= progress ? played : rest;
      canvas.drawLine(
        Offset(x, (size.height - h) / 2),
        Offset(x, (size.height + h) / 2),
        paint,
      );
    }
  }

  @override
  bool shouldRepaint(_WavePainter old) =>
      old.progress != progress || old.played != played || old.rest != rest;
}

/// A photo: the picture to the bubble's edge, the time over its corner, a
/// caption under it if there is one.
class ImageBubble extends StatelessWidget {
  const ImageBubble({
    super.key,
    required this.own,
    required this.time,
    this.image,
    this.aspectRatio = 4 / 3,
    this.caption,
    this.status,
    this.position = BubblePosition.single,
    this.senderName,
    this.onOpen,
    this.reply,
    this.reactions = const [],
  });

  final bool own;
  final String time;
  final ReplyQuote? reply;
  final List<Reaction> reactions;

  /// Null while it downloads: a quiet placeholder of the same shape.
  final ImageProvider? image;
  final double aspectRatio;
  final String? caption;
  final MessageStatus? status;
  final BubblePosition position;
  final String? senderName;
  final VoidCallback? onOpen;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final picture = AspectRatio(
      aspectRatio: aspectRatio,
      child: image == null
          ? Container(
              color: t.moduleOperationsBg,
              alignment: Alignment.center,
              child: Icon(
                Icons.image_rounded,
                size: 40,
                color: t.moduleOperationsInk,
              ),
            )
          : Image(image: image!, fit: BoxFit.cover),
    );
    final meta = Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: t.colorSurfaceInk.withValues(alpha: 0.72),
        borderRadius: BorderRadius.circular(CosRadius.pill),
      ),
      child: _Meta(time: time, status: own ? status : null, onImage: true),
    );
    return BubbleFrame(
      own: own,
      position: position,
      senderName: senderName,
      padding: const EdgeInsets.all(4),
      reply: reply == null
          ? null
          : Padding(
              padding: const EdgeInsets.fromLTRB(4, 4, 4, 0),
              child: reply,
            ),
      reactions: reactions,
      onTap: onOpen,
      semanticLabel: [l.chatPhoto, ?caption, time].join(', '),
      child: SizedBox(
        width: 240,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(CosMobileRadius.bubble - 4),
              child: Stack(
                children: [
                  picture,
                  if (caption == null)
                    PositionedDirectional(end: 6, bottom: 6, child: meta),
                ],
              ),
            ),
            if (caption != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 6, 8, 4),
                child: Stack(
                  children: [
                    Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(text: caption),
                          WidgetSpan(
                            child: SizedBox(
                              width:
                                  _Meta.widthOf(
                                    context,
                                    time: time,
                                    edited: false,
                                    ticks: own && status != null,
                                  ) +
                                  8,
                            ),
                          ),
                        ],
                      ),
                      style: CosMobileType.body.copyWith(
                        color: t.colorTextPrimary,
                      ),
                    ),
                    PositionedDirectional(
                      end: 0,
                      bottom: 0,
                      child: _Meta(
                        time: time,
                        status: own ? status : null,
                        own: own,
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// A document: what kind, its name, its size, and the way to open it.
class DocumentBubble extends StatelessWidget {
  const DocumentBubble({
    super.key,
    required this.own,
    required this.name,
    required this.details,
    required this.time,
    this.extension = 'PDF',
    this.status,
    this.position = BubblePosition.single,
    this.senderName,
    this.onOpen,
    this.reply,
    this.reactions = const [],
  });

  final bool own;
  final String name;
  final ReplyQuote? reply;
  final List<Reaction> reactions;

  /// "2 pages · 1.2 MB".
  final String details;
  final String time;
  final String extension;
  final MessageStatus? status;
  final BubblePosition position;
  final String? senderName;
  final VoidCallback? onOpen;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return BubbleFrame(
      own: own,
      position: position,
      senderName: senderName,
      reply: reply,
      reactions: reactions,
      onTap: onOpen,
      semanticLabel: '${l.chatDocument}, $name, $details',
      child: SizedBox(
        width: 240,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(CosSpace.tight + 2),
              decoration: BoxDecoration(
                color: t.colorTextPrimary.withValues(alpha: 0.06),
                borderRadius: BorderRadius.circular(CosRadius.inner),
              ),
              child: Row(
                children: [
                  ModuleMark(mark: extension, hue: CosHue.finance, size: 40),
                  const SizedBox(width: CosSpace.tight + 2),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          name,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: CosMobileType.label.copyWith(
                            color: t.colorTextPrimary,
                          ),
                        ),
                        Text(
                          '$extension · $details',
                          style: CosMobileType.caption.copyWith(
                            color: t.colorTextMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Icon(
                    Icons.download_rounded,
                    color: t.chatAction,
                    semanticLabel: l.chatOpen,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 4),
            Align(
              alignment: AlignmentDirectional.centerEnd,
              child: _Meta(time: time, status: own ? status : null, own: own),
            ),
          ],
        ),
      ),
    );
  }
}

/// "Today", "Yesterday", "12 October": the day the messages below were sent.
class DaySeparator extends StatelessWidget {
  const DaySeparator({super.key, required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: CosSpace.base),
      child: Center(
        child: Semantics(
          header: true,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            decoration: BoxDecoration(
              color: t.chatOther,
              borderRadius: BorderRadius.circular(CosRadius.pill),
              boxShadow: t.shadowCard,
            ),
            child: Text(
              label,
              style: CosMobileType.caption.copyWith(
                color: t.colorTextMuted,
                fontWeight: CosWeight.bold,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Something the chat says about itself: "Ms. Rao added Aarav".
class SystemNotice extends StatelessWidget {
  const SystemNotice({super.key, required this.text, this.icon});

  final String text;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: CosSpace.tight),
      child: Center(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: t.pillSkippedBg,
            borderRadius: BorderRadius.circular(CosRadius.inner),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[
                Icon(icon, size: 14, color: t.pillSkippedInk),
                const SizedBox(width: 6),
              ],
              Flexible(
                child: Text(
                  text,
                  textAlign: TextAlign.center,
                  style: CosMobileType.caption.copyWith(
                    color: t.pillSkippedInk,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Three dots that rise and fall while somebody types. Still dots under
/// reduced motion; TalkBack hears who is typing.
class TypingIndicator extends StatefulWidget {
  const TypingIndicator({super.key, this.name});

  /// Who is typing, in a group.
  final String? name;

  @override
  State<TypingIndicator> createState() => _TypingIndicatorState();
}

class _TypingIndicatorState extends State<TypingIndicator>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1100),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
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
    final l = AppLocalizations.of(context);
    return Semantics(
      liveRegion: true,
      label: widget.name == null
          ? l.chatTyping
          : l.chatTypingName(widget.name!),
      excludeSemantics: true,
      child: BubbleFrame(
        own: false,
        senderName: widget.name,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        child: AnimatedBuilder(
          animation: _c,
          builder: (context, _) => Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              for (var i = 0; i < 3; i++) ...[
                if (i > 0) const SizedBox(width: 5),
                Transform.translate(
                  offset: Offset(
                    0,
                    -3 *
                        math.max(
                          0,
                          math.sin((_c.value - i * 0.16) * math.pi * 2),
                        ),
                  ),
                  child: Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: t.colorTextMuted,
                      shape: BoxShape.circle,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// The message box at the foot of a chat, floating on the wallpaper as
/// WhatsApp's does: a rounded field holding the text, the paperclip and the
/// camera, and beside it a round microphone that becomes a send button the
/// moment there is something to send. A reply in progress sits at the top of
/// the field with a way to cancel.
class ChatComposer extends StatefulWidget {
  const ChatComposer({
    super.key,
    required this.controller,
    required this.onSend,
    this.onAttach,
    this.onCamera,
    this.onVoice,
    this.replyTo,
    this.onCancelReply,
    this.enabled = true,
  });

  final TextEditingController controller;
  final VoidCallback onSend;
  final VoidCallback? onAttach;

  /// A photo straight from the camera; hidden while there is text.
  final VoidCallback? onCamera;
  final VoidCallback? onVoice;

  /// The message being replied to.
  final ReplyQuote? replyTo;
  final VoidCallback? onCancelReply;
  final bool enabled;

  @override
  State<ChatComposer> createState() => _ChatComposerState();
}

class _ChatComposerState extends State<ChatComposer> {
  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    const radius = BorderRadius.all(
      Radius.circular(CosMobileLayout.touchTarget / 2),
    );
    final field = Container(
      decoration: BoxDecoration(
        color: t.chatOther,
        borderRadius: radius,
        boxShadow: t.shadowCard,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (widget.replyTo != null)
            Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(6, 6, 0, 0),
              child: Row(
                children: [
                  Expanded(child: widget.replyTo!),
                  CosIconButton(
                    icon: Icons.close_rounded,
                    tooltip: l.chatCancelReply,
                    onPressed: widget.onCancelReply,
                  ),
                ],
              ),
            ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: TextField(
                  controller: widget.controller,
                  enabled: widget.enabled,
                  minLines: 1,
                  maxLines: 5,
                  textCapitalization: TextCapitalization.sentences,
                  style: CosMobileType.body.copyWith(color: t.colorTextPrimary),
                  decoration: InputDecoration(
                    hintText: l.chatComposerHint,
                    isDense: true,
                    filled: false,
                    contentPadding: const EdgeInsetsDirectional.fromSTEB(
                      18,
                      13,
                      4,
                      13,
                    ),
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    disabledBorder: InputBorder.none,
                  ),
                ),
              ),
              if (widget.onAttach != null)
                Transform.rotate(
                  // WhatsApp's paperclip leans.
                  angle: -math.pi / 4,
                  child: CosIconButton(
                    icon: Icons.attach_file_rounded,
                    tooltip: l.chatAttach,
                    onPressed: widget.enabled ? widget.onAttach : null,
                  ),
                ),
              if (widget.onCamera != null)
                ValueListenableBuilder<TextEditingValue>(
                  valueListenable: widget.controller,
                  builder: (context, value, _) => value.text.trim().isNotEmpty
                      ? const SizedBox(width: 4)
                      : CosIconButton(
                          icon: Icons.photo_camera_outlined,
                          tooltip: l.messagesAttachCamera,
                          onPressed: widget.enabled ? widget.onCamera : null,
                        ),
                ),
            ],
          ),
        ],
      ),
    );
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(6, 4, 6, 6),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(child: field),
            const SizedBox(width: 6),
            ValueListenableBuilder<TextEditingValue>(
              valueListenable: widget.controller,
              builder: (context, value, _) {
                final hasText = value.text.trim().isNotEmpty;
                return Swap(
                  child: _RoundAction(
                    key: ValueKey(hasText),
                    icon: hasText ? Icons.send_rounded : Icons.mic_rounded,
                    tooltip: hasText ? l.chatSend : l.chatRecordVoice,
                    onPressed: !widget.enabled
                        ? null
                        : hasText
                        ? widget.onSend
                        : widget.onVoice,
                  ),
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _RoundAction extends StatelessWidget {
  const _RoundAction({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Tooltip(
      message: tooltip,
      child: Semantics(
        button: true,
        label: tooltip,
        enabled: onPressed != null,
        excludeSemantics: true,
        onTap: onPressed,
        child: Pressable(
          button: false,
          onTap: onPressed,
          borderRadius: BorderRadius.circular(24),
          child: Container(
            width: CosMobileLayout.touchTarget,
            height: CosMobileLayout.touchTarget,
            decoration: BoxDecoration(
              color: onPressed == null ? t.pillSkippedBg : t.chatAction,
              shape: BoxShape.circle,
            ),
            child: Icon(
              icon,
              size: 22,
              color: onPressed == null ? t.colorTextDisabled : t.chatOnAction,
            ),
          ),
        ),
      ),
    );
  }
}

/// Who can read this chat, said on the chat: the brief's "trust and safety
/// are visible". A calm strip under the header.
class ModeratedBanner extends StatelessWidget {
  const ModeratedBanner({super.key, this.body});

  /// Overrides the default "Teachers and the school office can read this
  /// chat." - a 1:1 with a pupil says the parent can, too.
  final String? body;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: t.pillReadBg,
        borderRadius: BorderRadius.circular(CosRadius.inner),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.shield_rounded, size: 18, color: t.pillReadInk),
          const SizedBox(width: CosSpace.tight + 2),
          Expanded(
            child: Text.rich(
              TextSpan(
                children: [
                  TextSpan(
                    text: '${l.chatModerated}. ',
                    style: const TextStyle(fontWeight: CosWeight.bold),
                  ),
                  TextSpan(text: body ?? l.chatModeratedBody),
                ],
              ),
              style: CosMobileType.caption.copyWith(color: t.pillReadInk),
            ),
          ),
        ],
      ),
    );
  }
}

/// In place of the composer on a channel only teachers post in.
class AnnouncementBanner extends StatelessWidget {
  const AnnouncementBanner({super.key, this.title, this.body});

  final String? title;
  final String? body;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: t.colorSurfaceCard,
        border: Border(top: BorderSide(color: t.colorBorderHairline)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: CosMobileLayout.gutter,
            vertical: CosSpace.base,
          ),
          child: Row(
            children: [
              ModuleMark(
                icon: Icons.campaign_rounded,
                hue: CosHue.operations,
                size: 40,
              ),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      title ?? l.chatAnnouncementTitle,
                      style: CosMobileType.label.copyWith(
                        color: t.colorTextPrimary,
                      ),
                    ),
                    Text(
                      body ?? l.chatAnnouncementBody,
                      style: CosMobileType.caption.copyWith(
                        color: t.colorTextMuted,
                      ),
                    ),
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

/// A small "Moderator" badge by a name.
class ModeratorBadge extends StatelessWidget {
  const ModeratorBadge({super.key});

  @override
  Widget build(BuildContext context) => StatusPill(
    label: AppLocalizations.of(context).chatModerator,
    tone: CosTone.info,
    icon: Icons.shield_rounded,
  );
}

/// A chat in the list of chats.
class ChatListRow extends StatelessWidget {
  const ChatListRow({
    super.key,
    required this.name,
    required this.preview,
    required this.time,
    this.unread = 0,
    this.pinned = false,
    this.muted = false,
    this.group = false,
    this.typing = false,
    this.draft = false,
    this.ownStatus,
    this.online = false,
    this.onTap,
    this.onLongPress,
  });

  final String name;
  final String preview;
  final String time;
  final int unread;
  final bool pinned;
  final bool muted;
  final bool group;
  final bool typing;

  /// The preview is the reader's own unsent draft.
  final bool draft;

  /// When the last message is the reader's own: its ticks.
  final MessageStatus? ownStatus;
  final bool online;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final fresh = unread > 0;
    final previewStyle = CosMobileType.caption.copyWith(
      fontSize: 14,
      color: fresh ? t.colorTextSecondary : t.colorTextMuted,
      fontWeight: fresh ? CosWeight.semibold : CosWeight.medium,
    );
    final Widget line = typing
        ? Text(
            l.chatTyping,
            style: previewStyle.copyWith(
              color: t.chatAction,
              fontWeight: CosWeight.bold,
            ),
          )
        : Text.rich(
            TextSpan(
              children: [
                if (draft)
                  TextSpan(
                    text: '${l.chatDraft}: ',
                    style: TextStyle(
                      color: t.colorSemanticDanger,
                      fontWeight: CosWeight.bold,
                    ),
                  ),
                if (ownStatus != null) ...[
                  WidgetSpan(
                    alignment: PlaceholderAlignment.middle,
                    child: Padding(
                      padding: const EdgeInsetsDirectional.only(end: 3),
                      child: MessageTicks(status: ownStatus!),
                    ),
                  ),
                ],
                TextSpan(text: preview),
              ],
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: previewStyle,
          );

    final spoken = [
      name,
      if (unread > 0) l.chatUnread(unread),
      if (typing) l.chatTyping else preview,
      time,
      if (pinned) l.chatPinned,
      if (muted) l.chatMuted,
    ].join(', ');

    return Pressable(
      onTap: onTap,
      onLongPress: onLongPress,
      semanticLabel: spoken,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 76),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: CosMobileLayout.gutter,
            vertical: 10,
          ),
          child: Row(
            children: [
              CosAvatar(
                name: name,
                size: 52,
                online: online,
                icon: group ? Icons.groups_rounded : null,
              ),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: CosMobileType.subtitle.copyWith(
                              color: t.colorTextPrimary,
                            ),
                          ),
                        ),
                        const SizedBox(width: CosSpace.tight),
                        Text(
                          time,
                          style: CosMobileType.caption.copyWith(
                            fontSize: 12,
                            color: fresh && !muted
                                ? t.chatAction
                                : t.colorTextMuted,
                            fontWeight: fresh
                                ? CosWeight.bold
                                : CosWeight.medium,
                            fontFeatures: tabularFigures,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 2),
                    Row(
                      children: [
                        Expanded(child: line),
                        if (muted)
                          Padding(
                            padding: const EdgeInsetsDirectional.only(start: 6),
                            child: Icon(
                              Icons.notifications_off_rounded,
                              size: 16,
                              color: t.colorTextFaint,
                            ),
                          ),
                        if (pinned)
                          Padding(
                            padding: const EdgeInsetsDirectional.only(start: 6),
                            child: Icon(
                              Icons.push_pin_rounded,
                              size: 16,
                              color: t.colorTextFaint,
                            ),
                          ),
                        if (unread > 0)
                          Padding(
                            padding: const EdgeInsetsDirectional.only(start: 6),
                            child: CountBadge(
                              count: unread,
                              muted: muted,
                              chat: true,
                            ),
                          ),
                      ],
                    ),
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

/// A chat's header: who, and either how many and who moderates, or that
/// somebody is typing.
class ChatHeaderTitle extends StatelessWidget {
  const ChatHeaderTitle({
    super.key,
    required this.name,
    this.subtitle,
    this.group = false,
    this.typing,
    this.moderated = false,
  });

  final String name;
  final String? subtitle;
  final bool group;

  /// Who is typing now; replaces the subtitle while they do.
  final String? typing;
  final bool moderated;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final line = typing != null
        ? (group ? l.chatTypingName(typing!) : l.chatTyping)
        : subtitle;
    return Row(
      children: [
        CosAvatar(
          name: name,
          size: 40,
          icon: group ? Icons.groups_rounded : null,
        ),
        const SizedBox(width: CosSpace.base),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  Flexible(
                    child: Text(
                      name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: CosMobileType.subtitle.copyWith(
                        color: t.colorTextPrimary,
                      ),
                    ),
                  ),
                  if (moderated) ...[
                    const SizedBox(width: 6),
                    Icon(
                      Icons.shield_rounded,
                      size: 16,
                      color: t.pillReadInk,
                      semanticLabel: l.chatModerated,
                    ),
                  ],
                ],
              ),
              if (line != null)
                Text(
                  line,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: CosMobileType.caption.copyWith(
                    color: typing != null ? t.chatAction : t.colorTextMuted,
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
