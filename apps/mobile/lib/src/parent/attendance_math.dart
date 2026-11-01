import 'package:ai_school_mobile_core/ui/attendance_calendar.dart';

/// One attendance mark as the mirror holds it: a day, a state, and the
/// period it is for (null for the day itself).
typedef MarkInput = ({
  String date,
  String state,
  String? periodId,
  String? note,
});

/// A day in a child's register, folded from that day's marks.
class DayRecord {
  const DayRecord({
    required this.date,
    required this.status,
    this.notes = const [],
  });

  final DateTime date;

  /// Present, late, absent or partial - a recorded day is never unmarked.
  final AttendanceDay status;

  /// The remarks beside the day's marks ("Fever", "Left at 12 for a
  /// dentist"), in the order they came.
  final List<String> notes;

  /// Counts toward "was at school": present and late are a whole day, a
  /// part day is half, absent is none.
  double get attended => switch (status) {
    AttendanceDay.present || AttendanceDay.late => 1,
    AttendanceDay.partial => 0.5,
    _ => 0,
  };
}

/// Days attended out of days marked, over some span.
class Tally {
  const Tally({
    this.attended = 0,
    this.marked = 0,
    this.absent = 0,
    this.late = 0,
    this.partial = 0,
  });

  final double attended;
  final int marked;
  final int absent;
  final int late;
  final int partial;

  /// 0-100, or null when nothing was marked - "no register yet" is not 0%.
  double? get rate => marked == 0 ? null : attended / marked * 100;

  /// Present (or late) on every marked day.
  bool get perfect => marked > 0 && absent == 0 && partial == 0;
}

/// A date with the time taken off: the register's own unit.
DateTime dayOnly(DateTime d) => DateTime(d.year, d.month, d.day);

/// `yyyy-mm-dd` as a day, or null for anything else.
DateTime? parseDay(String text) {
  final parts = text.split('-');
  if (parts.length != 3) return null;
  final y = int.tryParse(parts[0]);
  final m = int.tryParse(parts[1]);
  final d = int.tryParse(parts[2]);
  if (y == null || m == null || d == null) return null;
  return DateTime(y, m, d);
}

/// The Monday of [d]'s week.
DateTime mondayOf(DateTime d) =>
    dayOnly(d).subtract(Duration(days: d.weekday - DateTime.monday));

/// One child's register, as far back as the phone holds it.
///
/// Folding a day: a mark for the day itself wins (it is the register's word
/// for the day); otherwise the period marks decide - all absent is absent,
/// all there is present (late if any was late), and a mix is a part day.
class AttendanceHistory {
  AttendanceHistory._(
    this._days, {
    required this.saturdays,
    Set<DateTime> closed = const {},
  }) : _closed = closed;

  /// [closed] are the days the school calendar says it does not sit
  /// (holidays, non-working days): drawn as no school, not as a gap.
  factory AttendanceHistory.fold(
    Iterable<MarkInput> marks, {
    Set<DateTime> closed = const {},
  }) {
    final byDay = <DateTime, List<MarkInput>>{};
    for (final m in marks) {
      final day = parseDay(m.date);
      if (day == null) continue;
      (byDay[day] ??= []).add(m);
    }
    final days = <DateTime, DayRecord>{};
    for (final MapEntry(key: day, value: list) in byDay.entries) {
      final status = _fold(list);
      if (status == null) continue;
      days[day] = DayRecord(
        date: day,
        status: status,
        notes: [
          for (final m in list)
            if (m.note != null && m.note!.trim().isNotEmpty) m.note!.trim(),
        ],
      );
    }
    return AttendanceHistory._(
      days,
      saturdays: days.keys.any((d) => d.weekday == DateTime.saturday),
      closed: closed,
    );
  }

  static AttendanceDay? _fold(List<MarkInput> marks) {
    AttendanceDay? of(String state) => switch (state) {
      'present' => AttendanceDay.present,
      'late' => AttendanceDay.late,
      'absent' => AttendanceDay.absent,
      // A state this build does not know: not a mark it can draw.
      _ => null,
    };
    final dayMark = marks.where((m) => m.periodId == null).firstOrNull;
    if (dayMark != null) return of(dayMark.state);
    final states = marks.map((m) => of(m.state)).nonNulls.toList();
    if (states.isEmpty) return null;
    final absent = states.where((s) => s == AttendanceDay.absent).length;
    if (absent == states.length) return AttendanceDay.absent;
    if (absent > 0) return AttendanceDay.partial;
    return states.contains(AttendanceDay.late)
        ? AttendanceDay.late
        : AttendanceDay.present;
  }

