import 'package:campus_os_mobile/src/ai_readings/ai_readings.dart';
import 'package:campus_os_mobile/src/ai_readings/ai_readings_screen.dart';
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

/// A child's AI reading (S4-MOB-30): the newest reading the teacher checked,
/// strengths and next steps before what to work on, marked as written with
/// AI and checked by the teacher on the day; the earlier ones below; the five
/// states; consent not in force; Hindi; and the phone's own copy read back
/// when the server cannot be reached.
void main() {
  Map<String, Object?> reading(
    String id, {
    required String summary,
    required String approvedAt,
    bool edited = false,
  }) => {
    'id': id,
    'studentId': 'kavya',
    'status': edited ? 'edited_and_approved' : 'approved',
    'writtenWithAi': true,
    'checkedByTeacher': true,
    'asOf': approvedAt,
    'summary': summary,
    'strengths': [
      {
        'point': 'Comes to school every day.',
        'figures': [
          {
            'key': 'attendance_30d',
            'area': 'attendance',
            'label': 'Attendance, last 30 days',
            'value': '100%',
          },
        ],
      },
    ],
    'concerns': [
      {'point': 'Two homework tasks were missed.', 'figures': <Object?>[]},
    ],
    'nextSteps': [
      {'step': 'Ten minutes of reading aloud each evening.'},
    ],
    'approvedBy': 'Priya Nair',
    'approvedAt': approvedAt,
  };

  Map<String, Object?> body({String consent = 'granted', bool empty = false}) =>
      {
        'studentId': 'kavya',
        'consent': consent,
        'items': empty || consent != 'granted'
            ? <Object?>[]
            : [
                reading(
                  'r2',
                  summary: 'Kavya is settled and reads well.',
                  approvedAt: '2026-11-14T06:30:00.000Z',
                  edited: true,
                ),
                reading(
                  'r1',
                  summary: 'An earlier reading from October.',
                  approvedAt: '2026-10-10T06:30:00.000Z',
                ),
              ],
      };

  Future<void> pump(
    WidgetTester tester,
    AiReadingsGateway gateway, {
    Locale locale = const Locale('en'),
  }) async {
    tester.view.physicalSize = const Size(360 * 3, 780 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          aiReadingsGatewayProvider.overrideWithValue(gateway),
          localDatabaseProvider.overrideWithValue(null),
        ],
        child: MaterialApp(
          theme: cosTheme(Brightness.light),
          locale: locale,
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: const AiReadingsScreen(studentId: 'kavya'),
        ),
      ),
    );
  }

  testWidgets('the newest reading leads: strengths and next steps first, '
      'then concerns, with who checked it and when', (tester) async {
    final gateway = _FakeGateway([body()]);
    await pump(tester, gateway);
    expect(find.byKey(const Key('state-loading')), findsOneWidget);
    await tester.pumpAndSettle();

    expect(gateway.asked, ['kavya']);
    expect(find.text('AI reading'), findsOneWidget);
    final latest = find.byKey(const Key('reading-latest'));
    expect(latest, findsOneWidget);
    expect(
      find.descendant(
        of: latest,
        matching: find.text('Kavya is settled and reads well.'),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: latest,
        matching: find.text(
          'Written with AI, checked by Priya Nair on Nov 14, 2026',
        ),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: latest,
        matching: find.text('Attendance, last 30 days: 100%'),
      ),
      findsOneWidget,
    );

    // Going well, then next steps, then what to work on - in that order.
    double y(String text) => tester
        .getTopLeft(find.descendant(of: latest, matching: find.text(text)))
        .dy;
    expect(y('Going well'), lessThan(y('Next steps')));
    expect(y('Next steps'), lessThan(y('To work on')));
    expect(
      y('Comes to school every day.'),
      lessThan(y('Two homework tasks were missed.')),
    );
    expect(
      y('Ten minutes of reading aloud each evening.'),
      lessThan(y('Two homework tasks were missed.')),
    );

    // The earlier reading below, with its own label.
    await tester.scrollUntilVisible(
      find.byKey(const ValueKey('reading-r1')),
      200,
    );
    expect(find.text('Earlier readings'), findsOneWidget);
    expect(find.text('An earlier reading from October.'), findsOneWidget);
    expect(
      find.text('Written with AI, checked by Priya Nair on Oct 10, 2026'),
      findsOneWidget,
    );
  });

  testWidgets('empty: none checked yet, and it says when one appears', (
    tester,
  ) async {
    await pump(tester, _FakeGateway([body(empty: true)]));
    await tester.pumpAndSettle();
    final panel = tester.widget<StatePanel>(find.byType(StatePanel));
    expect(panel.state, ScreenState.empty);
    expect(find.byKey(const Key('reading-none')), findsOneWidget);
    expect(find.text('No reading yet'), findsOneWidget);
    expect(
      find.text(
        'A reading appears here after the class teacher has checked it.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('consent withdrawn: nothing shown, and it says why', (
    tester,
  ) async {
    await pump(tester, _FakeGateway([body(consent: 'withdrawn')]));
    await tester.pumpAndSettle();
    expect(
      tester.widget<StatePanel>(find.byType(StatePanel)).state,
      ScreenState.empty,
    );
    expect(find.byKey(const Key('reading-consent-off')), findsOneWidget);
    expect(find.text('AI readings are off'), findsOneWidget);
    expect(find.byKey(const Key('reading-label')), findsNothing);
  });

  testWidgets('no permission: another child is refused', (tester) async {
    await pump(
      tester,
      _FakeGateway([const ParentFailure(ParentFailureKind.notFound)]),
    );
    await tester.pumpAndSettle();
    final panel = tester.widget<StatePanel>(find.byType(StatePanel));
    expect(panel.state, ScreenState.noPermission);
    expect(
      find.text('The school has not shared AI readings with this login.'),
      findsOneWidget,
    );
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
    expect(find.text('Kavya is settled and reads well.'), findsOneWidget);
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
      find.byKey(const Key('ai-readings')),
      const Offset(0, 400),
      1000,
    );
    await tester.pumpAndSettle();
    expect(gateway.asked.length, 2);
    expect(find.byType(OfflineBanner), findsOneWidget);
    expect(find.text('Kavya is settled and reads well.'), findsOneWidget);
  });

  testWidgets('in Hindi: the label and the headings', (tester) async {
    await pump(tester, _FakeGateway([body()]), locale: const Locale('hi'));
    await tester.pumpAndSettle();
    expect(find.text('AI आकलन'), findsOneWidget);
    final latest = find.byKey(const Key('reading-latest'));
    Finder inLatest(Finder f) => find.descendant(of: latest, matching: f);
    expect(inLatest(find.text('अच्छा चल रहा है')), findsOneWidget);
    expect(inLatest(find.text('अगले कदम')), findsOneWidget);
    expect(inLatest(find.text('इन पर काम करना है')), findsOneWidget);
    expect(
      inLatest(find.textContaining('AI से लिखा गया, Priya Nair ने')),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('in Hindi, empty', (tester) async {
    await pump(
      tester,
      _FakeGateway([body(empty: true)]),
      locale: const Locale('hi'),
    );
    await tester.pumpAndSettle();
    expect(find.text('अभी कोई आकलन नहीं'), findsOneWidget);
  });

  group('the phone’s own copy', () {
    late LocalDatabase db;
    setUp(() => db = LocalDatabase(NativeDatabase.memory()));
    tearDown(() => db.close());

    ProviderContainer launch(AiReadingsGateway gateway) {
      final c = ProviderContainer(
        overrides: [
          aiReadingsGatewayProvider.overrideWithValue(gateway),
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
        final online = await first.read(aiReadingsProvider('kavya').future);
        expect(online.failure, isNull);
        first.dispose();

        final second = launch(
          _FakeGateway([const ParentFailure(ParentFailureKind.offline)]),
        );
        final offline = await second.read(aiReadingsProvider('kavya').future);
        expect(offline.offline, isTrue);
        expect(
          offline.value.latest!.summary,
          'Kavya is settled and reads well.',
        );
        expect(offline.value.latest!.edited, isTrue);
        expect(offline.value.earlier.single.id, 'r1');
      },
    );

    test('a withdrawn consent replaces the copy: nothing read back', () async {
      final first = launch(_FakeGateway([body()]));
      await first.read(aiReadingsProvider('kavya').future);
      first.dispose();

      final second = launch(_FakeGateway([body(consent: 'withdrawn')]));
      await second.read(aiReadingsProvider('kavya').future);
      second.dispose();

      final third = launch(
        _FakeGateway([const ParentFailure(ParentFailureKind.offline)]),
      );
      final offline = await third.read(aiReadingsProvider('kavya').future);
      expect(offline.value.items, isEmpty);
      expect(offline.value.consentInForce, isFalse);
    });

    test('a refusal is never covered by an older copy', () async {
      final first = launch(_FakeGateway([body()]));
      await first.read(aiReadingsProvider('kavya').future);
      first.dispose();

      final second = launch(
        _FakeGateway([const ParentFailure(ParentFailureKind.forbidden)]),
      );
      await expectLater(
        second.read(aiReadingsProvider('kavya').future),
        throwsA(isA<ParentFailure>()),
      );
    });

    test('one child’s copy is not another’s', () async {
      final first = launch(_FakeGateway([body()]));
      await first.read(aiReadingsProvider('kavya').future);
      first.dispose();

      final second = launch(
        _FakeGateway([const ParentFailure(ParentFailureKind.offline)]),
      );
      await expectLater(
        second.read(aiReadingsProvider('arjun').future),
        throwsA(isA<ParentFailure>()),
      );
    });
  });

  test('a body this build cannot read is a server failure', () {
    expect(
      () => ChildReadings.fromJson({'items': 'nonsense'}),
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
class _FakeGateway implements AiReadingsGateway {
  _FakeGateway(this.answers);

  final List<Object> answers;
  final asked = <String>[];

  @override
  Future<Object?> fetch(String studentId) async {
    final answer = answers[asked.length.clamp(0, answers.length - 1)];
    asked.add(studentId);
    if (answer is ParentFailure) throw answer;
    return answer;
  }
}
