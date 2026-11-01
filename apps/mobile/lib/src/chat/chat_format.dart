import 'package:clock/clock.dart';
import 'package:flutter/widgets.dart';
import 'package:intl/intl.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'chat_models.dart';

/// How chat says things: times, previews, who someone is to me.

String _locale(BuildContext context) =>
    Localizations.localeOf(context).toString();

/// "9:41 AM" today, "Yesterday", else "12 Oct".
String listTime(BuildContext context, DateTime? at) {
  if (at == null) return '';
  final l = AppLocalizations.of(context);
  final now = clock.now();
  final day = DateTime(at.year, at.month, at.day);
  final today = DateTime(now.year, now.month, now.day);
  final days = today.difference(day).inDays;
  if (days <= 0) return DateFormat.jm(_locale(context)).format(at);
  if (days == 1) return l.chatYesterday;
  return DateFormat.MMMd(_locale(context)).format(at);
}

/// The time on a bubble.
String bubbleTime(BuildContext context, DateTime at) =>
    DateFormat.jm(_locale(context)).format(at);

/// The day separator: "Today", "Yesterday", "Mon, 12 Oct".
String dayLabel(BuildContext context, DateTime at) {
  final l = AppLocalizations.of(context);
  final now = clock.now();
  final days = DateTime(
    now.year,
    now.month,
    now.day,
  ).difference(DateTime(at.year, at.month, at.day)).inDays;
  if (days == 0) return l.chatToday;
  if (days == 1) return l.chatYesterday;
  return DateFormat.MMMEd(_locale(context)).format(at);
}

bool sameDay(DateTime a, DateTime b) =>
    a.year == b.year && a.month == b.month && a.day == b.day;

/// "0:42".
String clockDuration(int? ms) {
  final s = ((ms ?? 0) / 1000).round();
  return '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
}

/// "1.2 MB".
String sizeLabel(int bytes) {
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).round()} KB';
  return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
}

String extensionOf(String name) {
  final dot = name.lastIndexOf('.');
  return dot < 0 || dot == name.length - 1
      ? 'FILE'
      : name.substring(dot + 1).toUpperCase();
}

/// One line for the list and for a quoted reply.
String previewOf(AppLocalizations l, ChatMessage m) {
  if (m.withdrawn) return l.chatWithdrawn;
  final body = m.body?.trim() ?? '';
  if (body.isNotEmpty) return body;
  final a = m.attachments.firstOrNull;
  if (a == null) return '';
  if (a.isVoice) return l.chatVoiceNote(clockDuration(a.durationMs));
  return a.isImage ? l.chatPhoto : l.chatDocument;
}

/// The sentence under a contact's name: "Asha's class teacher · Mathematics".
///
/// [pupil] when the reader is the child: their own teacher is "Your class
/// teacher", not "Arjun Nair's class teacher" (seen on the phone, S3-MOB-18).
String reasonLine(AppLocalizations l, ContactReason r, {bool pupil = false}) {
  final child = r.studentLabel ?? '';
  final what = switch (r.relation) {
    'class_teacher' when pupil => l.messagesRelYourClassTeacher,
    'teacher' when pupil => l.messagesRelYourTeacher,
    'class_teacher' => l.messagesRelClassTeacher(child),
    'teacher' => l.messagesRelTeacher(child),
    'guardian' => l.messagesRelGuardian(child),
    'pupil' => l.messagesRelPupil(child),
    _ => l.messagesRelColleague,
  };
  return [what, ...r.subjects].join(' · ');
}

/// The tick state for a message of mine.
MessageStatus? statusOf(ChatMessage m) => switch (m.receipt) {
  ReceiptState.read => MessageStatus.read,
  ReceiptState.delivered => MessageStatus.delivered,
  _ => MessageStatus.sent,
};