  final Map<DateTime, DayRecord> _days;
  final Set<DateTime> _closed;

  /// Whether this school sits on Saturdays - it has marked one. A school
  /// that never has gets its Saturdays drawn as no-school, not as gaps.
  final bool saturdays;

  bool get isEmpty => _days.isEmpty;

  DayRecord? record(DateTime day) => _days[dayOnly(day)];

  /// The first day the phone holds a mark for.
  DateTime? get firstDay =>
      _days.isEmpty ? null : _days.keys.reduce((a, b) => a.isBefore(b) ? a : b);

  bool _schoolDay(DateTime d) =>
      !_closed.contains(d) &&
      d.weekday != DateTime.sunday &&
      (d.weekday != DateTime.saturday || saturdays);

  /// How [day] is drawn, seen from [today]. A day with a mark is that mark,
  /// whenever it is. Without one: no school on a day the school does not
  /// sit; "not yet" for today and later (the register may still come);
  /// "not marked" for a school day gone by.
  AttendanceDay dayOf(DateTime day, DateTime today) {
    final d = dayOnly(day);
    final record = _days[d];
    if (record != null) return record.status;
    if (!_schoolDay(d)) return AttendanceDay.noSchool;
    if (!d.isBefore(dayOnly(today))) return AttendanceDay.upcoming;
    return AttendanceDay.unmarked;
  }

  /// The school days of [today]'s week, Monday first.
  List<DateTime> weekOf(DateTime today) {
    final monday = mondayOf(today);
    return [
      for (var i = 0; i < (saturdays ? 6 : 5); i++)
        monday.add(Duration(days: i)),
    ];
  }

  /// Every recorded day from [from] to [to], inclusive.
  Tally tally(DateTime from, DateTime to) {
    final a = dayOnly(from);
    final b = dayOnly(to);
    var attended = 0.0;
    var marked = 0;
    var absent = 0;
    var late = 0;
    var partial = 0;
    for (final r in _days.values) {
      if (r.date.isBefore(a) || r.date.isAfter(b)) continue;
      marked++;
      attended += r.attended;
      switch (r.status) {
        case AttendanceDay.absent:
          absent++;
        case AttendanceDay.late:
          late++;
        case AttendanceDay.partial:
          partial++;
        default:
          break;
      }
    }
    return Tally(
      attended: attended,
      marked: marked,
      absent: absent,
      late: late,
      partial: partial,
    );
  }

  /// [today]'s week so far.
  Tally thisWeek(DateTime today) => tally(mondayOf(today), today);

  /// The week before [today]'s, Monday to Sunday.
  Tally lastWeek(DateTime today) {
    final monday = mondayOf(today);
    return tally(
      monday.subtract(const Duration(days: 7)),
      monday.subtract(const Duration(days: 1)),
    );
  }

  /// The calendar month of [day], up to [today] if it is this month.
  Tally month(DateTime day, DateTime today) {
    final first = DateTime(day.year, day.month);
    final last = DateTime(day.year, day.month + 1, 0);
    return tally(first, last.isAfter(today) ? today : last);
  }

  /// The month before [day]'s.
  Tally previousMonth(DateTime day) {
    final first = DateTime(day.year, day.month - 1);
    return tally(first, DateTime(day.year, day.month, 0));
  }

  /// The days of [month] that need words: absent, late, part days, and any
  /// day with a note - newest first.
  List<DayRecord> worthNoting(DateTime month) => [
    for (final r in _days.values)
      if (r.date.year == month.year &&
          r.date.month == month.month &&
          (r.status != AttendanceDay.present || r.notes.isNotEmpty))
        r,
  ]..sort((a, b) => b.date.compareTo(a.date));

  /// The months the phone holds marks for, newest first.
  List<DateTime> get months {
    final set = {for (final d in _days.keys) DateTime(d.year, d.month)};
    return set.toList()..sort((a, b) => b.compareTo(a));
  }
}
