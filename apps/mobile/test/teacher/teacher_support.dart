import 'dart:convert';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile/src/app.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile/src/chat/chat_gateway.dart';
import 'package:campus_os_mobile/src/chat/chat_socket.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/learn_gateway.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/local_database_host.dart';
import 'package:campus_os_mobile_core/sync/outbox.dart';
import 'package:campus_os_mobile_core/sync/outbox_handlers.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile/src/teacher/teacher_data.dart';
import 'package:campus_os_mobile_core/upgrade/upgrade_gate.dart';
import 'package:drift/drift.dart' show Value;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';

import '../chat_fakes.dart';
import '../learn_fakes.dart';
import '../support.dart';

/// The signed-in teacher, as the section rows name class teachers.
const me = 'teacher-me';

/// The day every teacher test is set on: Thursday 22 October 2026.
const today = '2026-10-22';

/// The register endpoint, faked: records each request, answers from
/// [answer], or fails the whole request with [failure].
class FakeRegisterHandler extends AttendanceMarkHandler {
  FakeRegisterHandler() : super(_noClient);

  static Never _noClient() => throw StateError('no API in teacher tests');

  SyncFailure? failure;
  OutboxOutcome Function(Map<String, Object?> payload)? answer;
  final requests = <List<OutboxEntry>>[];

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    if (failure != null) throw failure!;
    requests.add(batch);
    return [
      for (final e in batch)
        answer?.call(QueuedMarkPayload.of(e)) ?? OutboxOutcome.accepted,
    ];
  }

  /// Every mark sent, in order, as its payload.
  List<Map<String, Object?>> get sent => [
    for (final r in requests)
      for (final e in r) QueuedMarkPayload.of(e),
  ];
}

/// The remark-removal endpoint, faked: records each request.
class FakeClearHandler extends AttendanceRemarkClearHandler {
  FakeClearHandler() : super(_noClient);

  static Never _noClient() => throw StateError('no API in teacher tests');

  /// Each removal sent, as its payload.
  final cleared = <Map<String, Object?>>[];

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async {
    for (final e in batch) {
      cleared.add((jsonDecode(e.payload) as Map).cast<String, Object?>());
    }
    return [for (final _ in batch) OutboxOutcome.accepted];
  }
}

extension QueuedMarkPayload on OutboxEntry {
  static Map<String, Object?> of(OutboxEntry e) {
    final q = QueuedMark.of(e)!;
    return {
      'studentId': q.studentId,
      'date': q.date,
      'state': q.state?.name,
      'note': q.note,
    };
  }
}

