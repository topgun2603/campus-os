import 'package:ai_school_api/ai_school_api.dart';
import 'package:ai_school_mobile/src/store.dart';
import 'package:ai_school_mobile/src/sync/local_database.dart';
import 'package:ai_school_mobile/src/teacher/school_week.dart';
import 'package:ai_school_mobile/src/teacher/teacher_data.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support.dart';
import 'teacher_support.dart';

/// S3-MOB-26: the teacher's absence runs follow the campus calendar
/// (weekly off days and holidays) instead of the days registers happened to
/// be taken. `today` is Thursday 2026-10-22.
void main() {
  final asha = student('asha', 'Asha Menon');

  SchoolWeeks campus(Set<int> off, [Set<String> closed = const {}]) =>
      SchoolWeeks({'branch-1': SchoolWeek(offDays: off, closed: closed)});

  List<LocalAttendanceMark> absent(List<String> days) => [
    for (final d in days) mark('asha', d, 'absent'),
  ];

  List<AbsenceRun> runs(List<LocalAttendanceMark> marks, SchoolWeeks weeks) =>
      absenceRuns([asha], marks, today: today, weeks: weeks);

  ProviderContainer open(MemoryKeyValueStore store, SchoolWeekSource source) {
    final c = ProviderContainer(
      overrides: [
        keyValueStoreProvider.overrideWithValue(store),
        teacherTodayProvider.overrideWithValue(today),
        schoolWeekSourceProvider.overrideWithValue(source),
      ],
    );
    addTearDown(c.dispose);
    return c;
  }

  group('a Saturday-working campus (Sunday off only)', () {
    test('Saturday is a school day, Sunday is skipped', () {
      // Fri 16, Sat 17, (Sun 18), Mon 19 .. Wed 21.
      final marks = [
        mark('asha', '2026-10-15', 'present'),
        ...absent([
          '2026-10-16',
          '2026-10-17',
          '2026-10-19',
          '2026-10-20',
          '2026-10-21',
        ]),
      ];
      final r = runs(marks, campus({7})).single;
      expect(r.days, 5);
      expect(r.since, '2026-10-16');
      expect(r.lastPresent, '2026-10-15');
    });

    test('a Saturday nobody marked ends the run', () {
      final marks = absent([
        '2026-10-16',
        '2026-10-19',
        '2026-10-20',
        '2026-10-21',
      ]);
      expect(runs(marks, campus({7})).single.days, 3);
    });
  });

  group('a Sunday-only-off campus against a five-day one', () {
    final marks = absent([
      '2026-10-16',
      '2026-10-19',
      '2026-10-20',
      '2026-10-21',
    ]);

    test('with Saturday also off, a missing Saturday register is no gap', () {
      final r = runs(marks, campus({6, 7})).single;
      expect(r.days, 4);
      expect(r.since, '2026-10-16');
    });

    test('with only Sunday off the same marks are a run of three', () {
      expect(runs(marks, campus({7})).single.days, 3);
    });
  });

  group('a holiday in the middle of a run', () {
    final marks = absent(['2026-10-16', '2026-10-19', '2026-10-21']);

    test('is skipped, so the run goes through it', () {
      final week = campus({7}, {'2026-10-17', '2026-10-20'});
      final r = runs(marks, week).single;
      expect(r.days, 3);
      expect(r.since, '2026-10-16');
    });

    test('and without the calendar, the same gap ends the run', () {
      // Nothing fetched: Tuesday is assumed open, and nobody marked it.
      expect(runs(marks, const SchoolWeeks.none()), isEmpty);
    });

    test('a register taken on the holiday does not break it', () {
      final week = campus({7, 6}, {'2026-10-20'});
      final withStray = [...marks, mark('asha', '2026-10-20', 'present')];
      expect(runs(withStray, week).single.days, 3);
    });
  });

  group('today', () {
    test('a register not yet taken is not a gap', () {
      final marks = absent(['2026-10-20', '2026-10-21']);
      expect(runs(marks, campus({7})), isEmpty);
      final r = runs([...marks, mark('asha', today, 'absent')], campus({7}));
      expect(r.single.days, 3);
    });
  });

  group('the trend', () {
    test('school days exclude the off days when the calendar is known', () {
      final week = campus({7}).forBranch('branch-1');
      final marks = [
        mark('asha', '2026-10-19', 'present'),
        mark('asha', '2026-10-18', 'present'), // a Sunday
      ];
      expect(schoolDaysBefore(marks, today, week: week), ['2026-10-19']);
    });
  });

  group('nothing cached, and offline', () {
    final marks = absent([
      '2026-10-17',
      '2026-10-19',
      '2026-10-20',
      '2026-10-21',
    ]);

    test('the assumed week is Sunday off; registers prove a day open', () {
      final r = runs(marks, const SchoolWeeks.none()).single;
      expect(r.days, 4);
      expect(const SchoolWeek.assumed().known, isFalse);
      expect(const SchoolWeek.assumed().offDays, {DateTime.sunday});
    });

    test('the provider answers with no weeks rather than failing', () async {
      final c = open(MemoryKeyValueStore(), _Offline());
      final weeks = await c.read(schoolWeeksProvider.future);
      expect(weeks.byBranch, isEmpty);
      expect(weeks.forBranch('branch-1').known, isFalse);
    });

    test('a damaged copy is no copy', () async {
      final store = MemoryKeyValueStore({StoreKeys.schoolWeeks: '{not json'});
      final c = open(store, _Offline());
      expect((await c.read(schoolWeeksProvider.future)).byBranch, isEmpty);
    });
  });

  group('the cache', () {
    test('a fetch is saved, and used when the next one fails', () async {
      final store = MemoryKeyValueStore();
      final online = await open(
        store,
        _Fixed(campus({6, 7}, {'2026-10-20'})),
      ).read(schoolWeeksProvider.future);
      expect(online.fromCache, isFalse);
      expect(store.values[StoreKeys.schoolWeeks], isNotNull);

      final offline = await open(
        store,
        _Offline(),
      ).read(schoolWeeksProvider.future);
      expect(offline.fromCache, isTrue);
      final w = offline.forBranch('branch-1');
      expect(w.known, isTrue);
      expect(w.offDays, {6, 7});
      expect(w.closed, {'2026-10-20'});
    });

    test('sign-out forgets it', () {
      expect(StoreKeys.personal, contains(StoreKeys.schoolWeeks));
    });
  });

  group('GET /v1/calendar', () {
    test('weeks and closed entries become each campus week', () async {
      final http = FakeHttp(
        (_) => (
          status: 200,
          body: {
            'from': '2026-09-01',
            'to': '2026-10-29',
            'campuses': [
              {'id': 'b1', 'name': 'Anna Nagar'},
              {'id': 'b2', 'name': 'Adyar'},
            ],
            'weeks': [
              {
                'branchId': 'b1',
                'offDays': [7],
                'configured': true,
              },
              {
                'branchId': 'b2',
                'offDays': [6, 7],
                'configured': false,
              },
            ],
            'entries': [
              {
                'id': 'e1',
                'branchId': 'b1',
                'kind': 'holiday',
                'title': 'Diwali',
                'startsOn': '2026-10-20',
                'endsOn': '2026-10-21',
                'schoolClosed': true,
                'note': null,
                'updatedAt': '2026-10-01T00:00:00.000Z',
              },
              {
                'id': 'e2',
                'branchId': 'b1',
                'kind': 'exam',
                'title': 'Unit test',
                'startsOn': '2026-10-22',
                'endsOn': '2026-10-22',
                'schoolClosed': false,
                'note': null,
                'updatedAt': '2026-10-01T00:00:00.000Z',
              },
            ],
          },
        ),
      );
      final api = AiSchoolApi(
        dio: Dio(BaseOptions(baseUrl: 'https://api.example.test'))
          ..httpClientAdapter = http,
        interceptors: const [],
      );
      final weeks = await ApiSchoolWeekSource(
        api,
      ).fetch('2026-09-01', '2026-10-29');
      expect(weeks.forBranch('b1').offDays, {7});
      expect(weeks.forBranch('b1').closed, {'2026-10-20', '2026-10-21'});
      expect(weeks.forBranch('b1').isSchoolDay('2026-10-22'), isTrue);
      expect(weeks.forBranch('b2').offDays, {6, 7});
      expect(http.seen.single.path, '/v1/calendar');
    });
  });
}

class _Offline implements SchoolWeekSource {
  @override
  Future<SchoolWeeks> fetch(String from, String to) =>
      throw DioException(requestOptions: RequestOptions());
}

class _Fixed implements SchoolWeekSource {
  _Fixed(this.weeks);

  final SchoolWeeks weeks;

  @override
  Future<SchoolWeeks> fetch(String from, String to) async => weeks;
}
