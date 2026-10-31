import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../l10n/app_localizations.dart';
import '../../theme/ais_tokens.dart';
import '../../ui/kit.dart';
import '../learn_parts.dart';
import 'doubts_models.dart';

/// "12 m", "3 h", "2 d": how long ago, short, for a list.
String agoOf(AppLocalizations l, DateTime at) {
  final minutes = clock.now().difference(at).inMinutes.clamp(0, 1 << 30);
  if (minutes < 1) return l.learnAgoNow;
  if (minutes < 60) return l.learnAgoMinutes(minutes);
  final hours = (minutes / 60).round();
  if (hours < 24) return l.learnAgoHours(hours);
  return l.learnAgoDays((hours / 24).round());
}

/// A thread's messages as bubbles, WhatsApp's grammar: the reader's own on
/// the right in the accent's tint, others on the left with their name, a
/// day separator where the day changes, consecutive messages from one person
/// grouped. A reply carries the message it answers, quoted.
List<Widget> threadBubbles(
  BuildContext context, {
  required List<ChannelMessage> messages,
  required String? me,
  void Function(ChannelMessage message)? onLongPress,
}) {
  final l = AppLocalizations.of(context);
  final locale = Localizations.localeOf(context).toLanguageTag();
  final byId = {for (final m in messages) m.id: m};
  final now = clock.now();
  final today = DateTime(now.year, now.month, now.day);
  String dayLabel(DateTime d) {
    final day = DateTime(d.year, d.month, d.day);
    final diff = today.difference(day).inDays;
    if (diff == 0) return l.chatToday;
    if (diff == 1) return l.chatYesterday;
    return DateFormat.MMMMEEEEd(locale).format(d);
  }

  final out = <Widget>[];
  DateTime? lastDay;
  for (var i = 0; i < messages.length; i++) {
    final m = messages[i];
    final day = DateTime(
      m.receivedAt.year,
      m.receivedAt.month,
      m.receivedAt.day,
    );
    if (lastDay != day) {
      out.add(DaySeparator(label: dayLabel(m.receivedAt)));
      lastDay = day;
    }
    bool same(ChannelMessage? o) =>
        o != null &&
        o.authorUserId == m.authorUserId &&
        o.receivedAt.difference(m.receivedAt).inMinutes.abs() < 5 &&
        DateTime(o.receivedAt.year, o.receivedAt.month, o.receivedAt.day) ==
            day;
    final before = i > 0 ? messages[i - 1] : null;
    final after = i + 1 < messages.length ? messages[i + 1] : null;
    final position = switch ((same(before), same(after))) {
      (false, false) => BubblePosition.single,
      (false, true) => BubblePosition.first,
      (true, true) => BubblePosition.middle,
      (true, false) => BubblePosition.last,
    };
    final own = me != null && m.authorUserId == me;
    final quoted = m.replyToMessageId == null ? null : byId[m.replyToMessageId];
    out.add(
      Padding(
        key: ValueKey('message-${m.id}'),
        padding: EdgeInsets.only(
          top:
              position == BubblePosition.single ||
                  position == BubblePosition.first
              ? AisSpace.tight
              : 2,
        ),
        child: MessageBubble(
          own: own,
          text: m.withdrawn ? '' : (m.body ?? ''),
          withdrawn: m.withdrawn,
          time: timeOf(context, m.receivedAt),
          status: own
              ? (m.queued ? MessageStatus.queued : MessageStatus.sent)
              : null,
          position: position,
          senderName:
              own ||
                  position == BubblePosition.middle ||
                  position == BubblePosition.last
              ? null
              : m.authorLabel,
          reply: quoted == null
              ? null
              : ReplyQuote(
                  name: quoted.authorUserId == me
                      ? l.chatYou
                      : quoted.authorLabel,
                  text: quoted.withdrawn
                      ? l.chatWithdrawn
                      : (quoted.body ?? ''),
                  own: own,
                ),
          onLongPress: onLongPress == null || m.withdrawn || m.queued
              ? null
              : () => onLongPress(m),
        ),
      ),
    );
  }
  return out;
}
