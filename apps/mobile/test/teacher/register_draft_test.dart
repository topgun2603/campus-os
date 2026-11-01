import 'package:ai_school_mobile_core/api.dart';
import 'package:ai_school_mobile_core/auth/auth_controller.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:ai_school_mobile_core/sync/local_database.dart';
import 'package:ai_school_mobile_core/sync/local_database_host.dart';
import 'package:ai_school_mobile_core/sync/outbox.dart';
import 'package:ai_school_mobile_core/sync/outbox_handlers.dart';
import 'package:ai_school_mobile_core/sync/outbox_providers.dart';
import 'package:ai_school_mobile_core/sync/sync_failure.dart';
import 'package:ai_school_mobile_core/sync/sync_providers.dart';
import 'package:ai_school_mobile/src/teacher/register_controller.dart';
import 'package:ai_school_mobile/src/teacher/teacher_data.dart';
import 'package:clock/clock.dart';
import 'package:drift/drift.dart' show Value;
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support.dart';
import 'teacher_support.dart';

/// Register taps that are not yet submitted survive the app being killed
/// (S3-MOB-24), and a remark can be removed through its own outbox kind.
///
/// "Killed" here is a second container over the same database: everything
/// in memory is gone, what the phone wrote down is not.
void main() {
  const key = (sectionId: 'sec-a', date: today, periodId: null);
  const otherDay = (sectionId: 'sec-a', date: '2026-10-23', periodId: null);
  const period = (sectionId: 'sec-a', date: today, periodId: 'p1');

  late LocalDatabase db;

  setUp(() {
    db = LocalDatabase(NativeDatabase.memory());
  });
  tearDown(() => db.close());

  /// One run of the app on the shared database.
  Future<ProviderContainer> launch() async {
    final c = ProviderContainer(
      overrides: [
        keyValueStoreProvider.overrideWithValue(
          MemoryKeyValueStore({StoreKeys.session: storedSession()}),
        ),
        authGatewayProvider.overrideWithValue(FakeAuthGateway()),
        apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
        httpClientAdapterProvider.overrideWithValue(
          FakeHttp((r) => (status: 404, body: null)),
        ),
        localDatabaseFilesProvider.overrideWithValue(MemoryDatabaseFiles()),
        syncAutoStartProvider.overrideWithValue(false),
        localDatabaseProvider.overrideWithValue(db),
        outboxHandlersProvider.overrideWithValue([
          // No signal: whatever is queued stays queued for the test to read.
          FakeRegisterHandler()
            ..failure = const SyncFailure(SyncFailureKind.offline),
          _FakeClearHandler(),
        ]),
      ],
    );
    await c.read(authControllerProvider.future);
    return c;
  }

  /// Lets the draft's writes (queued behind each other) finish.
  Future<void> settle() => pumpEventQueue(times: 40);

  Future<Map<String, DraftMark>> stored(
    ProviderContainer c, [
    RegisterKey k = key,
  ]) async {
    c.listen(registerDraftProvider(k), (_, _) {});
    await settle();
    return c.read(registerDraftProvider(k)).changes;
  }

  final asha = student('asha', 'Asha Menon');
  final bilal = student('bilal', 'Bilal Khan');

  test(
    'taps made before the app was killed are there when it comes back',
    () async {
      final first = await launch();
      first.listen(registerDraftProvider(key), (_, _) {});
      final taps = first.read(registerDraftProvider(key).notifier);
      taps.mark('bilal', MarkState.absent);
      taps.remark('asha', MarkState.late, 'Left at noon, dentist');
      await settle();
      first.dispose(); // the process dies; the database does not

      final second = await launch();
      addTearDown(second.dispose);
      final back = await stored(second);

      expect(back['bilal']?.state, MarkState.absent);
      expect(back['asha']?.state, MarkState.late);
      expect(back['asha']?.note, 'Left at noon, dentist');
      expect(back.keys, unorderedEquals(['bilal', 'asha']));
      expect(second.read(registerDraftProvider(key)).dirty, isTrue);
    },
  );

  test('a whole undo is undone for good', () async {
    final first = await launch();
    first.listen(registerDraftProvider(key), (_, _) {});
    final taps = first.read(registerDraftProvider(key).notifier);
    taps.mark('bilal', MarkState.absent);
    taps.mark('asha', MarkState.absent);
    await settle();
    taps.discardChanges();
    await settle();
    first.dispose();

    final second = await launch();
    addTearDown(second.dispose);
    expect(await stored(second), isEmpty);
    expect(await db.select(db.registerDrafts).get(), isEmpty);
  });

  test('a register is its own: another day or period is not touched', () async {
    final first = await launch();
    first.listen(registerDraftProvider(key), (_, _) {});
    first
        .read(registerDraftProvider(key).notifier)
        .mark('bilal', MarkState.absent);
    await settle();
    first.dispose();

    final second = await launch();
    addTearDown(second.dispose);
    expect(await stored(second, otherDay), isEmpty);
    expect(await stored(second, period), isEmpty);
    expect((await stored(second)).keys, ['bilal']);
  });

  test('a draft from long ago is not this morning', () async {
    await db
        .into(db.registerDrafts)
        .insert(
          RegisterDraftsCompanion.insert(
            sectionId: 'sec-a',
            date: today,
            studentId: 'bilal',
            state: const Value('absent'),
            updatedAt: DateTime(
              2026,
              10,
              22,
            ).subtract(const Duration(days: 20)),
          ),
        );
    final c = await launch();
    addTearDown(c.dispose);

    final back = await withClock(
      Clock.fixed(DateTime(2026, 10, 22, 9)),
      () => stored(c),
    );

    expect(back, isEmpty);
    expect(await db.select(db.registerDrafts).get(), isEmpty);
  });

  test(
    'submitting keeps the draft no longer: the outbox has the register',
    () async {
      final first = await launch();
      first.listen(registerDraftProvider(key), (_, _) {});
      final taps = first.read(registerDraftProvider(key).notifier);
      taps.mark('bilal', MarkState.absent);
      await settle();

      final view = RegisterView(
        lines: [
          RegisterLine(student: asha),
          RegisterLine(student: bilal),
        ],
      );
      await taps.submit(view);
      await settle();

      expect(await db.select(db.registerDrafts).get(), isEmpty);
      expect(await db.select(db.outboxEntries).get(), hasLength(2));
      first.dispose();
      final second = await launch();
      addTearDown(second.dispose);
      expect(await stored(second), isEmpty);
    },
  );

  test('a database that cannot be written does not break a tap', () async {
    final c = await launch();
    addTearDown(c.dispose);
    c.listen(registerDraftProvider(key), (_, _) {});
    await db.close();

    c.read(registerDraftProvider(key).notifier).mark('bilal', MarkState.absent);
    await settle();

    expect(
      c.read(registerDraftProvider(key)).changes['bilal']?.state,
      MarkState.absent,
    );
  });

  group('removing a remark', () {
    RegisterView withRemark() => RegisterView(
      lines: [
        RegisterLine(
          student: asha,
          server: mark('asha', today, 'absent', note: 'Fever'),
        ),
        RegisterLine(student: bilal, server: mark('bilal', today, 'present')),
      ],
    );

    test(
      'queues its own kind, after the mark, with a key of its own',
      () async {
        final c = await launch();
        addTearDown(c.dispose);
        c.listen(registerDraftProvider(key), (_, _) {});
        final taps = c.read(registerDraftProvider(key).notifier);
        taps.clearRemark('asha', MarkState.absent);

        await taps.submit(withRemark());
        await settle();

        final rows = await db.select(db.outboxEntries).get();
        expect(
          [for (final r in rows) r.kind],
          [
            AttendanceMarkHandler.kindName,
            AttendanceRemarkClearHandler.kindName,
          ],
          reason: 'the mark first, then the removal, in one cell',
        );
        expect(rows[1].entity, rows[0].entity);
        expect(rows[1].idempotencyKey, isNot(rows[0].idempotencyKey));
        expect(rows[1].idempotencyKey, startsWith('attendance.remark.clear:'));
      },
    );

    test('is not queued when there is no remark to remove', () async {
      final c = await launch();
      addTearDown(c.dispose);
      c.listen(registerDraftProvider(key), (_, _) {});
      final taps = c.read(registerDraftProvider(key).notifier);
      taps.clearRemark('bilal', MarkState.present);

      await taps.submit(withRemark());
      await settle();

      final kinds = [
        for (final r in await db.select(db.outboxEntries).get()) r.kind,
      ];
      expect(kinds, isNot(contains(AttendanceRemarkClearHandler.kindName)));
    });

    test('typing a new remark withdraws the request', () async {
      final c = await launch();
      addTearDown(c.dispose);
      c.listen(registerDraftProvider(key), (_, _) {});
      final taps = c.read(registerDraftProvider(key).notifier);
      taps.clearRemark('asha', MarkState.absent);
      taps.remark('asha', MarkState.absent, 'Fever, home with mother');

      final draft = c.read(registerDraftProvider(key)).changes['asha']!;
      expect(draft.clearNote, isFalse);
      expect(draft.note, 'Fever, home with mother');
      expect(
        RegisterDraftController.toClear(withRemark(), {'asha': draft}),
        isEmpty,
      );
    });

    test('the ask survives the app being killed too', () async {
      final first = await launch();
      first.listen(registerDraftProvider(key), (_, _) {});
      first
          .read(registerDraftProvider(key).notifier)
          .clearRemark('asha', MarkState.absent);
      await settle();
      first.dispose();

      final second = await launch();
      addTearDown(second.dispose);

      expect((await stored(second))['asha']?.clearNote, isTrue);
    });

    test('the register shows the remark gone once it is asked for', () {
      final line = RegisterLine(
        student: asha,
        server: mark('asha', today, 'absent', note: 'Fever'),
      );
      expect(effectiveNote(line, null), 'Fever');
      expect(effectiveNote(line, const DraftMark(clearNote: true)), isNull);
    });
  });
}

/// The removal endpoint, faked: no signal.
class _FakeClearHandler extends AttendanceRemarkClearHandler {
  _FakeClearHandler() : super(_noClient);

  static Never _noClient() => throw StateError('no API in this test');

  @override
  Future<List<OutboxOutcome>> send(
    List<OutboxEntry> batch,
    LocalDatabase db,
  ) async => throw const SyncFailure(SyncFailureKind.offline);
}
