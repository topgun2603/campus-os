import 'package:campus_os_mobile/src/chat/chat_gateway.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/sync/feed.dart';
import 'package:campus_os_mobile_core/sync/sync_failure.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'chat_fakes.dart';
import 'learn/fakes.dart';
import 'learn_fakes.dart';
import 'parent_fakes.dart';
import 'student_fakes.dart';
import 'support.dart';
import 'sync_fakes.dart';

// Harness for the tests of screens reading the phone's own copy (S3-MOB-27):
// the real mirrors on an in-memory database, filled by the real engine from a
// scripted feed, so a test goes through the whole path a phone does -
// pull, apply, redraw - rather than writing rows by hand.

const rowTime = '2026-10-20T09:00:00.000Z';

FeedChange upsert(String id, Map<String, Object?> row, {String? studentId}) =>
    FeedChange.fromJson({
      'op': 'upsert',
      'id': id,
      'studentId': ?studentId,
      'row': {'id': id, ...row},
    })!;

/// A page that ends a table's feed.
FeedPage done(List<FeedChange> changes, {String next = 'n1'}) =>
    page(changes, next: next);

/// A restart: everything the server sends again, and what it does not is gone.
FeedPage restart(List<FeedChange> changes, {String next = 'n2'}) =>
    page(changes, next: next, reset: true);

const offline = SyncFailure(SyncFailureKind.offline);
const serverError = SyncFailure(SyncFailureKind.server, status: 500);

/// An app, signed in, whose mirrors are the real ones and whose feed is
/// [feed]. [overrides] bring a flavor's gateways.
Future<ProviderContainer> openMirrored(
  WidgetTester tester,
  Flavor flavor,
  FakeFeed feed, {
  List<Override> overrides = const [],
  FakeStudentGateway? student,
  FakeParentGateway? parent,
  FakeLibraryGateway? library,
  ChatGateway? chat,
  FakeChatSocket? chatSocket,
  FakeLearnGateway? learn,
  FakeFamilyGateway? family,
}) => pumpApp(
  tester,
  flavor,
  store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
  student: student,
  parent: parent,
  library: library,
  chat: chat,
  chatSocket: chatSocket,
  learn: learn,
  family: family,
  mirrors: true,
  overrides: [feedGatewayProvider.overrideWithValue(feed), ...overrides],
);

/// Pulls the feed now, the way a pull-to-refresh or the timer does, and lets
/// the screens redraw.
Future<void> pull(WidgetTester tester, ProviderContainer c) async {
  await tester.runAsync(
    () => c.read(syncControllerProvider.notifier).syncNow(),
  );
  await settle(tester);
}

/// Lets the database's streams deliver and the screen settle.
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 6; i++) {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 20)),
    );
    await tester.pump(const Duration(milliseconds: 50));
  }
  await tester.pumpAndSettle();
}

Future<void> push(WidgetTester tester, String path) async {
  GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
  await settle(tester);
}

Future<void> back(WidgetTester tester) async {
  GoRouter.of(tester.element(find.byType(Scaffold).first)).pop();
  await settle(tester);
}
