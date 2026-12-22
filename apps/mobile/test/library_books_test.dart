import 'package:campus_os_mobile/src/library/library_books.dart';
import 'package:campus_os_mobile/src/library/library_books_screen.dart';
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

/// Library books (S4-MOB-50): a copy set aside to collect, books out with the
/// overdue one first, holds in the queue, fines owed and paid at the desk,
/// and returns; a pupil's own; the five states; Hindi and Tamil; and the
/// phone's own copy read back when the server cannot be reached.
void main() {
  Map<String, Object?> loan(
    String id,
    String title, {
    String dueOn = '2026-12-28',
    String? returnedOn,
    String? outcome,
    int daysOverdue = 0,
    int finePaise = 0,
    String fineState = 'none',
    int renewals = 0,
  }) => {
    'id': id,
    'branchId': 'b1',
    'copyId': 'c-$id',
    'accessionNo': 'ACC-$id',
    'titleId': 't-$id',
    'title': title,
    'borrower': {
      'kind': 'student',
      'id': 'ishita',
      'name': 'Ishita Sharma',
      'label': '8 A',
    },
    'issuedOn': '2026-12-01',
    'dueOn': dueOn,
    'returnedOn': returnedOn,
    'outcome': outcome,
    'daysOverdue': daysOverdue,
    'finePaise': finePaise,
    'fineState': fineState,
    'fineNote': null,
    'renewals': renewals,
  };
  Map<String, Object?> hold(
    String id,
    String title, {
    String state = 'waiting',
    int? position,
    String? readyUntil,
    bool expired = false,
  }) => {
    'id': id,
    'branchId': 'b1',
    'titleId': 't-$id',
    'title': title,
    'state': state,
    'position': position,
    'copyId': state == 'ready' ? 'c9' : null,
    'accessionNo': state == 'ready' ? 'ACC-009' : null,
    'readyOn': state == 'ready' ? '2026-12-22' : null,
    'readyUntil': readyUntil,
    'expired': expired,
  };
  Map<String, Object?> page(List<Object?> items) => {
    'items': items,
    'page': 1,
    'pageSize': 100,
    'total': items.length,
  };
  Map<String, Object?> body({bool empty = false}) => {
    'loans': page(
      empty
          ? []
          : [
              loan('l1', 'Wings of Fire', renewals: 1),
              loan(
                'l2',
                'Atlas of India',
                dueOn: '2026-12-18',
                daysOverdue: 4,
                finePaise: 400,
              ),
              loan(
                'l3',
                'Malgudi Days',
                returnedOn: '2026-12-10',
                outcome: 'returned',
                finePaise: 500,
                fineState: 'due',
              ),
              loan(
                'l4',
                'The Jungle Book',
                returnedOn: '2026-11-20',
                outcome: 'lost',
                fineState: 'settled',
                finePaise: 30000,
              ),
            ],
    ),
    'holds': page(
      empty
          ? []
          : [
              hold('h1', 'Panchatantra', position: 2),
              hold('h2', 'Gitanjali', state: 'ready', readyUntil: '2026-12-25'),
            ],
    ),
  };

  Future<void> pump(
    WidgetTester tester,
    LibraryBooksGateway gateway, {
    String? studentId = 'ishita',
    Locale locale = const Locale('en'),
  }) async {
    tester.view.physicalSize = const Size(360 * 3, 780 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          libraryBooksGatewayProvider.overrideWithValue(gateway),
          localDatabaseProvider.overrideWithValue(null),
        ],
        child: MaterialApp(
          theme: cosTheme(Brightness.light),
          locale: locale,
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: LibraryBooksScreen(studentId: studentId),
        ),
      ),
    );
  }

  testWidgets(
    'a child’s books: ready to collect, out, waiting, owed, returned',
    (tester) async {
      final gateway = _FakeGateway([body()]);
      await pump(tester, gateway);
      expect(find.byKey(const Key('state-loading')), findsOneWidget);
      await tester.pumpAndSettle();

      expect(gateway.asked, ['ishita']);
      expect(find.text('Library books'), findsOneWidget);

      // Set aside first: kept only a few days.
      expect(find.text('Ready to collect'), findsOneWidget);
      expect(find.text('Gitanjali'), findsOneWidget);
      expect(find.textContaining('Collect by'), findsOneWidget);
      final ready = tester.getTopLeft(find.byKey(const ValueKey('ready-h2')));
      final firstOut = tester.getTopLeft(find.byKey(const ValueKey('out-l2')));
      expect(ready.dy, lessThan(firstOut.dy));

      // Out: the overdue atlas first, marked, with its fine so far.
      final atlas = firstOut;
      final wings = tester.getTopLeft(find.byKey(const ValueKey('out-l1')));
      expect(atlas.dy, lessThan(wings.dy));
      expect(find.byKey(const Key('overdue')), findsOneWidget);
      expect(find.textContaining('4 days overdue'), findsOneWidget);
      expect(find.textContaining('Fine ₹4'), findsOneWidget);
      expect(find.textContaining('Renewed once'), findsOneWidget);

      expect(find.text('Number 2 in the queue'), findsOneWidget);

      await tester.scrollUntilVisible(find.byKey(const Key('owed-total')), 200);
      // Owed: the returned Malgudi's ₹5; the settled fine is not owed.
      expect(find.text('Total owed ₹5'), findsOneWidget);
      expect(
        find.text('Paid at the school library desk, not in the app.'),
        findsOneWidget,
      );

      await tester.scrollUntilVisible(
        find.byKey(const ValueKey('returned-l4')),
        200,
      );
      expect(find.text('Marked lost'), findsOneWidget);
      // The returned Malgudi, under its fine and among the returns, by its day.
      expect(find.textContaining('Returned '), findsWidgets);
    },
  );

  testWidgets('a pupil’s own: nobody named, the server answers with theirs', (
    tester,
  ) async {
    final gateway = _FakeGateway([body()]);
    await pump(tester, gateway, studentId: null);
    await tester.pumpAndSettle();
    expect(gateway.asked, [ownBooks]);
    expect(find.text('Library books'), findsOneWidget);
  });

  testWidgets('empty: nothing ever borrowed', (tester) async {
    await pump(tester, _FakeGateway([body(empty: true)]));
    await tester.pumpAndSettle();
    expect(
      tester.widget<StatePanel>(find.byType(StatePanel)).state,
      ScreenState.empty,
    );
    expect(find.text('No library books yet'), findsOneWidget);
  });

  testWidgets('no permission: another child is refused', (tester) async {
    await pump(
      tester,
      _FakeGateway([const ParentFailure(ParentFailureKind.forbidden)]),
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
    expect(find.text('Wings of Fire'), findsOneWidget);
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
      find.byKey(const Key('library-books')),
      const Offset(0, 400),
      1000,
    );
    await tester.pumpAndSettle();
    expect(gateway.asked.length, 2);
    expect(find.byType(OfflineBanner), findsOneWidget);
    expect(find.text('Wings of Fire'), findsOneWidget);
  });

  testWidgets('in Hindi and Tamil', (tester) async {
    await pump(tester, _FakeGateway([body()]), locale: const Locale('hi'));
    await tester.pumpAndSettle();
    expect(find.text('लाइब्रेरी की किताबें'), findsOneWidget);
    expect(find.text('लेने के लिए तैयार'), findsOneWidget);
    expect(tester.takeException(), isNull);

    await pump(tester, _FakeGateway([body()]), locale: const Locale('ta'));
    await tester.pumpAndSettle();
    expect(find.text('நூலகப் புத்தகங்கள்'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  group('the phone’s own copy', () {
    late LocalDatabase db;
    setUp(() => db = LocalDatabase(NativeDatabase.memory()));
    tearDown(() => db.close());

    ProviderContainer launch(LibraryBooksGateway gateway) {
      final c = ProviderContainer(
        overrides: [
          libraryBooksGatewayProvider.overrideWithValue(gateway),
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
        final online = await first.read(libraryBooksProvider('ishita').future);
        expect(online.failure, isNull);
        first.dispose();

        final second = launch(
          _FakeGateway([const ParentFailure(ParentFailureKind.offline)]),
        );
        final offline = await second.read(
          libraryBooksProvider('ishita').future,
        );
        expect(offline.offline, isTrue);
        expect(offline.value.out.first.title, 'Atlas of India');
        expect(offline.value.ready.single.title, 'Gitanjali');
        expect(offline.value.owedPaise, 500);
      },
    );

    test('a refusal is never covered by an older copy', () async {
      final first = launch(_FakeGateway([body()]));
      await first.read(libraryBooksProvider('ishita').future);
      first.dispose();

      final second = launch(
        _FakeGateway([const ParentFailure(ParentFailureKind.forbidden)]),
      );
      await expectLater(
        second.read(libraryBooksProvider('ishita').future),
        throwsA(isA<ParentFailure>()),
      );
    });

    test('one child’s copy is not another’s, nor the pupil’s own', () async {
      final first = launch(_FakeGateway([body()]));
      await first.read(libraryBooksProvider('ishita').future);
      first.dispose();

      final second = launch(
        _FakeGateway([const ParentFailure(ParentFailureKind.offline)]),
      );
      await expectLater(
        second.read(libraryBooksProvider('rohan').future),
        throwsA(isA<ParentFailure>()),
      );
      await expectLater(
        second.read(libraryBooksProvider(ownBooks).future),
        throwsA(isA<ParentFailure>()),
      );
    });
  });

  test('a body this build cannot read is a server failure', () {
    expect(
      () => LibraryBooks.fromJson({'loans': 'nonsense'}),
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
class _FakeGateway implements LibraryBooksGateway {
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
