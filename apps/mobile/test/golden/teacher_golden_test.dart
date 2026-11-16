@Tags(['golden'])
library;

import 'package:campus_os_mobile/src/chat/chat_classes.dart';
import 'package:campus_os_mobile/src/chat/chat_media.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile/src/teacher/teacher_data.dart';
import 'package:campus_os_mobile/src/teacher/teacher_sources.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../chat_fakes.dart';
import '../teacher/teacher_support.dart';
import 'golden_support.dart';

/// The teacher app (S3-MOB-08) as a phone shows it: 360 x 780, in light,
/// dark and Hindi, at 9:05 on Thursday 22 October.
void main() {
  void screen(
    String name,
    Future<void> Function(WidgetTester tester, Look look) open,
  ) {
    for (final look in Look.values) {
      testWidgets('$name · ${look.name}', (tester) async {
        tester.view
          ..physicalSize = const Size(720, 1560)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = look.brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        await withClock(
          Clock.fixed(DateTime(2026, 10, 22, 9, 5)),
          () => open(tester, look),
        );
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/screens/$name.${look.name}.png'),
        );
      });
    }
  }

  Future<void> pump(
    WidgetTester tester,
    Look look, {
    FakeRegisterHandler? register,
    TeacherSyncView sync = const TeacherSyncView(),
    List<Override> overrides = const [],
    FakeChatGateway? chat,
  }) => pumpTeacher(
    tester,
    locale: Locale(look.language),
    register: register,
    sync: sync,
    // A thread makes a voice player: faked, as no plugin answers in a test.
    overrides: [
      voiceRecorderProvider.overrideWithValue(FakeRecorder()),
      voicePlayerProvider.overrideWithValue(FakePlayer()),
      ...overrides,
    ],
    seed: _school,
    chat: chat,
  );

  // The class groups as `my-classes` gives them (S4-MOB-37): 8-A's Parents
  // group open with three unread, its Pupils group not started; 8-B's both
  // open.
  FakeChatGateway groups() =>
      FakeChatGateway(
          channelList: [
            channel(
              'g-a-p',
              kind: 'section',
              name: '8-A Parents',
              sectionId: 'sec-a',
              audience: 'parents',
              unread: 3,
            ),
            channel(
              'g-b-s',
              kind: 'section',
              name: '8-B Pupils',
              sectionId: 'sec-b',
              audience: 'pupils',
            ),
            channel('d1', name: 'Mr. Rao'),
          ],
          feeds: {
            'g-a-p': [
              message(
                'm2',
                'g-a-p',
                body: 'Will the science fair be on Friday?',
                minutesAgo: 12,
              ),
              mine(
                'm1',
                'g-a-p',
                body: 'Reminder: lab coats tomorrow.',
                minutesAgo: 40,
              ),
            ],
            'g-b-s': const [],
            'd1': [message('m3', 'd1', body: 'Staff room at 3?')],
          },
        )
        ..classes = const [
          MyClass(
            sectionId: 'sec-a',
            sectionName: '8-A',
            className: 'Grade 8',
            subjects: ['Science'],
            isClassTeacher: true,
            pupilCount: 8,
            guardianCount: 12,
            parents: ClassGroup(channelId: 'g-a-p', unreadCount: 3),
          ),
          MyClass(
            sectionId: 'sec-b',
            sectionName: '8-B',
            className: 'Grade 8',
            subjects: ['Maths', 'Science'],
            pupilCount: 3,
            guardianCount: 5,
            parents: ClassGroup(channelId: 'g-b-p'),
            pupils: ClassGroup(channelId: 'g-b-s'),
          ),
        ];

  Future<void> tab(WidgetTester tester, String id) async {
    await tester.tap(find.byKey(Key('nav-$id')));
    await tester.pumpAndSettle();
  }

  Future<void> top(WidgetTester tester) async {
    await tester.drag(
      find.byKey(const Key('attendance-scroll')),
      const Offset(0, 3000),
    );
    await tester.pumpAndSettle();
  }

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  final marking = teacherPendingMarkingProvider.overrideWith(
    (ref) async => PendingMarking(
      submissions: 12,
      assignments: 3,
      oldestSubmittedAt: DateTime(2026, 10, 20, 16),
    ),
  );

  screen('teacher.today', (tester, look) async {
    await pump(tester, look, overrides: [marking]);
  });

  screen('teacher.today.timetable', (tester, look) async {
    await pump(
      tester,
      look,
      overrides: [
        marking,
        teacherTimetableProvider.overrideWithValue(_Timetable()),
      ],
    );
    await tester.drag(
      find.byKey(const Key('today-scroll')),
      const Offset(0, -900),
    );
    await tester.pumpAndSettle();
  });

  screen('teacher.attendance', (tester, look) async {
    await pump(tester, look);
    await tab(tester, 'attendance');
    // Two children not in the room, one late with a remark.
    await tester.ensureVisible(find.byKey(const Key('student-s2')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('student-s2')));
    await tester.pumpAndSettle();
    await top(tester);
  });

  screen('teacher.attendance.roster', (tester, look) async {
    await pump(tester, look);
    await tab(tester, 'attendance');
    await tester.ensureVisible(find.byKey(const Key('student-s2')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('student-s2')));
    await tester.pumpAndSettle();
    await tester.drag(
      find.byKey(const Key('student-s3')),
      const Offset(300, 0),
    );
    await tester.pumpAndSettle();
  });

  screen('teacher.attendance.offline', (tester, look) async {
    await pump(
      tester,
      look,
      register: FakeRegisterHandler()
        ..failure = const SyncFailure(SyncFailureKind.offline),
      sync: TeacherSyncView(
        offline: true,
        lastSuccessAt: DateTime(2026, 10, 22, 8, 12),
      ),
    );
    await tab(tester, 'attendance');
    await tester.ensureVisible(find.byKey(const Key('student-s2')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('student-s2')));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const Key('submit-register')));
    await tester.tap(find.byKey(const Key('submit-register')));
    await tester.pumpAndSettle();
    await top(tester);
  });

  screen('teacher.class', (tester, look) async {
    await pump(tester, look);
    await tab(tester, 'class');
  });

  // The cards with their groups loaded: the buttons, the subject doodles.
  screen('teacher.class.groups', (tester, look) async {
    await pump(tester, look, chat: groups());
    await tab(tester, 'class');
  });

  // Messages pushed from Class: one bar, and the strip of class groups.
  screen('teacher.messages', (tester, look) async {
    await pump(tester, look, chat: groups());
    await tab(tester, 'class');
    await tester.tap(find.byKey(const Key('messages-entry')));
    await tester.pumpAndSettle();
  });

  // A Parents group's thread, in the class's colour.
  screen('teacher.group', (tester, look) async {
    await pump(tester, look, chat: groups());
    await go(tester, '/messages/g-a-p');
  });

  // A Pupils group nobody has written in: the companion colour.
  screen('teacher.group.empty', (tester, look) async {
    await pump(tester, look, chat: groups());
    await go(tester, '/messages/g-b-s');
  });

  screen('teacher.section', (tester, look) async {
    await pump(tester, look);
    await go(tester, '/teacher/section/sec-a');
  });

  screen('teacher.student', (tester, look) async {
    await pump(tester, look);
    await go(tester, '/teacher/student/s1');
  });
}

