@Tags(['golden'])
library;

import 'dart:async';
import 'dart:convert';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/needs_attention.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:clock/clock.dart';
import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../support.dart';
import 'golden_support.dart';

/// The "needs attention" screen (S3-MOB-24), pinned as a phone shows it:
/// 360 x 780, light, dark and Hindi, on Thursday 22 October at nine.
void main() {
  var n = 0;

  Future<void> stick(
    LocalDatabase db,
    String kind,
    Map<String, Object?> payload,
    OutboxState state,
    String? error,
  ) {
    final now = DateTime(2026, 10, 22, 9);
    return db
        .into(db.outboxEntries)
        .insert(
          OutboxEntriesCompanion.insert(
            kind: kind,
            entity: 'e${n++}',
            idempotencyKey: 'k${n++}',
            payload: jsonEncode(payload),
            clientTs: '2026-10-22T03:30:00.000Z',
            createdAt: now,
            updatedAt: now,
            state: state,
            lastError: Value(error),
          ),
        );
  }

  void screen(
    String name,
    Future<void> Function(ProviderContainer c)? seed, {
    List<Override> overrides = const [],
  }) {
    for (final look in Look.values) {
      testWidgets('$name · ${look.name}', (tester) async {
        tester.view
          ..physicalSize = const Size(720, 1560)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = look.brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        await withClock(Clock.fixed(DateTime(2026, 10, 22, 9)), () async {
          final c = await pumpApp(
            tester,
            Flavor.parent,
            store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
            family: FakeFamilyGateway([kavya]),
            locale: Locale(look.language),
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
          GoRouter.of(
            tester.element(find.byType(Scaffold).first),
          ).push(attentionPath);
          await tester.pumpAndSettle();
        });
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/attention/$name.${look.name}.png'),
        );
      });
    }
  }

  screen('rows', (c) async {
    final db = c.read(localDatabaseProvider)!;
    await stick(
      db,
      'attendance.mark',
      {'studentId': 'asha', 'date': '2026-10-22', 'state': 'absent'},
      OutboxState.failed,
      'rejected (422)',
    );
    await stick(
      db,
      'attendance.remark.clear',
      {'studentId': 'asha', 'date': '2026-10-22'},
      OutboxState.failed,
      'forbidden (403)',
    );
    await stick(
      db,
      'chat.send',
      {'channelId': 'c1', 'messageId': 'm1', 'body': 'Running late today'},
      OutboxState.failed,
      'server (500)',
    );
    await stick(
      db,
      'attendance.mark',
      {'studentId': 'asha', 'date': '2026-10-21', 'state': 'late'},
      OutboxState.conflict,
      'outranked',
    );
  });

  screen('empty', null);

  screen(
    'loading',
    null,
    overrides: [
      outboxAttentionProvider.overrideWith(
        (ref) => StreamController<List<OutboxEntry>>().stream,
      ),
    ],
  );
}
