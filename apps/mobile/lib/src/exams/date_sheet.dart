import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';

/// A published date sheet, drawn the same way in all three apps (S4-MOB-41):
/// each day of the exam with the papers written on it, in time order, and for
/// each paper its time, length, maximum and pass mark.
///
/// The teacher's rows name the class and sections ("Std 8 · A, B"); a family's
/// name only the subject, because a child sits one class.

/// One sitting on the sheet.
class Sitting {
  const Sitting({
    required this.id,
    required this.subjectName,
    required this.sitsOn,
    required this.durationMinutes,
    required this.totalMarks,
    this.startsAt,
    this.passMarks,
    this.detail,
  });

  final String id;
  final String subjectName;

  /// `yyyy-mm-dd`.
  final String sitsOn;

  /// `HH:mm`, or null when the school has not said.
  final String? startsAt;
  final int durationMinutes;
  final num totalMarks;
  final num? passMarks;

  /// What else names the row - the class and sections, for a teacher.
  final String? detail;
}

/// One exam's sheet.
class ExamTimetable {
  const ExamTimetable({
    required this.examId,
    required this.examName,
    required this.startsOn,
    required this.endsOn,
    required this.sittings,
  });

  final String examId;
  final String examName;
  final String startsOn;
  final String endsOn;
  final List<Sitting> sittings;
}

DateTime _day(String ymd) => DateTime.parse(ymd);

String _locale(BuildContext context) {
  final language = Localizations.localeOf(context).languageCode;
  return language == 'en' ? 'en_IN' : language;
}

/// "Mon, 15 Jul 2024".
String sheetDay(BuildContext context, String ymd) =>
    DateFormat.yMMMEd(_locale(context)).format(_day(ymd));

/// "15 Jul".
String sheetShortDay(BuildContext context, String ymd) =>
    DateFormat.MMMd(_locale(context)).format(_day(ymd));

/// "9:30 AM", as the phone tells time.
String sheetTime(BuildContext context, String hhmm) {
  final parts = hhmm.split(':');
  return MaterialLocalizations.of(context).formatTimeOfDay(
    TimeOfDay(hour: int.parse(parts[0]), minute: int.parse(parts[1])),
    alwaysUse24HourFormat: MediaQuery.alwaysUse24HourFormatOf(context),
  );
}

/// "1 h 30 min", "45 min", "2 h".
String sheetLength(AppLocalizations l, int minutes) {
  final h = minutes ~/ 60;
  final m = minutes % 60;
  if (h == 0) return l.dateSheetMinutes(m);
  if (m == 0) return l.dateSheetHours(h);
  return l.dateSheetHoursMinutes(h, m);
}

String _marks(num n) =>
    n == n.roundToDouble() ? n.toInt().toString() : n.toString();

/// "15 Jul to 19 Jul".
String sheetWindow(BuildContext context, ExamTimetable exam) =>
    AppLocalizations.of(context).dateSheetWindow(
      sheetShortDay(context, exam.startsOn),
      sheetShortDay(context, exam.endsOn),
    );

/// The sittings by day, days in order, each day's papers by time.
List<(String, List<Sitting>)> sittingsByDay(List<Sitting> sittings) {
  final sorted = [...sittings]
    ..sort((a, b) {
      final day = a.sitsOn.compareTo(b.sitsOn);
      if (day != 0) return day;
      return (a.startsAt ?? '99').compareTo(b.startsAt ?? '99');
    });
  final days = <String, List<Sitting>>{};
  for (final s in sorted) {
    (days[s.sitsOn] ??= []).add(s);
  }
  return [for (final e in days.entries) (e.key, e.value)];
}

/// One exam: its name and window, then a card per day.
class ExamTimetableView extends StatelessWidget {
  const ExamTimetableView({super.key, required this.exam});

  final ExamTimetable exam;

  @override
  Widget build(BuildContext context) {
    return CosStack(
      key: ValueKey('timetable-${exam.examId}'),
      gap: CosSpace.tight,
      children: [
        CosSectionHeader(title: exam.examName),
        Text(
          sheetWindow(context, exam),
          style: CosMobileType.caption.copyWith(color: context.tokens.colorTextMuted),
        ),
        for (final (day, sittings) in sittingsByDay(exam.sittings))
          CosCard(
            key: ValueKey('day-$day'),
            padding: EdgeInsets.zero,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    CosSpace.base,
                    CosSpace.base,
                    CosSpace.base,
                    CosSpace.tight,
                  ),
                  child: Text(
                    sheetDay(context, day),
                    style: CosMobileType.label.copyWith(
                      color: context.tokens.colorTextPrimary,
                    ),
                  ),
                ),
                CosListGroup(
                  children: [for (final s in sittings) SittingRow(sitting: s)],
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// A paper on the day: subject (and class, for a teacher), then when, how
/// long and out of how much.
class SittingRow extends StatelessWidget {
  const SittingRow({super.key, required this.sitting});

  final Sitting sitting;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final s = sitting;
    return CosListRow(
      key: ValueKey('sitting-${s.id}'),
      leading: ModuleMark(icon: Icons.edit_note_rounded, hue: CosHue.exams, size: 40),
      title: s.detail == null ? s.subjectName : '${s.subjectName} · ${s.detail}',
      subtitle: [
        if (s.startsAt case final at?) sheetTime(context, at) else l.dateSheetNoTime,
        sheetLength(l, s.durationMinutes),
        l.dateSheetMarks(_marks(s.totalMarks)),
        if (s.passMarks case final pass?) l.dateSheetPass(_marks(pass)),
      ].join(' · '),
    );
  }
}