/// Grade 8-A (this teacher's) and 8-B, two weeks of registers behind them,
/// one child absent three days running and one bus boarding this morning.
Future<void> _school(LocalDatabase db) async {
  await current(db);
  final a = [
    ('s1', 'Aarav Sharma'),
    ('s2', 'Diya Iyer'),
    ('s3', 'Ishaan Verma'),
    ('s4', 'Kavya Nair'),
    ('s5', 'Meera Joshi'),
    ('s6', 'Rohan Das'),
    ('s7', 'Saanvi Reddy'),
    ('s8', 'Vihaan Gupta'),
  ];
  final b = [
    ('t1', 'Ananya Singh'),
    ('t2', 'Arjun Mehta'),
    ('t3', 'Nisha Pillai'),
  ];
  final days = [
    '2026-10-08',
    '2026-10-09',
    '2026-10-12',
    '2026-10-13',
    '2026-10-14',
    '2026-10-15',
    '2026-10-16',
    '2026-10-19',
    '2026-10-20',
    '2026-10-21',
  ];
  final marks = <LocalAttendanceMark>[];
  for (var d = 0; d < days.length; d++) {
    for (var i = 0; i < a.length; i++) {
      final id = a[i].$1;
      final day = days[d];
      final absentRun = id == 's6' && d >= days.length - 3;
      final off = (i + d) % 9 == 0;
      marks.add(
        mark(
          id,
          day,
          absentRun || off
              ? 'absent'
              : (i + d) % 13 == 0
              ? 'late'
              : 'present',
          note: absentRun && d == days.length - 3
              ? 'Fever, mother called'
              : null,
        ),
      );
    }
    for (final s in b) {
      marks.add(mark(s.$1, days[d], 'present'));
    }
  }
  // This morning: 8-B taken already; one 8-A child came on the bus.
  for (final s in b) {
    marks.add(mark(s.$1, today, s.$1 == 't3' ? 'absent' : 'present'));
  }
  marks.add(mark('s1', today, 'present', source: 'bus'));
  await put(
    db,
    classes: [schoolClass('class-8', 'Grade 8')],
    sections: [
      section('sec-a', 'A', classTeacher: me, room: '12', capacity: 40),
      section('sec-b', 'B', room: '14', capacity: 40),
    ],
    students: [
      for (final s in a)
        student(
          s.$1,
          s.$2,
          medical: s.$1 == 's1'
              ? 'Peanut allergy. EpiPen in the office.'
              : null,
        ),
      for (final s in b) student(s.$1, s.$2, sectionId: 'sec-b'),
    ],
    marks: marks,
  );
}

class _Timetable implements TeacherTimetable {
  @override
  Future<List<TeacherPeriod>?> periodsOn(String date) async => const [
    TeacherPeriod(
      periodId: 'p1',
      name: 'Period 1',
      startsAt: '08:00',
      endsAt: '08:40',
      sectionId: 'sec-b',
      sectionLabel: 'Grade 8-B',
      subjectName: 'Mathematics',
      room: '14',
    ),
    TeacherPeriod(
      periodId: 'p2',
      name: 'Period 2',
      startsAt: '08:45',
      endsAt: '09:25',
      sectionId: 'sec-a',
      sectionLabel: 'Grade 8-A',
      subjectName: 'Mathematics',
      room: '12',
    ),
    TeacherPeriod(
      periodId: 'p4',
      name: 'Period 4',
      startsAt: '10:30',
      endsAt: '11:10',
      sectionId: 'sec-c',
      sectionLabel: 'Grade 9-C',
      subjectName: 'Science',
      room: 'Lab 2',
      cover: true,
    ),
  ];
}
