import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';
import '../theme/cos_tokens.dart';
import 'foundation.dart';

/// A school day as a register records it - including the two facts a
/// [WeekStrip] cannot say: a day nobody has marked yet, and a day the child
/// was there for some periods and not others.
///
/// Unmarked is not present. The attendance API says so in as many words
/// ("a student missing from the list has not been marked, which is a
/// different fact from being marked present"), so a calendar that drew an
/// unmarked day as a tick - or as a holiday - would be the lie it refuses.
enum AttendanceDay {
  present,
  late,
  absent,

  /// Marked by period, present for some and absent for others.
  partial,

  /// A school day in the past with no mark at all.
  unmarked,

  /// A day the school does not sit: a Sunday, or a Saturday at a school that
  /// never marks Saturdays.
  noSchool,

  /// Today or later, with no mark yet.
  upcoming,
}

extension AttendanceDayWords on AttendanceDay {
  /// The word TalkBack reads, and the legend shows.
  String word(AppLocalizations l) => switch (this) {
    AttendanceDay.present => l.dayPresent,
    AttendanceDay.late => l.dayLate,
    AttendanceDay.absent => l.dayAbsent,
    AttendanceDay.partial => l.dayPartial,
    AttendanceDay.unmarked => l.dayUnmarked,
    AttendanceDay.noSchool => l.dayNoSchool,
    AttendanceDay.upcoming => l.dayUpcoming,
  };
}

/// Colours and the icon for one day. Never colour alone: every marked state
/// has its own icon as well (design.md, charts).
({Color bg, Color ink, IconData? icon, Color? border}) _look(
  CosTokens t,
  AttendanceDay d,
) => switch (d) {
  AttendanceDay.present => (
    bg: t.colorSemanticSuccess,
    ink: t.colorTextOnAccent,
    icon: Icons.check_rounded,
    border: null,
  ),
  AttendanceDay.late => (
    bg: t.pillPendingBg,
    ink: t.pillPendingInk,
    icon: Icons.schedule_rounded,
    border: null,
  ),
  AttendanceDay.absent => (
    bg: t.pillHighRiskBg,
    ink: t.pillHighRiskInk,
    icon: Icons.close_rounded,
    border: null,
  ),
  AttendanceDay.partial => (
    bg: t.pillReadBg,
    ink: t.pillReadInk,
    icon: Icons.contrast_rounded,
    border: null,
  ),
  AttendanceDay.unmarked => (
    bg: t.colorSurfaceCard,
    ink: t.colorTextMuted,
    icon: Icons.more_horiz_rounded,
    border: t.colorBorderStrong,
  ),
  AttendanceDay.noSchool => (
    bg: t.pillSkippedBg,
    ink: t.pillSkippedInk,
    icon: null,
    border: null,
  ),
  AttendanceDay.upcoming => (
    bg: t.colorSurfaceCard,
    ink: t.colorTextDisabled,
    icon: null,
    border: t.colorBorderHairline,
  ),
};

/// One day's disc: the state's colour, its icon, nothing else.
class AttendanceDisc extends StatelessWidget {
  const AttendanceDisc(this.day, {super.key, this.size = 32});

  final AttendanceDay day;
  final double size;

  @override
  Widget build(BuildContext context) {
    final look = _look(context.tokens, day);
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: look.bg,
        shape: BoxShape.circle,
        border: look.border == null
            ? null
            : Border.all(color: look.border!, width: 1.5),
      ),
      child: look.icon == null
          ? null
          : Icon(look.icon, size: size * 0.56, color: look.ink),
    );
  }
}

/// A school week in a row - the home's "this week" at a glance - with the
/// unmarked and part-day states [WeekStrip] has no words for.
class AttendanceWeek extends StatelessWidget {
  const AttendanceWeek({
    super.key,
    required this.days,
    required this.labels,
    this.today,
  });

  final List<AttendanceDay> days;

  /// Short day names, from intl so Hindi gets its own.
  final List<String> labels;

