import 'package:campus_os_mobile/src/kit_items/kit_items.dart';
import 'package:campus_os_mobile/src/kit_items/kit_items_screen.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/theme/theme.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:drift/native.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

/// Books and kit (S4-MOB-29): a child's kit lines received and pending, the
/// returnables due back with the overdue one first, the charged items with
/// their invoice; a teacher's own items; the five states; Hindi; and the
/// phone's own copy read back when the server cannot be reached.
void main() {
  Map<String, Object?> body({bool empty = false}) => {
    'holder': {
      'kind': 'student',
      'id': 'kavya',
      'name': 'Kavya Iyer',
      'label': 'Grade 3 A',
    },
    'academicYear': '2026-27',
    'kits': empty
        ? <Object?>[]
        : [
            {
              'kitId': 'k1',
              'name': 'Term 1 - books',
              'academicYear': '2026-27',
              'termName': 'Term 1',
              'pendingQty': 1,
              'lines': [
                {
                  'kitLineId': 'l1',
                  'itemId': 'maths',
                  'itemName': 'Maths Textbook 3',
                  'unit': 'piece',
                  'itemKind': 'returnable',
                  'entitledQty': 1,
                  'receivedQty': 1,
                  'pendingQty': 0,
                  'charged': true,
                  'pricePaise': 35000,
                  'lastCollectedBy': 'guardian',
                  'lastCollectorName': 'Meena',
                  'lastCollectorRelationship': 'Mother',
                  'lastHandedOn': '2026-11-02',
                },
                {
                  'kitLineId': 'l2',
                  'itemId': 'pencil',
                  'itemName': 'Pencil box',
                  'unit': 'piece',
                  'itemKind': 'consumable',
                  'entitledQty': 1,
                  'receivedQty': 0,
                  'pendingQty': 1,
                  'charged': false,
                  'pricePaise': null,
                  'lastCollectedBy': null,
                  'lastCollectorName': null,
                  'lastCollectorRelationship': null,
                  'lastHandedOn': null,
                },
              ],
            },
          ],
    'held': empty
        ? <Object?>[]
        : [
            {
              'issueId': 'i1',
              'itemName': 'Maths Textbook 3',
              'kind': 'returnable',
              'unit': 'piece',
              'qty': 1,
              'outstandingQty': 1,
              'issuedOn': '2026-11-02',
              'dueOn': '2027-03-31',
              'overdue': false,
              'kitName': 'Term 1 - books',
            },
            {
              'issueId': 'i2',
              'itemName': 'Atlas',
              'kind': 'returnable',
              'unit': 'piece',
              'qty': 1,
              'outstandingQty': 1,
              'issuedOn': '2026-06-02',
              'dueOn': '2026-10-31',
              'overdue': true,
              'kitName': null,
            },
          ],
    'charges': empty
        ? <Object?>[]
        : [
            {
              'handoutId': 'h1',
              'kitName': 'Term 1 - books',
              'itemName': 'Maths Textbook 3',
              'qty': 1,
              'amountPaise': 35000,
              'invoiceId': 'inv1',
              'invoiceNumber': 'FEE/2627/00001',
              'handedOn': '2026-11-02',
            },
          ],
    'chargedTotalPaise': empty ? 0 : 35000,
  };

  Future<void> pump(
    WidgetTester tester,
    KitItemsGateway gateway, {
    String? studentId = 'kavya',
    Locale locale = const Locale('en'),
  }) async {
    tester.view.physicalSize = const Size(360 * 3, 780 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          kitItemsGatewayProvider.overrideWithValue(gateway),
          localDatabaseProvider.overrideWithValue(null),
        ],
        child: MaterialApp(
          theme: cosTheme(Brightness.light),
          locale: locale,
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: KitItemsScreen(studentId: studentId),
        ),
      ),
    );
  }

  testWidgets('a child’s kit: received and pending, due back, charged', (
    tester,
  ) async {
    final gateway = _FakeGateway([body()]);
    await pump(tester, gateway);
    expect(find.byKey(const Key('state-loading')), findsOneWidget);
    await tester.pumpAndSettle();

    expect(gateway.asked, ['kavya']);
    expect(find.text('Books and kit'), findsOneWidget);
    expect(find.text('Term 1 - books · Term 1'), findsOneWidget);
    expect(find.text('1 still to come'), findsOneWidget);
    expect(find.text('Maths Textbook 3 × 1'), findsOneWidget);
    expect(find.text('Received 1'), findsOneWidget);
    expect(find.text('1 to come'), findsOneWidget);
    expect(find.textContaining('Collected by Meena on'), findsOneWidget);
    expect(find.textContaining('₹350 each'), findsOneWidget);
    expect(find.textContaining('Free'), findsOneWidget);

    // To bring back: the overdue atlas first, and marked.
    expect(find.text('To bring back'), findsOneWidget);
    final atlas = tester.getTopLeft(find.byKey(const ValueKey('return-i2')));
    final book = tester.getTopLeft(find.byKey(const ValueKey('return-i1')));
    expect(atlas.dy, lessThan(book.dy));
    expect(find.byKey(const Key('overdue')), findsOneWidget);
    expect(find.textContaining('Overdue since'), findsOneWidget);
    expect(find.textContaining('Due back'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.byKey(const Key('charged-total')),
      200,
    );
    expect(find.text('1 on invoice FEE/2627/00001'), findsOneWidget);
    expect(find.text('Total charged ₹350'), findsOneWidget);
    expect(find.text('See fees'), findsOneWidget);
  });

  testWidgets('a teacher’s own items: "My items", no link to fees', (
    tester,
  ) async {
    final gateway = _FakeGateway([body()]);
    await pump(tester, gateway, studentId: null);
    await tester.pumpAndSettle();
    expect(gateway.asked, [mine]);
    expect(find.text('My items'), findsOneWidget);
    expect(find.text('See fees'), findsNothing);
  });

  testWidgets('empty: nothing set or given', (tester) async {
    await pump(tester, _FakeGateway([body(empty: true)]));
    await tester.pumpAndSettle();
    expect(
      tester.widget<StatePanel>(find.byType(StatePanel)).state,
      ScreenState.empty,
    );
    expect(find.text('Nothing from the school yet'), findsOneWidget);
  });

  testWidgets('no permission: another child is refused', (tester) async {
    await pump(
      tester,
      _FakeGateway([const ParentFailure(ParentFailureKind.notFound)]),
    );
    await tester.pumpAndSettle();
    final panel = tester.widget<StatePanel>(find.byType(StatePanel));
    expect(panel.state, ScreenState.noPermission);
  });

  testWidgets('error: a failure says so and tries again', (tester) async {
    final gateway = _FakeGateway([
      const ParentFailure(ParentFailureKind.server),
      body(),
    ]);
    await pump(tester, gateway);
    await tester.pumpAndSettle();
    expect(
      tester.widget<StatePanel>(find.byType(StatePanel)).state,
      ScreenState.error,
    );
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('Term 1 - books · Term 1'), findsOneWidget);
  });

  testWidgets('offline with nothing kept: the offline panel', (tester) async {
    await pump(
      tester,
      _FakeGateway([const ParentFailure(ParentFailureKind.offline)]),
    );
    await tester.pumpAndSettle();
    expect(
      tester.widget<StatePanel>(find.byType(StatePanel)).state,
      ScreenState.offline,
    );
  });

  testWidgets('offline after a fetch: what was shown stays, with its age', (
    tester,
  ) async {
    final gateway = _FakeGateway([
      body(),
      const ParentFailure(ParentFailureKind.offline),
    ]);
    await pump(tester, gateway);
    await tester.pumpAndSettle();
    await tester.fling(
      find.byKey(const Key('kit-items')),
      const Offset(0, 400),
      1000,
    );
    await tester.pumpAndSettle();
    expect(gateway.asked.length, 2);
    expect(find.byType(OfflineBanner), findsOneWidget);
    expect(find.text('Term 1 - books · Term 1'), findsOneWidget);
  });

  testWidgets('in Hindi', (tester) async {
    await pump(tester, _FakeGateway([body()]), locale: const Locale('hi'));
    await tester.pumpAndSettle();
    expect(find.text('किताबें और किट'), findsOneWidget);
    expect(find.text('वापस करना है'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  group('the phone’s own copy', () {
    late LocalDatabase db;
    setUp(() => db = LocalDatabase(NativeDatabase.memory()));
    tearDown(() => db.close());

    ProviderContainer launch(KitItemsGateway gateway) {
      final c = ProviderContainer(
        overrides: [
          kitItemsGatewayProvider.overrideWithValue(gateway),
          localDatabaseProvider.overrideWithValue(db),
        ],
      );
      addTearDown(c.dispose);
      return c;
    }

    test(
      'kept on a good answer, read back offline on the next launch',
      () async {
        final first = launch(_FakeGateway([body()]));
        final online = await first.read(kitItemsProvider('kavya').future);
        expect(online.failure, isNull);
        first.dispose();

        final second = launch(
          _FakeGateway([const ParentFailure(ParentFailureKind.offline)]),
        );
        final offline = await second.read(kitItemsProvider('kavya').future);
        expect(offline.offline, isTrue);
        expect(offline.value.kits.single.name, 'Term 1 - books');
        expect(offline.value.toReturn.first.itemName, 'Atlas');
        expect(offline.value.chargedTotalPaise, 35000);
      },
    );

    test('a refusal is never covered by an older copy', () async {
      final first = launch(_FakeGateway([body()]));
      await first.read(kitItemsProvider('kavya').future);
      first.dispose();

      final second = launch(
        _FakeGateway([const ParentFailure(ParentFailureKind.forbidden)]),
      );
      await expectLater(
        second.read(kitItemsProvider('kavya').future),
        throwsA(isA<ParentFailure>()),
      );
    });

    test('one child’s copy is not another’s, nor the teacher’s', () async {
      final first = launch(_FakeGateway([body()]));
      await first.read(kitItemsProvider('kavya').future);
      first.dispose();

      final second = launch(
        _FakeGateway([
          const ParentFailure(ParentFailureKind.offline),
          const ParentFailure(ParentFailureKind.offline),
        ]),
      );
      await expectLater(
        second.read(kitItemsProvider('arjun').future),
        throwsA(isA<ParentFailure>()),
      );
      await expectLater(
        second.read(kitItemsProvider(mine).future),
        throwsA(isA<ParentFailure>()),
      );
    });
  });

  test('a body this build cannot read is a server failure', () {
    expect(
      () => KitItems.fromJson({'kits': 'nonsense'}),
      throwsA(
        isA<ParentFailure>().having(
          (f) => f.kind,
          'kind',
          ParentFailureKind.server,
        ),
      ),
    );
  });
}

/// Answers in turn: a body, or a failure to throw. The last answer repeats.
class _FakeGateway implements KitItemsGateway {
  _FakeGateway(this.answers);

  final List<Object> answers;
  final asked = <String>[];

  @override
  Future<Object?> fetch(String who) async {
    final answer = answers[asked.length.clamp(0, answers.length - 1)];
    asked.add(who);
    if (answer is ParentFailure) throw answer;
    return answer;
  }
}
