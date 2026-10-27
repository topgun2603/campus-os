import 'dart:convert';

import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../store.dart';
import 'teacher_data.dart';

// Which days a campus sits (S3-MOB-26). The server owns the answer: the
// campus's weekly off days and its closed calendar entries
// (`GET /v1/calendar`, S3-API-46). The phone used to guess school days from
// the days somebody had taken a register, so a Saturday nobody marked looked
// like a day off and a run of absence looked unbroken. It now counts against
// the real calendar, keeps the last copy it fetched, and says plainly when
// it has none.

/// The days one campus is open: its weekly off days and its closed dates.
class SchoolWeek {
  const SchoolWeek({
    required this.offDays,
    this.closed = const {},
    this.known = true,
  });

  /// Nothing fetched and nothing cached: Sunday off, as the API's default for
  /// a campus nobody has set, and no holidays. [known] is false so a count
  /// can treat a day that carries a register as open - a register is proof
  /// of school, where a missing one proves nothing.
  const SchoolWeek.assumed()
    : offDays = const {DateTime.sunday},
      closed = const {},
      known = false;

  /// ISO weekdays, Monday 1 to Sunday 7.
  final Set<int> offDays;

  /// `yyyy-mm-dd` of every day a holiday or closure shuts the campus.
  final Set<String> closed;

  /// False when this is the default, not the campus's own calendar.
  final bool known;

  /// Whether the campus sits on [day] (`yyyy-mm-dd`).
  bool isSchoolDay(String day) =>
      !offDays.contains(parseDay(day).weekday) && !closed.contains(day);

  /// School days strictly before [today], newest first, back to [from].
  List<String> schoolDaysBack(String today, {required String from}) {
    final out = <String>[];
    var d = parseDay(today).subtract(const Duration(days: 1));
    // DateTime arithmetic by calendar day, so a DST shift never skips one.
    while (dayOf(d).compareTo(from) >= 0) {
      final key = dayOf(d);
      if (isSchoolDay(key)) out.add(key);
      d = DateTime(d.year, d.month, d.day - 1);
    }
    return out;
  }

  Map<String, Object?> toJson() => {
    'off': offDays.toList()..sort(),
    'closed': closed.toList()..sort(),
  };

  static SchoolWeek? fromJson(Object? json) {
    if (json is! Map) return null;
    final off = json['off'];
    final closed = json['closed'];
    if (off is! List || closed is! List) return null;
    return SchoolWeek(
      offDays: {
        for (final d in off)
          if (d is int && d >= 1 && d <= 7) d,
      },
      closed: {
        for (final d in closed)
          if (d is String) d,
      },
    );
  }
}

/// Every campus the teacher belongs to, by branch id.
class SchoolWeeks {
  const SchoolWeeks(this.byBranch, {this.fromCache = false});

  /// Nothing fetched and nothing cached.
  const SchoolWeeks.none() : byBranch = const {}, fromCache = false;

  final Map<String, SchoolWeek> byBranch;

  /// The copy on the phone, because the server could not be reached.
  final bool fromCache;

  SchoolWeek forBranch(String branchId) =>
      byBranch[branchId] ?? const SchoolWeek.assumed();
}

/// Where the calendar comes from; a test hands in its own.
abstract interface class SchoolWeekSource {
  /// The campuses' weeks for the days [from]..[to] (`yyyy-mm-dd`). Throws
  /// when the server cannot be reached.
  Future<SchoolWeeks> fetch(String from, String to);
}

class ApiSchoolWeekSource implements SchoolWeekSource {
  ApiSchoolWeekSource(this.client);

  final api.AiSchoolApi client;

  @override
  Future<SchoolWeeks> fetch(String from, String to) async {
    final cal = (await client.getCalendarApi().getSchoolCalendar(
      from: from,
      to: to,
    )).data;
    if (cal == null) throw StateError('The calendar answered with nothing.');
    final closed = <String, Set<String>>{};
    for (final e in cal.entries) {
      if (!e.schoolClosed) continue;
      final start = DateTime.tryParse(e.startsOn);
      final end = DateTime.tryParse(e.endsOn);
      if (start == null || end == null) continue;
      final days = closed[e.branchId] ??= {};
      for (
        var d = DateTime(start.year, start.month, start.day);
        !d.isAfter(end) && days.length < 400;
        d = DateTime(d.year, d.month, d.day + 1)
      ) {
        days.add(dayOf(d));
      }
    }
    return SchoolWeeks({
      for (final w in cal.weeks)
        w.branchId: SchoolWeek(
          offDays: {for (final d in w.offDays) d.toInt()},
          closed: closed[w.branchId] ?? const {},
        ),
    });
  }
}

/// The window the teacher's counts look back over, plus a week ahead.
const _weeksBack = historyDays + 7;

/// The campuses' calendars: fresh when the server answers (and saved), the
/// saved copy when it does not, the assumed week when there is neither.
final schoolWeeksProvider = FutureProvider.autoDispose<SchoolWeeks>((
  ref,
) async {
  final store = ref.watch(keyValueStoreProvider);
  final today = parseDay(ref.watch(teacherTodayProvider));
  final from = dayOf(DateTime(today.year, today.month, today.day - _weeksBack));
  final to = dayOf(DateTime(today.year, today.month, today.day + 7));
  try {
    final fresh = await ref.watch(schoolWeekSourceProvider).fetch(from, to);
    try {
      await store.write(
        StoreKeys.schoolWeeks,
        jsonEncode({
          for (final e in fresh.byBranch.entries) e.key: e.value.toJson(),
        }),
      );
    } on Object {
      // A failed save costs the offline copy, never the fresh answer.
    }
    return fresh;
  } on Object {
    try {
      final saved = await store.read(StoreKeys.schoolWeeks);
      if (saved != null) {
        final raw = jsonDecode(saved);
        if (raw is Map) {
          final weeks = {
            for (final e in raw.entries)
              '${e.key}': ?SchoolWeek.fromJson(e.value),
          };
          if (weeks.isNotEmpty) return SchoolWeeks(weeks, fromCache: true);
        }
      }
    } on Object {
      // An unreadable copy is no copy.
    }
    return const SchoolWeeks.none();
  }
}, retry: (_, _) => null);

final schoolWeekSourceProvider = Provider<SchoolWeekSource>(
  (ref) => ApiSchoolWeekSource(ref.watch(apiProvider)),
);
