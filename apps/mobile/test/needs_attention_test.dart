import 'dart:async';
import 'dart:convert';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/needs_attention.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'support.dart';

/// The "needs attention" screen (S3-MOB-24): what the outbox gave up on,
/// where a person can retry it, discard it, or acknowledge it - in every
/// state the screen can be in.
void main() {
  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

  var next = 0;

  /// A change straight into the outbox, in the state the outbox left it in.
  Future<int> stick(
    ProviderContainer c, {
    String kind = 'attendance.mark',
    OutboxState state = OutboxState.failed,
    String? error = 'rejected (422)',
    Map<String, Object?>? payload,
  }) async {
    final db = c.read(localDatabaseProvider)!;
    final now = DateTime(2026, 10, 22, 9);
    return db
        .into(db.outboxEntries)
        .insert(
          OutboxEntriesCompanion.insert(
            kind: kind,
            entity: 'e${next++}',
            idempotencyKey: 'k${next++}',
            payload: jsonEncode(
              payload ??
                  {
                    'studentId': 'asha',
                    'date': '2026-10-22',
                    'state': 'absent',
                  },
            ),
            clientTs: '2026-10-22T03:30:00.000Z',
            createdAt: now,
            updatedAt: now,
            state: state,
            lastError: Value(error),
          ),
        );
  }

  Future<List<OutboxEntry>> rows(ProviderContainer c) {
    final db = c.read(localDatabaseProvider)!;
    return db.select(db.outboxEntries).get();
  }

  Future<ProviderContainer> open(
    WidgetTester tester, {
    FakeHttp? http,
    List<Override> overrides = const [],
    Future<void> Function(ProviderContainer c)? seed,
  }) async {
    phoneSized(tester);
    final c = await pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya]),
      http: http ?? FakeHttp((r) => (status: 404, body: null)),
      overrides: overrides,
    );
    final db = c.read(localDatabaseProvider)!;
    await db
        .into(db.students)
        .insert(
          StudentsCompanion.insert(
            id: 'asha',
            branchId: 'b1',
            admissionNo: 'ADM-1',
            fullName: 'Asha Menon',
            status: 'enrolled',
            updatedAt: '2026-10-20T09:00:00Z',
            syncEpoch: 1,
          ),
        );
    if (seed != null) await seed(c);
    await tester.pumpAndSettle();
    return c;
  }

  Future<void> go(WidgetTester tester) async {
    GoRouter.of(
      tester.element(find.byType(Scaffold).first),
    ).push(attentionPath);
    await tester.pumpAndSettle();
  }

  testWidgets('a stuck change is named, with the day, why, and what to do', (
    tester,
  ) async {
    await open(tester, seed: (c) => stick(c));
    await go(tester);

    expect(find.text('Needs attention'), findsOne);
    expect(find.text("1 change didn't reach the school"), findsOne);
    expect(find.text('Attendance for Asha Menon'), findsOne);
    expect(find.text('Absent on Oct 22'), findsOne);
    expect(find.text('The school refused this change.'), findsOne);
    expect(find.text('Try again'), findsOne);
    expect(find.text('Discard'), findsOne);
  });

  testWidgets('try again puts it back in the queue and sends it', (
    tester,
  ) async {
    final http = FakeHttp((r) => (status: 404, body: null));
    late int id;
    final c = await open(
      tester,
      http: http,
      seed: (c) async => id = await stick(c),
    );
    await go(tester);

    await tester.tap(find.byKey(Key('attention-retry-$id')));
    await tester.pumpAndSettle();

    // Gone from the list; the outbox took it up and tried it (and the fake
    // server's 404 refused it again, which fails it for the person again).
    expect(
      http.seen.where((o) => o.path.contains('/v1/attendance/batch')),
      isNotEmpty,
    );
    final left = await rows(c);
    expect(left.single.id, id);
    expect(left.single.state, OutboxState.failed);
  });

  testWidgets('discard asks first, and keep leaves it', (tester) async {
    late ProviderContainer c;
    late int id;
    c = await open(tester, seed: (c) async => id = await stick(c));
    await go(tester);

    await tester.tap(find.byKey(Key('attention-discard-$id')));
    await tester.pumpAndSettle();
    expect(find.text('Discard this change?'), findsOne);
    await tester.tap(find.byKey(const Key('attention-keep')));
    await tester.pumpAndSettle();
    expect(await rows(c), hasLength(1));

    await tester.tap(find.byKey(Key('attention-discard-$id')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('attention-discard-yes')));
    await tester.pumpAndSettle();

    expect(await rows(c), isEmpty);
    expect(find.byKey(const ValueKey('state-empty')), findsOne);
    expect(find.text('Everything has been sent'), findsOne);
  });

  testWidgets('a change the school kept its own way is acknowledged', (
    tester,
  ) async {
    late int id;
    final c = await open(
      tester,
      seed: (c) async =>
          id = await stick(c, state: OutboxState.conflict, error: 'outranked'),
    );
    await go(tester);

    expect(
      find.text(
        "The school's record shows something else, and that is what stands.",
      ),
      findsOne,
    );
    expect(find.text('Try again'), findsNothing);
    await tester.tap(find.byKey(Key('attention-dismiss-$id')));
    await tester.pumpAndSettle();

    expect(await rows(c), isEmpty);
  });

  testWidgets('a refusal for want of permission offers only discard', (
    tester,
  ) async {
    await open(tester, seed: (c) => stick(c, error: 'forbidden (403)'));
    await go(tester);

    expect(
      find.text('The school does not let this login make that change.'),
      findsOne,
    );
    expect(find.text('Try again'), findsNothing);
    expect(find.text('Discard'), findsOne);
  });

  testWidgets('a server that kept failing says to try later', (tester) async {
    await open(tester, seed: (c) => stick(c, error: 'server (500)'));
    await go(tester);

    expect(
      find.text("The school's server kept failing. Try again later."),
      findsOne,
    );
    expect(find.text('Try again'), findsOne);
  });

  testWidgets('removing a remark, a message and a hand-in are named', (
    tester,
  ) async {
    await open(
      tester,
      seed: (c) async {
        await stick(
          c,
          kind: 'attendance.remark.clear',
          payload: {'studentId': 'asha', 'date': '2026-10-22'},
        );
        await stick(
          c,
          kind: 'chat.send',
          payload: {
            'channelId': 'c1',
            'messageId': 'm1',
            'body': 'Running late',
          },
        );
        await stick(c, kind: 'homework.submit', payload: {});
        await stick(c, kind: 'something.new', payload: {});
      },
    );
    await go(tester);

    expect(find.text('Remark removed for Asha Menon'), findsOne);
    expect(find.text('For Oct 22'), findsOne);
    expect(find.text('A message'), findsOne);
    expect(find.text('Running late'), findsOne);
    await tester.dragUntilVisible(
      find.text('A change made on this phone'),
      find.byKey(const Key('attention')),
      const Offset(0, -200),
    );
    expect(find.text('A homework hand-in'), findsOne);
    expect(find.text('A change made on this phone'), findsOne);
  });

  testWidgets('empty: nothing is waiting for the person', (tester) async {
    await open(tester);
    await go(tester);

    expect(find.byKey(const ValueKey('state-empty')), findsOne);
    expect(find.text('Everything has been sent'), findsOne);
  });

  testWidgets('loading: a skeleton in the rows frame', (tester) async {
    final never = StreamController<List<OutboxEntry>>();
    addTearDown(never.close);
    await open(
      tester,
      overrides: [outboxAttentionProvider.overrideWith((ref) => never.stream)],
    );
    GoRouter.of(
      tester.element(find.byType(Scaffold).first),
    ).push(attentionPath);
    await tester.pump();
    await tester.pump();

    expect(find.byKey(const Key('attention-loading')), findsOne);
    expect(find.text('Needs attention'), findsOne);
  });

  testWidgets('error: says so, keeps the changes safe, and retries', (
    tester,
  ) async {
    var broken = true;
    await open(
      tester,
      overrides: [
        outboxAttentionProvider.overrideWith(
          (ref) => broken
              ? Stream<List<OutboxEntry>>.error(StateError('db'))
              : Stream.value(const <OutboxEntry>[]),
        ),
      ],
    );
    await go(tester);

    expect(find.byKey(const ValueKey('state-error')), findsOne);
    expect(
      find.text('Your changes are still on this phone. Try again.'),
      findsOne,
    );
    broken = false;
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('state-empty')), findsOne);
  });

  testWidgets('offline: a notice over the changes, which stay actionable', (
    tester,
  ) async {
    final http = FakeHttp(
      (r) => throw DioException(
        requestOptions: r,
        type: DioExceptionType.connectionError,
      ),
    );
    late int id;
    await open(
      tester,
      http: http,
      seed: (c) async => id = await stick(c, error: 'server (500)'),
    );
    await go(tester);
    // A try that cannot reach the school is what the screen calls offline.
    await tester.tap(find.byKey(Key('attention-retry-$id')));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('notice-offline')), findsOne);
    expect(find.textContaining('You are offline'), findsOne);
  });

  testWidgets('no permission: nobody signed in has nothing to act on', (
    tester,
  ) async {
    await open(tester, overrides: [outboxProvider.overrideWithValue(null)]);
    await go(tester);

    expect(find.byKey(const ValueKey('state-noPermission')), findsOne);
    expect(
      find.text('Sign in again to see the changes waiting on this phone.'),
      findsOne,
    );
  });

  group('on the home', () {
    testWidgets('a banner says how many, and opens the screen', (tester) async {
      await open(
        tester,
        seed: (c) async {
          await stick(c);
          await stick(c, state: OutboxState.conflict, error: 'outranked');
        },
      );

      expect(find.text('2 changes need you'), findsOne);
      await tester.tap(find.byKey(const Key('attention-banner')));
      await tester.pumpAndSettle();

      expect(find.text('Needs attention'), findsOne);
      expect(find.text('2 changes didn\'t reach the school'), findsOne);
    });

    testWidgets('no banner when nothing is stuck', (tester) async {
      await open(tester);
      expect(find.byKey(const Key('attention-banner')), findsNothing);
    });

    testWidgets('a change still waiting for a signal is not "stuck"', (
      tester,
    ) async {
      await open(
        tester,
        seed: (c) => stick(c, state: OutboxState.pending, error: null),
      );
      expect(find.byKey(const Key('attention-banner')), findsNothing);
    });

    testWidgets('the account menu has a way in, only when something is stuck', (
      tester,
    ) async {
      await open(tester, seed: (c) => stick(c));
      await tester.tap(find.byKey(const Key('account-menu')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('account-attention')), findsOne);
      await tester.tap(find.byKey(const Key('account-attention')));
      await tester.pumpAndSettle();
      expect(find.text('Needs attention'), findsOne);
    });
  });
}