/// The teacher app, signed in, on [today], with the outbox's register
/// endpoint faked and sync never reaching for a network.
Future<ProviderContainer> pumpTeacher(
  WidgetTester tester, {
  FakeRegisterHandler? register,
  FakeClearHandler? clear,
  TeacherSyncView sync = const TeacherSyncView(),
  List<Override> overrides = const [],
  Locale? locale,
  Future<void> Function(LocalDatabase db)? seed,
  // More of the outbox, faked: crew mode's handlers (S4-MOB-14).
  List<OutboxHandler> extraHandlers = const [],
  // Messages and the class groups, faked (S4-MOB-35).
  FakeChatGateway? chat,
  // The hour the Class tab greets by (S4-MOB-37): nine in the morning.
  int hour = 9,
}) async {
  tester.platformDispatcher.accessibilityFeaturesTestValue =
      const FakeAccessibilityFeatures(disableAnimations: true);
  addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
  final container = ProviderContainer(
    overrides: [
      keyValueStoreProvider.overrideWithValue(
        MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      ),
      authGatewayProvider.overrideWithValue(FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      learnGatewayProvider.overrideWithValue(FakeLearnGateway()),
      localDatabaseFilesProvider.overrideWithValue(MemoryDatabaseFiles()),
      syncAutoStartProvider.overrideWithValue(false),
      outboxHandlersProvider.overrideWithValue([
        register ?? FakeRegisterHandler(),
        clear ?? FakeClearHandler(),
        ...extraHandlers,
      ]),
      teacherUserIdProvider.overrideWithValue(me),
      teacherTodayProvider.overrideWithValue(today),
      teacherHourProvider.overrideWithValue(hour),
      teacherSyncProvider.overrideWithValue(sync),
      // Messages sits in the Class tab: faked, so nothing reaches a socket.
      chatGatewayProvider.overrideWithValue(chat ?? FakeChatGateway()),
      chatSocketProvider.overrideWithValue(FakeChatSocket()),
      // The server's day and its marking queue are the API's. Here it
      // answers 404 to everything, so Today sees neither, at once.
      appBuildProvider.overrideWith((ref) async => 0),
      httpClientAdapterProvider.overrideWithValue(
        FakeHttp((r) => (status: 404, body: null)),
      ),
      ...overrides,
    ],
  );
  addTearDown(container.dispose);
  addTearDown(() => tester.pumpWidget(const SizedBox.shrink()));
  if (locale != null) {
    tester.platformDispatcher.localesTestValue = [locale];
    addTearDown(tester.platformDispatcher.clearLocalesTestValue);
  }
  await tester.pumpWidget(
    UncontrolledProviderScope(
      container: container,
      child: const CosApp(flavor: Flavor.teacher),
    ),
  );
  await tester.pumpAndSettle();
  if (seed != null) {
    final db = container.read(localDatabaseProvider)!;
    await seed(db);
    await tester.pumpAndSettle();
  }
  return container;
}

// ------------------------------------------------------------------ rows

const _at = '2026-10-21T09:00:00.000Z';

LocalClass schoolClass(String id, String name, {int ordinal = 8}) => LocalClass(
  id: id,
  branchId: 'branch-1',
  academicYear: '2026-27',
  name: name,
  ordinal: ordinal,
  active: true,
  updatedAt: _at,
  syncEpoch: 0,
);

LocalSection section(
  String id,
  String name, {
  String classId = 'class-8',
  String? classTeacher,
  String? room,
  int? capacity,
}) => LocalSection(
  id: id,
  classId: classId,
  name: name,
  room: room,
  capacity: capacity,
  classTeacherId: classTeacher,
  active: true,
  updatedAt: _at,
  syncEpoch: 0,
);

LocalStudent student(
  String id,
  String name, {
  String sectionId = 'sec-a',
  String? medical,
  String? counsellor,
  String status = 'enrolled',
}) => LocalStudent(
  id: id,
  branchId: 'branch-1',
  sectionId: sectionId,
  admissionNo: 'ADM-${id.toUpperCase()}',
  fullName: name,
  dateOfBirth: '2013-03-02',
  gender: null,
  status: status,
  photoUpdatedAt: null,
  medicalNotes: medical,
  counsellorNotes: counsellor,
  updatedAt: _at,
  syncEpoch: 0,
);

LocalAttendanceMark mark(
  String studentId,
  String date,
  String state, {
  String source = 'teacher',
  String? note,
  String updatedAt = '2026-10-22T03:42:00.000Z',
}) => LocalAttendanceMark(
  id: 'mark-$studentId-$date',
  studentId: studentId,
  attendanceDate: date,
  periodId: null,
  state: state,
  source: source,
  note: note,
  updatedAt: updatedAt,
  syncEpoch: 0,
);

/// Every feed current: what the phone holds is all there is.
Future<void> current(LocalDatabase db, {Set<String> denied = const {}}) async {
  for (final feed in registerFeeds) {
    await db
        .into(db.syncStates)
        .insertOnConflictUpdate(
          SyncStatesCompanion(
            feed: Value(feed),
            currentAt: Value(DateTime.utc(2026, 10, 22, 3, 30)),
            denied: Value(denied.contains(feed)),
          ),
        );
  }
}

Future<void> put(
  LocalDatabase db, {
  List<LocalClass> classes = const [],
  List<LocalSection> sections = const [],
  List<LocalStudent> students = const [],
  List<LocalAttendanceMark> marks = const [],
}) async {
  for (final c in classes) {
    await db.into(db.schoolClasses).insertOnConflictUpdate(c);
  }
  for (final s in sections) {
    await db.into(db.sections).insertOnConflictUpdate(s);
  }
  for (final s in students) {
    await db.into(db.students).insertOnConflictUpdate(s);
  }
  for (final m in marks) {
    await db.into(db.attendanceMarks).insertOnConflictUpdate(m);
  }
}

/// Grade 8-A (this teacher's own) with four children, and 8-B with two.
Future<void> school(
  LocalDatabase db, {
  List<LocalAttendanceMark> marks = const [],
}) async {
  await current(db);
  await put(
    db,
    classes: [schoolClass('class-8', 'Grade 8')],
    sections: [
      section('sec-a', 'A', classTeacher: me, room: '12', capacity: 40),
      section('sec-b', 'B', room: '14'),
    ],
    students: [
      student('asha', 'Asha Menon', medical: 'Asthma: inhaler in her bag'),
      student('bilal', 'Bilal Khan'),
      student('chitra', 'Chitra Rao'),
      student('dev', 'Dev Patel'),
      student('esha', 'Esha Gupta', sectionId: 'sec-b'),
      student('farhan', 'Farhan Ali', sectionId: 'sec-b'),
    ],
    marks: marks,
  );
}

/// Unsent register marks in the outbox, as payloads.
Future<List<Map<String, Object?>>> outboxMarks(ProviderContainer c) async {
  final db = c.read(localDatabaseProvider)!;
  final rows = await db.select(db.outboxEntries).get();
  return [
    for (final e in rows)
      {...QueuedMarkPayload.of(e), 'outboxState': e.state.name},
  ];
}
