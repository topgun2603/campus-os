import 'package:clock/clock.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'student_failure.dart';
import 'student_insights.dart';

/// A failed read as one of the design system's screen states.
///
/// Offline is drawn as offline, a refusal as no-permission naming who can
/// change it, and a source that is not built yet as a calm "coming" - never
/// as an empty list. "No results" and "could not ask" are different things to
/// tell a child.
class StudentFailurePanel extends StatelessWidget {
  const StudentFailurePanel({
    super.key,
    required this.error,
    required this.feature,
    required this.errorTitle,
    this.onRetry,
    this.noPermissionTitle,
    this.noPermissionBody,
    this.compact = false,
  });

  final Object error;

  /// What this part of the screen is, for "Timetable is on its way".
  final String feature;
  final String errorTitle;
  final VoidCallback? onRetry;
  final String? noPermissionTitle;
  final String? noPermissionBody;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final failure = StudentFailure.of(error);
    return switch (failure.kind) {
      StudentFailureKind.offline => StatePanel(
        state: ScreenState.offline,
        title: l.offlineTitle,
        message: l.studentOfflineBody,
        action: onRetry == null ? null : l.retry,
        onAction: onRetry,
        compact: compact,
      ),
      StudentFailureKind.forbidden => StatePanel(
        state: ScreenState.noPermission,
        title: noPermissionTitle ?? l.noPermissionTitle,
        message: noPermissionBody ?? l.studentNoPermissionBody,
        compact: compact,
      ),
      StudentFailureKind.notYet => StudentComing(
        feature: feature,
        item: failure.item ?? '',
        compact: compact,
      ),
      StudentFailureKind.notAPupil => StatePanel(
        state: ScreenState.empty,
        title: l.studentNotPupilTitle,
        message: l.studentNotPupilBody,
        illustration: CosIllustrationKind.family,
        compact: compact,
      ),
      // The router is already taking them to sign-in.
      StudentFailureKind.signedOut => const SizedBox.shrink(),
      _ => StatePanel(
        state: ScreenState.error,
        title: errorTitle,
        message: l.studentReadError,
        traceId: failure.requestId,
        action: onRetry == null ? null : l.retry,
        onAction: onRetry,
        compact: compact,
      ),
    };
  }
}

/// A part of the student app whose source is not built yet.
///
/// In a debug build it names the item that brings it, as the kit's
/// [ComingSoon] does; a release build says "coming soon" and no id - a pupil
/// has no use for a backlog number (mobile-wave-b, "Release builds").
class StudentComing extends StatelessWidget {
  const StudentComing({
    super.key,
    required this.feature,
    required this.item,
    this.compact = false,
  });

  final String feature;
  final String item;
  final bool compact;

  /// Overridden by a test that checks what a release build says.
  @visibleForTesting
  static bool? showItem;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final named = (showItem ?? kDebugMode) && item.isNotEmpty;
    if (!compact && named) {
      return ComingSoon(feature: feature, item: item);
    }
    return KeyedSubtree(
      key: ValueKey('coming-$item'),
      child: StatePanel(
        state: ScreenState.empty,
        title: l.comingSoonTitle(feature),
        message: named ? l.comingSoonBody(item) : l.studentComingSoonBody,
        compact: compact,
      ),
    );
  }
}

/// A bell time, "08:40", from minutes after midnight. The same figures in
/// both languages, as the timetable on the classroom wall prints them.
String clockTime(int minutes) =>
    '${(minutes ~/ 60).toString().padLeft(2, '0')}:'
    '${(minutes % 60).toString().padLeft(2, '0')}';

/// "08:40–09:20".
String clockRange(int from, int to) => '${clockTime(from)}–${clockTime(to)}';

/// The weekday's name in the reader's language, from an ISO weekday.
String weekdayName(BuildContext context, int weekday, {bool short = false}) {
  final locale = Localizations.localeOf(context).toLanguageTag();
  // 2024-01-01 was a Monday.
  final date = DateTime(2024, 1, weekday);
  return (short ? DateFormat.E(locale) : DateFormat.EEEE(locale)).format(date);
}

/// "Thursday, 22 October" - the day before the month, as India writes it,
/// in either language.
String longDate(BuildContext context, DateTime date) => DateFormat(
  'EEEE, d MMMM',
  Localizations.localeOf(context).toLanguageTag(),
).format(date);

/// When something is due, in a pupil's words: "Due today", "Due tomorrow",
/// "Due Thu", "Overdue".
String dueWords(AppLocalizations l, BuildContext context, DateTime due) {
  final now = clock.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(due.year, due.month, due.day);
  final days = day.difference(today).inDays;
  if (days < 0) return l.studentOverdue;
  if (days == 0) return l.studentDueToday;
  if (days == 1) return l.studentDueTomorrow;
  return l.studentDueOn(
    DateFormat.E(Localizations.localeOf(context).toLanguageTag()).format(due),
  );
}

/// When a notice was posted: "Today, 09:12", "Yesterday", "18 Oct".
String postedWords(AppLocalizations l, BuildContext context, DateTime at) {
  final now = clock.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(at.year, at.month, at.day);
  final days = today.difference(day).inDays;
  final local = at.toLocal();
  if (days <= 0) return l.studentPostedToday(clockTime(minuteOf(local)));
  if (days == 1) return l.studentPostedYesterday;
  return DateFormat(
    'd MMM',
    Localizations.localeOf(context).toLanguageTag(),
  ).format(local);
}

/// A percentage as a pupil reads it: "78%", one place only when it is not
/// whole ("78.1%").
String pct(double value) {
  final rounded = (value * 10).round() / 10;
  return rounded == rounded.roundToDouble()
      ? '${rounded.round()}%'
      : '${rounded.toStringAsFixed(1)}%';
}

/// Marks without a needless ".0": "62 / 80", "62.5 / 80".
String marksOf(num marks, num total) => '${_n(marks)} / ${_n(total)}';

String _n(num v) => v == v.roundToDouble() ? '${v.round()}' : '$v';