  /// Which of [days] is today; its label is drawn bold.
  final int? today;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Row(
      children: [
        for (var i = 0; i < days.length; i++)
          Expanded(
            child: Semantics(
              label: '${labels[i]}: ${days[i].word(l)}',
              container: true,
              excludeSemantics: true,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  AttendanceDisc(days[i]),
                  const SizedBox(height: 6),
                  Text(
                    labels[i],
                    maxLines: 1,
                    overflow: TextOverflow.clip,
                    style: CosMobileType.caption.copyWith(
                      fontSize: 12,
                      color: i == today ? t.colorTextPrimary : t.colorTextMuted,
                      fontWeight: i == today
                          ? CosWeight.bold
                          : CosWeight.medium,
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

/// A month of school days, Monday first: each day its number on the state's
/// colour, with the state's icon under it.
///
/// A picture, not a control: seven columns on a 360dp phone are 41dp each,
/// under the 48dp a thumb needs, so the days are not buttons. The screen
/// lists what needs words - an absence and its note - under the calendar.
class AttendanceMonth extends StatelessWidget {
  const AttendanceMonth({
    super.key,
    required this.month,
    required this.dayOf,
    required this.weekdayLabels,
    required this.dateLabel,
  });

  /// Any day in the month to draw.
  final DateTime month;

  /// The state of each day of [month].
  final AttendanceDay Function(DateTime day) dayOf;

  /// Seven short day names, Monday first.
  final List<String> weekdayLabels;

  /// "14 October", for TalkBack.
  final String Function(DateTime day) dateLabel;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final first = DateTime(month.year, month.month);
    final length = DateTime(month.year, month.month + 1, 0).day;
    final lead = first.weekday - DateTime.monday;
    final rows = ((lead + length) / 7).ceil();

    Widget cell(int index) {
      final n = index - lead + 1;
      if (n < 1 || n > length) return const SizedBox.shrink();
      final date = DateTime(month.year, month.month, n);
      final day = dayOf(date);
      final look = _look(t, day);
      return Semantics(
        label: '${dateLabel(date)}: ${day.word(l)}',
        container: true,
        excludeSemantics: true,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 30,
                height: 30,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: look.bg,
                  shape: BoxShape.circle,
                  border: look.border == null
                      ? null
                      : Border.all(color: look.border!, width: 1.5),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(3),
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      '$n',
                      style: CosMobileType.caption.copyWith(
                        color: look.ink,
                        fontWeight: CosWeight.bold,
                        fontFeatures: tabularFigures,
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 2),
              // The state's icon under the number, on the card: present's
              // own ink is white for its green disc, so it takes the green.
              SizedBox(
                height: 12,
                child: look.icon == null
                    ? null
                    : Icon(
                        look.icon,
                        size: 12,
                        color: day == AttendanceDay.present
                            ? t.colorSemanticSuccess
                            : look.ink,
                      ),
              ),
            ],
          ),
        ),
      );
    }

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        ExcludeSemantics(
          child: Row(
            children: [
              for (final label in weekdayLabels)
                Expanded(
                  child: Text(
                    label,
                    textAlign: TextAlign.center,
                    maxLines: 1,
                    overflow: TextOverflow.clip,
                    style: CosMobileType.caption.copyWith(
                      fontSize: 12,
                      color: t.colorTextMuted,
                      fontWeight: CosWeight.semibold,
                    ),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: CosSpace.tight),
        for (var r = 0; r < rows; r++)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (var c = 0; c < 7; c++) Expanded(child: cell(r * 7 + c)),
            ],
          ),
      ],
    );
  }
}

/// What the colours mean, under a calendar: a small disc and the word for
/// each state shown.
class AttendanceLegend extends StatelessWidget {
  const AttendanceLegend({
    super.key,
    this.days = const [
      AttendanceDay.present,
      AttendanceDay.late,
      AttendanceDay.absent,
      AttendanceDay.partial,
      AttendanceDay.unmarked,
    ],
  });

  final List<AttendanceDay> days;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Wrap(
      spacing: CosSpace.base,
      runSpacing: CosSpace.tight,
      children: [
        for (final d in days)
          // Text.rich rather than a Row, so a word too long for the line at
          // 200% wraps under its disc instead of running off the card.
          Text.rich(
            TextSpan(
              children: [
                WidgetSpan(
                  alignment: PlaceholderAlignment.middle,
                  child: Padding(
                    padding: const EdgeInsetsDirectional.only(end: 6),
                    child: AttendanceDisc(d, size: 18),
                  ),
                ),
                TextSpan(text: d.word(l)),
              ],
            ),
            style: context.style(CosMobileType.caption, t.colorTextMuted),
          ),
      ],
    );
  }
}
